"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  ConfirmSubmit,
  Dialog,
  FormActions,
  FormWarning,
  SubmitButton,
  buttonClass,
  checkboxClass,
  useSuccessUntilChange,
} from "@/components/form-parts";
import { DateSelect } from "@/components/date-select";
import { Dropdown } from "@/components/dropdown";
import {
  BLANK_TIME,
  HOURS,
  PERIODS,
  defaultClock,
  formatAddis,
  minuteChoices,
  type Clock,
  type StudentForm,
  type TimeInput,
} from "@/lib/catalog-rules";
import { isRealDate } from "@/lib/date-rules";
import { pickedTerm, type TermPick } from "@/lib/term-rules";
import type { ClosingQuestion, Overlap, WindowInput } from "@/lib/terms";
import {
  closeNowAction,
  deleteTermAction,
  openNowAction,
  scheduleAction,
  updateTermAction,
  type FormState,
} from "./actions";
import { TermFields, TermPicker, type TermCourseOption, type TermFieldValues } from "./term-fields";

/** Details of a term on its own page. Year and term lock once a student has registered (`locked`). */
export function TermForm({
  termId,
  label,
  pick: saved,
  initial,
  years,
  existing,
  courses,
  locked,
}: {
  termId: string;
  label: string;
  pick: TermPick;
  initial: TermFieldValues;
  years: string[];
  /** Labels of the other terms. */
  existing: string[];
  courses: TermCourseOption[];
  locked: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(updateTermAction.bind(null, termId), undefined);
  const [pick, setPick] = useState(saved);
  const { success, onChange } = useSuccessUntilChange(state);
  const changed = pick.academicYear !== saved.academicYear || pick.term !== saved.term;
  const newLabel = changed ? pickedTerm(pick)?.label : undefined;

  return (
    <form action={action} onChange={onChange} className="space-y-4">
      <div className="space-y-1">
        <TermPicker years={years} pick={pick} onPick={setPick} existing={existing} locked={locked} />
        <p data-testid="term-label" className="text-12 text-faint">
          {locked ? "Locked: students have registered in this term." : `Label: ${newLabel ?? label}`}
        </p>
      </div>
      <TermFields
        values={state?.term ?? initial}
        courses={courses}
        feeHint="Same for every course in this term. A change applies only to registrations made afterwards."
      />
      <FormActions error={state?.error} success={success} className="pt-1">
        <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
      </FormActions>
      {state?.closing && <ClosingDialog question={state.closing} />}
    </form>
  );
}

/** What the new dates do to registration, in plain words. */
function closingText({ effect, from, to }: ClosingQuestion): { title: string; body: string; confirm: string } {
  const [before, after] = [formatAddis(from), formatAddis(to)];
  switch (effect) {
    case "closes":
      return {
        title: "Close registration now?",
        body: `With these dates, the closing date is ${after} instead of ${before}. That has passed, so registration closes as soon as you save.`,
        confirm: "Save and close registration",
      };
    case "opens":
      return {
        title: "Open registration again?",
        body: `With these dates, registration closes on ${after} instead of ${before}. It is closed now and opens again as soon as you save.`,
        confirm: "Save and open registration",
      };
    case "opens_early":
      return {
        title: "Open registration now?",
        body: `With these dates, registration closes on ${after} instead of ${before}. It isn't open yet and opens as soon as you save.`,
        confirm: "Save and open registration",
      };
    case "stays_closed":
      return {
        title: "Change the closing date?",
        body: `With these dates, the closing date is ${after} instead of ${before}. Registration is closed now and stays closed.`,
        confirm: "Save changes",
      };
    default:
      return {
        title: "Change the closing date?",
        body: `With these dates, registration closes on ${after} instead of ${before}.`,
        confirm: "Save changes",
      };
  }
}

/** Opens by itself when the server asks; nothing is saved until the Admin confirms. */
function ClosingDialog({ question }: { question: ClosingQuestion }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [question]);
  const { title, body, confirm } = closingText(question);
  return (
    // Own wrapper: the form's `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <Dialog dialogRef={dialog} title={title}>
        <p className="text-muted">{body}</p>
        {question.overlaps.length > 0 && (
          <div className="space-y-2">
            <p className="font-medium">Another term is then open at the same time:</p>
            <OverlapList overlaps={question.overlaps} />
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={() => dialog.current?.close()} className={buttonClass("secondary")}>
            Cancel
          </button>
          <button
            type="submit"
            name="confirmed"
            value="1"
            onClick={() => dialog.current?.close()}
            className={buttonClass("primary")}
          >
            {confirm}
          </button>
        </div>
      </Dialog>
    </div>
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

/** Open now / Close now for both forms, and the schedule: automatic opening, each form's own opening time, the closing time. */
export function WindowPanel({
  termId,
  canOpen,
  canClose,
  hasCourses,
  latestClosing,
  automaticTimes,
  whyNotAutomatic,
  initial,
}: {
  termId: string;
  /** Both are true while the term is open for one of the forms only. */
  canOpen: boolean;
  canClose: boolean;
  hasCourses: boolean;
  /** The end of the halfway day, e.g. "1 Dec 2026, 11:59 PM". */
  latestClosing: string;
  /** When each form opens by itself with the saved dates; null when it can't. */
  automaticTimes: Record<StudentForm, string | null>;
  whyNotAutomatic: string | null;
  initial: WindowInput;
}) {
  const [nowState, nowAction] = useActionState<FormState, FormData>(
    async (previous, formData) =>
      formData.get("do") === "close" ? closeNowAction(termId) : openNowAction(termId, previous, formData),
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
          {canOpen &&
            (hasCourses ? (
              <SubmitButton name="do" value="open" pendingText="Opening…">
                Open now
              </SubmitButton>
            ) : (
              <button type="button" disabled className={buttonClass("primary")}>
                Open now
              </button>
            ))}
          {canClose && (
            <SubmitButton name="do" value="close" variant="secondary" pendingText="Closing…">
              Close now
            </SubmitButton>
          )}
        </FormActions>
        <p className="text-12 text-faint">
          {canOpen && (hasCourses ? "Open now opens the term for new and existing students. " : "Add at least one course to open this term. ")}
          {canClose && "Close now closes it for new and existing students, and it doesn't open again by itself."}
        </p>
      </form>

      <form
        key={`${schedule.round}:${JSON.stringify(initial)}`}
        action={saveSchedule}
        onChange={scheduleResult.onChange}
        className="space-y-4 border-t border-line pt-4"
      >
        <div>
          <h3 className="font-medium">Schedule</h3>
          <p className="text-12 text-muted">
            All times are Addis Ababa time. Registration closes on {latestClosing} at the latest, halfway through the
            term. Leave the closing date blank to stay open until then.
          </p>
        </div>
        <ScheduleFields
          initial={scheduleState?.window ?? initial}
          automaticTimes={automaticTimes}
          whyNotAutomatic={whyNotAutomatic}
          onChange={scheduleResult.onChange}
        />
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

/** The automatic switch and the three times. Under each opening time: what happens while it is blank. */
function ScheduleFields({
  initial,
  automaticTimes,
  whyNotAutomatic,
  onChange,
}: {
  initial: WindowInput;
  automaticTimes: Record<StudentForm, string | null>;
  whyNotAutomatic: string | null;
  onChange: () => void;
}) {
  const [automatic, setAutomatic] = useState(initial.automatic);
  const openingRow = (form: StudentForm, who: string) => (
    <div role="group" aria-label={who} data-testid={`schedule-${form}`} className="space-y-1">
      <p className="text-12 font-medium">{who}</p>
      <TimeRow label="Opens" name={`${who} opening`} prefix={`${form}Opens`} what="opening" initial={initial.opens[form]}>
        {({ picked, clear }) => {
          const time = automaticTimes[form];
          if (!automatic) return picked ? null : "Blank: opens only with Open now.";
          if (!time) return picked ? null : `Can't open automatically: ${whyNotAutomatic}.`;
          if (!picked) return `Automatic: ${time}. Pick a date to change it.`;
          return (
            <>
              <span>Instead of the automatic time, {time}.</span>{" "}
              <button
                type="button"
                onClick={() => {
                  clear();
                  onChange();
                }}
                aria-label={`Use the automatic time for ${who.toLowerCase()}`}
                className="font-medium text-brand underline underline-offset-2"
              >
                Use automatic
              </button>
            </>
          );
        }}
      </TimeRow>
    </div>
  );

  return (
    <>
      <label className="flex items-start gap-2.5">
        <input
          type="checkbox"
          name="automatic"
          value="1"
          checked={automatic}
          onChange={(event) => setAutomatic(event.target.checked)}
          className={`mt-0.5 ${checkboxClass}`}
        />
        <span className="min-w-0">
          <span className="font-medium">Open automatically</span>
          <span className="block text-12 text-muted">
            New students the day after the previous term&apos;s halfway day, existing students a week before this term
            starts. A time picked below counts instead.
          </span>
        </span>
      </label>
      {openingRow("new", "New students")}
      {openingRow("existing", "Existing students")}
      <div className="space-y-1">
        <p className="text-12 font-medium">Both</p>
        <TimeRow label="Closes" name="Closing" prefix="closes" what="closing" initial={initial.closes} />
      </div>
    </>
  );
}

/**
 * Date dropdowns plus hour / minutes / AM-PM dropdowns, on one line with the label. Where
 * there's no room for both, the time moves under the date. The time is only sent while a full
 * date is picked. `children` is a line under the boxes that depends on what is picked.
 */
function TimeRow({
  label,
  name,
  prefix,
  what,
  initial,
  children,
}: {
  label: string;
  /** Starts the name of every box for screen readers, e.g. "Closing" for "Closing date". */
  name: string;
  prefix: string;
  what: "opening" | "closing";
  initial: TimeInput;
  children?: (row: { picked: boolean; clear: () => void }) => React.ReactNode;
}) {
  const [time, setTime] = useState(initial);
  const noDate = !isRealDate(time.date);
  const note = children?.({ picked: time.date !== "", clear: () => setTime(BLANK_TIME) });

  function pickDate(date: string) {
    setTime((current) =>
      isRealDate(date) && !current.hour && !current.minute && !current.period
        ? { date, ...defaultClock(what) }
        : { ...current, date },
    );
  }
  const pick = (part: keyof Clock) => (picked: string) => setTime((current) => ({ ...current, [part]: picked }));
  const timeBox = (part: keyof Clock, field: string, aria: string, choices: readonly string[]) => (
    <Dropdown
      name={field}
      label={aria}
      labelClassName="sr-only"
      compact
      placeholder="–"
      options={choices.map((choice) => ({ value: choice, label: choice }))}
      value={time[part]}
      onChange={pick(part)}
      disabled={noDate}
    />
  );

  return (
    <fieldset className="flex items-start gap-2">
      <legend className="sr-only">{label}</legend>
      {/* As tall as a box, so the word sits level with the boxes beside it. */}
      <span aria-hidden data-testid="time-row-label" className="flex h-8 w-12 shrink-0 items-center text-12 font-medium">
        {label}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2 gap-y-1.5">
        <div className="min-w-[15rem] flex-1">
          <DateSelect
            name={`${prefix}Date`}
            label={`${name} date`}
            hideLabel
            years="term"
            value={time.date}
            onChange={pickDate}
          />
        </div>
        <div data-time className="grid grid-cols-[3.25rem_3.25rem_3.5rem] gap-1.5">
          {timeBox("hour", `${prefix}Hour`, `${name} hour`, HOURS)}
          {timeBox("minute", `${prefix}Minute`, `${name} minutes`, minuteChoices(time.minute))}
          {timeBox("period", `${prefix}Period`, `${name} AM or PM`, PERIODS)}
        </div>
        {note && <p className="w-full text-12 text-muted">{note}</p>}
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
