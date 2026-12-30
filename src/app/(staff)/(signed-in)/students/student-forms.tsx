"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  buttonClass,
  ConfirmSubmit,
  Field,
  FormActions,
  FormWarning,
  inputClass,
  SubmitButton,
  textareaClass,
  useSuccessUntilChange,
} from "@/components/form-parts";
import { useShowMessage } from "@/components/action-messages";
import {
  COURSE_RESULT_OPTIONS,
  STUDENT_STATUS_OPTIONS,
} from "@/lib/student-directory-rules";
import { DateSelect } from "@/components/date-select";
import { Dropdown } from "@/components/dropdown";
import { PROFILE_FIELD_LABELS, PROFILE_FIELDS, type ProfileField } from "@/lib/student-profile-rules";
import { MARK_CHECKED_HINT, SEND_LINK_HINT } from "@/lib/student-page-rules";
import {
  addHistoryAction,
  deleteHistoryAction,
  resolveConflictAction,
  resolveScholarshipClaimAction,
  sendPaymentLinkAction,
  setStatusAction,
  updateProfileAction,
  type FormState,
} from "./actions";

export function StatusForm({
  studentId,
  currentStatus,
}: {
  studentId: string;
  currentStatus: string;
}) {
  const [state, action] = useActionState(setStatusAction.bind(null, studentId), undefined as FormState);
  const [status, setStatus] = useState(state?.values?.status ?? currentStatus);
  // Something else on the page can change it (a scholarship that is given): the box follows, or "Save status" would undo that.
  const [known, setKnown] = useState(currentStatus);
  if (known !== currentStatus) {
    setKnown(currentStatus);
    setStatus(currentStatus);
  }
  const statusOption = STUDENT_STATUS_OPTIONS.find((option) => option.value === status);
  const label = statusOption?.label ?? status;
  const { success, onChange } = useSuccessUntilChange(state);

  return (
    <form action={action} onChange={onChange} className="space-y-3" data-testid="status-form">
      <Dropdown name="status" label="Status" options={STUDENT_STATUS_OPTIONS} value={status} onChange={setStatus} />
      <FormActions error={state?.error} success={success}>
        <ConfirmSubmit
          title="Change status?"
          body={`Set this student's status to ${label}?`}
          confirmText="Save status"
          disabled={status === currentStatus}
        >
          Save status
        </ConfirmSubmit>
      </FormActions>
    </form>
  );
}

/** Which of two buttons the hint under them is about. */
function HintFor({ button }: { button: string }) {
  return <span className="font-medium">{button}: </span>;
}

/**
 * "Mark as checked" on a flag box (UI fixes 09): it only hides the flag. The optional note opens
 * from "Add a note". Once checked, the box (and this form) is gone, so the success shows in the
 * page's "flags" slot.
 */
function MarkCheckedForm({
  flagId,
  submit,
  confirmTitle,
  confirmBody,
  beside,
}: {
  flagId: string;
  submit: (previous: FormState, formData: FormData) => Promise<FormState>;
  confirmTitle: string;
  confirmBody: string;
  /** Another way to answer it, next to the button. */
  beside?: React.ReactNode;
}) {
  const show = useShowMessage();
  const [state, action] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await submit(previous, formData);
    if (result?.message) show("flags", result);
    return result;
  }, undefined as FormState);
  const keptNote = state?.values?.resolveNote ?? "";
  const [noteOpen, setNoteOpen] = useState(false);
  const showNote = noteOpen || keptNote !== "";
  const note = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (noteOpen) note.current?.focus();
  }, [noteOpen]);

  return (
    <form action={action} className="space-y-2 pt-1" data-testid="mark-checked-form">
      <input type="hidden" name="flagId" value={flagId} />
      {showNote ? (
        <Field label="Note (optional)" hint="Saved with the change history.">
          <textarea
            name="resolveNote"
            rows={2}
            ref={note}
            className={`${textareaClass} bg-white`}
            defaultValue={keptNote}
          />
        </Field>
      ) : null}
      <FormActions error={state?.error}>
        <ConfirmSubmit
          title={confirmTitle}
          body={
            <>
              <p>{confirmBody}</p>
              <p className="pt-2">{MARK_CHECKED_HINT}</p>
            </>
          }
          confirmText="Mark as checked"
        >
          Mark as checked
        </ConfirmSubmit>
        {showNote ? null : (
          <button
            type="button"
            onClick={() => setNoteOpen(true)}
            className="px-1 py-1.5 text-13 font-medium text-brand underline underline-offset-2 hover:decoration-2"
          >
            Add a note
          </button>
        )}
        {beside}
      </FormActions>
      <p className="text-12 text-muted" data-testid="mark-checked-hint">
        {beside ? <HintFor button="Mark as checked" /> : null}
        {MARK_CHECKED_HINT}
      </p>
    </form>
  );
}

