"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { Dialog, Field } from "@/components/form-parts";
import { buttonClass, textareaClass } from "@/components/styles";
import { CANCEL_REASON_MAX, parseCancelReason } from "@/lib/cancel-rules";
import type { UndoOffer } from "@/lib/undo-approval";
import { statusAfterUndoText } from "@/lib/undo-rules";
import { undoApprovalAction, type ReviewState } from "../../actions";
import { useReceiptGate } from "./receipt-gate";

/**
 * "Undo approval" with its popup, for an approval made by mistake. The button goes with it, so the
 * result shows in the page's "receipt" slot. So does a refusal: the approval isn't as the popup said
 * any more, so it closes, keeps what was typed, and the page shows how it is now.
 */
export function UndoApproval({
  receiptId,
  offer,
  studentName,
  courseNameEn,
  termLabel,
}: {
  receiptId: string;
  offer: UndoOffer;
  studentName: string;
  courseNameEn: string;
  termLabel: string;
}) {
  const show = useShowMessage();
  const { startOver } = useReceiptGate();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startUndoing] = useTransition();

  function open() {
    setError(null);
    dialog.current?.showModal();
  }

  function undo() {
    const parsed = parseCancelReason(reason);
    if (!parsed.ok) return setError(parsed.error);
    show("receipt", undefined); // an earlier refusal is about that try
    startOver(); // the next decision needs a new look at the receipt
    const { approvedAt, status } = offer;
    startUndoing(async () => {
      let result: ReviewState;
      try {
        result = await undoApprovalAction(receiptId, { reason, seen: { approvedAt, from: status.from, to: status.to } });
      } catch (failure) {
        unstable_rethrow(failure); // signed out meanwhile: a redirect
        return setError("Nothing was saved. Check your connection and try again.");
      }
      dialog.current?.close();
      show("receipt", result);
    });
  }

  return (
    // Own wrapper: parent `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <button type="button" onClick={open} className={buttonClass("secondary")}>
        Undo approval
      </button>
      <Dialog dialogRef={dialog} title="Undo this approval?">
        <div>
          <p className="break-words font-medium text-brand">{studentName}</p>
          <p className="break-words text-muted">
            {courseNameEn} · {termLabel}
          </p>
        </div>
        <ul className="space-y-1">
          <li>The receipt waits for review again, and the registration is no longer paid.</li>
          <li>{statusAfterUndoText(offer.status)}</li>
        </ul>
        <Field label="Reason (only staff see this)" error={error}>
          {(field) => (
            <textarea
              {...field}
              rows={3}
              maxLength={CANCEL_REASON_MAX}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
              className={textareaClass}
            />
          )}
        </Field>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={() => dialog.current?.close()} className={buttonClass("secondary")}>
            Keep approval
          </button>
          <button type="button" onClick={undo} disabled={pending} className={buttonClass("danger")}>
            {pending ? "Undoing…" : "Undo approval"}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
