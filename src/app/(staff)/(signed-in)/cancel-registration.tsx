"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { Dialog, Field, Message } from "@/components/form-parts";
import { buttonClass, checkboxClass, textareaClass } from "@/components/styles";
import { alsoDeleted, CANCEL_REASON_MAX, ENROLLED_WARNING, parseCancelReason } from "@/lib/cancel-rules";
import type { CancelOffer } from "@/lib/registration-cancel";
import { cancelRegistrationAction } from "./cancel-registration-action";

/**
 * "Cancel registration" with its popup, on "Not paid" and the student page. Once done, the action
 * opens the student page with the message to send. A refusal means the registration isn't as the
 * popup said any more: it closes, keeps what was typed, and shows the reason in the page's `slot`.
 */
export function CancelRegistration({
  offer,
  studentName,
  slot,
  inList = false,
}: {
  offer: CancelOffer;
  studentName: string;
  slot: string;
  /** Among other students: the button and a refusal then say whose it is. */
  inList?: boolean;
}) {
  const { registrationId, courseNameEn, termLabel, refused, seen, scholarshipEnded, canDeleteStudent } = offer;
  const show = useShowMessage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [deleteStudent, setDeleteStudent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startCancelling] = useTransition();
  const deletes = canDeleteStudent && deleteStudent;

  function open() {
    setDeleteStudent(false); // never still on from an earlier look
    setError(null);
    dialog.current?.showModal();
  }

  function cancel() {
    const parsed = parseCancelReason(reason);
    if (!parsed.ok) return setError(parsed.error);
    show(slot, undefined); // an earlier refusal is about that try
    startCancelling(async () => {
      let result: { error: string };
      try {
        result = await cancelRegistrationAction(registrationId, { reason, deleteStudent: deletes, seen });
      } catch (failure) {
        unstable_rethrow(failure); // cancelled: the next page arrives here, as a redirect
        return setError("Nothing was saved. Check your connection and try again.");
      }
      dialog.current?.close();
      show(slot, { error: inList ? `${studentName}: ${result.error}` : result.error });
    });
  }

  const close = (label: string) => (
    <button type="button" onClick={() => dialog.current?.close()} className={buttonClass("secondary")}>
      {label}
    </button>
  );

  return (
    // Own wrapper: parent `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <button
        type="button"
        onClick={open}
        aria-label={`Cancel registration: ${inList ? studentName : courseNameEn}`}
        className={buttonClass("secondary", "max-md:h-8", "sm")}
      >
        Cancel registration
      </button>
      <Dialog dialogRef={dialog} title={refused ? "This registration can't be cancelled" : "Cancel this registration?"}>
        <div>
          <p className="break-words font-medium text-brand">{studentName}</p>
          <p className="break-words text-muted">
            {courseNameEn} · {termLabel}
          </p>
        </div>
        {refused ? (
          <>
            <p>{refused}</p>
            <div className="flex justify-end pt-1">{close("Close")}</div>
          </>
        ) : (
          <>
            {seen.enrolled ? <Message type="warning">{ENROLLED_WARNING}</Message> : null}
            <ul className="space-y-1">
              {[
                ...alsoDeleted({ ...seen, scholarshipEnded }),
                deletes ? "The student is deleted from the directory too." : "The student stays in the directory and can register again.",
                "This can't be undone.",
              ].map((sentence) => (
                <li key={sentence}>{sentence}</li>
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
            {canDeleteStudent ? (
              <label className="flex min-h-8 cursor-pointer items-start gap-2 py-1.5">
                <input
                  type="checkbox"
                  checked={deleteStudent}
                  onChange={(event) => setDeleteStudent(event.target.checked)}
                  className={`${checkboxClass} mt-[3px]`}
                />
                <span className="min-w-0">Also delete this student (fake or test entry)</span>
              </label>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {close("Keep registration")}
              <button type="button" onClick={cancel} disabled={pending} className={buttonClass("danger")}>
                {pending ? "Cancelling…" : deletes ? "Cancel and delete student" : "Cancel registration"}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
