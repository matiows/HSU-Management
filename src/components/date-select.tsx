"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  DAY_CHOICES,
  MONTH_CHOICES,
  addisYear,
  dateProblem,
  joinDate,
  pickDatePart,
  splitDate,
  yearChoices,
  type DatePart,
  type DateParts,
  type YearRange,
} from "@/lib/date-rules";
import { Dropdown } from "./dropdown";
import { FieldErrorText } from "./form-parts";

const PARTS: DatePart[] = ["day", "month", "year"];
const BLANK: Record<DatePart, string> = { day: "Day", month: "Month", year: "Year" };

/**
 * A staff date as three dropdowns (day, month by name, year), sent as one
 * `YYYY-MM-DD` field called `name` (decisions → D19). Optional dates offer a
 * blank choice that clears the whole date; a missing part or a day the month
 * doesn't have stops the form and is explained under the dropdowns.
 *
 * Uncontrolled with `defaultValue` (follows the form's reset), or controlled
 * with `value` + `onChange`. Each instance is its own named group, so several
 * can sit on one page.
 *
 * Built on our `Dropdown`. Day and year have a fixed width and the month gets
 * the rest, never less than "Month" needs (about 15rem in all). The parts
 * are sent too (`<name>Day`, …) but the server reads only `name`.
 */
export function DateSelect({
  name,
  label,
  years,
  required = false,
  hideLabel = false,
  value,
  defaultValue = "",
  onChange,
}: {
  name: string;
  label: string;
  years: YearRange;
  required?: boolean;
  hideLabel?: boolean;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
}) {
  const controlled = value !== undefined;
  const [own, setOwn] = useState(() => splitDate(defaultValue));
  const [round, setRound] = useState(0);
  const [triedToSave, setTriedToSave] = useState(false);
  const parts = controlled ? splitDate(value) : own;
  const problem = dateProblem(parts, { required });
  const complete = PARTS.every((part) => parts[part]);
  const showProblem = problem && (complete || triedToSave) ? problem : null;
  const messageId = useId();

  const group = useRef<HTMLFieldSetElement>(null);
  const check = useRef<HTMLInputElement>(null);
  const latestDefault = useRef(defaultValue);
  useLayoutEffect(() => {
    latestDefault.current = defaultValue;
  });

  // A new saved value (e.g. after Save) replaces what was picked.
  useEffect(() => {
    if (!controlled) setOwn(splitDate(defaultValue));
  }, [controlled, defaultValue]);

  // React resets a form after its action; the dropdowns go back to the saved value with it.
  useEffect(() => {
    const form = check.current?.form;
    if (controlled || !form) return;
    const onReset = () =>
      queueMicrotask(() => {
        setOwn(splitDate(latestDefault.current));
        setTriedToSave(false);
        setRound((current) => current + 1);
      });
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [controlled]);

  // The form refuses to send while there's a problem (an unnamed field that is never sent).
  useEffect(() => {
    check.current?.setCustomValidity(problem ?? "");
  });

  function refuse(event: React.FormEvent<HTMLInputElement>) {
    // Our message under the date replaces the browser's bubble; focus the first part to fix.
    event.preventDefault();
    setTriedToSave(true);
    const controls = [...(event.currentTarget.form?.elements ?? [])] as HTMLInputElement[];
    const firstWrong = controls.find((el) => el.tagName !== "FIELDSET" && el.willValidate && !el.validity.valid);
    if (firstWrong !== event.currentTarget) return;
    const target = PARTS.find((part) => !parts[part]) ?? "day";
    group.current?.querySelector<HTMLElement>(`[data-dropdown="${name}${BLANK[target]}"]`)?.focus();
  }

  function pick(part: DatePart, picked: string) {
    const next: DateParts = pickDatePart(parts, part, picked, { required });
    if (!controlled) setOwn(next);
    onChange?.(joinDate(next));
  }

  const yearList = yearChoices(years, addisYear(new Date()), parts.year);
  const blank = (part: DatePart) => (required ? [] : [{ value: "", label: BLANK[part] }]);
  const choices: Record<DatePart, { value: string; label: string }[]> = {
    day: [...blank("day"), ...DAY_CHOICES.map((day) => ({ value: day, label: String(Number(day)) }))],
    month: [...blank("month"), ...MONTH_CHOICES.map((month) => ({ value: month.value, label: month.name }))],
    year: [...blank("year"), ...yearList.map((year) => ({ value: year, label: year }))],
  };

  return (
    <fieldset ref={group} className="min-w-0">
      <legend className={hideLabel ? "sr-only" : "mb-1 text-12 font-medium text-brand"}>{label}</legend>
      {/* Not read-only: the browser skips read-only fields when it checks a form. */}
      <input ref={check} tabIndex={-1} aria-hidden onInvalid={refuse} defaultValue="" className="sr-only" />
      <input type="hidden" name={name} value={joinDate(parts)} />
      <div className="flex flex-col gap-1">
        <div key={round} data-date-boxes className="grid grid-cols-[4.25rem_minmax(5.25rem,1fr)_4.75rem] gap-1.5">
          {PARTS.map((part) => (
            <Dropdown
              key={part}
              name={`${name}${BLANK[part]}`}
              label={BLANK[part]}
              labelClassName="sr-only"
              compact
              options={choices[part]}
              placeholder={BLANK[part]}
              invalid={!!showProblem}
              describedBy={showProblem ? messageId : undefined}
              value={parts[part]}
              onChange={(picked) => pick(part, picked)}
            />
          ))}
        </div>
        {showProblem && <FieldErrorText id={messageId} message={showProblem} testId="date-problem" role={null} />}
      </div>
    </fieldset>
  );
}
