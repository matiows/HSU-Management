import { describe, expect, it } from "vitest";
import {
  enrollmentHref,
  enrollmentTerm,
  isNewToHsu,
  markedText,
  pickedStudents,
  refusalText,
  termBefore,
  waitingBeforeText,
  whyNotMarked,
  whyNotUnmarked,
  type MarkStanding,
} from "@/lib/enrollment-rules";

/** Slice 7 ticket 04: the page "HSU enrollment", and who is new to HSU. */

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
/** A moment on the clock in Addis Ababa (UTC+3). */
const addis = (iso: string, time = "12:00") => new Date(`${iso}T${time}:00+03:00`);

const term = (season: string, seasonNumber: number, startsOn: string, endsOn: string) => ({
  name: `${season} ${seasonNumber}`,
  season,
  seasonNumber,
  startsOn: day(startsOn),
  endsOn: day(endsOn),
});
const fall3 = term("Fall", 3, "2026-11-02", "2027-01-03");
const spring1 = term("Spring", 1, "2027-01-04", "2027-02-28"); // halfway day: 1 Feb
const spring3 = term("Spring", 3, "2027-03-08", "2027-05-02"); // a week after Spring 1; halfway day: 5 Apr
const terms = [spring3, fall3, spring1]; // never in order, as the database may return them

describe("the term the page opens on", () => {
  const opensOn = (now: Date, list = terms) => enrollmentTerm(list, now)?.name ?? null;

  it.each([
    ["the first day", addis("2027-01-04", "00:00"), "Spring 1"],
    ["a day before the halfway day", addis("2027-01-31"), "Spring 1"],
    ["the halfway day, from its first minute", addis("2027-02-01", "00:00"), "Spring 1"],
    ["the halfway day, to its last minute", addis("2027-02-01", "23:59"), "Spring 1"],
    ["the day after the halfway day, from its first minute", addis("2027-02-02", "00:00"), "Spring 3"],
    ["the last day of Spring 1", addis("2027-02-28", "23:59"), "Spring 3"],
    ["between two terms", addis("2027-03-04"), "Spring 3"],
    ["the last day of the term before", addis("2027-01-03", "23:59"), "Spring 1"],
    ["before every term", addis("2026-08-01"), "Fall 3"],
  ])("%s", (_when, now, expected) => {
    expect(opensOn(now)).toBe(expected);
  });

  it("without a next term: the last one there is, still running or over", () => {
    expect(opensOn(addis("2027-04-05"))).toBe("Spring 3"); // its halfway day
    expect(opensOn(addis("2027-04-06"))).toBe("Spring 3"); // past it, and nothing follows
    expect(opensOn(addis("2027-05-02"))).toBe("Spring 3");
    expect(opensOn(addis("2030-01-01"))).toBe("Spring 3"); // only past terms
    expect(opensOn(addis("2027-02-10"), [fall3, spring1])).toBe("Spring 1");
  });

  it("without any term: none", () => {
    expect(opensOn(addis("2027-01-04"), [])).toBeNull();
  });

  it("doesn't look at whether registration is open", () => {
    const closed = { ...spring1, opensAt: addis("2026-12-01"), closesAt: addis("2026-12-02") };
    const openEarly = { ...spring3, opensAt: addis("2026-12-01"), closesAt: null };
    expect(opensOn(addis("2027-01-10"), [closed, openEarly])).toBe("Spring 1");
  });
});

describe("students still waiting in the term before", () => {
  it("is the one right before by start date, whatever the order of the list", () => {
    expect(termBefore(terms, spring3)?.name).toBe("Spring 1");
    expect(termBefore(terms, spring1)?.name).toBe("Fall 3");
    expect(termBefore(terms, fall3)).toBeNull();
    expect(termBefore([spring1], spring1)).toBeNull();
  });

  it("reads as the owner wrote it", () => {
    expect(waitingBeforeText(2, spring1)).toBe("2 students are still waiting in Spring 1");
    expect(waitingBeforeText(1, spring1)).toBe("1 student is still waiting in Spring 1");
  });
});

