"use client";

import { useActionState, useState } from "react";
import { ConfirmSubmit, FormError, FormSuccess, inputClass, useSuccessUntilChange } from "@/components/form-parts";
import { StaffLink } from "@/components/staff-link";
import { checkboxClass } from "@/components/styles";
import { COURSE_RESULT_OPTIONS } from "@/lib/student-directory-rules";
import type { StudentDirectoryRow } from "@/lib/students";
import { batchSetResultsAction, type FormState } from "./actions";
import { DirectoryColumns, StudentRowCells, studentRowClass } from "./student-row";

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
  rows: StudentDirectoryRow[];
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [state, action] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await batchSetResultsAction(previous, formData);
    // React resets the form after each save, which empties the tick boxes.
    setSelected(new Set());
    return result;
  }, undefined as FormState);
  // Only students still on the page count: the filters can change under the selection.
  const count = rows.filter((row) => selected.has(row.id)).length;
  const allSelected = rows.length > 0 && count === rows.length;
  const { success, onChange } = useSuccessUntilChange(state);

  function toggle(id: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    setSelected(next);
  }

  return (
    <div className="space-y-3" data-testid="batch-directory">
      <form
        action={action}
        onChange={onChange}
        className="space-y-3"
        data-testid="batch-results"
      >
        <input type="hidden" name="courseId" value={courseId} />
        <input type="hidden" name="termId" value={termId} />

        <div className="space-y-3 rounded-lg border border-line bg-canvas p-3 md:p-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label
              className="flex h-8 items-center gap-2 text-13 text-brand"
              data-testid="batch-select-all-control"
            >
              <input
                type="checkbox"
                checked={allSelected}
                disabled={rows.length === 0}
                onChange={(event) => setSelected(new Set(event.target.checked ? rows.map((row) => row.id) : []))}
                className={checkboxClass}
                data-testid="batch-select-all"
              />
              Select all on this page ({rows.length})
            </label>
            <label className="flex h-8 items-center gap-2">
              <span className="whitespace-nowrap text-12 font-medium text-brand">Batch result</span>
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
              body={`Set ${count} selected ${count === 1 ? "student" : "students"} on this page to the chosen result for ${courseLabel} · ${termLabel}?`}
              confirmText="Save results"
              disabled={count === 0}
            >
              {count === 0 ? "Select students first" : `Set result for ${count} selected`}
            </ConfirmSubmit>
          </div>
          <p className="text-12 text-muted">
            Only this page · {courseLabel} · {termLabel}
          </p>
          {/* Right under the bar with the button; the list below can be long. */}
          <FormError message={state?.error} />
          <FormSuccess message={success} />
        </div>

        <div className="overflow-hidden rounded-lg border border-line">
          <div className="hidden grid-cols-[2rem_minmax(0,1fr)] gap-4 border-b border-line bg-canvas px-4 py-2 md:grid">
            <DirectoryColumns last={`Result in ${courseLabel} · ${termLabel}`} className="col-start-2" />
          </div>
          <ul className="divide-y divide-line" aria-label="Students">
            {rows.map((row) => (
              <li
                key={row.id}
                data-testid="student-row"
                className="grid grid-cols-[2rem_minmax(0,1fr)] items-center md:gap-4 md:px-4"
              >
                <div className="flex items-center justify-center py-2.5 pl-2 md:pl-0">
                  <input
                    type="checkbox"
                    name="studentIds"
                    value={row.id}
                    checked={selected.has(row.id)}
                    onChange={(event) => toggle(row.id, event.target.checked)}
                    className={checkboxClass}
                    aria-label={`Select ${row.name}`}
                    data-testid="batch-student-checkbox"
                  />
                </div>
                <StaffLink href={`/students/${row.id}`} className={`min-w-0 py-2.5 pr-4 md:pr-0 ${studentRowClass}`}>
                  <StudentRowCells row={row} batch />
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
