import { describe, expect, it } from "vitest";
import type { Window } from "@/lib/catalog-rules";
import {
  createQuestion,
  deleteQuestion,
  openingLines,
  questionKey,
  questionText,
  scheduleQuestion,
  updateQuestion,
  type PlannedTerm,
  type SaveQuestion,
} from "@/lib/save-question-rules";

// Auto-opening ticket 03 (owner, 26 Dec 2026): no save opens registration by its automatic time,
// or moves another term's automatic opening, without asking the Admin first.

const at = (iso: string) => new Date(iso);
/** 12:00 AM in Addis Ababa on a day. */
const midnight = (day: string) => new Date(at(day).getTime() - 3 * 3_600_000);
const endOf = (day: string) => new Date(midnight(day).getTime() + 86_400_000 - 1);

const AUTOMATIC: Window = { opensAt: null, newOpensAt: null, existingOpensAt: null, closesAt: null, opensAutomatically: true };
const term = (id: string, label: string, startsOn: string, endsOn: string, overrides: Partial<PlannedTerm> = {}): PlannedTerm => ({
  ...AUTOMATIC,
  id,
  label: `2026-2027: ${label}`,
  startsOn: at(startsOn),
  endsOn: at(endsOn),
  termCourses: ["course"],
  ...overrides,
});

const SPRING_3 = "2026-2027: Spring 3 (3-4/2027)";
const SUMMER_1 = "2026-2027: Summer 1 (5-6/2027)";
/** Spring 1 is opened by an Admin, the others by themselves: Spring 3 on 2 and 22 Feb, Summer 1 on 30 Mar and 26 Apr. */
const spring1 = term("spring1", "Spring 1 (1-2/2027)", "2027-01-04", "2027-02-28", { opensAutomatically: false });
const spring3 = term("spring3", "Spring 3 (3-4/2027)", "2027-03-01", "2027-04-25");
const summer1 = term("summer1", "Summer 1 (5-6/2027)", "2027-05-03", "2027-06-27");
const summer3 = term("summer3", "Summer 3 (7-8/2027)", "2027-06-28", "2027-08-22");
const ALL = [spring1, spring3, summer1, summer3];

const JAN_10 = at("2027-01-10T09:00:00Z");
const FEB_10 = at("2027-02-10T09:00:00Z");
const FEB_25 = at("2027-02-25T09:00:00Z");

const changed = (terms: PlannedTerm[], id: string, change: Partial<PlannedTerm>) =>
  terms.map((candidate) => (candidate.id === id ? { ...candidate, ...change } : candidate));
const dates = (startsOn: string, endsOn: string) => ({ startsOn: at(startsOn), endsOn: at(endsOn) });
const update = (id: string, change: Partial<PlannedTerm>, now: Date, terms = ALL) =>
  updateQuestion(terms, changed(terms, id, change), id, now);
const schedule = (id: string, change: Partial<PlannedTerm>, now: Date, terms = ALL) =>
  scheduleQuestion(terms, changed(terms, id, change), id, now);
const remove = (id: string, now: Date, terms = ALL) => deleteQuestion(terms, terms.filter((other) => other.id !== id), now);

/** What the Admin reads, as plain text. */
function read(question: SaveQuestion | null, save = { verb: "Save", plain: "Save changes" }) {
  if (!question) return null;
  const { title, lines, confirm } = questionText(question, save);
  return [title, ...lines.map(({ term: name, text }) => (name ? `${name} ${text}` : text)), confirm];
}
const deleted = (question: SaveQuestion) =>
  openingLines(question.openings, "this term is deleted").map(({ term: name, text }) => `${name} ${text}`);
const CREATE = { verb: "Create", plain: "Create term" };

