import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";

/** Turn a name into a URL-safe slug, with a short random suffix for uniqueness. */
function slugify(name: string) {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || "org"}-${suffix}`;
}

export const organizationRouter = createTRPCRouter({
  /** List organizations the current user is a member of. */
  list: protectedProcedure.query(async ({ ctx }) => {
    const memberships = await ctx.db.orgMembership.findMany({
      where: { userId: ctx.session.user.id },
      include: {
        organization: {
          include: { _count: { select: { projects: true } } },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      role: m.role,
      projectCount: m.organization._count.projects,
    }));
  }),

  /** Create an organization; the creator becomes its OWNER. */
  create: protectedProcedure
    .input(z.object({ name: z.string().min(1).max(100) }))
    .mutation(async ({ ctx, input }) => {
      return ctx.db.organization.create({
        data: {
          name: input.name,
          slug: slugify(input.name),
          members: {
            create: { userId: ctx.session.user.id, role: "OWNER" },
          },
        },
      });
    }),
});
