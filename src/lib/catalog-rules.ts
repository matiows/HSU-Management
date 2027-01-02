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

/** The two student forms. Each opens at its own time; both close together. */
export type StudentForm = "new" | "existing";
export const STUDENT_FORMS: readonly StudentForm[] = ["new", "existing"];
export const FORM_STUDENTS: Record<StudentForm, string> = { new: "new students", existing: "existing students" };

/**
 * Opening times an Admin has set. `opensAt` is one time for both forms ("Open now"; also every
 * time saved before each form had its own); the other two are for one form and count while
 * `opensAt` is empty. Read them with `adminOpening`, write them with `openingColumns`.
 */
export type OpeningColumns = { opensAt: Date | null; newOpensAt: Date | null; existingOpensAt: Date | null };
/** Everything an Admin has set. With `opensAutomatically`, a form without an opening time opens by itself. */
export type Window = OpeningColumns & { closesAt: Date | null; opensAutomatically: boolean };
/** First and last day of learning, as calendar dates. */
export type TermDates = { startsOn: Date; endsOn: Date };
/** What the automatic opening times also depend on; `withWindows` (term-rules.ts) fills it in. */
export type TermSurroundings = {
  /** The term just before this one by start date; null for the first term. */
  previous: TermDates | null;
  hasCourses: boolean;
};
/** Everything that decides whether a term is open. */
export type TermWindow = Window & TermDates & TermSurroundings;

/** For one form. `closesAt` is when registration really closes, not only what an Admin set. */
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

/** The moment an Addis Ababa date and 12-hour time stand for (no date = none). `whose` ends the messages, e.g. " for new students". */
export function parseAddisTime(input: TimeInput, what: "opening" | "closing", whose = ""): Result<Date | null> {
  const dayText = input.date.trim();
  const clock = { hour: input.hour.trim(), minute: input.minute.trim(), period: input.period.trim() };
  const clockGiven = Boolean(clock.hour || clock.minute || clock.period);
  if (!dayText) return clockGiven ? fail(`Choose a date for the ${what} time${whose}.`) : ok(null);
  const day = parseDay(dayText);
  if (!day) return fail(`Enter a valid ${what} date${whose}.`);
  const minutes = minutesOfDay(clockGiven ? clock : defaultClock(what));
  if (minutes === null) return fail(`Choose the hour, minutes and AM or PM for the ${what} time${whose}.`);
  // Closing at 11:59 PM means the end of the day, so the last minute still counts (as on the halfway day).
  if (what === "closing" && (minutes + 1) * MINUTE_MS === DAY_MS) return ok(endOfDay(day));
  return ok(new Date(day.getTime() + minutes * MINUTE_MS - ADDIS_OFFSET_MS));
}

/** Midnight in Addis Ababa at the start of a calendar date, and the last moment of it (shown as 11:59 PM). */
const startOfDay = (day: Date) => new Date(day.getTime() - ADDIS_OFFSET_MS);
const endOfDay = (day: Date) => new Date(startOfDay(day).getTime() + DAY_MS - 1);
const addDays = (day: Date, days: number) => new Date(day.getTime() + days * DAY_MS);

/** Existing students can register this many days before the term starts. */
const EXISTING_OPENS_DAYS_BEFORE = 7;

/** The opening time an Admin has set for a form, or null. */
export const adminOpening = (window: OpeningColumns, form: StudentForm): Date | null =>
  window.opensAt ?? (form === "new" ? window.newOpensAt : window.existingOpensAt);

/** How two opening times are stored: as one when both forms open at the same moment. */
export function openingColumns(times: Record<StudentForm, Date | null>): OpeningColumns {
  return times.new && times.new.getTime() === times.existing?.getTime()
    ? { opensAt: times.new, newOpensAt: null, existingOpensAt: null }
    : { opensAt: null, newOpensAt: times.new, existingOpensAt: times.existing };
}

/** Why a term can't open by itself even when it may, or null. */
export function whyNotAutomatic({ previous, hasCourses }: TermSurroundings): "no_courses" | "no_previous_term" | null {
  if (!hasCourses) return "no_courses";
  return previous ? null : "no_previous_term";
}