describe("new dates that move the next term's opening", () => {
  const SHORTER = dates("2027-03-01", "2027-04-11");

  it("name that term with its old and new date, in the same question as the closing date", () => {
    const question = update("spring3", SHORTER, JAN_10);
    expect(question).toEqual({
      closing: { effect: "moves", from: endOf("2027-03-29"), to: endOf("2027-03-22") },
      openings: [{ label: SUMMER_1, form: "new", effect: "moves", from: midnight("2027-03-30"), to: midnight("2027-03-23") }],
      overlaps: [],
    });
    expect(read(question)).toEqual([
      "Change the registration dates?",
      "With these dates, registration closes on 22 Mar 2027, 11:59 PM instead of 29 Mar 2027, 11:59 PM.",
      `${SUMMER_1} opens for new students on 23 Mar 2027 instead of 30 Mar 2027.`,
      "Save changes",
    ]);
  });

  it("ask also when the term that changes has no opening itself", () => {
    const closed = changed(ALL, "spring3", { opensAutomatically: false });
    expect(read(update("spring3", SHORTER, JAN_10, closed))).toEqual([
      "Change when another term opens?",
      `${SUMMER_1} opens for new students on 23 Mar 2027 instead of 30 Mar 2027.`,
      "Save changes",
    ]);
  });

  it("say when the next term opens right away, and this one closes", () => {
    expect(read(update("spring3", SHORTER, at("2027-03-25T09:00:00Z")))).toEqual([
      "Change registration now?",
      "With these dates, the closing date is 22 Mar 2027, 11:59 PM instead of 29 Mar 2027, 11:59 PM. That has passed, so registration closes as soon as you save.",
      `${SUMMER_1} opens for new students as soon as you save: its opening date moves from 30 Mar 2027 to 23 Mar 2027.`,
      "Save changes",
    ]);
  });

  it("say when the next term is no longer open", () => {
    // 30 Mar: Summer 1 has just opened for new students. Spring 3 now ends a week later.
    expect(read(update("spring3", dates("2027-03-01", "2027-05-02"), at("2027-03-30T09:00:00Z")))).toEqual([
      "Change registration now?",
      "This term opens for new and existing students as soon as you save: its automatic opening dates are 2 Feb 2027 and 22 Feb 2027.",
      `${SUMMER_1} closes for new students as soon as you save: its opening date moves from 30 Mar 2027 to 2 Apr 2027.`,
      "With these dates, registration closes on 1 Apr 2027, 11:59 PM instead of 29 Mar 2027, 11:59 PM.",
      "Save changes",
    ]);
  });

  it("no question when no opening changes", () => {
    const notAsked = (terms: PlannedTerm[], now: Date) => update("spring1", dates("2027-01-04", "2027-02-14"), now, terms);
    expect(notAsked(ALL, JAN_10)).not.toBeNull();
    // An Admin set the time, or automatic opening is off.
    expect(notAsked(changed(ALL, "spring3", { newOpensAt: midnight("2027-02-05") }), JAN_10)).toBeNull();
    expect(notAsked(changed(ALL, "spring3", { opensAt: midnight("2027-02-05") }), JAN_10)).toBeNull();
    expect(notAsked(changed(ALL, "spring3", { opensAutomatically: false }), JAN_10)).toBeNull();
    // Open before and after, closed by an Admin, or past its halfway day.
    expect(notAsked(ALL, FEB_10)).toBeNull();
    expect(notAsked(changed(ALL, "spring3", { closesAt: midnight("2027-02-08") }), FEB_10)).toBeNull();
    expect(notAsked(ALL, at("2027-04-05T09:00:00Z"))).toBeNull();
    // Nothing about the dates.
    expect(update("spring3", {}, JAN_10)).toBeNull();
  });
});

