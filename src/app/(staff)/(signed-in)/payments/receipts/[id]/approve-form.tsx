"use client";

import { useActionState } from "react";
import { useShowMessage } from "@/components/action-messages";
import { FormActions, SubmitButton } from "@/components/form-parts";
import { approveReceiptAction, type ReviewState } from "../../actions";

/**
 * Approve, or approve and go on. Once the receipt is reviewed (by this person or someone else) the
 * buttons are gone, so the result shows in the page's "receipt" slot.
 */
export function ApproveForm({ receiptId, amountDue }: { receiptId: string; amountDue: number }) {
  const show = useShowMessage();
  const [, action] = useActionState(async (previous: ReviewState, formData: FormData) => {
    const result = await approveReceiptAction(receiptId, previous, formData);
    show("receipt", result);
    return result;
  }, undefined as ReviewState);

  return (
    <form action={action} data-testid="approve-form">
      {/* What the reviewer compared the receipt with; approving is refused if it changed since. */}
      <input type="hidden" name="amountDue" value={amountDue} />
      <FormActions>
        <SubmitButton name="then" value="stay" pendingText="Approving…">
          Approve
        </SubmitButton>
        <SubmitButton name="then" value="next" variant="secondary" pendingText="Approving…">
          Approve &amp; next
        </SubmitButton>
      </FormActions>
    </form>
  );
}
