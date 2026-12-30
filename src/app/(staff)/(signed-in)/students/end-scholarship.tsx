"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { Dialog, Field } from "@/components/form-parts";
import { buttonClass, textareaClass } from "@/components/styles";
import { CANCEL_REASON_MAX, parseCancelReason } from "@/lib/cancel-rules";
import { endPopupText } from "@/lib/scholarship-undo-rules";
import { endScholarshipAction } from "./actions";

/**
 * "End scholarship" with its popup, in the section "Scholarship" while one runs. The button goes with it, so
 * the result shows at the top of the section; so does a refusal, and what was typed is kept.
 */
export function EndScholarship({
  studentId,
  studentName,
  offer: { firstId, waitsFor },
}: {
  studentId: string;
  studentName: string;
  offer: { firstId: string; waitsFor: string | null };
}) {
  const show = useShowMessage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startEnding] = useTransition();

  function open() {
    setError(null);
    dialog.current?.showModal();
  }

  function end() {
    const parsed = parseCancelReason(reason);
    if (!parsed.ok) return setError(parsed.error);
    show("scholarship", undefined); // an earlier message is about that try
    startEnding(async () => {
      let result: Awaited<ReturnType<typeof endScholarshipAction>>;
      try {
        result = await endScholarshipAction(studentId, { reason, firstId });
      } catch (failure) {
        unstable_rethrow(failure); // signed out meanwhile: a redirect
        return setError("Nothing was saved. Check your connection and try again.");
      }
      dialog.current?.close();
      show("scholarship", result);
    });
  }

  return (
    // Own wrapper: parent `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <button type="button" onClick={open} className={buttonClass("secondary")}>
        End scholarship
      </button>
      <Dialog dialogRef={dialog} title="End this scholarship?">
        <p className="break-words font-medium text-brand">{studentName}</p>
        <ul className="space-y-1" data-testid="end-consequences">
          {endPopupText(waitsFor).map((sentence) => (
            <li key={sentence} className="break-words">
              {sentence}
            </li>
          ))}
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
            Keep scholarship
          </button>
          <button type="button" onClick={end} disabled={pending} className={buttonClass("danger")}>
            {pending ? "Ending…" : "End scholarship"}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
