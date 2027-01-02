import {
  addisInputs,
  dayInput,
  formatDay,
  isOpen,
  parseDate,
  parseFee,
  windowState,
  type StudentForm,
  type TermDates,
  type TermSurroundings,
  type TermWindow,
} from "@/lib/catalog-rules";
import { MONTH_NAMES, addisToday, addisYear, halfwayDay } from "@/lib/date-rules";
import { fail, ok, type Result } from "@/lib/result";

/**
 * Which term a term is, and the order of terms (decisions → Term dates and
 * order). An Admin picks an academic year and one of six terms; the site writes
 * the Populi label. Dates are calendar dates (UTC midnight), the way the
 * database returns them.
 */

/** What is picked: "2026-2027" and "Fall 3". */
export type TermPick = { academicYear: string; term: string };

/** The columns that say which term it is. */
export type TermLabel = { label: string; academicYear: string; season: string; seasonNumber: number };

/** The first and last day of the months in the term's label. */
export type PickedTerm = TermLabel & { firstDay: Date; lastDay: Date };

export type SavedTerm = TermDates & { label: string };

/** The six terms in the order they run. Spring and Summer fall in the second year. */
const TERMS = [
  { season: "Fall", seasonNumber: 1, months: [9, 10], secondYear: false },
  { season: "Fall", seasonNumber: 3, months: [11, 12], secondYear: false },
  { season: "Spring", seasonNumber: 1, months: [1, 2], secondYear: true },
  { season: "Spring", seasonNumber: 3, months: [3, 4], secondYear: true },
  { season: "Summer", seasonNumber: 1, months: [5, 6], secondYear: true },
  { season: "Summer", seasonNumber: 3, months: [7, 8], secondYear: true },
] as const;

const FIRST_ACADEMIC_YEAR = 2024;

/** "Fall 3": how a term is named inside its academic year. */
export const termName = (term: { season: string; seasonNumber: number }) => `${term.season} ${term.seasonNumber}`;

export const TERM_CHOICES = TERMS.map((term) => ({
  value: termName(term),
  label: `${termName(term)} (${term.months.join("-")})`,
}));

/** The term a pick stands for, with its label; null when it isn't one of the six terms of an academic year. */
export function pickedTerm({ academicYear, term }: TermPick): PickedTerm | null {
  const years = /^(\d{4})-(\d{4})$/.exec(academicYear);
  const found = TERMS.find((candidate) => termName(candidate) === term);
  if (!years || !found || Number(years[2]) !== Number(years[1]) + 1) return null;
  const year = Number(years[found.secondYear ? 2 : 1]);
  const [first, last] = found.months;
  return {
    label: `${academicYear}: ${term} (${first}-${last}/${year})`,
    academicYear,
    season: found.season,
    seasonNumber: found.seasonNumber,
    firstDay: new Date(Date.UTC(year, first - 1, 1)),
    lastDay: new Date(Date.UTC(year, last, 0)),
  };
}

/** Academic years offered, oldest first: 2024-2025 to the one starting next year. `keep` (a saved year) is always there. */
export function academicYears(now: Date, keep = ""): string[] {
  const count = addisYear(now) + 1 - FIRST_ACADEMIC_YEAR + 1;
  const years = Array.from({ length: count }, (_, index) => {
    const from = FIRST_ACADEMIC_YEAR + index;
    return `${from}-${from + 1}`;
  });
  return keep && !years.includes(keep) ? [...years, keep].sort() : years;
}

// ---------- Where a term stands today, and which of two is later ----------

/** A term's start date alone puts it in order: every term has one, and terms never overlap. */
export type TermStart = Pick<TermDates, "startsOn">;

/** True from the term's first day on (Addis Ababa time), whether or not registration is open. */
export const hasStarted = (term: TermStart, now: Date): boolean => term.startsOn <= addisToday(now);

/** True from the day after the term's last day (Addis Ababa time). */
export const hasEnded = (term: TermDates, now: Date): boolean => term.endsOn < addisToday(now);

/** For the "Current" / "Upcoming" tag on the student forms. The date is text (`YYYY-MM-DD`), so a saved form keeps it. */
export type TermStartInfo = { startsOn: string; started: boolean };
export const termStartInfo = (term: TermStart, now: Date): TermStartInfo => ({
  startsOn: dayInput(term.startsOn),
  started: hasStarted(term, now),
});

/** The same for the term a student is registered in; null once it is over, when neither tag is true. */
export const registeredTermStart = (term: TermDates, now: Date): TermStartInfo | null =>
  hasEnded(term, now) ? null : termStartInfo(term, now);

export type TermState = "open" | "current" | "upcoming" | "past";

/** Open while registration is open for either form; otherwise by the term's dates, the first and the last day included. */
export function termState(term: TermWindow, now: Date): TermState {
  if (isOpen(term, now)) return "open";
  if (!hasStarted(term, now)) return "upcoming";
  return hasEnded(term, now) ? "past" : "current";
}