/**
 * When a form opens by itself (owner, 26 Dec 2026), or null: new students the day after the
 * previous term's halfway day, whether or not that term was closed early; existing students a
 * week before this term starts. Never stored, so it follows when any of those dates change.
 */
export function automaticOpening(term: TermDates & TermSurroundings, form: StudentForm): Date | null {
  if (whyNotAutomatic(term) || !term.previous) return null;
  if (form === "existing") return startOfDay(addDays(term.startsOn, -EXISTING_OPENS_DAYS_BEFORE));
  return startOfDay(addDays(halfwayDay(term.previous.startsOn, term.previous.endsOn), 1));
}

export type Opening = { at: Date; automatic: boolean };

/** When a form opens: the Admin's time, else the automatic one; null when it doesn't open. */
export function opening(term: TermWindow, form: StudentForm): Opening | null {
  const set = adminOpening(term, form);
  if (set) return { at: set, automatic: false };
  const automatic = term.opensAutomatically ? automaticOpening(term, form) : null;
  return automatic && { at: automatic, automatic: true };
}

/** The last moment to register: the end of the halfway day of the term's dates. */
export const halfwayClosing = ({ startsOn, endsOn }: TermDates): Date => endOfDay(halfwayDay(startsOn, endsOn));

/** When registration really closes: the Admin's closing time or the halfway day, whichever is earlier. */
export function closingMoment(term: TermWindow): Date {
  const halfway = halfwayClosing(term);
  return term.closesAt && term.closesAt < halfway ? term.closesAt : halfway;
}

/** The one place "open" is decided, for the form that asks. Staff pages ask `isOpen`. */
export function windowState(term: TermWindow, form: StudentForm, now: Date): WindowState {
  const opensAt = opening(term, form)?.at;
  const closesAt = closingMoment(term);
  if (!opensAt || closesAt <= now || closesAt <= opensAt) return { state: "closed" };
  if (opensAt > now) return { state: "scheduled", opensAt, closesAt };
  return { state: "open", closesAt };
}

/** Whether a term is open for at least one of the forms. */
export const isOpen = (term: TermWindow, now: Date): boolean =>
  STUDENT_FORMS.some((form) => windowState(term, form, now).state === "open");

/** Whether no form is open or going to open. */
export const isClosed = (term: TermWindow, now: Date): boolean =>
  STUDENT_FORMS.every((form) => windowState(term, form, now).state === "closed");

// ---------- Checks on what an Admin changes ----------

const sameMoment = (a: Date | null, b: Date | null) => a?.getTime() === b?.getTime();

/**
 * What's wrong with a new closing time or new opening times, or null. A closing time that was
 * already before an opening (after "Close now") is left alone, so the rest can still be changed.
 */
export function windowProblem(term: TermWindow, saved: TermWindow): string | null {
  const { closesAt } = term;
  if (!closesAt) return null;
  const closingChanges = !sameMoment(closesAt, saved.closesAt);
  const openings = STUDENT_FORMS.map((form) => ({ form, opens: opening(term, form) }));
  if (closingChanges && openings.every(({ opens }) => !opens)) return "Set an opening time before setting a closing time.";
  const late = openings.find(
    ({ form, opens }) =>
      opens &&
      closesAt <= opens.at &&
      (closingChanges || (!opens.automatic && !sameMoment(opens.at, adminOpening(saved, form)))),
  );
  if (!late) return null;
  if (term.opensAt) return "The closing time must be after the opening time.";
  return `The closing time must be after the opening time for ${FORM_STUDENTS[late.form]} (${formatAddis(late.opens!.at)}).`;
}

const lastDayText = ({ startsOn, endsOn }: TermDates) => `${formatDay(halfwayDay(startsOn, endsOn))}, halfway through the term`;

/** Why a term can't be opened now, or null: its halfway day has passed. */
export function openNowProblem(term: TermDates, now: Date): string | null {
  return halfwayClosing(term) <= now ? `This term can't open any more: the last day to register was ${lastDayText(term)}.` : null;
}

