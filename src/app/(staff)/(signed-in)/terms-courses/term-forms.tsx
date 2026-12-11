"use client";

import { useActionState, useState } from "react";
import {
  ConfirmSubmit,
  Field,
  FormError,
  FormSuccess,
  FormWarning,
  SubmitButton,
  buttonClass,
  checkboxClass,
  inputClass,
} from "@/components/form-parts";
import { StaffLink } from "@/components/staff-link";
import { parseTermLabel } from "@/lib/catalog-rules";
import type { Overlap } from "@/lib/terms";
import {
  closeNowAction,
  createTermAction,
  deleteTermAction,
  openNowAction,
  scheduleAction,
  updateTermAction,
  type FormState,
} from "./actions";

export type TermCourseOption = {
  id: string;
  code: string;
  nameEn: string;
  active: boolean;
  registrations: number;
};

type TermValues = { label: string; startsOn: string; endsOn: string; fee: string };

function LabelPreview({ label }: { label: string }) {
  if (!label.trim()) return <p className="text-12 text-faint">Copy it exactly as Populi shows it.</p>;
  const parsed = parseTermLabel(label);
  if (!parsed.ok) return <p className="text-12 text-danger">{parsed.error}</p>;
  const { academicYear, season, seasonNumber } = parsed.value;
  return (
    <p data-testid="label-preview" className="text-12 text-muted">
      Year <span className="font-medium text-brand">{academicYear}</span> · Season{" "}
      <span className="font-medium text-brand">{season}</span> · Number{" "}
      <span className="font-medium text-brand">{seasonNumber}</span>
    </p>
  );
}

