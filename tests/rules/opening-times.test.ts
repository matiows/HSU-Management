import { describe, expect, it } from "vitest";
import {
  automaticOpening,
  closeNowWindow,
  closingChange,
  describeRegistration,
  describeRegistrationShort,
  formatAddis,
  halfwayClosing,
  halfwayProblem,
  isOpen,
  openNowWindow,
  opening,
  openingAfterClosing,
  openingColumns,
  overlappingForms,
  windowProblem,
  windowState,
  whyNotAutomatic,
  type StudentForm,
  type TermDates,
  type TermWindow,
} from "@/lib/catalog-rules";
import { termState, withWindows } from "@/lib/term-rules";
import { CLOSED } from "./window-helpers";

// Next term opens automatically (owner, 26 Dec 2026): each student form has its own opening time.

const at = (iso: string) => new Date(iso);
const dates = (startsOn: string, endsOn: string): TermDates => ({ startsOn: at(startsOn), endsOn: at(endsOn) });

/** The terms of 2027 with the real learning dates. */
const SPRING_1 = dates("2027-01-04", "2027-02-28");
const SPRING_3 = dates("2027-03-01", "2027-04-25");
const SUMMER_1 = dates("2027-05-03", "2027-06-27");
const SUMMER_3 = dates("2027-06-28", "2027-08-22");
const FALL_1 = dates("2027-08-30", "2027-10-24");

/** Spring 3 2027, opening by itself, unless the test changes something. */
const spring3 = (overrides: Partial<TermWindow> = {}): TermWindow => ({
  ...CLOSED,
  ...SPRING_3,
  opensAutomatically: true,
  previous: SPRING_1,
  ...overrides,
});

// Midnight in Addis Ababa is 9:00 PM the evening before in UTC.
const FEB_2 = at("2027-02-01T21:00:00Z");
const FEB_22 = at("2027-02-21T21:00:00Z");
const CLOSES = at("2027-03-29T20:59:59.999Z");
const before = (moment: Date) => new Date(moment.getTime() - 1);

describe("when a term opens by itself", () => {
  it("new students: the day after the previous term's halfway day; existing: seven days before the start", () => {
    const times = (term: TermDates, previous: TermDates) => {
      const window: TermWindow = { ...CLOSED, ...term, previous, opensAutomatically: true };
      return [automaticOpening(window, "new")!, automaticOpening(window, "existing")!, halfwayClosing(window)].map(formatAddis);
    };
    expect(times(SPRING_3, SPRING_1)).toEqual(["2 Feb 2027, 12:00 AM", "22 Feb 2027, 12:00 AM", "29 Mar 2027, 11:59 PM"]);
    expect(times(SUMMER_1, SPRING_3).slice(0, 2)).toEqual(["30 Mar 2027, 12:00 AM", "26 Apr 2027, 12:00 AM"]);
    expect(times(SUMMER_3, SUMMER_1).slice(0, 2)).toEqual(["1 Jun 2027, 12:00 AM", "21 Jun 2027, 12:00 AM"]);
    expect(times(FALL_1, SUMMER_3).slice(0, 2)).toEqual(["27 Jul 2027, 12:00 AM", "23 Aug 2027, 12:00 AM"]);
  });

  it("opens each form at midnight in Addis Ababa on its own day, and closes both at the halfway day", () => {
    const state = (form: StudentForm, now: Date) => windowState(spring3(), form, now);
    expect(state("new", before(FEB_2))).toEqual({ state: "scheduled", opensAt: FEB_2, closesAt: CLOSES });
    expect(state("new", FEB_2)).toEqual({ state: "open", closesAt: CLOSES });
    expect(state("existing", FEB_2)).toEqual({ state: "scheduled", opensAt: FEB_22, closesAt: CLOSES });
    expect(state("existing", before(FEB_22))).toMatchObject({ state: "scheduled" });
    expect(state("existing", FEB_22)).toEqual({ state: "open", closesAt: CLOSES });
    for (const form of ["new", "existing"] as const) {
      expect(state(form, CLOSES).state, form).toBe("closed");
      expect(state(form, before(CLOSES)).state, form).toBe("open");
    }
  });

  it("the previous term's last day to register and the next one's first are back to back", () => {
    const spring1: TermWindow = { ...CLOSED, ...SPRING_1, opensAt: at("2026-12-28T06:00:00Z") };
    expect(windowState(spring1, "new", at("2027-02-01T20:59:59Z")).state).toBe("open");
    expect(windowState(spring1, "new", FEB_2).state).toBe("closed");
  });

  it("nothing opens by itself with automatic opening off, without a previous term, or without courses", () => {
    for (const overrides of [{ opensAutomatically: false }, { previous: null }, { hasCourses: false }]) {
      for (const form of ["new", "existing"] as const) {
        expect(opening(spring3(overrides), form)).toBeNull();
        expect(windowState(spring3(overrides), form, FEB_22), JSON.stringify(overrides)).toEqual({ state: "closed" });
      }
    }
    // Turned off, the automatic time is still known, so the page can say what turning it on would do.
    expect(automaticOpening(spring3({ opensAutomatically: false }), "new")).toEqual(FEB_2);
    expect(whyNotAutomatic(spring3())).toBeNull();
    expect(whyNotAutomatic(spring3({ previous: null }))).toBe("no_previous_term");
    expect(whyNotAutomatic(spring3({ hasCourses: false }))).toBe("no_courses");
  });
});

