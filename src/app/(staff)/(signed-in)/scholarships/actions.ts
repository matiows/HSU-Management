"use server";

import type { PaymentStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { NO_ACCESS } from "@/lib/auth-messages";
import { REGISTRATION_CANCELLED } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import type { ApplicationSeen } from "@/lib/scholarship-review-rules";
import { approveApplication } from "@/lib/scholarships";
import { requireStaff } from "@/lib/staff-session";

export type DecisionState = { error?: string; message?: string };

/** Approves an application, on what the page said (`ApplicationSeen`). */
export async function approveApplicationAction(applicationId: string, seen: ApplicationSeen): Promise<DecisionState> {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return { error: NO_ACCESS };
  const result = await approveApplication(staff.id, String(applicationId), {
    termCourseId: String(seen.termCourseId),
    paymentStatus: String(seen.paymentStatus) as PaymentStatus, // only compared
    receiptId: seen.receiptId === null ? null : String(seen.receiptId),
    hasScholarship: seen.hasScholarship === true,
  });
  // Also when refused: something changed since the page was opened. A cancelled registration has nothing
  // left to show, so there the page stays as it is, with the reason.
  if (result.ok || result.error !== REGISTRATION_CANCELLED) {
    for (const section of ["/scholarships", "/payments", "/enrollment", "/students"]) revalidatePath(section, "layout");
  }
  return result.ok ? { message: "Application approved. The scholarship covers the course." } : { error: result.error };
}
