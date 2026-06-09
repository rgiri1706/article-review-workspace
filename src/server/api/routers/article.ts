import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  Priority,
  type Prisma,
  ReviewDecision,
} from "../../../../generated/prisma";
import { requireProjectAccess } from "~/server/api/authz";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";

const sortableFields = [
  "title",
  "publicationYear",
  "createdAt",
  "decision",
] as const;

export const articleRouter = createTRPCRouter({
  /**
   * List articles in a project with search, decision filter, sorting and
   * pagination. Access is enforced via project membership.
   */
  list: protectedProcedure
    .input(
      z.object({
        projectId: z.string(),
        search: z.string().trim().optional(),
        decision: z.nativeEnum(ReviewDecision).optional(),
        sortBy: z.enum(sortableFields).default("createdAt"),
        sortDir: z.enum(["asc", "desc"]).default("desc"),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(25),
      }),
    )
    .query(async ({ ctx, input }) => {
      await requireProjectAccess(ctx.db, ctx.session.user.id, input.projectId);

      const where: Prisma.ArticleWhereInput = {
        projectId: input.projectId,
        ...(input.decision ? { decision: input.decision } : {}),
        ...(input.search
          ? {
              OR: [
                { title: { contains: input.search, mode: "insensitive" } },
                { authors: { contains: input.search, mode: "insensitive" } },
                { firstAuthor: { contains: input.search, mode: "insensitive" } },
                { journal: { contains: input.search, mode: "insensitive" } },
              ],
            }
          : {}),
      };

      const [items, total] = await Promise.all([
        ctx.db.article.findMany({
          where,
          orderBy: { [input.sortBy]: input.sortDir },
          skip: (input.page - 1) * input.pageSize,
          take: input.pageSize,
        }),
        ctx.db.article.count({ where }),
      ]);

      return {
        items,
        total,
        page: input.page,
        pageSize: input.pageSize,
        pageCount: Math.ceil(total / input.pageSize),
      };
    }),

  /**
   * Update an article's review state (decision / priority / notes).
   * Access is enforced via the parent project's membership.
   */
  updateReview: protectedProcedure
    .input(
      z.object({
        articleId: z.string(),
        decision: z.nativeEnum(ReviewDecision).optional(),
        priority: z.nativeEnum(Priority).nullish(),
        notes: z.string().max(2000).nullish(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const article = await ctx.db.article.findUnique({
        where: { id: input.articleId },
        select: { id: true, projectId: true },
      });
      if (!article) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Article not found." });
      }

      await requireProjectAccess(ctx.db, ctx.session.user.id, article.projectId);

      return ctx.db.article.update({
        where: { id: article.id },
        data: {
          ...(input.decision !== undefined ? { decision: input.decision } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          // Stamp who/when a decision was last made.
          ...(input.decision !== undefined
            ? { decidedById: ctx.session.user.id, decidedAt: new Date() }
            : {}),
        },
      });
    }),
});
