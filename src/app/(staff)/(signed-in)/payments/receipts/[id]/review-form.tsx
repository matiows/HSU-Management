"use client";

import { useActionState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { FormActions, SubmitButton } from "@/components/form-parts";
import { buttonClass } from "@/components/styles";
import { approveReceiptAction, backToReviewAction, type ReviewState } from "../../actions";
import { DeclineButtons } from "./decline-buttons";
import { ReviewCountdown, ReviewHint, useReceiptGate } from "./receipt-gate";

/** A button that is off for a while shouldn't change colour under the mouse. */
export const offClass = "disabled:pointer-events-none";

/**
 * Approve or decline, and stay or go on. All off until the receipt was seen (`ReceiptGate`). Once it
 * is reviewed (by this person or someone else) the buttons are gone, so the result shows in the
 * page's "receipt" slot.
 */
export function ReviewForm({ receiptId, amountDue }: { receiptId: string; amountDue: number }) {
  const show = useShowMessage();
  const off = !useReceiptGate().wait.ready;
  const [, action] = useActionState(async (previous: ReviewState, formData: FormData) => {
    const result = await approveReceiptAction(receiptId, previous, formData);
    show("receipt", result);
    return result;
  }, undefined as ReviewState);

  return (
    <div className="space-y-2" data-testid="review-form">
      <form action={action}>
        {/* What the reviewer compared the receipt with; a review is refused if it changed since. */}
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
      </form>
      <DeclineButtons receiptId={receiptId} amountDue={amountDue} />
      <ReviewHint />
    </div>
  );
}

/** Takes back a decline made by mistake. The button goes with it, so the result shows in the "receipt" slot. */
export function BackToReviewButton({ receiptId }: { receiptId: string }) {
  const show = useShowMessage();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(async () => show("receipt", await backToReviewAction(receiptId)))}
      className={buttonClass("secondary")}
    >
      {pending ? "Saving…" : "Back to review"}
    </button>
  );
}