/** What's wrong with an opening or closing time after the halfway day, or null. */
export function halfwayProblem(term: Window & TermDates): string | null {
  const halfway = halfwayClosing(term);
  const lateForm = STUDENT_FORMS.find((form) => (adminOpening(term, form) ?? 0) >= halfway);
  if (!lateForm && !(term.closesAt && term.closesAt > halfway)) return null;
  const late = !lateForm ? "closing time" : term.opensAt ? "opening time" : `opening time for ${FORM_STUDENTS[lateForm]}`;
  return `The ${late} is too late: the last day to register is ${lastDayText(term)}.`;
}

/**
 * New dates that end registration before an opening an Admin scheduled: the message that refuses
 * them, or null. Automatic openings move with the dates, so they always come first.
 */
export function openingAfterClosing(term: Window & TermDates, now: Date): string | null {
  const halfway = halfwayClosing(term);
  const stranded = STUDENT_FORMS.map((form) => adminOpening(term, form)).find(
    (opensAt) => opensAt && opensAt > now && opensAt >= halfway && !(term.closesAt && term.closesAt <= opensAt),
  );
  return stranded
    ? `With these dates, registration closes on ${formatAddis(halfway)}, before its scheduled opening on ${formatAddis(stranded)}. Move the opening time first, then change the dates.`
    : null;
}

/** What new dates do to registration. `from` / `to`: when it closes with the old and the new dates. */
export type ClosingChange = {
  /** `opens`: closed now, open once saved. `opens_early`: was going to open later, open once saved. */
  effect: "moves" | "closes" | "opens" | "opens_early" | "stays_closed";
  from: Date;
  to: Date;
};

/** How new dates move the real closing date; null when it stays the same or the term has no opening time. */
export function closingChange(before: TermWindow, after: TermWindow, now: Date): ClosingChange | null {
  const [from, to] = [closingMoment(before), closingMoment(after)];
  if (STUDENT_FORMS.every((form) => !opening(after, form)) || sameMoment(from, to)) return null;
  const wasClosed = isClosed(before, now);
  if (isClosed(after, now)) return { effect: wasClosed ? "stays_closed" : "closes", from, to };
  if (isOpen(before, now) || !isOpen(after, now)) return { effect: "moves", from, to };
  return { effect: wasClosed ? "opens" : "opens_early", from, to };
}

/** The forms two terms take registrations with at the same moment. */
export function overlappingForms(a: TermWindow, b: TermWindow): StudentForm[] {
  const [aEnd, bEnd] = [closingMoment(a), closingMoment(b)];
  return STUDENT_FORMS.filter((form) => {
    const [aOpens, bOpens] = [opening(a, form)?.at, opening(b, form)?.at];
    // A form that never opens, or only after its closing, has no window.
    if (!aOpens || !bOpens || aOpens >= aEnd || bOpens >= bEnd) return false;
    return aOpens < bEnd && bOpens < aEnd;
  });
}

/** "Open now": opens both forms at this moment; a closing time still ahead is kept. */
export function openNowWindow(window: Window, now: Date): OpeningColumns & Pick<Window, "closesAt"> {
  return {
    ...openingColumns({ new: now, existing: now }),
    closesAt: window.closesAt && window.closesAt > now ? window.closesAt : null,
  };
}

/** "Close now": the closing time is for both forms, so neither opens (again) after it. */
export function closeNowWindow(window: Window, now: Date): OpeningColumns & Pick<Window, "closesAt"> {
  const { opensAt, newOpensAt, existingOpensAt } = window;
  return { opensAt, newOpensAt, existingOpensAt, closesAt: now };
}

// ---------- Display ----------

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** The day a moment falls on in Addis Ababa, e.g. "15 Dec 2026". */
export const formatAddisDay = (date: Date) => formatDay(new Date(date.getTime() + ADDIS_OFFSET_MS));

/** e.g. "15 Dec 2026, 9:00 AM" in Addis Ababa time. */
export function formatAddis(date: Date): string {
  const { hour, minute, period } = addisInputs(date);
  return `${formatAddisDay(date)}, ${hour}:${minute} ${period}`;
}