/** Teacher+ mark a result conflict as checked (optional note, audited). */
export function ResolveConflictForm({
  studentId,
  flagId,
  displayNote,
}: {
  studentId: string;
  flagId: string;
  displayNote: string;
}) {
  return (
    <MarkCheckedForm
      flagId={flagId}
      submit={resolveConflictAction.bind(null, studentId)}
      confirmTitle="Mark this result conflict as checked?"
      confirmBody={displayNote}
    />
  );
}

/** Admin+ mark an "I already have a scholarship" flag as checked (optional note, audited). */
export function ResolveScholarshipClaimForm({
  studentId,
  flagId,
  label,
  detail,
  beside,
}: {
  studentId: string;
  flagId: string;
  label: string;
  detail: string;
  beside?: React.ReactNode;
}) {
  return (
    <MarkCheckedForm
      flagId={flagId}
      submit={resolveScholarshipClaimAction.bind(null, studentId)}
      confirmTitle="Mark this scholarship claim as checked?"
      confirmBody={`${label} (${detail}).`}
      beside={beside}
    />
  );
}

/**
 * Admin+ answer a claim without a receipt with a payment link. The page then opens with the message
 * to send. A refusal means the claim changed meanwhile, so its reason shows in the page's "flags" slot.
 */
export function SendPaymentLinkForm({
  studentId,
  flagId,
  about,
  beside,
}: {
  studentId: string;
  flagId: string;
  /** What the popup says about their scholarship (`linkPopupText`). */
  about: string[];
  beside?: React.ReactNode;
}) {
  const show = useShowMessage();
  const [, action] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await sendPaymentLinkAction(studentId, previous, formData);
    show("flags", result);
    return result;
  }, undefined as FormState);

  return (
    <form action={action} className="space-y-2 pt-1" data-testid="send-payment-link-form">
      <input type="hidden" name="flagId" value={flagId} />
      <FormActions>
        <ConfirmSubmit
          title="Send the payment link?"
          body={
            <div className="space-y-2">
              {[...about, SEND_LINK_HINT].map((sentence) => (
                <p key={sentence}>{sentence}</p>
              ))}
            </div>
          }
          confirmText="Send payment link"
        >
          Send payment link
        </ConfirmSubmit>
        {beside}
      </FormActions>
      <p className="text-12 text-muted" data-testid="send-link-hint">
        {beside ? <HintFor button="Send payment link" /> : null}
        {SEND_LINK_HINT}
      </p>
    </form>
  );
}

const LONG_PROFILE_FIELDS: readonly ProfileField[] = ["address", "education"];

const DUPLICATE_FIELD_LABELS = {
  phone: "Phone",
  secondaryPhone: "Secondary phone",
  email: "Email",
  secondaryEmail: "Secondary email",
} as const;