/** Above 0 when `a` is the later term. */
export const compareTerms = (a: TermStart, b: TermStart): number => a.startsOn.getTime() - b.startsOn.getTime();

/**
 * Adds what the automatic opening times depend on besides the term's own columns. Give it every
 * term: the one just before (by start date) says when new students can start.
 */
export function withWindows<T extends TermDates & { termCourses: readonly unknown[] }>(terms: readonly T[]): (T & TermSurroundings)[] {
  const newestFirst = [...terms].sort((a, b) => compareTerms(b, a));
  return terms.map((term) => {
    const before = newestFirst.find((other) => compareTerms(other, term) < 0);
    return {
      ...term,
      previous: before ? { startsOn: before.startsOn, endsOn: before.endsOn } : null,
      hasCourses: term.termCourses.length > 0,
    };
  });
}

/** Student forms: open terms, soonest start first. */
export const soonestFirst = <T extends TermStart>(terms: readonly T[]): T[] => [...terms].sort(compareTerms);

/** Of these terms, the one that opens soonest for a form, and when; null when none is going to open. */
export function nextToOpen<T extends TermWindow>(terms: readonly T[], form: StudentForm, now: Date): { term: T; opensAt: Date } | null {
  const planned = soonestFirst(terms).flatMap((term) => {
    const window = windowState(term, form, now);
    return window.state === "scheduled" ? [{ term, opensAt: window.opensAt }] : [];
  });
  // Opening at the same moment: the sort keeps the term that starts first in front.
  return planned.sort((a, b) => a.opensAt.getTime() - b.opensAt.getTime())[0] ?? null;
}

/** The term a closed form names, and the day it opens in Addis Ababa, as text (`YYYY-MM-DD`). */
export type NextOpening = { label: string; opensOn: string };

/**
 * The term that opens soonest for a form, or null when none is going to. Give it only terms the
 * student could register for: `nextNewFormOpening` and `nextExistingOpening` do that.
 */
export function nextOpening(
  terms: readonly (TermWindow & { label: string })[],
  form: StudentForm,
  now: Date,
): NextOpening | null {
  const next = nextToOpen(terms, form, now);
  // The day in Addis Ababa: midnight there is still the day before in UTC.
  return next && { label: next.term.label, opensOn: addisInputs(next.opensAt).date };
}

/**
 * The two terms on Home: the last one that has started, and the one after it. In the days between two
 * terms the one that just ended stays until the next one starts. Before the first term there is only the
 * next one, and after the last term only that one. Not `enrollmentTerm`, which goes on at the halfway day.
 */
export function currentAndNext<T extends TermStart>(terms: readonly T[], now: Date): T[] {
  const inOrder = soonestFirst(terms);
  const started = inOrder.filter((term) => hasStarted(term, now)).length;
  return inOrder.slice(Math.max(0, started - 1), started + 1);
}

/** One group after the other; past terms newest first, every other group soonest first. */
function inGroups<T extends TermWindow>(terms: readonly T[], now: Date, groups: readonly TermState[]): T[] {
  const sorted = soonestFirst(terms);
  return groups.flatMap((group) => {
    const members = sorted.filter((term) => termState(term, now) === group);
    return group === "past" ? members.reverse() : members;
  });
}

/** Terms tab: what needs work now or next comes first. */
export const termsTabOrder = <T extends TermWindow>(terms: readonly T[], now: Date): T[] =>
  inGroups(terms, now, ["open", "current", "upcoming", "past"]);

/** Term filter of the student directory: terms with students come before upcoming ones. */
export const termFilterOrder = <T extends TermWindow>(terms: readonly T[], now: Date): T[] =>
  inGroups(terms, now, ["open", "current", "past", "upcoming"]);

/** Add past course history: terms that have started, newest first, so the current one leads. */
export const pastHistoryTerms = <T extends TermStart>(terms: readonly T[], now: Date): T[] =>
  soonestFirst(terms.filter((term) => hasStarted(term, now))).reverse();

/** A student's registrations by term, newest first. Never by when a row was added or edited. */
export const newestTermFirst = <T extends { term: TermStart }>(registrations: readonly T[]): T[] =>
  [...registrations].sort((a, b) => compareTerms(b.term, a.term));

/** The registration in the newest term, one that hasn't started included. */
export const latestRegistration = <T extends { term: TermStart }>(registrations: readonly T[]): T | null =>
  newestTermFirst(registrations)[0] ?? null;

// ---------- The term a new row opens with ----------

/** Every term of the given years, in the order they run. */
function termsOf(years: readonly string[]): (TermPick & { label: string; firstDay: Date; lastDay: Date })[] {
  return years.flatMap((academicYear) =>
    TERM_CHOICES.map(({ value: term }) => {
      const { label, firstDay, lastDay } = pickedTerm({ academicYear, term })!;
      return { academicYear, term, label, firstDay, lastDay };
    }),
  );
}

