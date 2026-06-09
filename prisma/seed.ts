import { hash } from "bcryptjs";

import { PrismaClient } from "../generated/prisma";

const db = new PrismaClient();

/**
 * Seeds a demo account so the app can be evaluated immediately.
 *
 * Demo login:
 *   email:    demo@easyslr.com
 *   password: demo1234
 *
 * Creates: one user, one organization (with the user as OWNER),
 * and one project (with the user as OWNER). Idempotent via upserts.
 */
async function main() {
  const email = "demo@easyslr.com";
  const passwordHash = await hash("demo1234", 10);

  const user = await db.user.upsert({
    where: { email },
    update: { passwordHash },
    create: {
      email,
      name: "Demo Reviewer",
      passwordHash,
    },
  });

  const org = await db.organization.upsert({
    where: { slug: "easyslr-demo" },
    update: {},
    create: {
      name: "EasySLR Demo Org",
      slug: "easyslr-demo",
    },
  });

  await db.orgMembership.upsert({
    where: { userId_orgId: { userId: user.id, orgId: org.id } },
    update: { role: "OWNER" },
    create: { userId: user.id, orgId: org.id, role: "OWNER" },
  });

  // Reuse an existing demo project if present, otherwise create one.
  let project = await db.project.findFirst({
    where: { orgId: org.id, name: "Demo Review Project" },
  });
  project ??= await db.project.create({
    data: {
      name: "Demo Review Project",
      description: "A sample project for reviewing imported articles.",
      orgId: org.id,
    },
  });

  await db.projectMembership.upsert({
    where: { userId_projectId: { userId: user.id, projectId: project.id } },
    update: { role: "OWNER" },
    create: { userId: user.id, projectId: project.id, role: "OWNER" },
  });

  console.log("✅ Seed complete");
  console.log("   Login -> email: demo@easyslr.com  password: demo1234");
}

main()
  .then(() => db.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await db.$disconnect();
    process.exit(1);
  });
