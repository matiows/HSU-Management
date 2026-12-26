"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  ConfirmSubmit,
  Dialog,
  FormActions,
  FormWarning,
  SubmitButton,
  buttonClass,
  useSuccessUntilChange,
} from "@/components/form-parts";
import { DateSelect } from "@/components/date-select";
import { Dropdown } from "@/components/dropdown";
import {
  HOURS,
  PERIODS,
  defaultClock,
  formatAddis,
  minuteChoices,
  type Clock,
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

/** Open now / Close now and the scheduled opening window. */
export function WindowPanel({
  termId,
  isOpen,
  hasCourses,
  latestClosing,
  initial,
}: {
  termId: string;
  isOpen: boolean;
  hasCourses: boolean;
  /** The end of the halfway day, e.g. "1 Dec 2026, 11:59 PM". */
  latestClosing: string;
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
            All times are Addis Ababa time. Registration closes on {latestClosing} at the latest, halfway through the
            term. Leave the closing date blank to stay open until then; clear both dates to remove the schedule.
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

/**
 * Date dropdowns plus hour / minutes / AM-PM dropdowns, on one line with the label. Where
 * there's no room for both, the time moves under the date. The time is only sent while a full
 * date is picked.
 */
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
  const pick = (part: keyof Clock) => (picked: string) => setTime((current) => ({ ...current, [part]: picked }));
  const timeBox = (part: keyof Clock, name: string, aria: string, choices: readonly string[]) => (
    <Dropdown
      name={name}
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
            label={`${Name} date`}
            hideLabel
            years="term"
            value={time.date}
            onChange={pickDate}
          />
        </div>
        <div data-time className="grid grid-cols-[3.25rem_3.25rem_3.5rem] gap-1.5">
          {timeBox("hour", `${prefix}Hour`, `${Name} hour`, HOURS)}
          {timeBox("minute", `${prefix}Minute`, `${Name} minutes`, minuteChoices(time.minute))}
          {timeBox("period", `${prefix}Period`, `${Name} AM or PM`, PERIODS)}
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
