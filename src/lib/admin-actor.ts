import { Prisma, type StaffUser } from "@prisma/client";
import { db } from "@/lib/db";
import {
  canAccess,
  canCancelRegistration,
  canChangeCourse,
  canEditStudentProfile,
  canMarkEnrolled,
  canResolveScholarshipClaim,
  canUndoApproval,
} from "@/lib/permissions";
import { fail, ok, type Result } from "@/lib/result";

export const ADMINS_ONLY = "Only Admins and Super Admins can change terms, courses and settings.";
export const RESULTS_ONLY = "Only Teachers, Admins and Super Admins can change status and results.";

/** The active Admin or Super Admin making a Terms and courses change. */
export async function termsCoursesActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canAccess(actor.role, "termsCourses")) return fail(ADMINS_ONLY);
  return ok(actor);
}

/** Teacher+ changing student status or pass/fail. */
export async function resultsStatusActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canAccess(actor.role, "resultsStatus")) return fail(RESULTS_ONLY);
  return ok(actor);
}

export const PROFILE_EDIT_ONLY = "Only Super Admins can edit student profiles.";

/** The active Super Admin editing a student profile. */
export async function profileEditActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canEditStudentProfile(actor.role)) return fail(PROFILE_EDIT_ONLY);
  return ok(actor);
}

export const SCHOLARSHIP_CLAIM_ONLY = "Only Admins and Super Admins can mark scholarship claims as checked.";

/** The active Admin or Super Admin resolving an "I already have a scholarship" flag. */
export async function scholarshipClaimActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canResolveScholarshipClaim(actor.role)) return fail(SCHOLARSHIP_CLAIM_ONLY);
  return ok(actor);
}

export const PAYMENTS_ONLY = "Only Assistants, Admins and Super Admins can review payments.";

/** The active Assistant, Admin or Super Admin opening or reviewing a receipt. */
export async function paymentsActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canAccess(actor.role, "paymentReview")) return fail(PAYMENTS_ONLY);
  return ok(actor);
}

export const SCHOLARSHIPS_ONLY = "Only Admins and Super Admins can review scholarships.";

/** The active Admin or Super Admin reading a scholarship application, deciding on it, or telling the student. */
export async function scholarshipsActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canAccess(actor.role, "scholarshipReview")) return fail(SCHOLARSHIPS_ONLY);
  return ok(actor);
}

export const UNDO_ONLY = "Only Admins and Super Admins can undo an approval.";

/** The active Admin or Super Admin undoing an approval. */
export async function undoActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canUndoApproval(actor.role)) return fail(UNDO_ONLY);
  return ok(actor);
}

export const CANCEL_ONLY = "Only Assistants, Admins and Super Admins can cancel a registration.";

/** The active Assistant, Admin or Super Admin cancelling a registration, or telling the student. */
export async function cancelActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canCancelRegistration(actor.role)) return fail(CANCEL_ONLY);
  return ok(actor);
}

export const COURSE_CHANGE_ONLY = "Only active staff can change a course or term.";

/** Any active staff member changing the course or term of a registration. */
export async function courseChangeActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canChangeCourse(actor.role)) return fail(COURSE_CHANGE_ONLY);
  return ok(actor);
}

export const ENROLLMENT_ONLY = "Only Teachers, Admins and Super Admins can mark students as enrolled on HSU.";

/** The active Teacher, Admin or Super Admin marking students as enrolled on HSU, or telling them. */
export async function enrollmentActor(actorId: string): Promise<Result<StaffUser>> {
  const actor = await db.staffUser.findUnique({ where: { id: actorId } });
  if (!actor || !actor.active || !canMarkEnrolled(actor.role)) return fail(ENROLLMENT_ONLY);
  return ok(actor);
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** The row is gone: somebody deleted it while this was on its way. */
export function isMissingRecord(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

/** Something this row belongs to is gone, e.g. the student of a new registration. */
export function isMissingParent(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";
}

export type Direction = "up" | "down";
