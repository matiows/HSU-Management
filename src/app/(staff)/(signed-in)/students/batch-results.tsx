"use client";

import { ChevronRight } from "lucide-react";
import { useActionState, useId, useRef } from "react";
import { ConfirmSubmit, FormError, FormSuccess, inputClass } from "@/components/form-parts";
import { StatusBadge } from "@/components/page-header";
import { StaffLink } from "@/components/staff-link";
import { checkboxClass } from "@/components/styles";
import { COURSE_RESULT_OPTIONS } from "@/lib/student-directory-rules";
import { batchSetResultsAction, type FormState } from "./actions";

export type BatchRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  statusLabel: string;
  latestCourseLabel: string;
};

const rowGrid =
  "md:grid-cols-[2rem_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_7rem_minmax(0,1.6fr)_1rem]";

export function BatchStudentList({
  courseId,
  termId,
  courseLabel,
  termLabel,
  rows,
}: {
  courseId: string;
  termId: string;
  courseLabel: string;
  termLabel: string;
  rows: BatchRow[];
}) {
  const [state, action] = useActionState(batchSetResultsAction, undefined as FormState);
  const formRef = useRef<HTMLFormElement>(null);
  const selectAllId = useId();

  function setAll(checked: boolean) {
    const form = formRef.current;
    if (!form) return;
    for (const input of form.querySelectorAll<HTMLInputElement>('input[name="studentIds"]')) {
      input.checked = checked;
    }
  }

  return (
    <div className="space-y-3" data-testid="batch-directory">
      <form
        ref={formRef}
        action={action}
        className="space-y-3"
        data-testid="batch-results"
      >
        <input type="hidden" name="courseId" value={courseId} />
        <input type="hidden" name="termId" value={termId} />

        <div className="space-y-3 rounded-lg border border-line bg-canvas p-3 md:p-4">
          <div className="flex flex-wrap items-end gap-3">
            <button
              type="button"
              id={selectAllId}
              className="text-13 text-brand underline-offset-2 hover:underline"
              data-testid="batch-select-all"
              onClick={() => {
                const form = formRef.current;
                if (!form) return;
                const boxes = [...form.querySelectorAll<HTMLInputElement>('input[name="studentIds"]')];
                const next = !boxes.every((box) => box.checked);
                setAll(next);
              }}
            >
              Select all on this page ({rows.length})
            </button>
            <label className="block space-y-1">
              <span className="block text-12 font-medium text-brand">Batch result</span>
              <select name="result" className={inputClass} defaultValue="PASSED" data-testid="batch-result">
                {COURSE_RESULT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <ConfirmSubmit
              title="Batch set results?"
              body={`Set the selected students on this page to the chosen result for ${courseLabel} · ${termLabel}?`}
              confirmText="Save results"
            >
              Set result for selected
            </ConfirmSubmit>
          </div>
          <p className="text-12 text-muted">
            Only this page · {courseLabel} · {termLabel}
          </p>
          <FormError message={state?.error} />
          <FormSuccess message={state?.message} />
        </div>

        <div className="overflow-hidden rounded-lg border border-line">
          <div
            aria-hidden
            className={`hidden gap-4 border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted md:grid ${rowGrid}`}
          >
            <span />
            <span>Name</span>
            <span>Phone</span>
            <span>Email</span>
            <span>Status</span>
            <span>Latest course</span>
            <span />
          </div>
          <ul className="divide-y divide-line" aria-label="Students">
            {rows.map((row) => (
              <li
                key={row.id}
                data-testid="student-row"
                className={`grid grid-cols-[2rem_minmax(0,1fr)] items-center md:gap-4 md:px-4 ${rowGrid}`}
              >
                <div className="flex items-center justify-center py-2.5 pl-2 md:pl-0">
                  <input
                    type="checkbox"
                    name="studentIds"
                    value={row.id}
                    className={checkboxClass}
                    aria-label={`Select ${row.name}`}
                    data-testid="batch-student-checkbox"
                  />
                </div>
                <StaffLink
                  href={`/students/${row.id}`}
                  className="group col-span-1 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 py-2.5 pr-4 transition-colors hover:bg-canvas md:col-span-6 md:grid-cols-[minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_7rem_minmax(0,1.6fr)_1rem] md:gap-4 md:pr-0"
                >
                  <span className="truncate font-medium">{row.name}</span>
                  <span className="col-start-1 truncate text-12 text-muted md:col-start-auto md:text-13">
                    {row.phone ?? "—"}
                  </span>
                  <span className="col-start-1 truncate text-12 text-muted md:col-start-auto md:text-13">
                    {row.email ?? "—"}
                  </span>
                  <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-start">
                    <StatusBadge tone="neutral">{row.statusLabel}</StatusBadge>
                  </span>
                  <span className="col-span-2 truncate text-12 text-muted md:col-span-1 md:text-13 md:text-brand">
                    {row.latestCourseLabel}
                  </span>
                  <ChevronRight aria-hidden className="hidden size-3.5 text-faint group-hover:text-brand md:block" />
                </StaffLink>
              </li>
            ))}
          </ul>
          {rows.length === 0 && (
            <p className="px-4 py-6 text-center text-muted">No students match these filters.</p>
          )}
        </div>
      </form>
    </div>
  );
}
