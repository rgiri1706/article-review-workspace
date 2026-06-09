import { z } from "zod";

import { requireOrgAccess, requireProjectAccess } from "~/server/api/authz";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";

export const projectRouter = createTRPCRouter({
  /** List all projects the current user is a member of (across organizations). */
  list: protectedProcedure.query(async ({ ctx }) => {
    const memberships = await ctx.db.projectMembership.findMany({
      where: { userId: ctx.session.user.id },
      include: {
        project: {
          include: {
            organization: { select: { id: true, name: true } },
            _count: { select: { articles: true } },
          },
        },
      },
      orderBy: { project: { createdAt: "desc" } },
    });

    return memberships.map((m) => ({
      id: m.project.id,
      name: m.project.name,
      description: m.project.description,
      role: m.role,
      organization: m.project.organization,
      articleCount: m.project._count.articles,
    }));
  }),

  /** Get a single project. Requires membership (enforced server-side). */
  get: protectedProcedure
    .input(z.object({ projectId: z.string() }))
    .query(async ({ ctx, input }) => {
      const membership = await requireProjectAccess(
        ctx.db,
        ctx.session.user.id,
        input.projectId,
      );

      return {
        id: membership.project.id,
        name: membership.project.name,
        description: membership.project.description,
        orgId: membership.project.orgId,
        role: membership.role,
      };
    }),

  /**
   * Create a project inside an organization. The caller must be an OWNER or
   * ADMIN of that org. The creator becomes the project's OWNER.
   */
  create: protectedProcedure
    .input(
      z.object({
        orgId: z.string(),
        name: z.string().min(1).max(100),
        description: z.string().max(500).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await requireOrgAccess(ctx.db, ctx.session.user.id, input.orgId, [
        "OWNER",
        "ADMIN",
      ]);

      return ctx.db.project.create({
        data: {
          name: input.name,
          description: input.description,
          orgId: input.orgId,
          members: {
            create: { userId: ctx.session.user.id, role: "OWNER" },
          },
        },
      });
    }),
});
