"use client";

import { unstable_rethrow } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { Dialog, Field, FieldErrorText, fieldErrorProps } from "@/components/form-parts";
import { buttonClass, textareaClass } from "@/components/styles";
import { OWN_WORDS, OWN_WORDS_MAX, parseDeclineReason } from "@/lib/decline-rules";
import type { ReasonOption } from "@/lib/staff-message-texts";
import { declineReceiptAction, type ReviewSeen, type ReviewState, type ReviewThen } from "../../actions";
import { ReviewCountdown, useReceiptGate } from "./receipt-gate";

const LABELS: Record<ReviewThen, string> = { stay: "Decline", next: "Decline & next" };

/**
 * Decline, or decline and go on: both ask for the reason in a popup. Closing it keeps what was
 * picked and typed. A server refusal (someone reviewed it meanwhile) closes it too and shows in the
 * page's "receipt" slot, where the receipt's new state is.
 */
export function DeclineButtons({
  receiptId,
  seen,
  reasons,
}: {
  receiptId: string;
  seen: ReviewSeen;
  reasons: ReasonOption[];
}) {
  const show = useShowMessage();
  const off = !useReceiptGate().wait.ready;
  const dialog = useRef<HTMLDialogElement>(null);
  const errorId = useId();
  const [then, setThen] = useState<ReviewThen>("stay");
  const [reason, setReason] = useState("");
  const [ownWords, setOwnWords] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const own = reason === OWN_WORDS;

  function open(next: ReviewThen) {
    setThen(next);
    setError(null);
    dialog.current?.showModal();
  }

  function decline() {
    const parsed = parseDeclineReason({ reason, ownWords });
    if (!parsed.ok) return setError(parsed.error);
    startTransition(async () => {
      let result: ReviewState;
      try {
        result = await declineReceiptAction(receiptId, { ...seen, reason, ownWords, then });
      } catch (failure) {
        unstable_rethrow(failure); // going on to the next receipt arrives here too, as a redirect
        return setError("Nothing was saved. Check your connection and try again.");
      }
      dialog.current?.close();
      show("receipt", result);
    });
  }

  return (
    // Own wrapper: parent `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {(["stay", "next"] as const).map((next) => (
          <button
            key={next}
            type="button"
            disabled={off || pending}
            onClick={() => open(next)}
            className={buttonClass(next === "stay" ? "danger" : "secondary", "disabled:pointer-events-none")}
          >
            {LABELS[next]}
            <ReviewCountdown />
          </button>
        ))}
      </div>
      <Dialog dialogRef={dialog} title="Decline this receipt?">
        <fieldset className="space-y-1" {...(own ? {} : fieldErrorProps(error, errorId))}>
          <legend className="pb-1 text-muted">
            Pick a reason. The student&apos;s pages never show it; a ready reason goes into the message you send them.
          </legend>
          {[...reasons, { value: OWN_WORDS, label: "Another reason" }].map(({ value, label }) => (
            <label key={value} className="flex min-h-8 cursor-pointer items-start gap-2 py-1.5">
              <input
                type="radio"
                name={`${errorId}-reason`}
                value={value}
                checked={reason === value}
                onChange={() => {
                  setReason(value);
                  setError(null);
                }}
                className="mt-[3px] size-4 shrink-0 accent-brand"
              />
              <span className="min-w-0">{label}</span>
            </label>
          ))}
        </fieldset>
        {own ? (
          <Field label="Only staff see this" error={error}>
            {(field) => (
              <textarea
                {...field}
                rows={4}
                maxLength={OWN_WORDS_MAX}
                value={ownWords}
                onChange={(event) => {
                  setOwnWords(event.target.value);
                  setError(null);
                }}
                className={textareaClass}
              />
            )}
          </Field>
        ) : (
          error && <FieldErrorText id={errorId} message={error} />
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={() => dialog.current?.close()} className={buttonClass("secondary")}>
            Cancel
          </button>
          <button type="button" onClick={decline} disabled={pending} className={buttonClass("danger")}>
            {pending ? "Declining…" : LABELS[then]}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
