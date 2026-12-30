"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { Dialog, Message } from "@/components/form-parts";
import { buttonClass } from "@/components/styles";
import type { ApplicationSeen } from "@/lib/scholarship-review-rules";
import { applicationBackToReviewAction, declineApplicationAction, type DecisionState } from "../../actions";

/**
 * Asks once more and says what happens next. A server refusal (someone decided meanwhile) closes the
 * popup too and shows in the page's "application" slot, where the new state is.
 */
export function DeclineApplication({
  applicationId,
  seen,
  studentName,
  course,
  whatHappens,
}: {
  applicationId: string;
  seen: ApplicationSeen;
  studentName: string;
  course: string;
  whatHappens: string;
}) {
  const show = useShowMessage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    setError(null);
    dialog.current?.showModal();
  }

  function decline() {
    setError(null);
    startTransition(async () => {
      let result: DecisionState;
      try {
        result = await declineApplicationAction(applicationId, seen);
      } catch (failure) {
        unstable_rethrow(failure);
        return setError("Nothing was saved. Check your connection and try again.");
      }
      dialog.current?.close();
      show("application", result);
    });
  }

  return (
    // Own wrapper: parent `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <button type="button" disabled={pending} onClick={open} className={buttonClass("danger")}>
        Decline
      </button>
      <Dialog dialogRef={dialog} title="Decline this application?">
        <div className="min-w-0">
          <p className="break-words font-medium text-brand">{studentName}</p>
          <p className="break-words text-muted">{course}</p>
        </div>
        <p>{whatHappens}</p>
        {error && (
          <Message type="error" role="alert" testId="form-error">
            {error}
          </Message>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={() => dialog.current?.close()} className={buttonClass("secondary")}>
            Cancel
          </button>
          <button type="button" onClick={decline} disabled={pending} className={buttonClass("danger")}>
            {pending ? "Declining…" : "Decline"}
          </button>
        </div>
      </Dialog>
    </div>
  );
}

/** Takes back a decline made by mistake. The button goes with it, so the result shows in the "application" slot. */
export function ApplicationBackToReview({
  applicationId,
  seen,
  decidedAt,
}: {
  applicationId: string;
  seen: ApplicationSeen;
  /** When it was declined, as this page shows it. */
  decidedAt: string | null;
}) {
  const show = useShowMessage();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(async () => show("application", await applicationBackToReviewAction(applicationId, seen, decidedAt)))}
      className={buttonClass("secondary")}
    >
      {pending ? "Saving…" : "Back to review"}
    </button>
  );
}
