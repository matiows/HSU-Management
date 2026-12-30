"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { Dialog, Field, Message } from "@/components/form-parts";
import { buttonClass, textareaClass } from "@/components/styles";
import { CANCEL_REASON_MAX, parseCancelReason } from "@/lib/cancel-rules";
import type { ScholarshipUndoOffer } from "@/lib/scholarship-undo";
import { undoScholarshipAction } from "./undo-scholarship-action";

/**
 * "Undo" with its popup, for a course that a scholarship covers: in the section "Scholarship" of the student
 * page, and on the page of the application it was approved with. The button goes with it, so the result shows
 * in the page's `slot`. So does a refusal: things aren't as the popup said any more, so it closes, keeps what
 * was typed, and the page shows how it is now.
 */
export function UndoScholarship({
  offer,
  studentName,
  slot,
}: {
  offer: ScholarshipUndoOffer;
  studentName: string;
  slot: "scholarship" | "application";
}) {
  const show = useShowMessage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startUndoing] = useTransition();
  const { registrationId, courseNameEn, termLabel } = offer;

  function open() {
    setError(null);
    dialog.current?.showModal();
  }

  function undo() {
    if (offer.refused !== null) return;
    const { seen } = offer;
    const parsed = parseCancelReason(reason);
    if (!parsed.ok) return setError(parsed.error);
    show(slot, undefined); // an earlier message is about that try
    startUndoing(async () => {
      let result: Awaited<ReturnType<typeof undoScholarshipAction>>;
      try {
        result = await undoScholarshipAction(registrationId, { reason, seen }, slot === "application");
      } catch (failure) {
        unstable_rethrow(failure); // signed out meanwhile: a redirect
        return setError("Nothing was saved. Check your connection and try again.");
      }
      dialog.current?.close();
      show(slot, result);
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
        aria-label={`Undo the scholarship for ${courseNameEn}`}
        className={buttonClass("secondary", "max-md:h-8", "sm")}
      >
        Undo
      </button>
      <Dialog dialogRef={dialog} title={offer.refused === null ? "Undo this scholarship?" : "This scholarship can't be undone yet"}>
        <div>
          <p className="break-words font-medium text-brand">{studentName}</p>
          <p className="break-words text-muted">
            {courseNameEn} · {termLabel}
          </p>
        </div>
        {offer.refused !== null ? (
          <>
            <p className="break-words">{offer.refused}</p>
            <div className="flex justify-end pt-1">{close("Close")}</div>
          </>
        ) : (
          <>
            {offer.told ? (
              <Message type="warning" testId="already-told">
                {offer.told}
              </Message>
            ) : null}
            <ul className="space-y-1" data-testid="undo-consequences">
              {offer.does.map((sentence) => (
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
              {close("Keep scholarship")}
              <button type="button" onClick={undo} disabled={pending} className={buttonClass("danger")}>
                {pending ? "Undoing…" : "Undo"}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
