import { halfwayDay } from "@/lib/date-rules";
import { fail, ok, type Result } from "@/lib/result";

/** Fee for the very first term; later terms start from the last term's fee. */
export const DEFAULT_FEE = 1600;
const MAX_FEE = 1_000_000;
// Addis Ababa is UTC+3 all year (no daylight saving).
const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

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

// ---------- Fee and dates (which term a term is, and the order of terms: term-rules.ts) ----------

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

/** The opening and closing time an Admin has set. */
export type Window = { opensAt: Date | null; closesAt: Date | null };
/** First and last day of learning, as calendar dates. */
export type TermDates = { startsOn: Date; endsOn: Date };
/** Everything that decides whether a term is open: the Admin's times and the halfway day of its dates. */
export type TermWindow = Window & TermDates;

/** `closesAt` is when registration really closes, not only what an Admin set. */
export type WindowState =
  | { state: "open"; closesAt: Date }
  | { state: "scheduled"; opensAt: Date; closesAt: Date }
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
  // Closing at 11:59 PM means the end of the day, so the last minute still counts (as on the halfway day).
  if (what === "closing" && (minutes + 1) * MINUTE_MS === DAY_MS) return ok(endOfDay(day));
  return ok(new Date(day.getTime() + minutes * MINUTE_MS - ADDIS_OFFSET_MS));
}

/** The last moment of a calendar date in Addis Ababa; shown as 11:59 PM. */
const endOfDay = (day: Date) => new Date(day.getTime() + DAY_MS - 1 - ADDIS_OFFSET_MS);

export function windowProblem({ opensAt, closesAt }: Window): string | null {
  if (closesAt && !opensAt) return "Set an opening time before setting a closing time.";
  if (opensAt && closesAt && closesAt <= opensAt) return "The closing time must be after the opening time.";
  return null;
}

/** The last moment to register: the end of the halfway day of the term's dates. */
export const halfwayClosing = ({ startsOn, endsOn }: TermDates): Date => endOfDay(halfwayDay(startsOn, endsOn));

/** When registration really closes: the Admin's closing time or the halfway day, whichever is earlier. */
function closingMoment(term: TermWindow): Date {
  const halfway = halfwayClosing(term);
  return term.closesAt && term.closesAt < halfway ? term.closesAt : halfway;
}

export function windowState(term: TermWindow, now: Date): WindowState {
  const { opensAt } = term;
  const closesAt = closingMoment(term);
  if (!opensAt || closesAt <= now || closesAt <= opensAt) return { state: "closed" };
  if (opensAt > now) return { state: "scheduled", opensAt, closesAt };
  return { state: "open", closesAt };
}

const lastDayText = ({ startsOn, endsOn }: TermDates) => `${formatDay(halfwayDay(startsOn, endsOn))}, halfway through the term`;

/** Why a term can't be opened now, or null: its halfway day has passed. */
export function openNowProblem(term: TermDates, now: Date): string | null {
  return halfwayClosing(term) <= now ? `This term can't open any more: the last day to register was ${lastDayText(term)}.` : null;
}

/** What's wrong with an opening or closing time after the halfway day, or null. */
export function halfwayProblem(term: TermWindow): string | null {
  const halfway = halfwayClosing(term);
  const late = term.opensAt && term.opensAt >= halfway ? "opening" : term.closesAt && term.closesAt > halfway ? "closing" : null;
  return late && `The ${late} time is too late: the last day to register is ${lastDayText(term)}.`;
}

/** New dates that end registration before a scheduled opening: the message that refuses them, or null. */
export function openingAfterClosing(term: TermWindow, now: Date): string | null {
  const { opensAt } = term;
  const closesAt = closingMoment(term);
  if (!opensAt || opensAt <= now || opensAt < closesAt) return null;
  return `With these dates, registration closes on ${formatAddis(closesAt)}, before its scheduled opening on ${formatAddis(opensAt)}. Move the opening time first, then change the dates.`;
}

/** What new dates do to registration. `from` / `to`: when it closes with the old and the new dates. */
export type ClosingChange = { effect: "moves" | "closes" | "opens" | "stays_closed"; from: Date; to: Date };

/** How new dates move the real closing date; null when it stays the same or the term was never opened or scheduled. */
export function closingChange(before: TermWindow, after: TermWindow, now: Date): ClosingChange | null {
  const [from, to] = [closingMoment(before), closingMoment(after)];
  if (!after.opensAt || from.getTime() === to.getTime()) return null;
  const wasClosed = windowState(before, now).state === "closed";
  const { state } = windowState(after, now);
  if (state === "closed") return { effect: wasClosed ? "stays_closed" : "closes", from, to };
  return { effect: wasClosed && state === "open" ? "opens" : "moves", from, to };
}

/** Whether two terms take registrations at the same moment. A term that never opens has no window. */
export function windowsOverlap(a: TermWindow, b: TermWindow): boolean {
  const [aEnd, bEnd] = [closingMoment(a), closingMoment(b)];
  if (!a.opensAt || !b.opensAt || a.opensAt >= aEnd || b.opensAt >= bEnd) return false;
  return a.opensAt < bEnd && b.opensAt < aEnd;
}

/** "Open now": opens at this moment; a closing time still ahead is kept. */
export function openNowWindow(window: Window, now: Date): Window {
  return { opensAt: now, closesAt: window.closesAt && window.closesAt > now ? window.closesAt : null };
}

export function closeNowWindow(window: Window, now: Date): Window {
  return { opensAt: window.opensAt, closesAt: now };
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
  if (state.state === "open") return `Open until ${formatAddis(state.closesAt)}`;
  if (state.state === "scheduled") return `Opens on ${formatAddis(state.opensAt)}, closes ${formatAddis(state.closesAt)}`;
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