/** New-term form, or the details form of an existing term (`termId`). */
export function TermForm({
  termId,
  initial,
  courses,
  initialCourseIds,
  labelLocked = false,
}: {
  termId?: string;
  initial: TermValues;
  courses: TermCourseOption[];
  initialCourseIds: string[];
  labelLocked?: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(
    termId ? updateTermAction.bind(null, termId) : createTermAction,
    undefined,
  );
  const values = (state?.values as TermValues | undefined) ?? initial;
  const chosen = new Set(state?.courseIds ?? initialCourseIds);
  const [label, setLabel] = useState(initial.label);

  return (
    <form action={action} className="space-y-4">
      <FormError message={state?.error} />
      <FormSuccess message={state?.message} />

      <div className="space-y-1">
        <Field label="Term label (paste from Populi)">
          {labelLocked && <input type="hidden" name="label" value={initial.label} />}
          <input
            name="label"
            required
            disabled={labelLocked}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="2026-2027: Fall 3 (11-12/2026)"
            spellCheck={false}
            autoComplete="off"
            className={inputClass}
          />
        </Field>
        {labelLocked ? (
          <p className="text-12 text-faint">Locked: students have registered in this term.</p>
        ) : (
          <LabelPreview label={label} />
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Start date (optional)">
          <input name="startsOn" type="date" defaultValue={values.startsOn} className={inputClass} />
        </Field>
        <Field label="End date (optional)">
          <input name="endsOn" type="date" defaultValue={values.endsOn} className={inputClass} />
        </Field>
      </div>

      <Field
        label="Fee (birr)"
        hint={
          termId
            ? "Same for every course in this term. A change applies only to registrations made afterwards."
            : "Same for every course in this term. Filled in from the last term you added."
        }
      >
        <input
          name="fee"
          type="number"
          required
          min={1}
          step={1}
          inputMode="numeric"
          defaultValue={values.fee}
          className={`${inputClass} tabular sm:max-w-40`}
        />
      </Field>

      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-12 font-medium text-brand">Courses in this term</legend>
        {courses.length === 0 && <p className="text-muted">No active courses. Add one on the Courses tab.</p>}
        <ul className="divide-y divide-line rounded-md border border-line">
          {courses.map((course) => {
            const locked = course.registrations > 0;
            return (
              <li key={course.id}>
                <label className="flex items-center gap-2.5 px-3 py-2">
                  {locked && <input type="hidden" name="courseIds" value={course.id} />}
                  <input
                    type="checkbox"
                    name="courseIds"
                    value={course.id}
                    defaultChecked={locked || chosen.has(course.id)}
                    disabled={locked}
                    className={checkboxClass}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{course.nameEn}</span>
                    <span className="text-muted"> · {course.code}</span>
                    {locked && (
                      <span className="block text-12 text-faint">
                        {course.registrations} registered, can&apos;t be removed
                      </span>
                    )}
                  </span>
                  {!course.active && <span className="shrink-0 text-12 text-faint">Retired</span>}
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="flex gap-2 pt-1">
        {termId ? (
          <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
        ) : (
          <>
            <SubmitButton pendingText="Creating…">Create term</SubmitButton>
            <StaffLink href="/terms-courses" className={buttonClass("secondary")}>
              Cancel
            </StaffLink>
          </>
        )}
      </div>
    </form>
  );
}

function OverlapList({ overlaps }: { overlaps: Overlap[] }) {
  return (
    <>
      <ul className="list-disc space-y-0.5 pl-4">
        {overlaps.map((overlap) => (
          <li key={overlap.label}>
            <span className="font-medium">{overlap.label}</span>
            <span className="text-muted">: {overlap.description}</span>
          </li>
        ))}
      </ul>
      <p className="text-muted">Students will choose between the open terms. The other term stays as it is.</p>
    </>
  );
}

type WindowValues = { opensDate: string; opensTime: string; closesDate: string; closesTime: string };

/** Open now / Close now and the scheduled opening window. */
export function WindowPanel({
  termId,
  isOpen,
  hasCourses,
  initial,
}: {
  termId: string;
  isOpen: boolean;
  hasCourses: boolean;
  initial: WindowValues;
}) {
  const [nowState, nowAction] = useActionState<FormState, FormData>(
    isOpen ? () => closeNowAction(termId) : openNowAction.bind(null, termId),
    undefined,
  );
  const [scheduleState, saveSchedule] = useActionState<FormState, FormData>(scheduleAction.bind(null, termId), undefined);
  const values = (scheduleState?.values as WindowValues | undefined) ?? initial;

  return (
    <div className="space-y-5">
      <form action={nowAction} className="space-y-3">
        <FormError message={nowState?.error} />
        <FormSuccess message={nowState?.message} />
        {nowState?.overlaps && (
          <FormWarning title="Another term is open for registration at the same time:">
            <OverlapList overlaps={nowState.overlaps} />
            <button type="submit" name="confirmed" value="1" className={buttonClass("secondary", "", "sm")}>
              Open anyway
            </button>
          </FormWarning>
        )}
        {isOpen ? (
          <SubmitButton variant="secondary" pendingText="Closing…">
            Close now
          </SubmitButton>
        ) : hasCourses ? (
          <SubmitButton pendingText="Opening…">Open now</SubmitButton>
        ) : (
          <div className="space-y-1">
            <button type="button" disabled className={buttonClass("primary")}>
              Open now
            </button>
            <p className="text-12 text-faint">Add at least one course to open this term.</p>
          </div>
        )}
      </form>

      <form action={saveSchedule} className="space-y-3 border-t border-line pt-4">
        <div>
          <h3 className="font-medium">Schedule</h3>
          <p className="text-12 text-muted">
            Addis Ababa time, 24-hour clock (e.g. 18:30). Leave the closing time blank to stay open until closed;
            clear both to remove the schedule.
          </p>
        </div>
        <FormError message={scheduleState?.error} />
        <FormSuccess message={scheduleState?.message} />
        {scheduleState?.overlaps && (
          <FormWarning title="This window overlaps another term's registration window:">
            <OverlapList overlaps={scheduleState.overlaps} />
            <button type="submit" name="confirmed" value="1" className={buttonClass("secondary", "", "sm")}>
              Save anyway
            </button>
          </FormWarning>
        )}
        <TimeRow label="Opens" prefix="opens" what="Opening" date={values.opensDate} time={values.opensTime} />
        <TimeRow label="Closes" prefix="closes" what="Closing" date={values.closesDate} time={values.closesTime} />
        <SubmitButton variant="secondary" pendingText="Saving…">
          Save schedule
        </SubmitButton>
      </form>
    </div>
  );
}

function TimeRow({
  label,
  prefix,
  what,
  date,
  time,
}: {
  label: string;
  prefix: "opens" | "closes";
  what: string;
  date: string;
  time: string;
}) {
  return (
    <fieldset className="grid grid-cols-[3.5rem_minmax(0,1fr)_5rem] items-center gap-2">
      <legend className="sr-only">{label}</legend>
      <span aria-hidden className="text-12 font-medium">
        {label}
      </span>
      <input name={`${prefix}Date`} type="date" aria-label={`${what} date`} defaultValue={date} className={inputClass} />
      <input
        name={`${prefix}Time`}
        aria-label={`${what} time`}
        defaultValue={time}
        placeholder="HH:MM"
        inputMode="numeric"
        maxLength={5}
        autoComplete="off"
        className={`${inputClass} tabular`}
      />
    </fieldset>
  );
}

export function DeleteTermForm({ termId, label }: { termId: string; label: string }) {
  const [state, action] = useActionState<FormState, FormData>(() => deleteTermAction(termId), undefined);
  return (
    <form action={action} className="space-y-3">
      <FormError message={state?.error} />
      <ConfirmSubmit
        variant="danger"
        title={`Delete ${label}?`}
        body="The term and its course list are removed. This is possible only because nobody has registered in it yet."
        confirmText="Delete term"
      >
        Delete term
      </ConfirmSubmit>
    </form>
  );
}