describe("new dates that change this term's own opening", () => {
  it("say when it opens for existing students right away", () => {
    // Starts 1 Mar → 26 Feb, so existing students from 19 Feb.
    expect(read(update("spring3", dates("2027-02-26", "2027-04-25"), at("2027-02-20T09:00:00Z"), [{ ...spring1, endsOn: at("2027-02-21") }, spring3]))).toEqual([
      "Open registration now?",
      "This term opens for existing students as soon as you save: its opening date moves from 22 Feb 2027 to 19 Feb 2027.",
      "With these dates, registration closes on 27 Mar 2027, 11:59 PM instead of 29 Mar 2027, 11:59 PM.",
      "Save and open registration",
    ]);
  });

  it("say when it is no longer open for existing students, also when the closing date stays", () => {
    const now = at("2027-02-22T09:00:00Z");
    const line = (from: string, to: string) =>
      `This term closes for existing students as soon as you save: its opening date moves from ${from} to ${to}.`;
    expect(read(update("spring3", dates("2027-03-02", "2027-04-24"), now, [spring1, spring3]))).toEqual([
      "Close registration now?",
      line("22 Feb 2027", "23 Feb 2027"),
      "Save and close registration",
    ]);
  });

  it("say when its opening for existing students would come after the closing time an Admin set", () => {
    const closed = [spring1, { ...spring3, closesAt: midnight("2027-02-25") }];
    expect(read(update("spring3", dates("2027-03-08", "2027-04-25"), at("2027-02-23T09:00:00Z"), closed))).toEqual([
      "Close registration now?",
      "This term closes for existing students as soon as you save and no longer opens by itself: its registration ends on 25 Feb 2027, 12:00 AM, before its new opening date, 1 Mar 2027.",
      "Save and close registration",
    ]);
  });

  it("list its own later opening with the new closing date, but don't ask for that alone", () => {
    expect(read(update("spring3", dates("2027-03-08", "2027-04-25"), JAN_10, [spring1, spring3]))).toEqual([
      "Change the registration dates?",
      "With these dates, registration closes on 1 Apr 2027, 11:59 PM instead of 29 Mar 2027, 11:59 PM.",
      "This term opens for existing students on 1 Mar 2027 instead of 22 Feb 2027.",
      "Save changes",
    ]);
    expect(update("spring3", dates("2027-03-02", "2027-04-24"), JAN_10, [spring1, spring3])).toBeNull();
  });

  it("only the closing date changes: the question of before", () => {
    expect(read(update("spring3", dates("2027-03-01", "2027-04-18"), JAN_10, [spring1, spring3]))).toEqual([
      "Change the closing date?",
      "With these dates, registration closes on 25 Mar 2027, 11:59 PM instead of 29 Mar 2027, 11:59 PM.",
      "Save changes",
    ]);
  });

  it("a term an Admin opened, open again: the question of before", () => {
    const opened = { ...spring1, opensAt: midnight("2026-12-28") };
    expect(read(update("spring1", dates("2027-01-18", "2027-02-28"), at("2027-02-04T09:00:00Z"), [opened]))).toEqual([
      "Open registration again?",
      "With these dates, registration closes on 8 Feb 2027, 11:59 PM instead of 1 Feb 2027, 11:59 PM. It is closed now and opens again as soon as you save.",
      "Save and open registration",
    ]);
  });

  it("names both when an Admin's time opens one form and the automatic one the other", () => {
    const mixed = [spring1, { ...spring3, newOpensAt: midnight("2027-02-05") }];
    const lines = read(update("spring3", dates("2027-03-08", "2027-05-02"), at("2027-03-31T09:00:00Z"), mixed))!;
    expect(lines).toContain("This term opens for existing students as soon as you save: its automatic opening date is 1 Mar 2027.");
    expect(lines.join(" ")).toContain("It is closed now and opens again as soon as you save.");
  });
});

describe("the first course", () => {
  const terms = changed(ALL, "spring3", { termCourses: [] });

  it("asks when the automatic time has passed", () => {
    expect(read(update("spring3", { termCourses: ["course"] }, FEB_10, terms))).toEqual([
      "Open registration now?",
      "This term opens for new students as soon as you save: its automatic opening date is 2 Feb 2027.",
      "This term opens by itself for existing students on 22 Feb 2027. Until now it didn't.",
      "Save and open registration",
    ]);
    expect(update("spring3", { termCourses: ["course"] }, JAN_10, terms)).toBeNull();
  });
});

