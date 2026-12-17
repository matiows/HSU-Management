"use client";

import { useActionState, useState } from "react";
import { ConfirmSubmit, Field, FormError, FormSuccess, inputClass } from "@/components/form-parts";
import {
  COURSE_RESULT_OPTIONS,
  STUDENT_STATUS_OPTIONS,
} from "@/lib/student-directory-rules";
import { setResultAction, setStatusAction, type FormState } from "./actions";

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

  return (
    <form action={action} className="space-y-3" data-testid="status-form">
      <FormError message={state?.error} />
      <FormSuccess message={state?.message} />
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
      <ConfirmSubmit
        title="Change status?"
        body={`Set this student's status to ${label}?`}
        confirmText="Save status"
      >
        Save status
      </ConfirmSubmit>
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

  return (
    <form action={action} className="space-y-2" data-testid="result-form">
      <input type="hidden" name="registrationId" value={registrationId} />
      <FormError message={state?.error} />
      <FormSuccess message={state?.message} />
      <label className="block space-y-1">
        <span className="text-12 text-muted">Result</span>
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
      <ConfirmSubmit
        title="Change result?"
        body={`Set ${courseName} (${termLabel}) to ${label}?`}
        confirmText="Save result"
      >
        Save result
      </ConfirmSubmit>
    </form>
  );
}
