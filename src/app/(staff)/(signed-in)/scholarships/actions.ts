"use server";

import type { PaymentStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { NO_ACCESS } from "@/lib/auth-messages";
import { REGISTRATION_CANCELLED } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import type { Result } from "@/lib/result";
import type { ApplicationSeen } from "@/lib/scholarship-review-rules";
import { approveApplication, declineApplication, putApplicationBack } from "@/lib/scholarships";
import { requireStaff } from "@/lib/staff-session";

export type DecisionState = { error?: string; message?: string };

/** What the page said, as the browser sends it back: it is only compared. */
const asSeen = (seen: ApplicationSeen): ApplicationSeen => ({
  termCourseId: String(seen.termCourseId),
  paymentStatus: String(seen.paymentStatus) as PaymentStatus,
  amountDue: Number(seen.amountDue),
  receiptId: seen.receiptId === null ? null : String(seen.receiptId),
  hasScholarship: seen.hasScholarship === true,
});

/** One decision about an application, by somebody who may. `done` is what they read when it counted. */
async function decide(change: (staffId: string) => Promise<Result<unknown>>, done: string): Promise<DecisionState> {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return { error: NO_ACCESS };
  const result = await change(staff.id);
  // Also when refused: something changed since the page was opened. A cancelled registration has nothing
  // left to show, so there the page stays as it is, with the reason.
  if (result.ok || result.error !== REGISTRATION_CANCELLED) {
    for (const section of ["/scholarships", "/payments", "/enrollment", "/students"]) revalidatePath(section, "layout");
  }
  return result.ok ? { message: done } : { error: result.error };
}

/** Approves an application, on what the page said (`ApplicationSeen`). */
export async function approveApplicationAction(applicationId: string, seen: ApplicationSeen): Promise<DecisionState> {
  return decide(
    (staffId) => approveApplication(staffId, String(applicationId), asSeen(seen)),
    "Application approved. The scholarship covers the course.",
  );
}

/** Declines an application, on what the page and its popup said. */
export async function declineApplicationAction(applicationId: string, seen: ApplicationSeen): Promise<DecisionState> {
  return decide((staffId) => declineApplication(staffId, String(applicationId), asSeen(seen)), "Application declined.");
}

/** Takes a decline back. `decidedAt`: when it was declined, as the page showed it. */
export async function applicationBackToReviewAction(
  applicationId: string,
  seen: ApplicationSeen,
  decidedAt: string | null,
): Promise<DecisionState> {
  return decide(
    (staffId) => putApplicationBack(staffId, String(applicationId), asSeen(seen), decidedAt === null ? null : String(decidedAt)),
    "The application waits for review again.",
  );
}
