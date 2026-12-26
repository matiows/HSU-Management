/**
 * Staff date dropdowns (day / month / year), decisions → D19. The three parts
 * travel as one `YYYY-MM-DD` field, so the server keeps reading one value.
 * Also the day arithmetic for term dates (today in Addis Ababa, halfway day).
 */

/** Each part is "" (not picked) or zero-padded: day "01"–"31", month "01"–"12", year "2026". */
export type DateParts = { day: string; month: string; year: string };
export type DatePart = keyof DateParts;
export type YearRange = "term" | "birth";

export const EMPTY_DATE: DateParts = { day: "", month: "", year: "" };
export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export const DAY_CHOICES = Array.from({ length: 31 }, (_, index) => String(index + 1).padStart(2, "0"));
export const MONTH_CHOICES = MONTH_NAMES.map((name, index) => ({ value: String(index + 1).padStart(2, "0"), name }));

const FIRST_TERM_YEAR = 2024;
const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The three parts as one field value: "" when none is picked, otherwise `YYYY-MM-DD` (blanks kept). */
export function joinDate({ day, month, year }: DateParts): string {
  return day || month || year ? `${year}-${month}-${day}` : "";
}

/** A field value back into its parts; anything that isn't `YYYY-MM-DD` (parts may be blank) is no date. */
export function splitDate(value: string): DateParts {
  const match = /^(\d{4})?-(\d{2})?-(\d{2})?$/.exec(value.trim());
  return match ? { year: match[1] ?? "", month: match[2] ?? "", day: match[3] ?? "" } : EMPTY_DATE;
}

function realDate({ day, month, year }: DateParts): boolean {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCFullYear() === Number(year) && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day);
}

/** True when the value is a complete date that exists. */
export function isRealDate(value: string): boolean {
  const parts = splitDate(value);
  return Boolean(parts.day && parts.month && parts.year) && realDate(parts);
}

/** The message to show under the dropdowns, or null when the date can be saved. */
export function dateProblem(parts: DateParts, { required }: { required: boolean }): string | null {
  const picked = [parts.day, parts.month, parts.year].filter(Boolean).length;
  if (picked === 0) return required ? "Pick the day, month and year." : null;
  if (picked < 3) return "Pick the day, month and year.";
  if (!realDate(parts)) return `${Number(parts.day)} ${MONTH_NAMES[Number(parts.month) - 1]} ${parts.year} isn't a real date.`;
  return null;
}

/** One dropdown changed. On an optional date the blank choice clears all three. */
export function pickDatePart(parts: DateParts, part: DatePart, value: string, { required }: { required: boolean }): DateParts {
  if (!value && !required) return EMPTY_DATE;
  return { ...parts, [part]: value };
}

/** The calendar year in Addis Ababa, so the server and the browser offer the same years. */
export function addisYear(now: Date): number {
  return new Date(now.getTime() + ADDIS_OFFSET_MS).getUTCFullYear();
}

/** Today's date in Addis Ababa, as a calendar date (UTC midnight, like a term's dates). */
export function addisToday(now: Date): Date {
  const addis = new Date(now.getTime() + ADDIS_OFFSET_MS);
  return new Date(Date.UTC(addis.getUTCFullYear(), addis.getUTCMonth(), addis.getUTCDate()));
}

/**
 * The middle day of a stretch of calendar dates: the first day plus half the
 * number of days, rounded down. Both the first and the last day count.
 */
export function halfwayDay(firstDay: Date, lastDay: Date): Date {
  const days = (lastDay.getTime() - firstDay.getTime()) / DAY_MS + 1;
  return new Date(firstDay.getTime() + Math.floor(days / 2) * DAY_MS);
}

/**
 * Years in the dropdown. Term dates: 2024 to this year + 2, oldest first. Date
 * of birth: 15 to 100 years ago, newest first. `keep` (a saved year) is always
 * offered, so an older date isn't lost when the form is saved again.
 */
export function yearChoices(range: YearRange, thisYear: number, keep = ""): string[] {
  const [from, to] = range === "term" ? [FIRST_TERM_YEAR, thisYear + 2] : [thisYear - 100, thisYear - 15];
  const years = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const kept = Number(keep);
  if (/^\d{4}$/.test(keep) && !years.includes(kept)) years.push(kept);
  years.sort((a, b) => (range === "term" ? a - b : b - a));
  return years.map(String);
}
