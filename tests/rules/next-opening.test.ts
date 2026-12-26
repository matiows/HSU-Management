import { describe, expect, it } from "vitest";
import { getMessages } from "@/i18n";
import type { TermDates, TermWindow } from "@/lib/catalog-rules";
import { closedText } from "@/lib/closed-message";
import { nextExistingOpening, type CardRegistration } from "@/lib/existing-student-rules";
import { nextNewFormOpening } from "@/lib/new-student-rules";
import { nextOpening } from "@/lib/term-rules";
import { CLOSED } from "./window-helpers";

// While a student form is closed, its message names the next term and the day it opens
// (owner, 26 Dec 2026).

const at = (iso: string) => new Date(iso);
const dates = (startsOn: string, endsOn: string): TermDates => ({ startsOn: at(startsOn), endsOn: at(endsOn) });

const SPRING_1 = dates("2027-01-04", "2027-02-28");
const SPRING_3 = dates("2027-03-01", "2027-04-25");
const SUMMER_1 = dates("2027-05-03", "2027-06-27");
const ALL = ["c1", "c2", "c3"];

type Term = TermWindow & { id: string; label: string; courseIds: string[] };
const automatic = (id: string, label: string, own: TermDates, previous: TermDates): Term => ({
  ...CLOSED,
  ...own,
  id,
  label,
  courseIds: ALL,
  previous,
  opensAutomatically: true,
});
const spring3 = (overrides: Partial<Term> = {}): Term => ({
  ...automatic("spring3", "2026-2027: Spring 3 (3-4/2027)", SPRING_3, SPRING_1),
  ...overrides,
});
const summer1 = (overrides: Partial<Term> = {}): Term => ({
  ...automatic("summer1", "2026-2027: Summer 1 (5-6/2027)", SUMMER_1, SPRING_3),
  ...overrides,
});

const JAN_10 = at("2027-01-10T09:00:00Z");
const FEB_10 = at("2027-02-10T09:00:00Z");
const SPRING_3_FEB_22 = { label: "2026-2027: Spring 3 (3-4/2027)", opensOn: "2027-02-22" };
const SUMMER_1_APR_26 = { label: "2026-2027: Summer 1 (5-6/2027)", opensOn: "2027-04-26" };

describe("the next opening of a form", () => {
  it("is the day in Addis Ababa: 12:00 AM there is still the day before in UTC", () => {
    const midnight = at("2027-02-21T21:00:00Z");
    expect(nextOpening([spring3({ existingOpensAt: midnight })], "existing", FEB_10)).toEqual(SPRING_3_FEB_22);
    // The same moment, worked out instead of set.
    expect(nextOpening([spring3()], "existing", FEB_10)).toEqual(SPRING_3_FEB_22);
    expect(nextOpening([spring3()], "new", JAN_10)).toEqual({ ...SPRING_3_FEB_22, opensOn: "2027-02-02" });
  });

  it("is the date only, whatever time an Admin set", () => {
    // 22 Feb: 12:15 AM, 6:00 PM and 11:45 PM in Addis Ababa.
    for (const time of ["2027-02-21T21:15:00Z", "2027-02-22T15:00:00Z", "2027-02-22T20:45:00Z"]) {
      expect(nextOpening([spring3({ existingOpensAt: at(time) })], "existing", FEB_10), time).toEqual(SPRING_3_FEB_22);
    }
  });

  it("goes by the form's own time, until the moment it opens", () => {
    expect(nextOpening([spring3()], "new", FEB_10)).toBeNull(); // open since 2 Feb
    expect(nextOpening([spring3()], "existing", at("2027-02-21T20:59:59Z"))).toEqual(SPRING_3_FEB_22);
    expect(nextOpening([spring3()], "existing", at("2027-02-21T21:00:00Z"))).toBeNull();
  });

  it("names the term that opens soonest, not the one that starts soonest", () => {
    const early = summer1({ existingOpensAt: at("2027-02-14T21:00:00Z") });
    expect(nextOpening([spring3(), summer1()], "existing", FEB_10)).toEqual(SPRING_3_FEB_22);
    expect(nextOpening([spring3(), early], "existing", FEB_10)).toEqual({ ...SUMMER_1_APR_26, opensOn: "2027-02-15" });
    // At the same moment: the one that starts first, in whatever order they come.
    const together = summer1({ existingOpensAt: at("2027-02-21T21:00:00Z") });
    expect(nextOpening([together, spring3()], "existing", FEB_10)).toEqual(SPRING_3_FEB_22);
  });

  it("leaves out a term that will not open", () => {
    const closedByAdmin = spring3({ closesAt: at("2027-02-05T09:00:00Z") });
    const closesFirst = spring3({ closesAt: at("2027-02-20T09:00:00Z") });
    for (const term of [closedByAdmin, closesFirst, spring3({ opensAutomatically: false }), spring3({ hasCourses: false }), spring3({ previous: null })]) {
      expect(nextOpening([term], "existing", FEB_10)).toBeNull();
      expect(nextOpening([term, summer1()], "existing", FEB_10)).toEqual(SUMMER_1_APR_26);
    }
    expect(nextOpening([], "new", FEB_10)).toBeNull();
  });
});

