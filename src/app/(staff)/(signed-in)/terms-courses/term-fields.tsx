"use client";

import { DateSelect } from "@/components/date-select";
import { Dropdown } from "@/components/dropdown";
import { Field, checkboxClass, inputClass } from "@/components/form-parts";
import { TERM_CHOICES, pickedTerm, type TermPick } from "@/lib/term-rules";

export type TermCourseOption = {
  id: string;
  code: string;
  nameEn: string;
  active: boolean;
  registrations: number;
};

/** What the fields below hold, as text, the way the form sends it. */
export type TermFieldValues = { startsOn: string; endsOn: string; fee: string; courseIds: string[] };

/**
 * Academic year and term dropdowns; the label follows from them. A term that
 * exists, or is in another row of the page, stays in the list but can't be
 * picked. `prefix` goes before every field name, so several terms fit in one form.
 */
export function TermPicker({
  prefix = "",
  years,
  pick,
  onPick,
  existing,
  onPage = [],
  locked = false,
}: {
  prefix?: string;
  years: readonly string[];
  pick: TermPick;
  onPick: (pick: TermPick) => void;
  existing: readonly string[];
  /** Labels picked in the other rows. */
  onPage?: readonly string[];
  locked?: boolean;
}) {
  const whyNot = (academicYear: string, term: string) => {
    const label = pickedTerm({ academicYear, term })?.label;
    if (!label) return null;
    if (existing.includes(label)) return "already exists";
    return onPage.includes(label) ? "on this page" : null;
  };
  const choices = TERM_CHOICES.map(({ value, label }) => {
    const reason = whyNot(pick.academicYear, value);
    return { value, label: reason ? `${label}, ${reason}` : label, disabled: !!reason };
  });

  return (
    <div className="grid grid-cols-2 gap-3">
      {locked && (
        <>
          <input type="hidden" name={`${prefix}academicYear`} value={pick.academicYear} />
          <input type="hidden" name={`${prefix}term`} value={pick.term} />
        </>
      )}
      <Dropdown
        name={`${prefix}academicYear`}
        label="Academic year"
        required
        disabled={locked}
        options={years.map((year) => ({ value: year, label: year }))}
        value={pick.academicYear}
        onChange={(academicYear) => onPick({ academicYear, term: whyNot(academicYear, pick.term) ? "" : pick.term })}
      />
      <Dropdown
        name={`${prefix}term`}
        label="Term"
        required
        disabled={locked}
        options={choices}
        value={pick.term}
        onChange={(term) => onPick({ ...pick, term })}
      />
    </div>
  );
}

/** Learning dates, fee and courses of one term. */
export function TermFields({
  prefix = "",
  values,
  courses,
  feeHint,
}: {
  prefix?: string;
  values: TermFieldValues;
  courses: TermCourseOption[];
  feeHint: string;
}) {
  const chosen = new Set(values.courseIds);
  return (
    <>
      <div className="space-y-1">
        {/* Side by side while both fit whole, otherwise one under the other. */}
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[15rem] flex-1">
            <DateSelect name={`${prefix}startsOn`} label="Start date" years="term" required defaultValue={values.startsOn} />
          </div>
          <div className="min-w-[15rem] flex-1">
            <DateSelect name={`${prefix}endsOn`} label="End date" years="term" required defaultValue={values.endsOn} />
          </div>
        </div>
        <p className="text-12 text-faint">The first and last day of learning. The automatic registration times follow from them.</p>
      </div>

      <Field label="Fee (birr)" hint={feeHint}>
        <input
          name={`${prefix}fee`}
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
                  {locked && <input type="hidden" name={`${prefix}courseIds`} value={course.id} />}
                  <input
                    type="checkbox"
                    name={`${prefix}courseIds`}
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
    </>
  );
}