describe("the term just before", () => {
  const term = (name: string, own: TermDates, courses = 1) => ({ name, ...own, termCourses: Array.from({ length: courses }) });
  const previousOf = (terms: ReturnType<typeof term>[], name: string) =>
    withWindows(terms).find((candidate) => candidate.name === name)!.previous;

  it("goes by start date, in whatever order the terms come", () => {
    const terms = [term("summer", SUMMER_1), term("spring 1", SPRING_1), term("spring 3", SPRING_3)];
    expect(withWindows(terms).map(({ name }) => name)).toEqual(["summer", "spring 1", "spring 3"]);
    expect(previousOf(terms, "summer")).toMatchObject(SPRING_3);
    expect(previousOf(terms, "spring 3")).toMatchObject(SPRING_1);
    expect(previousOf(terms, "spring 1")).toBeNull();
  });

  it("changes when a term is added, deleted or moved", () => {
    const [spring1, spring3Term, summer1] = [term("spring 1", SPRING_1), term("spring 3", SPRING_3), term("summer", SUMMER_1)];
    expect(previousOf([spring1, summer1], "summer")).toMatchObject(SPRING_1);
    expect(previousOf([spring1, summer1, spring3Term], "summer")).toMatchObject(SPRING_3);
    const shorter = { ...spring1, endsOn: at("2027-02-14") };
    const [, moved] = withWindows([shorter, { ...spring3Term }]);
    expect(formatAddis(automaticOpening({ ...CLOSED, ...moved }, "new")!)).toBe("26 Jan 2027, 12:00 AM");
  });

  it("says whether the term has courses", () => {
    expect(withWindows([term("empty", SPRING_1, 0), term("full", SPRING_3, 3)]).map(({ hasCourses }) => hasCourses)).toEqual([false, true]);
  });
});