describe("new to HSU: needs an account there first", () => {
  type Registration = Parameters<typeof isNewToHsu>[1];
  const registration = (over: Partial<Registration> = {}): Registration => ({
    choice: "NEW_STUDENT",
    result: "UNSET",
    enrolledOnHsuAt: null,
    term: { startsOn: spring1.startsOn },
    ...over,
  });
  const earlier = { term: { startsOn: fall3.startsOn } };
  const later = { term: { startsOn: spring3.startsOn } };

  it("came from the New form, and this is their first course", () => {
    expect(isNewToHsu("NEW_FORM", registration(), [])).toBe(true);
  });

  it("stays so once they are marked as enrolled: the message is for them", () => {
    expect(isNewToHsu("NEW_FORM", registration({ enrolledOnHsuAt: addis("2027-01-05") }), [])).toBe(true);
  });

  it("never for students loaded from Populi or added by staff, whose first registration can say “New student” too", () => {
    expect(isNewToHsu("CSV_IMPORT", registration(), [])).toBe(false);
    expect(isNewToHsu("STAFF", registration(), [])).toBe(false);
  });

  it.each([
    ["marked as enrolled in another course", { ...later, enrolledOnHsuAt: addis("2027-01-05") }],
    ["passed an earlier course", { ...earlier, result: "PASSED" }],
    ["failed an earlier course", { ...earlier, result: "FAILED" }],
    ["has a result in a later one", { ...later, result: "PASSED" }],
    ["has a past course added by staff", { ...earlier, choice: "STAFF_SELECTED" }],
    ["has an imported course", { ...earlier, choice: "IMPORTED_HISTORY" }],
  ] as [string, Partial<Registration>][])("not once they were on HSU: %s", (_why, other) => {
    expect(isNewToHsu("NEW_FORM", registration(), [registration(other)])).toBe(false);
  });

  it("still, when another registration never got them onto HSU", () => {
    expect(isNewToHsu("NEW_FORM", registration(), [registration(earlier)])).toBe(true);
  });

  it("a course they were marked for later doesn't change the message about the first one", () => {
    const first = registration({ enrolledOnHsuAt: addis("2027-01-05") });
    const second = registration({ ...later, choice: "NEXT_COURSE", enrolledOnHsuAt: addis("2027-03-01") });
    expect(isNewToHsu("NEW_FORM", first, [second])).toBe(true);
    expect(isNewToHsu("NEW_FORM", first, [{ ...second, enrolledOnHsuAt: null, result: "PASSED" }])).toBe(true);
    expect(isNewToHsu("NEW_FORM", second, [first])).toBe(false);
    expect(isNewToHsu("NEW_FORM", second, [{ ...first, enrolledOnHsuAt: null, result: "PASSED" }])).toBe(false);
  });
});

describe("new to HSU after a cancelled registration (ticket 05)", () => {
  const registration = (enrolledOnHsuAt: Date | null = null) =>
    ({ choice: "NEW_STUDENT", result: "UNSET", enrolledOnHsuAt, term: { startsOn: spring1.startsOn } }) as const;

  it("not once they were marked as enrolled in a registration that staff cancelled since", () => {
    expect(isNewToHsu("NEW_FORM", registration(), [], [addis("2027-01-05")])).toBe(false);
    expect(isNewToHsu("NEW_FORM", registration(addis("2027-01-20")), [], [addis("2027-01-05")])).toBe(false);
  });

  it("still, when the cancelled one was marked after this one: the message about this one stays the same", () => {
    expect(isNewToHsu("NEW_FORM", registration(addis("2027-01-05")), [], [addis("2027-01-20")])).toBe(true);
    expect(isNewToHsu("NEW_FORM", registration(), [], [])).toBe(true);
  });
});

describe("who marked a student, and when", () => {
  it("in Addis Ababa time", () => {
    expect(markedText({ by: { name: "Sara Test" }, at: addis("2027-01-03", "16:05") })).toBe("Marked by Sara Test, 3 Jan 2027, 4:05 PM");
    expect(markedText({ by: null, at: addis("2027-01-03", "16:05") })).toBe("Marked by a staff member, 3 Jan 2027, 4:05 PM");
  });
});

