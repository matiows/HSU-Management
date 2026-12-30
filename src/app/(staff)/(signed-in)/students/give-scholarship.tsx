"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { Dropdown } from "@/components/dropdown";
import { Dialog, Field, FormError, Message } from "@/components/form-parts";
import { StaffLink } from "@/components/staff-link";
import { buttonClass, textareaClass } from "@/components/styles";
import { APPLICATION_WAITS_NOTE, GIVE_NOTE_HINT, GIVE_NOTE_MAX, giveWords, parseGiveNote, whatGivingDoes } from "@/lib/scholarship-give-rules";
import type { GiveOption } from "@/lib/scholarship-giving";
import { giveScholarshipAction } from "./actions";

/** `openHref`: the student's page with the message about this course open, once it is covered. */
export type GiveChoice = GiveOption & { openHref: string };

/**
 * "Give scholarship" with its popup, in the section "Scholarship" and in the claims box (`claimId`, with
 * the claimed course as the only choice). For somebody who has a scholarship the same one covers the
 * course. The result shows in the section, which stays; a refusal in `refusalSlot`: the popup closes, the
 * page shows how things stand by now, and what was typed is kept for another try.
 */
export function GiveScholarship({
  studentId,
  studentName,
  choices,
  hasScholarship,
  claimId = null,
  refusalSlot,
}: {
  studentId: string;
  studentName: string;
  choices: GiveChoice[];
  hasScholarship: boolean;
  claimId?: string | null;
  refusalSlot: string;
}) {
  const router = useRouter();
  const show = useShowMessage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pickedId, setPickedId] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ course?: string; note?: string; sending?: string }>({});
  const [pending, startGiving] = useTransition();
  const picked = choices.length === 1 ? choices[0] : choices.find(({ id }) => id === pickedId);
  const words = giveWords(hasScholarship);

  function open() {
    setErrors({});
    dialog.current?.showModal();
  }

  function give() {
    const written = parseGiveNote(note);
    if (!picked || !written.ok) {
      return setErrors({ course: picked ? undefined : "Pick a course.", note: written.ok ? undefined : written.error });
    }
    setErrors({});
    show(refusalSlot, undefined); // an earlier message is about that try
    startGiving(async () => {
      let result: Awaited<ReturnType<typeof giveScholarshipAction>>;
      try {
        const { registered } = picked;
        const course = registered ? { registrationId: picked.id, seen: registered.seen, claimId } : { courseId: picked.id };
        result = await giveScholarshipAction({ studentId, note, course });
      } catch (failure) {
        unstable_rethrow(failure); // signed out meanwhile: a redirect
        return setErrors({ sending: "Nothing was saved. Check your connection and try again." });
      }
      dialog.current?.close();
      if (result.error) return show(refusalSlot, result);
      setNote("");
      setPickedId("");
      show("scholarship", result);
      if (picked.registered) router.replace(picked.openHref, { scroll: false });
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
      <button type="button" disabled={pending} onClick={open} className={buttonClass("secondary")}>
        {words.button}
      </button>
      <Dialog dialogRef={dialog} title={words.title}>
        {picked?.receiptNote && !picked.applicationId ? (
          <Message type="warning" testId="give-receipt">
            {picked.receiptNote}
          </Message>
        ) : null}
        <div className="min-w-0">
          <p className="break-words font-medium text-brand">{studentName}</p>
          {choices.length === 1 ? (
            <p className="break-words text-muted">
              {choices[0].courseNameEn} · {choices[0].registered?.termLabel ?? "not registered yet"}
            </p>
          ) : null}
        </div>
        {choices.length > 1 ? (
          <Dropdown
            name="course"
            label="Course"
            wrap
            options={choices.map(({ id, courseNameEn, registered }) => ({
              value: id,
              label: courseNameEn,
              note: registered ? `Registered · ${registered.termLabel}` : "Not registered yet",
            }))}
            value={picked?.id ?? ""}
            onChange={(id) => {
              setPickedId(id);
              setErrors({});
            }}
            error={errors.course}
          />
        ) : null}
        {picked?.applicationId ? (
          <>
            <p>{APPLICATION_WAITS_NOTE}</p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {close("Close")}
              <StaffLink href={`/scholarships/applications/${picked.applicationId}`} className={buttonClass("primary")}>
                Open application
              </StaffLink>
            </div>
          </>
        ) : (
          <>
            {picked ? (
              <ul className="space-y-1" data-testid="give-consequences">
                {whatGivingDoes({ courseNameEn: picked.courseNameEn, amountDue: picked.registered?.amountDue ?? null }, hasScholarship).map(
                  (sentence) => (
                    <li key={sentence}>{sentence}</li>
                  ),
                )}
              </ul>
            ) : null}
            <Field label="Note" hint={GIVE_NOTE_HINT} error={errors.note}>
              {(field) => (
                <textarea
                  {...field}
                  rows={3}
                  maxLength={GIVE_NOTE_MAX}
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value);
                    setErrors({});
                  }}
                  className={textareaClass}
                />
              )}
            </Field>
            <FormError message={errors.sending} />
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {close("Cancel")}
              <button type="button" onClick={give} disabled={pending} className={buttonClass("primary")}>
                {pending ? "Saving…" : words.confirm}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
