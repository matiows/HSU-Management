"use client";

import { Plus, X } from "lucide-react";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { FormActions, Message, SubmitButton, buttonClass } from "@/components/form-parts";
import { StaffLink } from "@/components/staff-link";
import { questionText, type SaveQuestion } from "@/lib/save-question-rules";
import { followingTerm, pickedTerm, type TermPick } from "@/lib/term-rules";
import { createTermsAction, type NewTermRow, type NewTermsState } from "./actions";
import { QuestionDialog } from "./save-question";
import { TermFields, TermPicker, type TermCourseOption } from "./term-fields";

type Row = NewTermRow & { key: number };

const labelOf = (pick: TermPick) => pickedTerm(pick)?.label;

/** The New term page: one or several terms, all saved by one button. */
export function NewTermsForm({
  years,
  existing,
  suggested,
  fee,
  courses,
}: {
  years: string[];
  /** Labels of the terms that exist, which can't be picked. */
  existing: string[];
  /** The term the page opens with; null when nothing comes after the newest one. */
  suggested: TermPick | null;
  fee: string;
  courses: TermCourseOption[];
}) {
  // The rows remount after each refusal or question, so they start from what the Admin just sent.
  const [sent, send] = useActionState<{ state: NewTermsState; round: number }, FormData>(
    async (previous, formData) => ({ state: await createTermsAction(formData), round: previous.round + 1 }),
    { state: undefined, round: 0 },
  );
  const emptyRow = (pick: TermPick): NewTermRow => ({
    ...pick,
    startsOn: "",
    endsOn: "",
    fee,
    courseIds: courses.map((course) => course.id),
    problem: null,
  });

  return (
    <form action={send}>
      <TermRows
        key={sent.round}
        start={sent.state?.rows ?? [emptyRow(suggested ?? { academicYear: "", term: "" })]}
        error={sent.state?.error}
        question={sent.state?.question}
        emptyRow={emptyRow}
        years={years}
        existing={existing}
        courses={courses}
      />
    </form>
  );
}

function TermRows({
  start,
  error,
  question,
  emptyRow,
  years,
  existing,
  courses,
}: {
  start: NewTermRow[];
  error?: string;
  question?: SaveQuestion;
  emptyRow: (pick: TermPick) => NewTermRow;
  years: string[];
  existing: string[];
  courses: TermCourseOption[];
}) {
  const [rows, setRows] = useState<Row[]>(() => start.map((row, key) => ({ ...row, key })));
  const nextKey = useRef(start.length);
  const list = useRef<HTMLDivElement>(null);
  const focusOn = useRef<number | null>(null);
  const labels = rows.flatMap((row) => labelOf(row) ?? []);
  const create = rows.length === 1 ? "Create term" : `Create ${rows.length} terms`;

  // Adding or removing a term moves the keyboard to the new row, or to the one that stays.
  useEffect(() => {
    if (focusOn.current === null) return;
    list.current?.querySelector<HTMLElement>(`[data-row="${focusOn.current}"]`)?.focus();
    focusOn.current = null;
  }, [rows]);

  function addRow() {
    const last = rows[rows.length - 1];
    const next = labelOf(last) ? followingTerm(last, [...existing, ...labels], years) : null;
    const key = nextKey.current++;
    focusOn.current = key;
    setRows([...rows, { ...emptyRow(next ?? { academicYear: last.academicYear, term: "" }), key }]);
  }

  function removeRow(index: number) {
    focusOn.current = rows[index === 0 ? 1 : index - 1].key;
    setRows(rows.filter((_, position) => position !== index));
  }

  return (
    <div ref={list} className="space-y-5">
      {rows.map((row, index) => (
        <TermRow
          key={row.key}
          row={row}
          prefix={`${index}.`}
          years={years}
          existing={existing}
          onPage={rows.flatMap((other) => (other === row ? [] : (labelOf(other) ?? [])))}
          courses={courses}
          onPick={(pick) => setRows(rows.map((other) => (other === row ? { ...row, ...pick } : other)))}
          onRemove={rows.length > 1 ? () => removeRow(index) : undefined}
        />
      ))}
      <button type="button" onClick={addRow} className={buttonClass("secondary")}>
        <Plus aria-hidden className="size-3.5" strokeWidth={2.5} />
        Add another term
      </button>
      <FormActions error={error} className="border-t border-line pt-4">
        <SubmitButton pendingText="Creating…">{create}</SubmitButton>
        <StaffLink href="/terms-courses" className={buttonClass("secondary")}>
          Cancel
        </StaffLink>
      </FormActions>
      {question && <QuestionDialog question={question} {...questionText(question, { verb: "Create", plain: create })} />}
    </div>
  );
}

function TermRow({
  row,
  prefix,
  years,
  existing,
  onPage,
  courses,
  onPick,
  onRemove,
}: {
  row: Row;
  prefix: string;
  years: string[];
  existing: string[];
  onPage: string[];
  courses: TermCourseOption[];
  onPick: (pick: TermPick) => void;
  onRemove?: () => void;
}) {
  const headingId = useId();
  const name = labelOf(row) ?? "New term";
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      tabIndex={-1}
      data-row={row.key}
      data-testid="new-term"
      className="space-y-4 rounded-lg border border-line p-3 sm:p-4"
    >
      <div className="space-y-2">
        <div className="flex min-h-7 items-start justify-between gap-3">
          {/* The label the term gets, written from the two dropdowns. */}
          <h2 id={headingId} className="min-w-0 pt-1 font-semibold text-brand">
            {name}
          </h2>
          {onRemove && (
            <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} className={buttonClass("secondary", "shrink-0", "sm")}>
              <X aria-hidden className="size-3.5" />
              Remove
            </button>
          )}
        </div>
        {row.problem && (
          <Message type="error" role="alert" testId="term-problem">
            {row.problem}
          </Message>
        )}
      </div>
      <TermPicker prefix={prefix} years={years} pick={row} onPick={onPick} existing={existing} onPage={onPage} />
      <TermFields
        prefix={prefix}
        values={row}
        courses={courses}
        feeHint="Same for every course in this term. Filled in from the last term you added."
      />
    </div>
  );
}
