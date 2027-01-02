import { describe, expect, it } from "vitest";
import { HOME_COUNTING_FAILED, NOTHING_WAITS, homeLine, lineSentence, termDay, together, type WaitingKind } from "@/lib/home-rules";

/** Dashboard ticket 01: the words on Home. */

const now = new Date("2027-01-02T09:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("a line: the number, what waits, and since when", () => {
  it.each<[WaitingKind, string, string]>([
    ["receipts", "receipt to review", "receipts to review"],
    ["scholarships", "scholarship to decide", "scholarships to decide"],
    ["notTold", "student not told yet about their scholarship", "students not told yet about their scholarship"],
    ["lateResults", "warning about late results", "warnings about late results"],
    ["notPaid", "student hasn't paid yet", "students haven't paid yet"],
    ["temporaryPasswords", "staff member still has a temporary password", "staff members still have a temporary password"],
  ])("%s, for one and for more", (kind, one, more) => {
    const text = (count: number) => homeLine(kind, { count, oldest: null }, { href: "/x", now }).text;
    expect([1, 2, 21, 101].map(text)).toEqual([one, more, more, more]);
  });

  it("still to enroll names the term", () => {
    const text = (count: number) => homeLine("toEnroll", { count, oldest: ago(1) }, { href: "/x", now, term: { season: "Spring", seasonNumber: 1 } }).text;
    expect([text(1), text(4)]).toEqual(["student still to enroll on HSU in Spring 1", "students still to enroll on HSU in Spring 1"]);
  });

  /** Dashboard ticket 02. */
  it("results missing name the term, and say when it ended instead of how long the oldest waits", () => {
    const line = (count: number) =>
      homeLine("resultsMissing", { count, oldest: null }, { href: "/x", now, term: { season: "Fall", seasonNumber: 3 }, ended: day("2027-01-03") });
    expect(line(16)).toEqual({ count: 16, text: "results missing in Fall 3", note: "ended 3 Jan 2027", href: "/x" });
    expect(lineSentence(line(1))).toBe("1 result missing in Fall 3, ended 3 Jan 2027");
  });

  it("how long the oldest waits, in the words of the list; nothing where there is no time", () => {
    const line = (oldest: Date | null) => homeLine("receipts", { count: 3, oldest }, { href: "/payments", now });
    expect(line(ago(2))).toEqual({ count: 3, text: "receipts to review", note: "oldest waiting 2 days", href: "/payments" });
    expect(line(ago(1)).note).toBe("oldest waiting 1 day");
    expect(line(new Date(now.getTime() - 5000)).note).toBe("oldest waiting less than 1 minute");
    expect(line(null).note).toBeNull();
  });

  it("is one sentence for a screen reader", () => {
    expect(lineSentence(homeLine("receipts", { count: 3, oldest: ago(2) }, { href: "/payments", now }))).toBe("3 receipts to review, oldest waiting 2 days");
    expect(lineSentence(homeLine("temporaryPasswords", { count: 1, oldest: null }, { href: "/staff-accounts", now }))).toBe(
      "1 staff member still has a temporary password",
    );
  });
});

describe("the day next to a term, by the date in Addis Ababa", () => {
  const fall3 = { startsOn: day("2026-11-09"), endsOn: day("2027-01-03") };
  it.each([
    ["the last moment before it starts", "2026-11-08T20:59:59.999Z", "Starts 9 Nov"],
    ["its first day", "2026-11-08T21:00:00Z", "Ends 3 Jan"],
    ["its last day, until midnight", "2027-01-03T20:59:59.999Z", "Ends 3 Jan"],
    ["the day after", "2027-01-03T21:00:00Z", "Ended 3 Jan"],
  ])("%s", (_, at, text) => {
    expect(termDay(fall3, new Date(at))).toBe(text);
  });
});

describe("two lists in one number", () => {
  it("adds them up, and the oldest is the older of the two", () => {
    expect(together({ count: 2, oldest: ago(1) }, { count: 1, oldest: ago(3) })).toEqual({ count: 3, oldest: ago(3) });
    expect(together({ count: 0, oldest: null }, { count: 1, oldest: ago(3) })).toEqual({ count: 1, oldest: ago(3) });
    expect(together({ count: 0, oldest: null }, { count: 0, oldest: null })).toEqual({ count: 0, oldest: null });
  });
});

it("nothing waits, and numbers that couldn't be counted, are two different sentences", () => {
  expect(NOTHING_WAITS).toBe("Nothing is waiting right now.");
  expect(HOME_COUNTING_FAILED).toBe("The numbers can't be shown right now. Reload the page to try again.");
});