describe("times set by an Admin", () => {
  const JAN_20 = at("2027-01-20T06:00:00Z");

  it("one form's own time leaves the other form automatic", () => {
    const early = spring3({ existingOpensAt: JAN_20 });
    expect(opening(early, "existing")).toEqual({ at: JAN_20, automatic: false });
    expect(opening(early, "new")).toEqual({ at: FEB_2, automatic: true });
    const later = spring3({ newOpensAt: at("2027-02-10T06:00:00Z") });
    expect(windowState(later, "new", FEB_2)).toMatchObject({ state: "scheduled", opensAt: at("2027-02-10T06:00:00Z") });
  });

  it("stay as they are when the dates change; automatic ones follow", () => {
    const moved = { ...dates("2027-03-08", "2027-05-02"), previous: dates("2027-01-04", "2027-03-07") };
    const term = spring3({ newOpensAt: JAN_20, ...moved });
    expect(opening(term, "new")).toEqual({ at: JAN_20, automatic: false });
    expect(formatAddis(opening(term, "existing")!.at)).toBe("1 Mar 2027, 12:00 AM");
  });

  it("the one opening time saved before there were two still opens both forms", () => {
    // What "Open now" on the site before this change leaves behind.
    for (const opensAutomatically of [false, true]) {
      const opened = spring3({ opensAt: JAN_20, opensAutomatically });
      for (const form of ["new", "existing"] as const) {
        expect(opening(opened, form)).toEqual({ at: JAN_20, automatic: false });
        expect(windowState(opened, form, JAN_20).state).toBe("open");
      }
    }
  });

  it("with automatic opening off, a form without a time stays closed", () => {
    const newOnly = spring3({ opensAutomatically: false, newOpensAt: JAN_20 });
    expect(windowState(newOnly, "new", FEB_22).state).toBe("open");
    expect(windowState(newOnly, "existing", FEB_22).state).toBe("closed");
    expect(isOpen(newOnly, FEB_22)).toBe(true);
  });

  it("are saved as one time when both forms open together", () => {
    expect(openingColumns({ new: JAN_20, existing: JAN_20 })).toEqual({ opensAt: JAN_20, newOpensAt: null, existingOpensAt: null });
    expect(openingColumns({ new: JAN_20, existing: null })).toEqual({ opensAt: null, newOpensAt: JAN_20, existingOpensAt: null });
    expect(openingColumns({ new: null, existing: JAN_20 })).toEqual({ opensAt: null, newOpensAt: null, existingOpensAt: JAN_20 });
    expect(openingColumns({ new: null, existing: null })).toEqual({ opensAt: null, newOpensAt: null, existingOpensAt: null });
  });
});

describe("Open now and Close now act on both forms", () => {
  const now = at("2027-02-10T09:00:00Z"); // new students only: 2 to 21 Feb

  it("Open now opens both, also when only new students could register", () => {
    expect(windowState(spring3(), "existing", now).state).toBe("scheduled");
    const opened = { ...spring3(), ...openNowWindow(spring3(), now) };
    expect(opened).toMatchObject({ opensAt: now, newOpensAt: null, existingOpensAt: null, closesAt: null });
    for (const form of ["new", "existing"] as const) expect(windowState(opened, form, now).state).toBe("open");
  });

  it("Close now closes both, and neither opens again by itself", () => {
    const closed = { ...spring3(), ...closeNowWindow(spring3(), now) };
    for (const moment of [now, FEB_22, at("2027-03-10T09:00:00Z")]) {
      for (const form of ["new", "existing"] as const) {
        expect(windowState(closed, form, moment), `${form} ${moment.toISOString()}`).toEqual({ state: "closed" });
      }
    }
    // New dates don't bring it back either.
    const moved = { ...closed, ...dates("2027-03-15", "2027-05-02") };
    expect(isOpen(moved, at("2027-03-20T09:00:00Z"))).toBe(false);
  });

  it("closing a term early doesn't move the next term's opening", () => {
    const [closedEarly, next] = withWindows([
      { ...CLOSED, ...SPRING_1, opensAt: at("2026-12-28T06:00:00Z"), closesAt: at("2027-01-10T06:00:00Z"), termCourses: [1] },
      { ...CLOSED, ...SPRING_3, opensAutomatically: true, termCourses: [1] },
    ]);
    expect(isOpen(closedEarly, at("2027-01-15T06:00:00Z"))).toBe(false);
    expect(opening(next, "new")).toEqual({ at: FEB_2, automatic: true });
  });
});

