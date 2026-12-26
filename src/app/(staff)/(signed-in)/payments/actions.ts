"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { NO_ACCESS } from "@/lib/auth-messages";
import type { DeclineInput } from "@/lib/decline-rules";
import { approveReceipt, backToReview, declineReceipt, nextReceiptToReview, REGISTRATION_CANCELLED } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import type { Result } from "@/lib/result";
import { requireStaff } from "@/lib/staff-session";
import { undoApproval, type UndoInput } from "@/lib/undo-approval";

export type ReviewState = { error?: string; message?: string } | undefined;

/** After a review: stay on the receipt, or open the next waiting one (the list once there is none). */
export type ReviewThen = "stay" | "next";

/** What the reviewer compared the receipt with; a review is refused if it changed since. */
export type ReviewSeen = { amountDue: number; termCourseId: string };

export async function approveReceiptAction(receiptId: string, _state: ReviewState, formData: FormData): Promise<ReviewState> {
  const amountDue = Number.parseInt(String(formData.get("amountDue")), 10) || 0;
  const termCourseId = String(formData.get("termCourseId"));
  const then = formData.get("then") === "next" ? "next" : "stay";
  return review(receiptId, "approved", then, (staffId) => approveReceipt(staffId, receiptId, amountDue, undefined, termCourseId));
}

export async function declineReceiptAction(
  receiptId: string,
  { amountDue, termCourseId, reason, ownWords, then }: DeclineInput & ReviewSeen & { then: ReviewThen },
): Promise<ReviewState> {
  const input = { reason: String(reason), ownWords: String(ownWords) };
  return review(receiptId, "declined", then, (staffId) =>
    declineReceipt(staffId, receiptId, Number(amountDue) || 0, input, undefined, String(termCourseId)),
  );
}

export async function backToReviewAction(receiptId: string): Promise<ReviewState> {
  return review(receiptId, "back", "stay", (staffId) => backToReview(staffId, receiptId));
}

export async function undoApprovalAction(receiptId: string, { reason, seen }: UndoInput): Promise<ReviewState> {
  const input = { reason: String(reason), seen: { approvedAt: seen.approvedAt, from: seen.from, to: seen.to } };
  return review(receiptId, "undone", "stay", (staffId) => undoApproval(staffId, receiptId, input));
}

const DONE = {
  approved: "Receipt approved.",
  declined: "Receipt declined.",
  back: "The receipt waits for review again.",
  undone: "Approval undone. The receipt waits for review again.",
};

async function review(
  receiptId: string,
  what: keyof typeof DONE,
  then: ReviewThen,
  change: (staffId: string) => Promise<Result<{ studentId: string }>>,
): Promise<ReviewState> {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "paymentReview")) return { error: NO_ACCESS };

  const result = await change(staff.id);
  // Reloads what the page shows (who reviewed it, the new amount). A cancelled registration has
  // nothing left to show, so there the page stays as it is, with the reason.
  if (result.ok || result.error !== REGISTRATION_CANCELLED) revalidatePath(`/payments/receipts/${receiptId}`);
  if (!result.ok) return { error: result.error };
  revalidatePath("/payments", "layout");
  revalidatePath(`/students/${result.value.studentId}`);

  if (then !== "next") return { message: DONE[what] };
  const next = await nextReceiptToReview(receiptId);
  redirect(next ? `/payments/receipts/${next}?done=${what}` : "/payments?done=all-reviewed");
}