describe("why nothing was changed", () => {
  const waiting: MarkStanding = {
    choice: "NEXT_COURSE",
    result: "UNSET",
    enrolledOnHsuAt: null,
    enrolledOnHsuBy: null,
    termCourseId: "bible-spring-1",
    courseNameEn: "Bible Study",
    termLabel: "2026-2027: Spring 1 (1-2/2027)",
  };
  const marked: MarkStanding = { ...waiting, enrolledOnHsuAt: addis("2027-01-03", "16:05"), enrolledOnHsuBy: { name: "Sara Test" } };
  const mark = (now: MarkStanding | null) => whyNotMarked("Abebe Kebede", now, "bible-spring-1");
  const unmark = (now: MarkStanding | null) => whyNotUnmarked("Abebe Kebede", now);

  it("nothing in the way: null", () => {
    expect(mark(waiting)).toBeNull();
    expect(unmark(marked)).toBeNull();
  });

  it("cancelled meanwhile", () => {
    expect(mark(null)).toBe("Abebe Kebede's registration was cancelled.");
    expect(unmark(null)).toBe("Abebe Kebede's registration was cancelled.");
  });

  it("somebody else was first", () => {
    expect(mark(marked)).toBe("Abebe Kebede is already marked as enrolled. Marked by Sara Test, 3 Jan 2027, 4:05 PM.");
    expect(unmark(waiting)).toBe("Abebe Kebede is already marked as not enrolled.");
  });

  it("the course got a result: it is finished, so the mark stays as it is", () => {
    expect(mark({ ...waiting, result: "PASSED" })).toBe("Abebe Kebede already has a result for this course: Passed.");
    expect(unmark({ ...marked, result: "FAILED" })).toBe("Abebe Kebede already has a result for this course: Failed.");
  });

  it("the student changed the course or term since the page was opened", () => {
    expect(mark({ ...waiting, termCourseId: "science-spring-3", courseNameEn: "Science and Religion", termLabel: "2026-2027: Spring 3 (3-4/2027)" })).toBe(
      "Abebe Kebede's registration changed: it is now for Science and Religion, 2026-2027: Spring 3 (3-4/2027).",
    );
  });

  it("a past course was never enrolled through this site", () => {
    for (const choice of ["STAFF_SELECTED", "IMPORTED_HISTORY"] as const) {
      expect(mark({ ...waiting, choice })).toBe("Abebe Kebede's course was added to their history by staff, so there is nothing to mark.");
    }
  });

  it("several at once: each reason, and a long list is cut short with its number", () => {
    expect(refusalText(["A."])).toBe("A. Nothing was changed.");
    expect(refusalText(["A.", "B."])).toBe("A. B. Nothing was changed.");
    expect(refusalText(["1.", "2.", "3.", "4.", "5."])).toBe("1. 2. 3. 4. 5. Nothing was changed.");
    expect(refusalText([..."1234567"].map((n) => `${n}.`))).toBe("1. 2. 3. 4. 5. And 2 more. Nothing was changed.");
  });
});

describe("the students picked in the list, as the browser sends them", () => {
  const abebe = { registrationId: "r1", termCourseId: "tc1", name: "Abebe “A” Kebede" };

  it("are read as they were on the page, without anything else", () => {
    expect(pickedStudents([abebe, { ...abebe, registrationId: "r2", phone: "0911223344" }])).toEqual([abebe, { ...abebe, registrationId: "r2" }]);
  });

  it("anything that can't be read is nobody, never only a part of the list", () => {
    for (const odd of [null, "r1", [], {}, { ...abebe, registrationId: 5 }, { ...abebe, termCourseId: { not: "" } }, { registrationId: "r1" }]) {
      expect(pickedStudents([abebe, odd]), JSON.stringify(odd)).toEqual([]);
    }
    for (const odd of [undefined, null, "r1", abebe]) expect(pickedStudents(odd)).toEqual([]);
  });
});

describe("the page's address", () => {
  it("keeps the picked term, the page and the open message, and stays short without them", () => {
    expect(enrollmentHref("waiting")).toBe("/enrollment");
    expect(enrollmentHref("enrolled")).toBe("/enrollment/enrolled");
    expect(enrollmentHref("waiting", { term: "t1" })).toBe("/enrollment?term=t1");
    expect(enrollmentHref("enrolled", { term: "t1", page: 2, message: "r1" })).toBe("/enrollment/enrolled?term=t1&page=2&message=r1");
    expect(enrollmentHref("waiting", { page: 1 })).toBe("/enrollment");
  });
});