describe("what staff read about a term", () => {
  const text = (term: TermWindow, now: Date) => describeRegistration(term, now);

  it("says who can register and when the others can start", () => {
    expect(text(spring3(), at("2027-01-10T09:00:00Z"))).toBe(
      "Opens on 2 Feb 2027, 12:00 AM for new students and 22 Feb 2027, 12:00 AM for existing students, closes 29 Mar 2027, 11:59 PM",
    );
    expect(text(spring3(), at("2027-02-10T09:00:00Z"))).toBe(
      "Open for new students until 29 Mar 2027, 11:59 PM. Existing students can start on 22 Feb 2027, 12:00 AM",
    );
    expect(text(spring3(), FEB_22)).toBe("Open until 29 Mar 2027, 11:59 PM");
    expect(text(spring3(), CLOSES)).toBe("Closed");
  });

  it("puts existing students first when they start first", () => {
    const term = spring3({ existingOpensAt: at("2027-01-20T06:00:00Z") });
    expect(text(term, at("2027-01-10T09:00:00Z"))).toBe(
      "Opens on 20 Jan 2027, 9:00 AM for existing students and 2 Feb 2027, 12:00 AM for new students, closes 29 Mar 2027, 11:59 PM",
    );
    expect(text(term, at("2027-01-25T09:00:00Z"))).toBe(
      "Open for existing students until 29 Mar 2027, 11:59 PM. New students can start on 2 Feb 2027, 12:00 AM",
    );
  });

  it("says when only one form ever opens", () => {
    const term = spring3({ opensAutomatically: false, newOpensAt: FEB_2 });
    expect(text(term, at("2027-01-10T09:00:00Z"))).toBe("Opens on 2 Feb 2027, 12:00 AM for new students only, closes 29 Mar 2027, 11:59 PM");
    expect(text(term, at("2027-02-10T09:00:00Z"))).toBe("Open for new students only until 29 Mar 2027, 11:59 PM");
  });

  it("a term counts as open when it is open for either form", () => {
    expect(termState(spring3(), before(FEB_2))).toBe("upcoming");
    expect(termState(spring3(), FEB_2)).toBe("open");
    expect(termState(spring3({ newOpensAt: at("2027-03-20T00:00:00Z") }), FEB_22)).toBe("open");
    expect(termState(spring3(), CLOSES)).toBe("current");
  });
});

describe("the short status in the list of terms", () => {
  const JAN_10 = at("2027-01-10T09:00:00Z");
  const FEB_10 = at("2027-02-10T09:00:00Z");
  const text = (term: TermWindow, now: Date) => describeRegistrationShort(term, now);

  it("only the dates, with the year, while a term opens later", () => {
    expect(text(spring3(), JAN_10)).toBe("New 2 Feb 2027 · Existing 22 Feb 2027");
    // The day in Addis Ababa, whatever time an Admin set.
    expect(text(spring3({ existingOpensAt: at("2027-02-15T20:45:00Z") }), JAN_10)).toBe("New 2 Feb 2027 · Existing 15 Feb 2027");
  });

  it("one date when both forms open on the same day", () => {
    expect(text(spring3({ opensAt: at("2027-01-20T06:00:00Z") }), JAN_10)).toBe("Opens 20 Jan 2027");
    const sameDay = { newOpensAt: at("2027-01-20T06:00:00Z"), existingOpensAt: at("2027-01-20T12:00:00Z") };
    expect(text(spring3(sameDay), JAN_10)).toBe("Opens 20 Jan 2027");
  });

  it("as short when it is open, open for one form only, or closed", () => {
    expect(text(spring3(), FEB_22)).toBe("Open");
    expect(text(spring3(), FEB_10)).toBe("New open · Existing 22 Feb 2027");
    expect(text(spring3({ existingOpensAt: at("2027-01-05T06:00:00Z") }), JAN_10)).toBe("New 2 Feb 2027 · Existing open");
    const newOnly = spring3({ opensAutomatically: false, newOpensAt: FEB_2 });
    expect(text(newOnly, JAN_10)).toBe("New 2 Feb 2027 · Existing closed");
    expect(text(newOnly, FEB_10)).toBe("New open · Existing closed");
    expect(text(spring3(), CLOSES)).toBe("Closed");
    expect(text(spring3({ opensAutomatically: false }), JAN_10)).toBe("Closed");
  });
});

describe("two terms open at once", () => {
  const spring1: TermWindow = { ...CLOSED, ...SPRING_1, opensAt: at("2026-12-28T06:00:00Z") }; // both forms to 1 Feb

  it("terms that open by themselves never overlap", () => {
    expect(overlappingForms(spring1, spring3())).toEqual([]);
    expect(overlappingForms(spring3(), { ...spring3(), ...SUMMER_1, previous: SPRING_3 })).toEqual([]);
  });

  it("compares the times of the same form only", () => {
    // New students of Spring 3 while existing students are still in Spring 1: not the same form.
    const existingOnly = { ...spring1, opensAt: null, existingOpensAt: spring1.opensAt };
    const newEarly = spring3({ newOpensAt: at("2027-01-20T06:00:00Z") });
    expect(overlappingForms(existingOnly, newEarly)).toEqual([]);
    expect(overlappingForms(spring1, newEarly)).toEqual(["new"]);
    expect(overlappingForms(spring1, spring3({ existingOpensAt: at("2027-01-20T06:00:00Z") }))).toEqual(["existing"]);
    expect(overlappingForms(spring1, spring3({ opensAt: at("2027-01-20T06:00:00Z") }))).toEqual(["new", "existing"]);
  });
});

