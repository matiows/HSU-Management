"use server";

import { revalidatePath } from "next/cache";
import { submitPaymentReceipt, type PaymentReceiptInput, type PaymentReceiptResult } from "@/lib/payment-page";

/** The answer comes with the page as it now stands ("pending review", or whatever happened meanwhile). */
export async function sendPaymentReceiptAction(token: string, input: PaymentReceiptInput): Promise<PaymentReceiptResult> {
  const result = await submitPaymentReceipt(String(token ?? ""), {
    tempReceiptPath: input.tempReceiptPath ?? null,
    originalReceiptName: input.originalReceiptName ?? null,
    receiptMimeType: input.receiptMimeType ?? null,
    bankAccountId: input.bankAccountId ?? null,
  });
  if (result.ok || result.code === "CLOSED") revalidatePath("/register/payment/[token]", "page");
  return result;
}
