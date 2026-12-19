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
import { FieldErrorText } from "./form-parts";
import { inputClass } from "./styles";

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

  const hidden = useRef<HTMLInputElement>(null);
  const selects = useRef<Partial<Record<DatePart, HTMLSelectElement | null>>>({});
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
    const form = hidden.current?.form;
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

  // The browser refuses to submit while there's a problem; it points at the first part to fix.
  useEffect(() => {
    const target = PARTS.find((part) => !parts[part]) ?? "day";
    for (const part of PARTS) selects.current[part]?.setCustomValidity(problem && part === target ? problem : "");
  });

  function pick(part: DatePart, picked: string) {
    const next: DateParts = pickDatePart(parts, part, picked, { required });
    if (!controlled) setOwn(next);
    onChange?.(joinDate(next));
  }

  const yearList = yearChoices(years, addisYear(new Date()), parts.year);
  const choices: Record<DatePart, { value: string; text: string }[]> = {
    day: DAY_CHOICES.map((day) => ({ value: day, text: String(Number(day)) })),
    month: MONTH_CHOICES.map((month) => ({ value: month.value, text: month.name })),
    year: yearList.map((year) => ({ value: year, text: year })),
  };

  return (
    <fieldset className="min-w-0 space-y-1">
      <legend className={hideLabel ? "sr-only" : "mb-1 text-12 font-medium text-brand"}>{label}</legend>
      <input ref={hidden} type="hidden" name={name} value={joinDate(parts)} />
      <div key={round} className="grid grid-cols-[4.25rem_minmax(0,1fr)_5.5rem] gap-1.5">
        {PARTS.map((part) => (
          <select
            key={part}
            ref={(element) => {
              selects.current[part] = element;
            }}
            aria-label={BLANK[part]}
            aria-invalid={showProblem ? true : undefined}
            aria-describedby={showProblem ? messageId : undefined}
            value={parts[part]}
            onChange={(event) => pick(part, event.target.value)}
            onInvalid={() => setTriedToSave(true)}
            className={`${inputClass} tabular px-1.5`}
          >
            <option value="" disabled={required}>
              {BLANK[part]}
            </option>
            {choices[part].map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.text}
              </option>
            ))}
          </select>
        ))}
      </div>
      {showProblem && <FieldErrorText id={messageId} message={showProblem} testId="date-problem" role={null} />}
    </fieldset>
  );
}