const pickOf = (found: TermPick | undefined): TermPick | null =>
  found ? { academicYear: found.academicYear, term: found.term } : null;

/** The first term after `after` whose label isn't in `taken`; null when the years offered end first. */
export function followingTerm(after: TermPick, taken: readonly string[], years: readonly string[]): TermPick | null {
  const terms = termsOf(years);
  const position = terms.findIndex((term) => term.academicYear === after.academicYear && term.term === after.term);
  return pickOf(terms.slice(position + 1).find((term) => !taken.includes(term.label)));
}

/**
 * The term New term opens with: the next missing one after the newest term
 * (null when that was the last one offered). With no terms, the one running
 * today by its label's months, or the one after it past the halfway day of
 * those months. The six terms cover the whole year, so that is simply the
 * first term whose halfway day hasn't passed.
 */
export function suggestedTerm(taken: readonly string[], now: Date): TermPick | null {
  const years = academicYears(now);
  const terms = termsOf(years);
  const newest = terms.filter((term) => taken.includes(term.label)).at(-1);
  if (newest) return followingTerm(newest, taken, years);
  const today = addisToday(now);
  return pickOf(terms.find((term) => halfwayDay(term.firstDay, term.lastDay) >= today));
}

// ---------- Checks ----------

/** Both the first and the last day count: two terms that share one day overlap. */
const shareADay = (a: TermDates, b: TermDates) => a.startsOn <= b.endsOn && b.startsOn <= a.endsOn;

/** e.g. "Nov–Dec 2026" */
function monthsText({ firstDay, lastDay }: PickedTerm): string {
  const month = (date: Date) => MONTH_NAMES[date.getUTCMonth()];
  return `${month(firstDay)}–${month(lastDay)} ${firstDay.getUTCFullYear()}`;
}

/** What's wrong with a term's own dates, or null. */
export function termDatesProblem(term: PickedTerm, dates: TermDates): string | null {
  if (dates.endsOn < dates.startsOn) return "The end date can't be before the start date.";
  if (!shareADay(dates, { startsOn: term.firstDay, endsOn: term.lastDay })) {
    return `These dates are outside this term's months (${monthsText(term)}). Check the month and the year.`;
  }
  return null;
}

/** Names the first of the other terms that shares a day with these dates, or null. */
export function overlapProblem(dates: TermDates, others: readonly SavedTerm[]): string | null {
  const other = others.find((candidate) => shareADay(dates, candidate));
  if (!other) return null;
  return `These dates overlap ${other.label}, which runs ${formatDay(other.startsOn)} – ${formatDay(other.endsOn)}.`;
}

export type TermRowInput = TermPick & { startsOn: string; endsOn: string; fee: string; courseIds: string[] };
export type CleanTerm = TermLabel & TermDates & { fee: number };

/** One row on its own, before comparing it with other terms. */
function readRow(row: TermRowInput, years: readonly string[]): Result<CleanTerm> {
  const term = years.includes(row.academicYear) ? pickedTerm(row) : null;
  if (!term) return fail("Choose the academic year and the term.");
  const startsOn = parseDate(row.startsOn, "start date");
  if (!startsOn.ok) return startsOn;
  const endsOn = parseDate(row.endsOn, "end date");
  if (!endsOn.ok) return endsOn;
  const dates = { startsOn: startsOn.value, endsOn: endsOn.value };
  const datesProblem = termDatesProblem(term, dates);
  if (datesProblem) return fail(datesProblem);
  const fee = parseFee(row.fee);
  if (!fee.ok) return fee;
  const { label, academicYear, season, seasonNumber } = term;
  return ok({ label, academicYear, season, seasonNumber, ...dates, fee: fee.value });
}

/**
 * Checks the terms on a page, top to bottom, against the saved terms and the
 * rows above them. `problems` has one message or null per row; use `terms`
 * only when every row is without a problem.
 */
export function checkTermRows(
  rows: readonly TermRowInput[],
  saved: readonly SavedTerm[],
  years: readonly string[],
): { problems: (string | null)[]; terms: CleanTerm[] } {
  const terms: CleanTerm[] = [];
  const labelsAbove: string[] = [];
  const problems = rows.map((row) => {
    const label = pickedTerm(row)?.label;
    if (label && saved.some((term) => term.label === label)) return "This term already exists.";
    if (label && labelsAbove.includes(label)) return "This term is on the page twice.";
    if (label) labelsAbove.push(label);
    const clean = readRow(row, years);
    if (!clean.ok) return clean.error;
    const overlap = overlapProblem(clean.value, [...saved, ...terms]);
    terms.push(clean.value);
    return overlap;
  });
  return { problems, terms };
}