describe("a new term", () => {
  const create = (terms: PlannedTerm[], added: PlannedTerm[], now: Date) => createQuestion(terms, [...terms, ...added], now);
  const without = [spring1, summer1, summer3];

  it("asks when its automatic time has passed, and says for which students it opens", () => {
    expect(read(create([spring1], [spring3], FEB_10), CREATE)).toEqual([
      "Open registration now?",
      `${SPRING_3} opens for new students as soon as you save: its automatic opening date is 2 Feb 2027.`,
      "Create and open registration",
    ]);
    expect(read(create([spring1], [spring3], FEB_25), CREATE)).toEqual([
      "Open registration now?",
      `${SPRING_3} opens for new and existing students as soon as you save: its automatic opening dates are 2 Feb 2027 and 22 Feb 2027.`,
      "Create and open registration",
    ]);
  });

  it("asks when it moves the next term's opening", () => {
    expect(read(create(without, [spring3], JAN_10), CREATE)).toEqual([
      "Change when another term opens?",
      `${SUMMER_1} opens for new students on 30 Mar 2027 instead of 2 Feb 2027.`,
      "Create term",
    ]);
  });

  it("opens itself and closes the next one: both, the opening first", () => {
    expect(read(create(without, [spring3], FEB_10), CREATE)).toEqual([
      "Change registration now?",
      `${SPRING_3} opens for new students as soon as you save: its automatic opening date is 2 Feb 2027.`,
      `${SUMMER_1} closes for new students as soon as you save: its opening date moves from 2 Feb 2027 to 30 Mar 2027.`,
      "Create term",
    ]);
  });

  it("before the first term: that one now opens by itself", () => {
    expect(read(create([spring3], [spring1], JAN_10), CREATE)).toEqual([
      "Change when another term opens?",
      `${SPRING_3} opens by itself for new and existing students on 2 Feb 2027 and 22 Feb 2027. Until now it didn't.`,
      "Create term",
    ]);
  });

  it("moves the next opening past that term's closing time: it no longer opens", () => {
    const early = changed([spring1, summer1], "summer1", { closesAt: midnight("2027-03-10") });
    const question = createQuestion(early, [...early, spring3], JAN_10);
    expect(read(question, CREATE)?.[1]).toBe(
      `${SUMMER_1} no longer opens by itself for new students on 2 Feb 2027: its registration ends on 10 Mar 2027, 12:00 AM, before its new opening date, 30 Mar 2027.`,
    );
  });

  it("names an open term that it is then open together with", () => {
    const openEarly = { ...summer1, opensAt: midnight("2027-02-01") };
    expect(create([spring1, openEarly], [spring3], FEB_10)?.overlaps).toEqual([
      { label: SUMMER_1, description: "Open until 31 May 2027, 11:59 PM" },
    ]);
  });

  it("no question when it opens later, never, or is past its halfway day, and nothing else moves", () => {
    expect(create([spring1], [spring3], JAN_10)).toBeNull();
    expect(create([spring1], [{ ...spring3, termCourses: [] }], FEB_10)).toBeNull();
    expect(create([], [spring3], FEB_10)).toBeNull();
    expect(create([spring1], [spring3], at("2027-04-05T09:00:00Z"))).toBeNull();
    expect(create([spring1], [spring3, summer1], JAN_10)).toBeNull();
  });
});

describe("deleting a term", () => {
  it("moves the next term's opening, or opens it right away", () => {
    expect(remove("spring3", JAN_10).openings).toEqual([
      { label: SUMMER_1, form: "new", effect: "moves", from: midnight("2027-03-30"), to: midnight("2027-02-02") },
    ]);
    expect(deleted(remove("spring3", JAN_10))).toEqual([`${SUMMER_1} opens for new students on 2 Feb 2027 instead of 30 Mar 2027.`]);
    expect(deleted(remove("spring3", FEB_10))).toEqual([
      `${SUMMER_1} opens for new students as soon as this term is deleted: its opening date moves from 30 Mar 2027 to 2 Feb 2027.`,
    ]);
  });

  it("the first term: the next one no longer opens by itself", () => {
    expect(deleted(remove("spring1", JAN_10))).toEqual([
      `${SPRING_3} no longer opens by itself for new and existing students on 2 Feb 2027 and 22 Feb 2027: there is no term before it.`,
    ]);
    // Open for new students since 2 Feb.
    expect(deleted(remove("spring1", FEB_10))).toEqual([
      `${SPRING_3} closes for new students as soon as this term is deleted and no longer opens by itself: there is no term before it.`,
      `${SPRING_3} no longer opens by itself for existing students on 22 Feb 2027: there is no term before it.`,
    ]);
  });

  it("is always asked, also when no opening changes", () => {
    expect(remove("summer3", JAN_10)).toEqual({ closing: null, openings: [], overlaps: [] });
  });
});

