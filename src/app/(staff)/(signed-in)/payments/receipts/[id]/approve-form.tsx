"use client";

import { useActionState } from "react";
import { useShowMessage } from "@/components/action-messages";
import { FormActions, SubmitButton } from "@/components/form-parts";
import { approveReceiptAction, type ReviewState } from "../../actions";
import { ReviewCountdown, ReviewHint, useReceiptGate } from "./receipt-gate";

/** A button that is off for a while shouldn't change colour under the mouse. */
const offClass = "disabled:pointer-events-none";

/**
 * Approve, or approve and go on. Off until the receipt was seen (`ReceiptGate`). Once it is reviewed
 * (by this person or someone else) the buttons are gone, so the result shows in the page's "receipt"
 * slot.
 */
export function ApproveForm({ receiptId, amountDue }: { receiptId: string; amountDue: number }) {
  const show = useShowMessage();
  const off = !useReceiptGate().wait.ready;
  const [, action] = useActionState(async (previous: ReviewState, formData: FormData) => {
    const result = await approveReceiptAction(receiptId, previous, formData);
    show("receipt", result);
    return result;
  }, undefined as ReviewState);

  return (
    <form action={action} className="space-y-2" data-testid="approve-form">
      {/* What the reviewer compared the receipt with; approving is refused if it changed since. */}
      <input type="hidden" name="amountDue" value={amountDue} />
      <FormActions>
        <SubmitButton name="then" value="stay" pendingText="Approving…" disabled={off} className={offClass}>
          Approve
          <ReviewCountdown />
        </SubmitButton>
        <SubmitButton name="then" value="next" variant="secondary" pendingText="Approving…" disabled={off} className={offClass}>
          Approve &amp; next
          <ReviewCountdown />
        </SubmitButton>
      </FormActions>
      <ReviewHint />
    </form>
  );
}
