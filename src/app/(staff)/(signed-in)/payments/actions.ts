"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { NO_ACCESS } from "@/lib/auth-messages";
import { approveReceipt, nextReceiptToReview, REGISTRATION_CANCELLED } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";

export type ReviewState = { error?: string; message?: string } | undefined;

/** `then=next` opens the next waiting receipt, or the list once there is none. */
export async function approveReceiptAction(receiptId: string, _state: ReviewState, formData: FormData): Promise<ReviewState> {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "paymentReview")) return { error: NO_ACCESS };

  const result = await approveReceipt(staff.id, receiptId, Number.parseInt(String(formData.get("amountDue")), 10) || 0);
  // Reloads what the page shows (who reviewed it, the new amount). A cancelled registration has
  // nothing left to show, so there the page stays as it is, with the reason.
  if (result.ok || result.error !== REGISTRATION_CANCELLED) revalidatePath(`/payments/receipts/${receiptId}`);
  if (!result.ok) return { error: result.error };
  revalidatePath("/payments", "layout");
  revalidatePath(`/students/${result.value.studentId}`);

  if (formData.get("then") !== "next") return { message: "Receipt approved." };
  const next = await nextReceiptToReview(receiptId);
  redirect(next ? `/payments/receipts/${next}?done=approved` : "/payments?done=all-reviewed");
}
