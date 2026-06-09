import { TRPCError } from "@trpc/server";

import {
  type OrgRole,
  type PrismaClient,
  type ProjectRole,
} from "../../../generated/prisma";

/**
 * Server-side authorization helpers.
 *
 * Authorization model
 * -------------------
 * Access is membership-based, scoped per resource:
 *   - A user can only act on an Organization if they have an OrgMembership row.
 *   - A user can only act on a Project (and its Articles) if they have a
 *     ProjectMembership row for that project.
 *
 * Roles add a second layer on top of membership:
 *   - Org:     OWNER > ADMIN > MEMBER
 *   - Project: OWNER > REVIEWER
 *
 * Why NOT_FOUND instead of FORBIDDEN when there's no membership?
 * Returning FORBIDDEN would confirm the resource exists to someone who has no
 * access — an information leak. For "no membership at all" we behave as if the
 * resource does not exist. We only use FORBIDDEN when the user IS a member but
 * lacks the required role (they already know the resource exists).
 */

type Db = PrismaClient;

/**
 * Ensures `userId` is a member of `projectId`. Optionally requires one of
 * `allowedRoles`. Returns the membership (including the project) on success.
 */
export async function requireProjectAccess(
  db: Db,
  userId: string,
  projectId: string,
  allowedRoles?: ProjectRole[],
) {
  const membership = await db.projectMembership.findUnique({
    where: { userId_projectId: { userId, projectId } },
    include: { project: true },
  });

  if (!membership) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Project not found.",
    });
  }

  if (allowedRoles && !allowedRoles.includes(membership.role)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to perform this action.",
    });
  }

  return membership;
}

/**
 * Ensures `userId` is a member of `orgId`. Optionally requires one of
 * `allowedRoles`. Returns the membership (including the organization).
 */
export async function requireOrgAccess(
  db: Db,
  userId: string,
  orgId: string,
  allowedRoles?: OrgRole[],
) {
  const membership = await db.orgMembership.findUnique({
    where: { userId_orgId: { userId, orgId } },
    include: { organization: true },
  });

  if (!membership) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Organization not found.",
    });
  }

  if (allowedRoles && !allowedRoles.includes(membership.role)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to perform this action.",
    });
  }

  return membership;
}
