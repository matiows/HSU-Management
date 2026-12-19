import { fail, ok, type Result } from "@/lib/result";

/** Fee for the very first term; later terms start from the last term's fee. */
export const DEFAULT_FEE = 1600;
const MAX_FEE = 1_000_000;
// Addis Ababa is UTC+3 all year (no daylight saving).
const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;

const collapse = (text: string) => text.trim().replace(/\s+/g, " ");

// ---------- Courses ----------

export type CourseInput = { code: string; nameAm: string; nameEn: string };

const CODE_SHAPE = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

export function cleanCourse(input: CourseInput): Result<CourseInput> {
  const code = input.code.trim().toUpperCase();
  const nameAm = collapse(input.nameAm);
  const nameEn = collapse(input.nameEn);
  if (!code) return fail("Enter the course code.");
  if (code.length > 30 || !CODE_SHAPE.test(code)) {
    return fail("Course codes may use only capital letters, digits and hyphens, e.g. HMA-ETHM-501.");
  }
  if (!nameAm) return fail("Enter the Amharic name.");
  if (nameAm.length > 100) return fail("Keep the Amharic name under 100 characters.");
  if (!nameEn) return fail("Enter the English name.");
  if (nameEn.length > 100) return fail("Keep the English name under 100 characters.");
  return ok({ code, nameAm, nameEn });
}

// ---------- Terms ----------

export type TermLabel = { label: string; academicYear: string; season: string; seasonNumber: number };

const LABEL_SHAPE = /^(\d{4})-(\d{4}): (\p{L}+) (\d{1,2}) \(([^()]+)\)$/u;

/** Checks the shape of a label pasted from Populi, e.g. "2026-2027: Fall 3 (11-12/2026)". */
export function parseTermLabel(raw: string): Result<TermLabel> {
  const label = collapse(raw);
  if (!label) return fail("Paste the term label from Populi.");
  const match = LABEL_SHAPE.exec(label);
  if (!match) {
    return fail(
      'That doesn\'t look like a Populi term label. Copy it exactly as Populi shows it, e.g. "2026-2027: Fall 3 (11-12/2026)".',
    );
  }
  const [, from, to, season, number] = match;
  if (Number(to) !== Number(from) + 1) return fail("The two years must follow each other, e.g. 2026-2027.");
  const seasonNumber = Number(number);
  if (seasonNumber < 1) return fail("The number after the season must be 1 or more.");
  return ok({ label, academicYear: `${from}-${to}`, season, seasonNumber });
}

export function parseFee(raw: string): Result<number> {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return fail("Enter the fee in whole birr, e.g. 1600.");
  const fee = Number(text);
  if (fee < 1) return fail("The fee must be above 0 birr.");
  if (fee > MAX_FEE) return fail("Check the fee: it looks too large.");
  return ok(fee);
}