/** Super Admin only: edit the profile fields (source and application id stay read-only). */
export function ProfileEditForm({
  studentId,
  initial,
}: {
  studentId: string;
  initial: Record<ProfileField, string>;
}) {
  const [state, action] = useActionState(updateProfileAction.bind(null, studentId), undefined as FormState);
  const value = (field: ProfileField) => state?.values?.[field] ?? initial[field];
  const { success, onChange } = useSuccessUntilChange(state);

  return (
    <form action={action} onChange={onChange} className="space-y-4" data-testid="profile-form">
      <div className="grid gap-3 sm:grid-cols-2">
        {PROFILE_FIELDS.map((field) => (
          <div key={field} className={LONG_PROFILE_FIELDS.includes(field) ? "sm:col-span-2" : undefined}>
            {field === "dateOfBirth" ? (
              <DateSelect name={field} label={PROFILE_FIELD_LABELS[field]} years="birth" defaultValue={value(field)} />
            ) : (
              <Field label={PROFILE_FIELD_LABELS[field]}>
                <input
                  name={field}
                  type="text"
                  className={inputClass}
                  defaultValue={value(field)}
                  required={field === "firstName" || field === "lastName"}
                />
              </Field>
            )}
          </div>
        ))}
      </div>
      {state?.duplicates && state.duplicates.length > 0 && (
        <FormWarning title="Another student already has this contact detail:">
          <ul className="list-disc space-y-1 pl-4" data-testid="duplicate-list">
            {state.duplicates.map((hit) => (
              <li key={`${hit.field}-${hit.studentId}`}>
                {DUPLICATE_FIELD_LABELS[hit.field]} {hit.value}:{" "}
                <Link href={`/students/${hit.studentId}`} className="font-medium underline">
                  {hit.studentName}
                </Link>
              </li>
            ))}
          </ul>
          <button type="submit" name="confirmDuplicate" value="1" className={buttonClass("secondary", "", "sm")}>
            Save anyway
          </button>
        </FormWarning>
      )}
      <FormActions error={state?.error} success={success}>
        <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
      </FormActions>
    </form>
  );
}

/** Teacher+: add a past course row (a term that has started, catalog course, result). */
export function AddHistoryForm({
  studentId,
  terms,
  courses,
}: {
  studentId: string;
  terms: { id: string; label: string }[];
  courses: { id: string; nameEn: string; code: string }[];
}) {
  const [state, action] = useActionState(addHistoryAction.bind(null, studentId), undefined as FormState);
  const [termId, setTermId] = useState(state?.values?.termId ?? terms[0]?.id ?? "");
  const [courseId, setCourseId] = useState(state?.values?.courseId ?? courses[0]?.id ?? "");
  const [result, setResult] = useState(state?.values?.result ?? "UNSET");
  const termLabel = terms.find((term) => term.id === termId)?.label ?? "";
  const course = courses.find((item) => item.id === courseId);
  const resultLabel = COURSE_RESULT_OPTIONS.find((option) => option.value === result)?.label ?? result;
  const { success, onChange } = useSuccessUntilChange(state);

  if (terms.length === 0 || courses.length === 0) {
    return <p className="text-muted">This needs a term that has started and a course. Add them under Terms and courses first.</p>;
  }

  return (
    <form action={action} onChange={onChange} className="space-y-3" data-testid="add-history-form">
      <div className="grid gap-3">
        <Dropdown
          name="termId"
          label="Term"
          options={terms.map((term) => ({ value: term.id, label: term.label }))}
          value={termId}
          onChange={setTermId}
        />
        <Dropdown
          name="courseId"
          label="Course"
          options={courses.map((item) => ({ value: item.id, label: `${item.nameEn} (${item.code})` }))}
          value={courseId}
          onChange={setCourseId}
        />
        <Dropdown name="result" label="Result" options={COURSE_RESULT_OPTIONS} value={result} onChange={setResult} />
      </div>
      <FormActions error={state?.error} success={success}>
        <ConfirmSubmit
          title="Add course history?"
          body={`Add ${course?.nameEn ?? "this course"} in ${termLabel} as ${resultLabel}?`}
          confirmText="Add history"
        >
          Add history
        </ConfirmSubmit>
      </FormActions>
    </form>
  );
}

/** Teacher+: delete a staff-added history row after a confirm. */
export function DeleteHistoryForm({
  studentId,
  registrationId,
  courseName,
  termLabel,
}: {
  studentId: string;
  registrationId: string;
  courseName: string;
  termLabel: string;
}) {
  // Once deleted, the row (and this form) is gone, so the success shows in the page's "history" slot.
  const show = useShowMessage();
  const [state, action] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await deleteHistoryAction(studentId, previous, formData);
    if (result?.message) show("history", result);
    return result;
  }, undefined as FormState);
  return (
    <form action={action} data-testid="delete-history-form">
      <input type="hidden" name="registrationId" value={registrationId} />
      <FormActions error={state?.error}>
        <ConfirmSubmit
          variant="danger"
          title="Delete this history row?"
          body={`Delete ${courseName} (${termLabel}) from this student's history? This can't be undone.`}
          confirmText="Delete row"
        >
          Delete row
        </ConfirmSubmit>
      </FormActions>
    </form>
  );
}