describe("the schedule form", () => {
  const off = changed(ALL, "spring3", { opensAutomatically: false });

  it("asks when automatic opening is turned back on after its time", () => {
    const on = { opensAutomatically: true };
    expect(read(schedule("spring3", on, FEB_10, off))).toEqual([
      "Open registration now?",
      "This term opens for new students as soon as you save: its automatic opening date is 2 Feb 2027.",
      "Save and open registration",
    ]);
    expect(schedule("spring3", on, JAN_10, off)).toBeNull();
  });

  it("asks when a form goes back to an automatic time that has passed", () => {
    const later = changed(ALL, "spring3", { existingOpensAt: at("2027-03-10T06:00:00Z") });
    expect(read(schedule("spring3", { existingOpensAt: null }, FEB_25, later))?.[1]).toBe(
      "This term opens for existing students as soon as you save: its opening date moves from 10 Mar 2027, 9:00 AM to 22 Feb 2027.",
    );
    expect(schedule("spring3", { existingOpensAt: null }, FEB_10, later)).toBeNull();
  });

  it("asks when clearing the closing time after Close now opens it again by itself", () => {
    const closed = changed(ALL, "spring3", { closesAt: midnight("2027-02-08") });
    expect(schedule("spring3", { closesAt: null }, FEB_10, closed)?.openings).toEqual([
      { label: null, form: "new", effect: "opens", from: null, to: midnight("2027-02-02") },
    ]);
  });

  it("asks nothing new about times an Admin picks, or when nothing opens now", () => {
    expect(schedule("spring3", { newOpensAt: midnight("2027-02-05"), opensAutomatically: false }, FEB_10, off)).toBeNull();
    expect(schedule("spring3", { existingOpensAt: midnight("2027-02-09") }, FEB_10)).toBeNull();
    expect(schedule("spring3", { existingOpensAt: midnight("2027-03-05") }, FEB_25)).toBeNull();
    // Not open for anyone yet: turning automatic opening off is what the Admin wants.
    expect(schedule("spring3", { opensAutomatically: false }, JAN_10)).toBeNull();
  });

  it("asks before turning automatic opening off closes a term that is open", () => {
    expect(read(schedule("spring3", { opensAutomatically: false }, FEB_10))).toEqual([
      "Close registration now?",
      "This term closes for new students as soon as you save and no longer opens by itself: automatic opening is off.",
      "Save and close registration",
    ]);
    expect(read(schedule("spring3", { opensAutomatically: false }, FEB_25))?.[1]).toBe(
      "This term closes for new and existing students as soon as you save and no longer opens by itself: automatic opening is off.",
    );
  });

  it("asks before clearing an opening time closes a term until its automatic day", () => {
    const early = changed(ALL, "spring3", { existingOpensAt: midnight("2027-02-09") });
    expect(read(schedule("spring3", { existingOpensAt: null }, FEB_10, early))).toEqual([
      "Close registration now?",
      "This term closes for existing students as soon as you save: its opening date moves from 9 Feb 2027 to 22 Feb 2027.",
      "Save and close registration",
    ]);
  });

  it("one question together with the terms open at the same time", () => {
    const openEarly = changed(off, "summer1", { opensAt: midnight("2027-02-01") });
    const question = schedule("spring3", { opensAutomatically: true }, FEB_10, openEarly);
    expect(question?.openings).toHaveLength(1);
    expect(question?.overlaps).toEqual([{ label: SUMMER_1, description: "Open until 31 May 2027, 11:59 PM" }]);
  });
});

describe("what the Admin confirmed", () => {
  it("is this question and no other, also after a trip through the browser", () => {
    const question = remove("spring3", JAN_10);
    expect(questionKey(remove("spring3", at("2027-01-11T09:00:00Z")))).toBe(questionKey(question));
    expect(questionKey(structuredClone(question))).toBe(questionKey(question));
    expect(questionKey(remove("spring3", FEB_10))).not.toBe(questionKey(question));
    // A term that opened meanwhile changes the warning, not what was confirmed.
    expect(questionKey({ ...question, overlaps: [{ label: "Another term", description: "Open" }] })).toBe(questionKey(question));
  });
});
