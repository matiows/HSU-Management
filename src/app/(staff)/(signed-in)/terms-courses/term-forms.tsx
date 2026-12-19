"use client";

import { useActionState, useState } from "react";
import {
  ConfirmSubmit,
  Field,
  FormActions,
  FormWarning,
  SubmitButton,
  buttonClass,
  checkboxClass,
  inputClass,
  useSuccessUntilChange,
} from "@/components/form-parts";
import { DateSelect } from "@/components/date-select";
import { StaffLink } from "@/components/staff-link";
import {
  HOURS,
  PERIODS,
  defaultClock,
  minuteChoices,
  parseTermLabel,
  type Clock,
  type TimeInput,
} from "@/lib/catalog-rules";
import { isRealDate } from "@/lib/date-rules";
import type { Overlap, WindowInput } from "@/lib/terms";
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
  const { success, onChange } = useSuccessUntilChange(state);

  return (
    <form action={action} onChange={onChange} className="space-y-4">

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
        <DateSelect name="startsOn" label="Start date (optional)" years="term" defaultValue={values.startsOn} />
        <DateSelect name="endsOn" label="End date (optional)" years="term" defaultValue={values.endsOn} />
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

      <FormActions error={state?.error} success={success} className="pt-1">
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
      </FormActions>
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
  initial: WindowInput;
}) {
  const [nowState, nowAction] = useActionState<FormState, FormData>(
    isOpen ? () => closeNowAction(termId) : openNowAction.bind(null, termId),
    undefined,
  );
  // The schedule form remounts after each save and whenever the saved window changes (e.g. Open now),
  // so its fields always start from what's saved or what the Admin just submitted.
  const [schedule, saveSchedule] = useActionState<{ state: FormState; round: number }, FormData>(
    async (previous, formData) => ({
      state: await scheduleAction(termId, previous.state, formData),
      round: previous.round + 1,
    }),
    { state: undefined, round: 0 },
  );
  const scheduleState = schedule.state;
  const values = scheduleState?.window ?? initial;
  const scheduleResult = useSuccessUntilChange(scheduleState);

  return (
    <div className="space-y-5">
      <form action={nowAction} className="space-y-3">
        {nowState?.overlaps && (
          <FormWarning title="Another term is open for registration at the same time:">
            <OverlapList overlaps={nowState.overlaps} />
            <button type="submit" name="confirmed" value="1" className={buttonClass("secondary", "", "sm")}>
              Open anyway
            </button>
          </FormWarning>
        )}
        <FormActions error={nowState?.error} success={nowState?.message}>
          {isOpen ? (
            <SubmitButton variant="secondary" pendingText="Closing…">
              Close now
            </SubmitButton>
          ) : hasCourses ? (
            <SubmitButton pendingText="Opening…">Open now</SubmitButton>
          ) : (
            <button type="button" disabled className={buttonClass("primary")}>
              Open now
            </button>
          )}
        </FormActions>
        {!isOpen && !hasCourses && <p className="text-12 text-faint">Add at least one course to open this term.</p>}
      </form>

      <form
        key={`${schedule.round}:${JSON.stringify(initial)}`}
        action={saveSchedule}
        onChange={scheduleResult.onChange}
        className="space-y-3 border-t border-line pt-4"
      >
        <div>
          <h3 className="font-medium">Schedule</h3>
          <p className="text-12 text-muted">
            All times are Addis Ababa time. Leave the closing date blank to stay open until closed; clear both dates
            to remove the schedule.
          </p>
        </div>
        <TimeRow label="Opens" prefix="opens" what="opening" initial={values.opens} />
        <TimeRow label="Closes" prefix="closes" what="closing" initial={values.closes} />
        {scheduleState?.overlaps && (
          <FormWarning title="This window overlaps another term's registration window:">
            <OverlapList overlaps={scheduleState.overlaps} />
            <button type="submit" name="confirmed" value="1" className={buttonClass("secondary", "", "sm")}>
              Save anyway
            </button>
          </FormWarning>
        )}
        <FormActions error={scheduleState?.error} success={scheduleResult.success}>
          <SubmitButton variant="secondary" pendingText="Saving…">
            Save schedule
          </SubmitButton>
        </FormActions>
      </form>
    </div>
  );
}

/** Date dropdowns plus hour / minutes / AM-PM dropdowns. The time is only sent while a full date is picked. */
function TimeRow({
  label,
  prefix,
  what,
  initial,
}: {
  label: string;
  prefix: "opens" | "closes";
  what: "opening" | "closing";
  initial: TimeInput;
}) {
  const [time, setTime] = useState(initial);
  const Name = what === "opening" ? "Opening" : "Closing";
  const noDate = !isRealDate(time.date);

  function pickDate(date: string) {
    setTime((current) =>
      isRealDate(date) && !current.hour && !current.minute && !current.period
        ? { date, ...defaultClock(what) }
        : { ...current, date },
    );
  }
  const pick = (part: keyof Clock) => (event: React.ChangeEvent<HTMLSelectElement>) =>
    setTime((current) => ({ ...current, [part]: event.target.value }));

  return (
    <fieldset className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-2">
      <legend className="sr-only">{label}</legend>
      <span aria-hidden className="pt-1.5 text-12 font-medium">
        {label}
      </span>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12.5rem]">
        <DateSelect
          name={`${prefix}Date`}
          label={`${Name} date`}
          hideLabel
          years="term"
          value={time.date}
          onChange={pickDate}
        />
        <div className="grid grid-cols-3 gap-1.5">
          <select
            name={`${prefix}Hour`}
            aria-label={`${Name} hour`}
            value={time.hour}
            onChange={pick("hour")}
            disabled={noDate}
            className={`${inputClass} tabular px-1.5`}
          >
            <option value="" disabled>
              –
            </option>
            {HOURS.map((hour) => (
              <option key={hour}>{hour}</option>
            ))}
          </select>
          <select
            name={`${prefix}Minute`}
            aria-label={`${Name} minutes`}
            value={time.minute}
            onChange={pick("minute")}
            disabled={noDate}
            className={`${inputClass} tabular px-1.5`}
          >
            <option value="" disabled>
              –
            </option>
            {minuteChoices(time.minute).map((minute) => (
              <option key={minute}>{minute}</option>
            ))}
          </select>
          <select
            name={`${prefix}Period`}
            aria-label={`${Name} AM or PM`}
            value={time.period}
            onChange={pick("period")}
            disabled={noDate}
            className={`${inputClass} px-1.5`}
          >
            <option value="" disabled>
              –
            </option>
            {PERIODS.map((period) => (
              <option key={period}>{period}</option>
            ))}
          </select>
        </div>
      </div>
    </fieldset>
  );
}

export function DeleteTermForm({ termId, label }: { termId: string; label: string }) {
  const [state, action] = useActionState<FormState, FormData>(() => deleteTermAction(termId), undefined);
  return (
    <form action={action}>
      <FormActions error={state?.error}>
        <ConfirmSubmit
          variant="danger"
          title={`Delete ${label}?`}
          body="The term and its course list are removed. This is possible only because nobody has registered in it yet."
          confirmText="Delete term"
        >
          Delete term
        </ConfirmSubmit>
      </FormActions>
    </form>
  );
}
