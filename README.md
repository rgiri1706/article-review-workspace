# Article Review Workspace

A simplified slice of the EasySLR systematic-literature-review workflow: sign in,
work inside organizations and projects, import research articles from a
PubMed-style Excel export, and review them in a table with search, sorting,
filtering, and per-article decisions.

---

## Table of contents

- [Tech stack](#tech-stack)
- [Local setup](#local-setup)
- [Demo account](#demo-account)
- [Architecture](#architecture)
- [Data model](#data-model)
- [Authorization model](#authorization-model)
- [Article import & validation](#article-import--validation)
- [Review workflow](#review-workflow)
- [UI states](#ui-states)
- [Tests](#tests)
- [Assumptions](#assumptions)
- [Tradeoffs & scope control](#tradeoffs--scope-control)
- [Deployment status](#deployment-status)
- [AI usage](#ai-usage)
- [Time spent](#time-spent)
- [What I would improve next](#what-i-would-improve-next)

---

## Tech stack

- **Next.js (App Router) + React + TypeScript**
- **tRPC** for the typed backend API
- **Prisma + PostgreSQL** (hosted on **Neon**) for persistence
- **NextAuth / Auth.js** with a Credentials (email + password) provider
- **Tailwind CSS** for styling
- **ExcelJS** for `.xlsx` parsing
- **Vitest** for tests

Bootstrapped with `create-t3-app`.

---

## Local setup

**Prerequisites:** Node 20+ and a PostgreSQL database. Any Postgres works — the
easiest is a free [Neon](https://neon.tech) database; alternatively run the
included Docker helper (`./start-database.sh`).

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
#   - set DATABASE_URL to your Postgres connection string
#   - set AUTH_SECRET (generate one with: npx auth secret)

# 3. Create the database schema
npm run db:push

# 4. Seed a demo user, organization, and project
npm run db:seed

# 5. Run the app
npm run dev
# open http://localhost:3000
```

To import articles, use the provided `sample_article_import.xlsx` (in the repo root).

---

## Demo account

```
email:    demo@easyslr.com
password: demo1234
```

Created by `npm run db:seed` together with a demo organization
("EasySLR Demo Org") and a demo project ("Demo Review Project") owned by the
demo user.

---

## Architecture

```
src/
  app/
    signin/                     # custom credentials sign-in page
    projects/                   # projects list (server) + workspace ([projectId])
    api/
      auth/[...nextauth]/       # NextAuth route
      trpc/[trpc]/              # tRPC route
      projects/[projectId]/import/  # Excel upload route handler (multipart)
    _components/                # client UI: sign-in form, projects view, workspace, import panel
  server/
    api/
      authz.ts                  # centralized server-side authorization guards
      routers/                  # organization, project, article routers
    import/
      articleImport.ts          # pure parse + validate + classify logic (unit tested)
      articleImport.test.ts
    auth/                       # NextAuth config (credentials + JWT)
    db.ts                       # Prisma client
prisma/
  schema.prisma                 # data model
  seed.ts                       # demo data
```

**Why a route handler for import instead of tRPC?** File uploads are binary
multipart data, which doesn't fit tRPC's JSON/superjson transport cleanly. The
upload endpoint is a plain Next.js route handler that reuses the same
authorization guard and the same validation module as the rest of the app.

---

## Data model

```
Organization 1───* Project 1───* Article
     │                  │
     *                  *
 OrgMembership     ProjectMembership
     │                  │
     *                  *
        User (shared)
```

- **Organization** → has many **Projects**.
- **Project** → has many **Articles**.
- **OrgMembership** links a User to an Organization with a role
  (`OWNER` / `ADMIN` / `MEMBER`); unique per (user, org).
- **ProjectMembership** links a User to a Project with a role
  (`OWNER` / `REVIEWER`); unique per (user, project). **This membership gates
  article visibility.**
- **Article** carries both the imported PubMed fields and its review state
  (`decision`, `priority`, `notes`, `decidedBy`, `decidedAt`).
- Duplicate protection: `@@unique([projectId, pmid])` — the same PubMed article
  cannot be imported twice into one project.

---

## Authorization model

Two layers, both enforced **server-side**:

1. **Authentication** — `protectedProcedure` (tRPC) and `auth()` checks reject
   anyone who isn't signed in (`UNAUTHORIZED`).
2. **Resource authorization** — centralized in `src/server/api/authz.ts`:
   - `requireProjectAccess(db, userId, projectId, allowedRoles?)`
   - `requireOrgAccess(db, userId, orgId, allowedRoles?)`

   Every procedure that touches a project/org/article calls one of these guards
   before reading or writing data. Rules:
   - **No membership →** `NOT_FOUND` (we deliberately do *not* return `FORBIDDEN`,
     to avoid leaking that a resource exists to users who shouldn't see it).
   - **Member but insufficient role →** `FORBIDDEN`.

   Examples of role enforcement:
   - Creating a project requires org `OWNER`/`ADMIN`.
   - Importing articles requires project `OWNER`.
   - Listing/reviewing articles requires any project membership.

   The frontend never decides access; it only calls the API, and the server
   enforces the rules.

---

## Article import & validation

Upload an `.xlsx` (PubMed export columns: PMID, Title, Authors, Citation, First
Author, Journal/Book, Publication Year, Create Date, PMCID, NIHMS ID, DOI).

The flow is **two-phase**: **Preview** (dry run — validates and reports without
writing) then **Import** (writes the importable rows). Headers are matched by
name (case/spacing-insensitive), so column order is flexible.

**Validation philosophy:** reject only what is unusable or a true duplicate;
import everything "partially usable" with the bad field cleaned and a warning —
never silently drop a usable article.

| Situation | Behavior |
| --- | --- |
| Missing **title** | **Error** — row skipped (title is the only required field) |
| Blank PMID | Imported (PMID is optional) |
| Non-numeric or out-of-range publication year | Imported with year nulled + **warning** |
| Whitespace / `DOI:` prefix / casing | Normalized (trimmed, prefix stripped) then imported |
| Duplicate **PMID**, then **DOI** (case-insensitive) | Skipped as **duplicate** |

Duplicates are detected both **within the uploaded file** and **against articles
already in the project**, with `@@unique([projectId, pmid])` as a final DB
backstop (`createMany({ skipDuplicates: true })`).

The endpoint returns a per-row report and a summary
(`{ total, valid, warning, duplicate, error }`), surfaced in the UI.

Running this against the provided sample file yields: **20 valid, 2 imported with
warnings, 2 duplicates skipped, 1 error** (25 rows total).

---

## Review workflow

Each article has:

- **Decision** — `UNSCREENED` (default), `INCLUDE`, `MAYBE`, `EXCLUDE`, set with
  inline buttons (clicking an active decision clears it back to unscreened).
- **Priority** — optional `LOW` / `MEDIUM` / `HIGH`.
- **Notes** — free-text reviewer notes, edited inline.

Setting a decision stamps `decidedBy` / `decidedAt`. The table supports:

- **Search** across title, authors, first author, and journal (debounced).
- **Sort** by title or publication year (click the column header to toggle).
- **Filter** by decision (All / Unscreened / Include / Maybe / Exclude).
- **Pagination** (server-side, 20 per page).

---

## UI states

- **Loading** — sign-in button, table ("Loading articles…"), import ("Working…").
- **Empty** — "No projects yet", "No articles yet. Import an .xlsx file above",
  and a distinct "No articles match your filters" when filters exclude everything.
- **Error** — invalid login message; table load failure with a **Retry** button;
  import errors (wrong file type, too large, unreadable, no rows) shown inline.

---

## Tests

`npm test` runs the Vitest suite. The focus is the highest-risk, pure logic —
the import validator (`src/server/import/articleImport.test.ts`):

- valid row, missing-title error, blank-PMID allowed
- invalid / future publication year → warning + nulled
- duplicate PMID and DOI within a file (case-insensitive)
- duplicate against keys already in the project
- whitespace / `DOI:` prefix normalization
- an integration test that parses the real `sample_article_import.xlsx` and
  asserts the full classification breakdown

---

## Assumptions

- A single shared review decision per article in a project (not per-reviewer).
- PMID is the primary identity for an article; DOI is the secondary dedup key.
- Publication years before 1500 or after next year are treated as data errors.
- Org `ADMIN` is modeled but lightly used; the meaningful roles in the UI are
  project `OWNER` (can import) and `REVIEWER` (can review).
- The provided `sample_article_import.xlsx` is representative of real exports.

---

## Tradeoffs & scope control

- **Neon over AWS RDS** for the database — zero local setup and reproducible for
  reviewers. In a production AWS deployment I'd use RDS; the app is DB-agnostic
  (just a Postgres connection string).
- **Review state on the Article** rather than a separate per-reviewer review
  table — simpler and coherent for the timebox; multi-reviewer voting would be
  the natural next step.
- **JWT sessions** — required by the Credentials provider; fine here, though
  database sessions would allow server-side revocation.
- **`prisma db push`** (no migration history) for speed; a real project would use
  `prisma migrate` with committed migrations.
- Tested the import validator thoroughly (highest risk); did not add E2E/UI tests
  given the timebox.

---

## Deployment status

Not deployed at submission time. The database already runs in the cloud (Neon),
so deployment is mostly wiring up the app host.

**Plan (AWS via SST):** deploy the Next.js app with SST's `Nextjs` construct;
store `DATABASE_URL` and `AUTH_SECRET` in SST Secrets (never committed); run
`prisma migrate deploy` as part of the deploy step; rely on CloudWatch for logs.
Failure modes to handle: DB connection limits (use a pooled Neon connection
string in production) and import endpoint timeouts for very large files (move to
a background job — see below). Costs are minimal at this scale (Neon free tier +
Lambda/edge for the app).

A non-AWS alternative (Vercel + Neon) would be a one-click deploy.

---

## AI usage

- **Tool:** Claude (Claude Code) was used as a pair-programming assistant
  throughout.
- **AI-assisted:** scaffolding the Prisma schema, the tRPC routers, the import
  validation module, and the React/Tailwind UI components, plus drafting this
  README.
- **Personally verified:** ran the app end to end (sign in → import the sample
  file → review), confirmed the import report numbers against the actual
  spreadsheet, ran `npm run typecheck` and `npm test`, and reviewed the
  authorization guards.
- **Example of changing AI output:** the first cut of the import logic rejected
  any row with an invalid/out-of-range publication year as a hard error. I
  changed this to the "never silently drop a usable article" philosophy
  described above — such rows are now imported with the year nulled and a
  per-row **warning** instead of being discarded, since the rest of the article
  is still valuable for a review. I also tightened the duplicate check to be
  case-insensitive on DOI after noticing the sample export mixed casing.

---

## Time spent

Approximately **10–12 hours** of focused work.

---

## What I would improve next

- **Per-reviewer decisions** with conflict resolution / voting.
- **Import preview as a dedicated step** with row-level inline editing before commit.
- **CSV export** of reviewed articles.
- **Bulk actions** (select rows → set decision) and **saved table views/filters**.
- **Audit log** of decision changes.
- **Asynchronous import** with progress for large files.
- **E2E test** (Playwright) for the core sign-in → import → review flow.
- **Deploy to AWS via SST.**
```