describe("the term the closed New form names", () => {
  it("includes the starter course", () => {
    const withoutStarter = spring3({ courseIds: ["c2", "c3"] });
    expect(nextNewFormOpening([spring3(), summer1()], "c1", JAN_10)).toEqual({ ...SPRING_3_FEB_22, opensOn: "2027-02-02" });
    expect(nextNewFormOpening([withoutStarter, summer1()], "c1", JAN_10)).toEqual({ ...SUMMER_1_APR_26, opensOn: "2027-03-30" });
    expect(nextNewFormOpening([withoutStarter], "c1", JAN_10)).toBeNull();
  });
});

describe("the term the closed Existing form names", () => {
  const catalog = ["c1", "c2", "c3"].map((id, index) => ({ id, sequence: index + 1, active: true }));
  const took = (courseId: string, result: CardRegistration["result"], termId = "old", startsOn = "2026-09-01"): CardRegistration => ({
    id: `${termId}-${courseId}`,
    courseId,
    result,
    termId,
    term: { startsOn: at(startsOn) },
  });
  const next = (registrations: CardRegistration[], terms: Term[]) => nextExistingOpening({ catalog, registrations, terms, now: FEB_10 });

  it("has a course for this student", () => {
    const firstOnly = spring3({ courseIds: ["c1"] });
    expect(next([], [firstOnly, summer1()])).toEqual(SPRING_3_FEB_22);
    expect(next([took("c1", "FAILED")], [firstOnly, summer1()])).toEqual(SPRING_3_FEB_22);
    // Passed the only course Spring 3 has.
    expect(next([took("c1", "PASSED")], [firstOnly, summer1()])).toEqual(SUMMER_1_APR_26);
    expect(next([took("c1", "PASSED")], [firstOnly])).toBeNull();
  });

  it("is never one they are already registered in", () => {
    const registered = [took("c1", "UNSET", "spring3", "2027-03-01")];
    expect(next(registered, [spring3()])).toBeNull();
    expect(next(registered, [spring3(), summer1()])).toEqual(SUMMER_1_APR_26);
  });
});

describe("the closed message", () => {
  const am = getMessages("am");
  const en = getMessages("en");

  it("says which term opens and when, then where to get help (approved wording)", () => {
    expect(closedText(am.newForm.closed.body, SPRING_3_FEB_22, am)).toBe(
      "የ2026-2027: Spring 3 (3-4/2027) ምዝገባ በ22 Feb 2027 ይከፈታል። እርዳታ ከፈለጉ ከታች ያሉትን መገኛዎች ይጠቀሙ።",
    );
    expect(closedText(en.existingForm.blocks.closed, SPRING_3_FEB_22, en)).toBe(
      "Registration for 2026-2027: Spring 3 (3-4/2027) opens on 22 Feb 2027. If you need help, use the contacts below.",
    );
  });

  it("keeps the help sentence of the usual message, word for word", () => {
    for (const t of [am, en]) {
      const help = t.newForm.closed.opensOn.split(/(?<=[.።]) /).at(-1)!;
      expect(t.newForm.closed.body.endsWith(` ${help}`)).toBe(true);
      expect(t.existingForm.blocks.closed.endsWith(` ${help}`)).toBe(true);
    }
  });

  it("is each form's usual one when no opening is planned", () => {
    for (const t of [am, en]) {
      for (const usual of [t.newForm.closed.body, t.existingForm.blocks.closed]) expect(closedText(usual, null, t)).toBe(usual);
    }
  });
});