function parseDay(text: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

/** A calendar date from a date field (blank = none). */
export function parseDate(raw: string, what: string): Result<Date | null> {
  const text = raw.trim();
  if (!text) return ok(null);
  const date = parseDay(text);
  return date ? ok(date) : fail(`Enter a valid ${what}.`);
}

export function termDatesProblem(startsOn: Date | null, endsOn: Date | null): string | null {
  if (startsOn && endsOn && endsOn < startsOn) return "The end date can't be before the start date.";
  return null;
}

// ---------- Opening window ----------

export type Window = { opensAt: Date | null; closesAt: Date | null };

export type WindowState =
  | { state: "open"; closesAt: Date | null }
  | { state: "scheduled"; opensAt: Date; closesAt: Date | null }
  | { state: "closed" };

export type Clock = { hour: string; minute: string; period: string };
/** A date field plus the hour (1–12) / minutes / AM-PM dropdowns, in Addis Ababa time. */
export type TimeInput = Clock & { date: string };

export const BLANK_TIME: TimeInput = { date: "", hour: "", minute: "", period: "" };
export const HOURS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
export const MINUTES = ["00", "15", "30", "45"];
export const PERIODS = ["AM", "PM"];

/** Used when a date is picked without a time: opening starts the day, closing ends it. */
export function defaultClock(what: "opening" | "closing"): Clock {
  return what === "opening" ? { hour: "12", minute: "00", period: "AM" } : { hour: "11", minute: "59", period: "PM" };
}

/** The minute choices, plus a saved minute that isn't one of them (e.g. from "Open now"). */
export function minuteChoices(selected: string): string[] {
  return selected && !MINUTES.includes(selected) ? [...MINUTES, selected].sort() : MINUTES;
}

function minutesOfDay({ hour, minute, period }: Clock): number | null {
  if (!/^(?:[1-9]|1[0-2])$/.test(hour) || !/^[0-5]\d$/.test(minute) || !PERIODS.includes(period)) return null;
  return ((Number(hour) % 12) + (period === "PM" ? 12 : 0)) * 60 + Number(minute);
}

/** The moment an Addis Ababa date and 12-hour time stand for (no date = none). */
export function parseAddisTime(input: TimeInput, what: "opening" | "closing"): Result<Date | null> {
  const dayText = input.date.trim();
  const clock = { hour: input.hour.trim(), minute: input.minute.trim(), period: input.period.trim() };
  const clockGiven = Boolean(clock.hour || clock.minute || clock.period);
  if (!dayText) return clockGiven ? fail(`Choose a date for the ${what} time.`) : ok(null);
  const day = parseDay(dayText);
  if (!day) return fail(`Enter a valid ${what} date.`);
  const minutes = minutesOfDay(clockGiven ? clock : defaultClock(what));
  if (minutes === null) return fail(`Choose the hour, minutes and AM or PM for the ${what} time.`);
  return ok(new Date(day.getTime() + minutes * 60_000 - ADDIS_OFFSET_MS));
}

export function windowProblem({ opensAt, closesAt }: Window): string | null {
  if (closesAt && !opensAt) return "Set an opening time before setting a closing time.";
  if (opensAt && closesAt && closesAt <= opensAt) return "The closing time must be after the opening time.";
  return null;
}

export function windowState({ opensAt, closesAt }: Window, now: Date): WindowState {
  if (!opensAt || (closesAt && closesAt <= now)) return { state: "closed" };
  if (opensAt > now) return { state: "scheduled", opensAt, closesAt };
  return { state: "open", closesAt };
}

/** Whether two opening windows share any moment. A term without an opening time has no window. */
export function windowsOverlap(a: Window, b: Window): boolean {
  if (!a.opensAt || !b.opensAt) return false;
  const aEnd = a.closesAt?.getTime() ?? Infinity;
  const bEnd = b.closesAt?.getTime() ?? Infinity;
  return a.opensAt.getTime() < bEnd && b.opensAt.getTime() < aEnd;
}

/** "Open now": opens at this moment; a closing time still ahead is kept. */
export function openNowWindow(window: Window, now: Date): Window {
  return { opensAt: now, closesAt: window.closesAt && window.closesAt > now ? window.closesAt : null };
}

export function closeNowWindow(window: Window, now: Date): Window {
  return { opensAt: window.opensAt, closesAt: now };
}

// ---------- Terms list order ----------

type ListedTerm = Window & Omit<TermLabel, "label"> & { startsOn: Date | null; createdAt: Date };

/** Seasons in the order they run inside one academic year; an unknown one goes before them. */
const SEASONS = ["fall", "spring", "summer"];
const seasonRank = (term: ListedTerm) => SEASONS.indexOf(term.season.toLowerCase());

/** Negative when the label of `a` is newer: year, season, number, then newest added. */
function newerLabelFirst(a: ListedTerm, b: ListedTerm): number {
  if (a.academicYear !== b.academicYear) return a.academicYear > b.academicYear ? -1 : 1;
  return (
    seasonRank(b) - seasonRank(a) || b.seasonNumber - a.seasonNumber || b.createdAt.getTime() - a.createdAt.getTime()
  );
}

/**
 * Terms with a start date go by that date, terms without one by their label.
 * The two sorted lists are then merged by label: comparing pairs by date or
 * label in one sort could contradict itself (a before b before c before a).
 */
function newestFirst<T extends ListedTerm>(terms: T[]): T[] {
  const dated = terms
    .filter((term) => term.startsOn)
    .sort((a, b) => b.startsOn!.getTime() - a.startsOn!.getTime() || newerLabelFirst(a, b));
  const undated = terms.filter((term) => !term.startsOn).sort(newerLabelFirst);
  const merged: T[] = [];
  while (dated.length > 0 && undated.length > 0) {
    merged.push((newerLabelFirst(dated[0], undated[0]) < 0 ? dated : undated).shift()!);
  }
  return [...merged, ...dated, ...undated];
}

/** Open terms first, then scheduled ones, then the rest; each group newest first. */
export function sortTermsForList<T extends ListedTerm>(terms: T[], now: Date): T[] {
  const inState = (state: WindowState["state"]) => terms.filter((term) => windowState(term, now).state === state);
  return [...newestFirst(inState("open")), ...newestFirst(inState("scheduled")), ...newestFirst(inState("closed"))];
}

// ---------- Display ----------

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** e.g. "15 Dec 2026, 9:00 AM" in Addis Ababa time. */
export function formatAddis(date: Date): string {
  const { hour, minute, period } = addisInputs(date);
  return `${formatDay(new Date(date.getTime() + ADDIS_OFFSET_MS))}, ${hour}:${minute} ${period}`;
}

/** A calendar date (stored without a time), e.g. "15 Dec 2026". */
export function formatDay(date: Date): string {
  return dayFormat.format(date);
}

export function describeWindow(state: WindowState): string {
  if (state.state === "open") return state.closesAt ? `Open until ${formatAddis(state.closesAt)}` : "Open";
  if (state.state === "scheduled") {
    const closes = state.closesAt ? `, closes ${formatAddis(state.closesAt)}` : "";
    return `Opens on ${formatAddis(state.opensAt)}${closes}`;
  }
  return "Closed";
}

/** Values for the date field and the time dropdowns, in Addis Ababa time. */
export function addisInputs(date: Date | null): TimeInput {
  if (!date) return BLANK_TIME;
  const addis = new Date(date.getTime() + ADDIS_OFFSET_MS);
  const hours = addis.getUTCHours();
  return {
    date: addis.toISOString().slice(0, 10),
    hour: String(hours % 12 || 12),
    minute: String(addis.getUTCMinutes()).padStart(2, "0"),
    period: hours < 12 ? "AM" : "PM",
  };
}

export function dayInput(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}
