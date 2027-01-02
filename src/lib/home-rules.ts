import { formatDay, formatDayMonth, type TermDates } from "@/lib/catalog-rules";
import { waitedText } from "@/lib/payment-rules";
import { hasEnded, hasStarted, termName } from "@/lib/term-rules";

/** The words on staff's Home (dashboard): what waits, and how long the oldest has. Pure. */

/** What waits in a list. `oldest`: since when the one that waits longest does; null when nothing waits. */
export type Waiting = { count: number; oldest: Date | null };

/** Two lists in one number. */
export function together(...lists: Waiting[]): Waiting {
  const oldest = lists.flatMap(({ oldest }) => oldest ?? []).sort((a, b) => a.getTime() - b.getTime());
  return { count: lists.reduce((sum, { count }) => sum + count, 0), oldest: oldest[0] ?? null };
}

/** What stands after the number: for 1, and for more. Those that end in "in" go on with the term. */
const WORDS = {
  receipts: ["receipt to review", "receipts to review"],
  scholarships: ["scholarship to decide", "scholarships to decide"],
  notTold: ["student not told yet about their scholarship", "students not told yet about their scholarship"],
  toEnroll: ["student still to enroll on HSU in", "students still to enroll on HSU in"],
  resultsMissing: ["result missing in", "results missing in"],
  lateResults: ["warning about late results", "warnings about late results"],
  notPaid: ["student hasn't paid yet", "students haven't paid yet"],
  temporaryPasswords: ["staff member still has a temporary password", "staff members still have a temporary password"],
} as const;

export type WaitingKind = keyof typeof WORDS;

/** One line on Home. `note`: how long the oldest has waited, or when the term ended; null where there is no time to tell. */
export type HomeLine = { count: number; text: string; note: string | null; href: string };

export function homeLine(
  kind: WaitingKind,
  { count, oldest }: Waiting,
  { href, now, term, ended }: { href: string; now: Date; term?: { season: string; seasonNumber: number }; ended?: Date },
): HomeLine {
  const words = WORDS[kind][count === 1 ? 0 : 1];
  return {
    count,
    text: term ? `${words} ${termName(term)}` : words,
    // With the year: a term can have ended last year, and terms have the same name every year.
    note: ended ? `ended ${formatDay(ended)}` : oldest && `oldest waiting ${waitedText(oldest, now)}`,
    href,
  };
}

/** The line as one sentence, for a screen reader. */
export const lineSentence = ({ count, text, note }: Pick<HomeLine, "count" | "text" | "note">): string =>
  note ? `${count} ${text}, ${note}` : `${count} ${text}`;

/** "Ends 3 Jan" through the last day, then "Ended 3 Jan"; "Starts 4 Jan" before the first one. */
export function termDay(term: TermDates, now: Date): string {
  if (!hasStarted(term, now)) return `Starts ${formatDayMonth(term.startsOn)}`;
  return `${hasEnded(term, now) ? "Ended" : "Ends"} ${formatDayMonth(term.endsOn)}`;
}

export const NOTHING_WAITS = "Nothing is waiting right now.";
export const HOME_COUNTING_FAILED = "The numbers can't be shown right now. Reload the page to try again.";
