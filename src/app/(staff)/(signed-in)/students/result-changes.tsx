"use client";

import { createContext, useActionState, useContext, useEffect, useState } from "react";
import { ConfirmSubmit, FormActions, useSuccessUntilChange } from "@/components/form-parts";
import { Dropdown } from "@/components/dropdown";
import { COURSE_RESULT_OPTIONS } from "@/lib/student-directory-rules";
import { saveResultsAction, type FormState } from "./actions";

/** A Course history row as saved. */
export type SavedResult = { id: string; termCourseId: string; result: string; courseNameEn: string; termLabel: string };

/** What a pick belongs to: once staff change a row's course or term, a result picked for the old one is dropped. */
const pickKey = ({ id, termCourseId }: SavedResult) => `${id}:${termCourseId}`;

type ResultChanges = {
  /** The result each row shows: the one picked, or else the saved one. */
  shown: (row: SavedResult) => string;
  pick: (row: SavedResult, result: string) => void;
  changes: (SavedResult & { next: string })[];
  state: FormState;
  save: (formData: FormData) => void;
  success?: string;
};

const ResultChangesContext = createContext<ResultChanges | null>(null);

function useResultChanges() {
  const value = useContext(ResultChangesContext);
  if (!value) throw new Error("Use inside <ResultChangesProvider>.");
  return value;
}

const resultLabel = (value: string) => COURSE_RESULT_OPTIONS.find((option) => option.value === value)?.label ?? value;

/**
 * Holds the results picked in Course history until "Save results" saves them together. The rows
 * have forms of their own (Delete row), so the save form can't wrap them; they share this instead.
 */
export function ResultChangesProvider({
  studentId,
  rows,
  children,
}: {
  studentId: string;
  rows: SavedResult[];
  children: React.ReactNode;
}) {
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({});
  const [state, save] = useActionState(saveResultsAction.bind(null, studentId), undefined as FormState);
  const { success, onChange } = useSuccessUntilChange(state);

  // Once a pick is the saved result it's no longer a change; forget it, so that a later change by
  // someone else isn't undone by it.
  useEffect(() => {
    setPicked((current) =>
      Object.fromEntries(
        rows.map((row) => [pickKey(row), current[pickKey(row)] ?? row.result]).filter(([, result], index) => result !== rows[index].result),
      ),
    );
  }, [rows]);

  const shown = (row: SavedResult) => picked[pickKey(row)] ?? row.result;
  const changes = rows.filter((row) => shown(row) !== row.result).map((row) => ({ ...row, next: shown(row) }));

  function pick(row: SavedResult, result: string) {
    onChange();
    setPicked((current) => ({ ...current, [pickKey(row)]: result }));
  }

  return (
    <ResultChangesContext.Provider value={{ shown, pick, changes, state, save, success }}>
      {children}
    </ResultChangesContext.Provider>
  );
}

/** The one save button of Course history, with its message beside it. */
export function SaveResultsForm() {
  const { changes, state, save, success } = useResultChanges();
  const label = changes.length === 0 ? "Save results" : `Save ${changes.length} result${changes.length === 1 ? "" : "s"}`;
  return (
    <form action={save} data-testid="save-results-form">
      {changes.map((change) => (
        <span key={change.id} hidden>
          <input type="hidden" name="registrationId" value={change.id} />
          <input type="hidden" name="termCourseId" value={change.termCourseId} />
          <input type="hidden" name="result" value={change.next} />
        </span>
      ))}
      {/* Reversed: the button stays at the right edge, its message to the left of it or below. */}
      <FormActions className="flex-row-reverse" error={state?.error} success={success}>
        <ConfirmSubmit
          title={`${label}?`}
          body={
            <ul className="space-y-2">
              {changes.map((change) => (
                <li key={change.id} className="break-words">
                  <span className="block font-medium text-brand">{change.courseNameEn}</span>
                  <span className="block text-12">{change.termLabel}</span>
                  <span className="block text-brand">
                    {resultLabel(change.result)} → {resultLabel(change.next)}
                  </span>
                </li>
              ))}
            </ul>
          }
          confirmText={label}
          disabled={changes.length === 0}
        >
          {label}
        </ConfirmSubmit>
      </FormActions>
    </form>
  );
}

/** A Course history row, tinted with a gold edge while its result is changed but not saved. */
export function HistoryRow({ row, className, children }: { row: SavedResult; className: string; children: React.ReactNode }) {
  const { shown } = useResultChanges();
  const changed = shown(row) !== row.result;
  return (
    <li
      data-testid="history-row"
      className={`${className} ${changed ? "bg-[#fffbea] shadow-[inset_3px_0_0_var(--gold)]" : ""}`}
    >
      {children}
    </li>
  );
}

export function ResultPicker({ row }: { row: SavedResult }) {
  const { shown, pick } = useResultChanges();
  return (
    <Dropdown
      name="result"
      label="Result"
      ariaLabel={`Result for ${row.courseNameEn}`}
      labelClassName="block text-12 text-muted lg:hidden"
      options={COURSE_RESULT_OPTIONS}
      value={shown(row)}
      onChange={(result) => pick(row, result)}
    />
  );
}

/** Under a changed result: what is saved now, in words, so the mark isn't only a colour. */
export function ResultChangedNote({ row, className }: { row: SavedResult; className: string }) {
  const { shown } = useResultChanges();
  if (shown(row) === row.result) return null;
  return (
    <p className={`text-12 text-muted ${className}`} data-testid="result-changed">
      Changed from {resultLabel(row.result)}
    </p>
  );
}
