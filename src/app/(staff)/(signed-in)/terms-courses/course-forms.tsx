"use client";

import { Plus } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { Dialog, Field, FormError, SubmitButton, buttonClass, inputClass } from "@/components/form-parts";
import { createCourseAction, updateCourseAction } from "./actions";

export type CourseRow = { id: string; code: string; nameAm: string; nameEn: string; used: boolean };

/** "Add course" (no `course`) or "Edit" button that opens the course form in a dialog. */
export function CourseButton({ course }: { course?: CourseRow }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // A new key after closing gives the next open a fresh form.
  const [round, setRound] = useState(0);
  return (
    <div>
      {course ? (
        <button
          type="button"
          onClick={() => dialog.current?.showModal()}
          aria-label={`Edit ${course.nameEn}`}
          className={buttonClass("secondary", "max-md:h-8 max-md:w-[5.5rem]", "sm")}
        >
          Edit
        </button>
      ) : (
        <button type="button" onClick={() => dialog.current?.showModal()} className={buttonClass("primary")}>
          <Plus aria-hidden className="size-3.5" strokeWidth={2.5} />
          Add course
        </button>
      )}
      <Dialog
        dialogRef={dialog}
        title={course ? `Edit ${course.nameEn}` : "Add course"}
        width="max-w-md"
        onClose={() => setRound((n) => n + 1)}
      >
        <CourseForm key={round} course={course} onDone={() => dialog.current?.close()} />
      </Dialog>
    </div>
  );
}

function CourseForm({ course, onDone }: { course?: CourseRow; onDone: () => void }) {
  const [state, action] = useActionState(course ? updateCourseAction.bind(null, course.id) : createCourseAction, undefined);
  useEffect(() => {
    if (state?.message) onDone();
  }, [state, onDone]);
  const values = state?.values ?? course;
  const codeLocked = !!course?.used;

  return (
    <form action={action} className="space-y-3">
      {!course && <p className="text-muted">New courses go at the end of the order. You can move them afterwards.</p>}
      <FormError message={state?.error} />
      <Field
        label="Code"
        hint={codeLocked ? "Locked: students have registered for this course." : "Capital letters, digits and hyphens, e.g. HMA-ETHM-501."}
      >
        {codeLocked && <input type="hidden" name="code" value={course.code} />}
        <input
          name="code"
          required
          disabled={codeLocked}
          defaultValue={values?.code}
          autoCapitalize="characters"
          spellCheck={false}
          className={`${inputClass} uppercase`}
        />
      </Field>
      <Field label="Amharic name">
        <input name="nameAm" required lang="am" defaultValue={values?.nameAm} className={inputClass} />
      </Field>
      <Field label="English name">
        <input name="nameEn" required defaultValue={values?.nameEn} className={inputClass} />
      </Field>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onDone} className={buttonClass("secondary")}>
          Cancel
        </button>
        <SubmitButton pendingText="Saving…">{course ? "Save changes" : "Add course"}</SubmitButton>
      </div>
    </form>
  );
}
