import type { GrantStatus, PaymentStatus } from "@prisma/client";
import type { CourseCardKind } from "@/lib/existing-student-rules";
import { paymentState } from "@/lib/payment-rules";
import { newestFirst } from "@/lib/scholarship-give-rules";

/**
 * The next course covered by the site itself (Slice 8 ticket 04): when, and what staff read about it.
 * Pure: safe in client components. The database part is in `scholarship-next-course.ts`.
 */

/** One row per course the scholarship covered or waits for. */
export type CoverageGrant = {
  id: string;
  courseId: string;
  status: GrantStatus;
  createdAt: Date;
  /** What it covers; null while it waits for its course. */
  registrationId: string | null;
  carriedFromId: string | null;
  /** The Admin who gave it; null when the site did it itself. */
  grantedById: string | null;
};

/**
 * Whether the scholarship a student has covers this course by itself, on Submit and after an edit: the
 * row it goes on from, else null. Only with the tick, without a receipt that counts, and for the next
 * course or exactly the one an Admin gave it for. `kind`: what the course is to them by now, as on the
 * form; null when it doesn't offer it. Somebody with nothing on file can pick any course there, and nobody
 * knows which is their next: then only the exact one counts, and for the others an Admin decides. A course
 * that an Admin took back is covered again while the scholarship runs (owner, 30 Dec 2026).
 */
export function coverageFor({
  ticked,
  hasReceipt,
  kind,
  courseId,
  grants,
}: {
  ticked: boolean;
  hasReceipt: boolean;
  kind: CourseCardKind | null;
  courseId: string;
  grants: readonly CoverageGrant[];
}): string | null {
  if (!ticked || hasReceipt || !kind) return null;
  const active = grants.filter(({ status }) => status === "ACTIVE").sort(newestFirst);
  const [running] = active;
  if (!running) return null;
  return kind === "next" || waitsForExactly(courseId, running, active) ? running.id : null;
}

/**
 * It waits for this very course because an Admin gave it for that. Not when only the site covered the
 * course once: then the student cancelled, and may have paid for it and failed since.
 */
function waitsForExactly(courseId: string, running: CoverageGrant, active: readonly CoverageGrant[]): boolean {
  if (running.registrationId !== null || running.courseId !== courseId) return false;
  const left = new Map(active.map((grant) => [grant.id, grant]));
  for (let grant: CoverageGrant | undefined = running; grant; grant = grant.carriedFromId ? left.get(grant.carriedFromId) : undefined) {
    if (grant.courseId === courseId && grant.grantedById !== null) return true;
    left.delete(grant.id);
  }
  return false;
}

// ---------- A scholarship and a receipt ----------

/** On a receipt that waits, and on its course: nothing is covered by itself then, an Admin decides (spec 5). */
export const RECEIPT_WITH_SCHOLARSHIP = "This student has a scholarship. Ask an Admin before approving.";

/** Whether to say so: while a receipt waits for review, however the registration came about. */
export function receiptNeedsAdmin(paymentStatus: PaymentStatus, hasScholarship: boolean): boolean {
  return hasScholarship && paymentState(paymentStatus) === "TO_REVIEW";
}

// ---------- The tab "Covered automatically" ----------

/**
 * Who wasn't told yet first, then the newest first. `open`: the registration whose message was opened
 * before anybody had told the student; its row stays where it is while they send it.
 */
export function coveredOrder<T extends { id: string; registrationId: string; coveredAt: Date; told: boolean }>(rows: readonly T[], open?: string): T[] {
  const done = ({ registrationId, told }: T) => told && registrationId !== open;
  return [...rows].sort(
    (a, b) => Number(done(a)) - Number(done(b)) || newestFirst({ id: a.id, createdAt: a.coveredAt }, { id: b.id, createdAt: b.coveredAt }),
  );
}
