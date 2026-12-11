import { Prisma, type StaffUser } from "@prisma/client";
import { db } from "@/lib/db";
import { canAccess } from "@/lib/permissions";
import { fail, ok, type Result } from "@/lib/result";

export const ADMINS_ONLY = "Only Admins and Super Admins can change terms, courses and settings.";

/** The active Admin or Super Admin making a Terms and courses change. */
export async function termsCoursesActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canAccess(actor.role, "termsCourses")) return fail(ADMINS_ONLY);
  return ok(actor);
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export type Direction = "up" | "down";
