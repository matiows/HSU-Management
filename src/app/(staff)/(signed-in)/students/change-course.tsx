"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { Dropdown } from "@/components/dropdown";
import { Dialog, FormError, Message } from "@/components/form-parts";
import { buttonClass } from "@/components/styles";
import type { ChangeOffer } from "@/lib/course-change";
import { amountAfterChange, amountText, enrolledWarning } from "@/lib/course-change-rules";
import { changeCourseAction, type FormState } from "./actions";

/**
 * "Change course or term" with its popup, on a Course history row. It offers what the server accepts
 * (`courseChangeOffers`), and the server does only what the popup said (`seen`, `amountDue`). A refusal
 * means the registration isn't like that any more: the popup closes, the page shows the new state, and
 * the reason is in the "history" slot.
 */
export function ChangeCourse({ offer, studentName }: { offer: ChangeOffer; studentName: string }) {
  const { registrationId, courseId, courseNameEn, termId, termLabel, refused, seen, hasReceipt, terms } = offer;
  const show = useShowMessage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState({ termId: "", courseId: "" });
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startSaving] = useTransition();
  const term = terms.find(({ id }) => id === picked.termId);
  const course = term?.courses.find((option) => option.courseId === picked.courseId);
  const amountDue = term && amountAfterChange(offer, term);
  const canChange = !refused && terms.length > 0;

  function open() {
    // Their own term and course to begin with, as far as they are offered: usually only one of the two changes.
    setPicked({ termId: terms.some(({ id }) => id === termId) ? termId : "", courseId });
    setTried(false);
    setError(null);
    dialog.current?.showModal();
  }

  function pick(change: Partial<typeof picked>) {
    setPicked({ ...picked, ...change });
    setError(null);
  }

  function save() {
    if (!course || amountDue === undefined) return setTried(true);
    setError(null);
    show("history", undefined); // an earlier message is about that try
    startSaving(async () => {
      let result: FormState;
      try {
        result = await changeCourseAction(registrationId, { termCourseId: course.termCourseId, amountDue, seen });
      } catch (failure) {
        unstable_rethrow(failure);
        return setError("Nothing was saved. Check your connection and try again.");
      }
      dialog.current?.close();
      show("history", result);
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
        aria-label={`Change course or term: ${courseNameEn}`}
        className={buttonClass("secondary", "max-md:h-8", "sm")}
      >
        Change course or term
      </button>
      <Dialog dialogRef={dialog} title={refused ? "This registration can't be changed" : "Change course or term"}>
        <div>
          <p className="break-words font-medium text-brand">{studentName}</p>
          <p className="break-words text-muted">
            Now: {courseNameEn} · {termLabel}
          </p>
        </div>
        {refused ? <p>{refused}</p> : null}
        {canChange ? (
          <>
            {seen.enrolled ? <Message type="warning">{enrolledWarning(courseNameEn, termLabel)}</Message> : null}
            <Dropdown
              name="termId"
              label="Term"
              wrap
              options={terms.map(({ id, label, note }) => ({ value: id, label, note }))}
              value={picked.termId}
              onChange={(id) => pick({ termId: id })}
              error={tried && !term ? "Pick a term." : null}
            />
            <Dropdown
              name="termCourseId"
              label="Course"
              wrap
              hint="Only courses that the term has. An Admin adds one under Terms and courses. Courses the student passed, and terms they have another course in, aren't listed."
              options={(term?.courses ?? []).map((option) => ({ value: option.termCourseId, label: option.nameEn }))}
              value={course?.termCourseId ?? ""}
              onChange={(id) => pick({ courseId: term?.courses.find((option) => option.termCourseId === id)?.courseId })}
              disabled={!term}
              error={tried && term && !course ? "Pick a course." : null}
            />
            <ul className="space-y-1">
              {[
                ...(course && amountDue !== undefined ? [amountText(seen, amountDue)] : []),
                ...(hasReceipt ? [seen.covered ? "The receipt stays with it." : "The receipt and the payment stay with it."] : []),
                "The site doesn't tell the student.",
              ].map((sentence) => (
                <li key={sentence}>{sentence}</li>
              ))}
            </ul>
            {error ? <FormError message={error} /> : null}
          </>
        ) : null}
        {!refused && !canChange ? (
          <p>
            There is nothing to change to: no term that is running or coming up has another course for this student. An Admin adds courses to
            a term under Terms and courses.
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {canChange ? (
            <>
              {close("Keep as it is")}
              <button type="button" onClick={save} disabled={pending} className={buttonClass("primary")}>
                {pending ? "Saving…" : "Save change"}
              </button>
            </>
          ) : (
            close("Close")
          )}
        </div>
      </Dialog>
    </div>
  );
}