/** The day a moment falls on in Addis Ababa, without the year, e.g. "15 Dec". */
export function formatAddisDayMonth(date: Date): string {
  return formatAddisDay(date).replace(/ \d+$/, "");
}

/** A calendar date (stored without a time), e.g. "15 Dec 2026". */
export function formatDay(date: Date): string {
  return dayFormat.format(date);
}

/** The same without the year, e.g. "15 Dec". */
export const formatDayMonth = (date: Date) => formatDay(date).replace(/ \d+$/, "");

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

const WHY_NOT = { no_courses: "this term has no courses", no_previous_term: "there is no term before this one" };

/** Why a term can't open by itself, for staff; null when it can. */
export function whyNotText(term: TermSurroundings): string | null {
  const reason = whyNotAutomatic(term);
  return reason && WHY_NOT[reason];
}

/** When a form opens, or that it doesn't, and who or what decided that. */
export function describeOpening(term: TermWindow, form: StudentForm): { time: string; how: string } {
  const opens = opening(term, form);
  if (!opens) {
    return {
      time: "Doesn't open by itself",
      how: term.opensAutomatically ? capital(whyNotText(term)!) : "Automatic opening is off",
    };
  }
  const time = formatAddis(opens.at);
  // After "Close now", or a closing time that comes first.
  if (closingMoment(term) <= opens.at) return { time: "Doesn't open", how: `Registration closes before ${time}` };
  return { time, how: opens.automatic ? "Automatic" : "Set by an Admin" };
}

/** When both forms close, and who or what decided that. */
export function describeClosing(term: TermWindow): { time: string; how: string } {
  const byAdmin = term.closesAt && term.closesAt < halfwayClosing(term);
  return { time: formatAddis(closingMoment(term)), how: byAdmin ? "Set by an Admin" : "Halfway through the term" };
}

/** Who can register for a term and until when, and who can start later. */
export function describeRegistration(term: TermWindow, now: Date): string {
  const open: StudentForm[] = [];
  const later: { form: StudentForm; opensAt: Date }[] = [];
  for (const form of STUDENT_FORMS) {
    const state = windowState(term, form, now);
    if (state.state === "open") open.push(form);
    if (state.state === "scheduled") later.push({ form, opensAt: state.opensAt });
  }
  later.sort((a, b) => a.opensAt.getTime() - b.opensAt.getTime());
  const closes = formatAddis(closingMoment(term));

  if (open.length === 2) return `Open until ${closes}`;
  if (open.length === 1) {
    const who = FORM_STUDENTS[open[0]];
    if (later.length === 0) return `Open for ${who} only until ${closes}`;
    return `Open for ${who} until ${closes}. ${capital(FORM_STUDENTS[later[0].form])} can start on ${formatAddis(later[0].opensAt)}`;
  }
  if (later.length === 0) return "Closed";
  if (later.length === 1) return `Opens on ${formatAddis(later[0].opensAt)} for ${FORM_STUDENTS[later[0].form]} only, closes ${closes}`;
  if (sameMoment(later[0].opensAt, later[1].opensAt)) return `Opens on ${formatAddis(later[0].opensAt)}, closes ${closes}`;
  const times = later.map(({ form, opensAt }) => `${formatAddis(opensAt)} for ${FORM_STUDENTS[form]}`);
  return `Opens on ${times.join(" and ")}, closes ${closes}`;
}

/**
 * The same for the list of terms, as short as it can be: only the opening days while a term opens
 * later. Times and the closing date are on the term's own page (`describeRegistration`).
 */
export function describeRegistrationShort(term: TermWindow, now: Date): string {
  const [forNew, forExisting] = STUDENT_FORMS.map((form) => {
    const state = windowState(term, form, now);
    return state.state === "scheduled" ? formatAddisDay(state.opensAt) : state.state;
  });
  if (forNew !== forExisting) return `New ${forNew} · Existing ${forExisting}`;
  return forNew === "open" || forNew === "closed" ? capital(forNew) : `Opens ${forNew}`;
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
