"use client";

import { useActionState, useState } from "react";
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
import { PROFILE_FIELD_LABELS, PROFILE_FIELDS, type ProfileField } from "@/lib/student-profile-rules";
import {
  addHistoryAction,
  deleteHistoryAction,
  resolveConflictAction,
  resolveScholarshipClaimAction,
  setResultAction,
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
  const statusOption = STUDENT_STATUS_OPTIONS.find((option) => option.value === status);
  const label = statusOption?.label ?? status;
  const { success, onChange } = useSuccessUntilChange(state);

  return (
    <form action={action} onChange={onChange} className="space-y-3" data-testid="status-form">
      <Field label="Status">
        <select
          id="status"
          name="status"
          className={inputClass}
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          {STUDENT_STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </Field>
      <FormActions error={state?.error} success={success}>
        <ConfirmSubmit
          title="Change status?"
          body={`Set this student's status to ${label}?`}
          confirmText="Save status"
        >
          Save status
        </ConfirmSubmit>
      </FormActions>
    </form>
  );
}

export function ResultForm({
  studentId,
  registrationId,
  currentResult,
  courseName,
  termLabel,
}: {
  studentId: string;
  registrationId: string;
  currentResult: string;
  courseName: string;
  termLabel: string;
}) {
  const [state, action] = useActionState(setResultAction.bind(null, studentId), undefined as FormState);
  const [result, setResult] = useState(state?.values?.result ?? currentResult);
  const resultOption = COURSE_RESULT_OPTIONS.find((option) => option.value === result);
  const label = resultOption?.label ?? result;
  const { success, onChange } = useSuccessUntilChange(state);

  return (
    <form action={action} onChange={onChange} className="space-y-2" data-testid="result-form">
      <input type="hidden" name="registrationId" value={registrationId} />
      <label className="block space-y-1">
        <span className="text-12 text-muted lg:hidden">Result</span>
        <select
          name="result"
          aria-label={`Result for ${courseName}`}
          className={inputClass}
          value={result}
          onChange={(event) => setResult(event.target.value)}
        >
          {COURSE_RESULT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <FormActions error={state?.error} success={success}>
        <ConfirmSubmit
          title="Change result?"
          body={`Set ${courseName} (${termLabel}) to ${label}?`}
          confirmText="Save result"
        >
          Save result
        </ConfirmSubmit>
      </FormActions>
    </form>
  );
}

export function ResolveConflictForm({
  studentId,
  flagId,
  displayNote,
}: {
  studentId: string;
  flagId: string;
  displayNote: string;
}) {
  // Once resolved, the flag (and this form) is gone, so the success shows in the page's "flags" slot.
  const show = useShowMessage();
  const [state, action] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await resolveConflictAction(studentId, previous, formData);
    if (result?.message) show("flags", result);
    return result;
  }, undefined as FormState);

  return (
    <form action={action} className="space-y-2" data-testid="resolve-conflict-form">
      <input type="hidden" name="flagId" value={flagId} />
      <p className="text-brand">{displayNote}</p>
      <Field label="Resolve note (optional)" hint="Short note for the audit trail.">
        <textarea
          name="resolveNote"
          rows={2}
          className={textareaClass}
          defaultValue={state?.values?.resolveNote ?? ""}
        />
      </Field>
      <FormActions error={state?.error}>
        <ConfirmSubmit title="Resolve this conflict?" body={displayNote} confirmText="Resolve">
          Resolve
        </ConfirmSubmit>
      </FormActions>
    </form>
  );
}

/** Admin+ resolve an "I already have a scholarship" flag (optional note, audited). */
export function ResolveScholarshipClaimForm({
  studentId,
  flagId,
  label,
  detail,
}: {
  studentId: string;
  flagId: string;
  label: string;
  detail: string;
}) {
  // Once resolved, the flag (and this form) is gone, so the success shows in the page's "flags" slot.
  const show = useShowMessage();
  const [state, action] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await resolveScholarshipClaimAction(studentId, previous, formData);
    if (result?.message) show("flags", result);
    return result;
  }, undefined as FormState);

  return (
    <form action={action} className="space-y-2" data-testid="resolve-scholarship-claim-form">
      <input type="hidden" name="flagId" value={flagId} />
      <Field label="Resolve note (optional)" hint="Short note for the audit trail.">
        <textarea
          name="resolveNote"
          rows={2}
          className={textareaClass}
          defaultValue={state?.values?.resolveNote ?? ""}
        />
      </Field>
      <FormActions error={state?.error}>
        <ConfirmSubmit title="Resolve this scholarship claim?" body={`${label} (${detail}).`} confirmText="Resolve">
          Resolve
        </ConfirmSubmit>
      </FormActions>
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

/** Teacher+: add a past course row (existing term, catalog course, result). */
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
    return <p className="text-muted">Add a term and a course under Terms and courses first.</p>;
  }

  return (
    <form action={action} onChange={onChange} className="space-y-3" data-testid="add-history-form">
      <div className="grid gap-3">
        <Field label="Term">
          <select name="termId" className={inputClass} value={termId} onChange={(event) => setTermId(event.target.value)}>
            {terms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Course">
          <select
            name="courseId"
            className={inputClass}
            value={courseId}
            onChange={(event) => setCourseId(event.target.value)}
          >
            {courses.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nameEn} ({item.code})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Result">
          <select name="result" className={inputClass} value={result} onChange={(event) => setResult(event.target.value)}>
            {COURSE_RESULT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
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