describe("checks on the times an Admin sets", () => {
  const FEB_10 = at("2027-02-10T06:00:00Z");
  const problem = (after: Partial<TermWindow>, saved: Partial<TermWindow> = {}) => windowProblem(spring3(after), spring3(saved));

  it("a closing time must be after each form's opening time, automatic ones too", () => {
    expect(problem({ closesAt: at("2027-03-10T06:00:00Z") })).toBeNull();
    expect(problem({ closesAt: at("2027-01-20T06:00:00Z") })).toBe(
      "The closing time must be after the opening time for new students (2 Feb 2027, 12:00 AM).",
    );
    expect(problem({ closesAt: FEB_10 })).toBe(
      "The closing time must be after the opening time for existing students (22 Feb 2027, 12:00 AM).",
    );
    expect(problem({ closesAt: FEB_10, opensAutomatically: false, newOpensAt: FEB_2 })).toBeNull();
  });

  it("after Close now, other changes can still be saved", () => {
    const closed = { closesAt: FEB_10 };
    expect(problem({ ...closed, opensAutomatically: false }, closed)).toBeNull();
    expect(problem({ ...closed, newOpensAt: at("2027-02-03T06:00:00Z") }, closed)).toBeNull();
    expect(problem({ ...closed, existingOpensAt: at("2027-02-15T06:00:00Z") }, closed)).toMatch(/after the opening time for existing students/);
  });

  it("an opening time after the halfway day is refused, naming the form", () => {
    expect(halfwayProblem(spring3({ existingOpensAt: at("2027-03-30T06:00:00Z") }))).toBe(
      "The opening time for existing students is too late: the last day to register is 29 Mar 2027, halfway through the term.",
    );
    expect(halfwayProblem(spring3())).toBeNull();
  });
});

describe("new dates for a term that opens by itself", () => {
  const change = (term: TermWindow, own: TermDates, now: Date) => closingChange(term, { ...term, ...own }, now);
  const SHORTER = dates("2027-03-01", "2027-04-18");

  it("ask about the new closing date, like a term an Admin opened", () => {
    const moved = { from: CLOSES, to: at("2027-03-25T20:59:59.999Z") };
    expect(change(spring3(), SHORTER, at("2027-01-10T09:00:00Z"))).toEqual({ effect: "moves", ...moved });
    expect(change(spring3({ opensAutomatically: false }), SHORTER, at("2027-01-10T09:00:00Z"))).toBeNull();
    expect(change(spring3(), SHORTER, at("2027-03-27T09:00:00Z"))).toEqual({ effect: "closes", ...moved });
  });

  it("say so when registration opens as soon as they are saved", () => {
    const now = at("2027-02-20T09:00:00Z");
    const existingOnly = spring3({ newOpensAt: at("2027-03-10T06:00:00Z") });
    expect(change(existingOnly, dates("2027-02-25", "2027-04-25"), now)).toMatchObject({ effect: "opens_early" });
  });

  it("are refused only when a time set by an Admin would never come", () => {
    const now = at("2027-01-10T09:00:00Z");
    expect(openingAfterClosing(spring3(SHORTER), now)).toBeNull();
    expect(openingAfterClosing(spring3({ ...SHORTER, existingOpensAt: at("2027-03-27T06:00:00Z") }), now)).toBe(
      "With these dates, registration closes on 25 Mar 2027, 11:59 PM, before its scheduled opening on 27 Mar 2027, 9:00 AM. Move the opening time first, then change the dates.",
    );
    // Closed by hand before that opening: it wasn't going to open anyway.
    const closed = { closesAt: at("2027-01-09T06:00:00Z"), existingOpensAt: at("2027-03-27T06:00:00Z") };
    expect(openingAfterClosing(spring3({ ...SHORTER, ...closed }), now)).toBeNull();
  });
});
