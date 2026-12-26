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

// ---------- Fee and dates (which term a term is: term-rules.ts) ----------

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

/** A required calendar date from a date field, e.g. `what` = "start date". */
export function parseDate(raw: string, what: string): Result<Date> {
  const text = raw.trim();
  if (!text) return fail(`Enter the ${what}.`);
  const date = parseDay(text);
  return date ? ok(date) : fail(`Enter a valid ${what}.`);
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

type ListedTerm = Window & { startsOn: Date };

/** Open terms first, then scheduled ones, then the rest; each group newest first by start date. */
export function sortTermsForList<T extends ListedTerm>(terms: T[], now: Date): T[] {
  const newestFirst = [...terms].sort((a, b) => b.startsOn.getTime() - a.startsOn.getTime());
  const inState = (state: WindowState["state"]) => newestFirst.filter((term) => windowState(term, now).state === state);
  return [...inState("open"), ...inState("scheduled"), ...inState("closed")];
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

/** A calendar date as a date field's value. */
export function dayInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}
