import type { CourseResult, PaymentStatus, RegistrationChoice } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  amountAfterChange,
  amountText,
  changedSince,
  choiceAfterChange,
  enrolledWarning,
  feesAfterChange,
  offeredTerms,
  whyNotChanged,
  whyNotInto,
  type ChangeSeen,
} from "@/lib/course-change-rules";
import type { CardRegistration } from "@/lib/existing-student-rules";

/** Slice 7 ticket 08: staff change the course or term of a registration. */

const NOW = new Date("2027-01-20T09:00:00.000Z");
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const bible = { id: "bible", nameEn: "Bible Study", sequence: 1, active: true };
const science = { id: "science", nameEn: "Science and Religion", sequence: 2, active: true };
const apologetics = { id: "apologetics", nameEn: "Apologetics", sequence: 3, active: true };
const old = { id: "old", nameEn: "Church History", sequence: 4, active: false };
type Course = typeof bible;

const term = (id: string, startsOn: string, endsOn: string, courses: Course[] = [bible, science, apologetics], fee = 1700) => ({
  id,
  label: `Term ${id}`,
  startsOn: day(startsOn),
  endsOn: day(endsOn),
  fee,
  termCourses: courses.map((course) => ({ id: `${course.id}@${id}`, course })),
});
const over = term("over", "2026-11-01", "2027-01-19");
const running = term("running", "2027-01-20", "2027-02-28");
const coming = term("coming", "2027-03-01", "2027-04-30", [apologetics, bible, old], 2000);

type Other = { termId: string; courseId: string; result: CourseResult };
const offered = (currentTermCourseId: string, others: Other[] = [], terms = [coming, running, over], now = NOW) =>
  offeredTerms({ currentTermCourseId, others, terms, now }).map(({ id, courses }) => [id, courses.map((course) => course.courseId)]);

describe("whether a registration can be changed", () => {
  const standing = { choice: "NEXT_COURSE" as RegistrationChoice, result: "UNSET" as CourseResult, lateSubmissions: 0 };

  it("yes, however it was paid, from either form", () => {
    for (const choice of ["NEW_STUDENT", "NEXT_COURSE", "RETAKE", "CONTINUE_AFTER_FAIL"] as const) {
      expect(whyNotChanged({ ...standing, choice })).toBeNull();
    }
  });

  it("not once the course has a pass or fail", () => {
    expect(whyNotChanged({ ...standing, result: "PASSED" })).toBe(
      "This course already has a result: Passed, so the course and term can't be changed.",
    );
    expect(whyNotChanged({ ...standing, result: "FAILED" })).toContain("a result: Failed");
  });

  it("not a past course, and not one with late work", () => {
    for (const choice of ["STAFF_SELECTED", "IMPORTED_HISTORY"] as const) {
      expect(whyNotChanged({ ...standing, choice })).toBe("This is a past course from the student's history, not a registration.");
    }
    expect(whyNotChanged({ ...standing, lateSubmissions: 1 })).toBe(
      "The student already sent late work for this course, so the course and term can't be changed.",
    );
  });
});

describe("what can be picked", () => {
  it("running and coming terms, soonest first, each with its active courses in the order of the catalog", () => {
    expect(offered("bible@running")).toEqual([
      ["running", ["science", "apologetics"]], // not what they have now
      ["coming", ["bible", "apologetics"]], // not the retired one
    ]);
  });

  it("a term counts until its last day is over in Addis Ababa", () => {
    // 19 Jan ends at 21:00 UTC.
    expect(offered("bible@running", [], [over], new Date("2027-01-19T20:59:00.000Z"))).toEqual([["over", ["bible", "science", "apologetics"]]]);
    expect(offered("bible@running", [], [over], new Date("2027-01-19T21:00:00.000Z"))).toEqual([]);
  });

  it("not a course they passed; one they failed or haven't finished can be", () => {
    const others: Other[] = [
      { termId: "long-ago", courseId: "bible", result: "PASSED" },
      { termId: "long-ago-2", courseId: "science", result: "FAILED" },
    ];
    expect(offered("apologetics@running", others)).toEqual([
      ["running", ["science"]],
      ["coming", ["apologetics"]],
    ]);
    // Passed once and failed another time is passed.
    expect(offered("apologetics@running", [...others, { termId: "x", courseId: "science", result: "PASSED" }])).toEqual([
      ["coming", ["apologetics"]],
    ]);
  });

  it("not a term they have another course in; a term with nothing to pick is left out", () => {
    expect(offered("bible@running", [{ termId: "coming", courseId: "apologetics", result: "UNSET" }])).toEqual([
      ["running", ["science", "apologetics"]],
    ]);
    expect(offered("bible@running", [], [term("running", "2027-01-20", "2027-02-28", [bible])])).toEqual([]);
  });

  it("each term says whether it is running, and its fee", () => {
    const [first, second] = offeredTerms({ currentTermCourseId: "bible@running", others: [], terms: [coming, running], now: NOW });
    expect(first).toMatchObject({ label: "Term running", note: "Running now · Fee 1,700 birr", fee: 1700 });
    expect(second).toMatchObject({ label: "Term coming", note: "Starts 1 Mar 2027 · Fee 2,000 birr", fee: 2000 });
    expect(second.courses[0]).toEqual({ termCourseId: "bible@coming", courseId: "bible", nameEn: "Bible Study" });
  });

  it("says why something can't be picked any more", () => {
    const why = (where: ReturnType<typeof term>, course: Course, others: Other[] = []) =>
      whyNotInto({ term: where, termCourse: { id: `${course.id}@${where.id}`, course } }, { currentTermCourseId: "bible@running", others, now: NOW });
    expect(why(coming, bible)).toBeNull();
    expect(why(over, bible)).toBe("Term over is over.");
    expect(why(coming, old)).toBe("Church History is retired.");
    expect(why(running, bible)).toBe("The registration is already for Bible Study, Term running.");
    expect(why(coming, bible, [{ termId: "coming", courseId: "science", result: "UNSET" }])).toBe("The student already has a course in Term coming.");
    expect(why(coming, bible, [{ termId: "x", courseId: "bible", result: "PASSED" }])).toBe("The student already passed Bible Study.");
  });
});

describe("the choice on record follows the new course", () => {
  const catalog = [bible, science, apologetics, old];
  let count = 0;
  const taken = (courseId: string, result: CourseResult, startsOn: string): CardRegistration => ({
    id: `r${(count += 1)}`,
    courseId,
    result,
    termId: `t-${startsOn}`,
    term: { startsOn: day(startsOn) },
  });
  const choice = (registrations: CardRegistration[], to: Course, from: { courseId: string; choice: RegistrationChoice } = { courseId: "?", choice: "NEXT_COURSE" }) =>
    choiceAfterChange({ catalog, registrations }, from, to.id);

  it("nothing else on file: the first course is “New student”, any other “Next course”", () => {
    expect(choice([], bible)).toBe("NEW_STUDENT");
    expect(choice([], science)).toBe("NEXT_COURSE");
    expect(choice([], apologetics)).toBe("NEXT_COURSE");
  });

  it("as the Existing form would write it", () => {
    const passed = [taken("bible", "PASSED", "2026-01-01")];
    const failed = [taken("bible", "FAILED", "2026-01-01")];
    expect(choice(passed, science)).toBe("NEXT_COURSE");
    expect(choice(failed, science)).toBe("CONTINUE_AFTER_FAIL");
    expect(choice(failed, bible)).toBe("RETAKE");
    expect(choice([taken("bible", "UNSET", "2026-01-01")], science)).toBe("NEXT_COURSE");
  });

  it("for a course that form wouldn't offer: taken before is “Retake”, else by the furthest course", () => {
    const [passed, failed] = [taken("bible", "PASSED", "2026-01-01"), taken("bible", "FAILED", "2026-01-01")];
    expect(choice([passed], apologetics)).toBe("NEXT_COURSE"); // skips one
    expect(choice([failed], apologetics)).toBe("CONTINUE_AFTER_FAIL");
    expect(choice([taken("science", "PASSED", "2026-01-01")], bible)).toBe("NEXT_COURSE"); // an earlier one, never taken
    expect(choice([taken("bible", "UNSET", "2026-01-01"), taken("science", "PASSED", "2026-03-01")], bible)).toBe("RETAKE");
  });

  it("another term only: what was chosen stays, also when the result of the course before came in since", () => {
    const later = [taken("science", "UNSET", "2027-03-01")];
    expect(choice(later, bible, { courseId: "bible", choice: "NEW_STUDENT" })).toBe("NEW_STUDENT");
    // Worked out again, it would hide from staff that they chose Science before they failed Bible Study.
    expect(choice([taken("bible", "FAILED", "2026-01-01")], science, { courseId: "science", choice: "NEXT_COURSE" })).toBe("NEXT_COURSE");
  });
});

describe("the amount due", () => {
  const registration = (paymentStatus: PaymentStatus) => ({ termId: "running", paymentStatus, feeAmount: 1700, amountDue: 1700 });

  it("another course in the same term: as it was, also when the term's fee was changed since", () => {
    expect(feesAfterChange(registration("NOT_SUBMITTED"), { id: "running", fee: 1900 })).toEqual({ feeAmount: 1700, amountDue: 1700 });
  });

  it.each(["NOT_SUBMITTED", "DECLINED", "PENDING_REVIEW", "AWAITING_SCHOLARSHIP"] as const)("another term, not paid (%s): that term's fee", (status) => {
    expect(feesAfterChange(registration(status), { id: "coming", fee: 2000 })).toEqual({ feeAmount: 2000, amountDue: 2000 });
  });

  it.each(["APPROVED", "COVERED_BY_SCHOLARSHIP"] as const)("another term, paid (%s): as it was paid", (status) => {
    expect(feesAfterChange(registration(status), { id: "coming", fee: 2000 })).toEqual({ feeAmount: 1700, amountDue: 1700 });
  });

  it("the popup says the same amount", () => {
    for (const status of ["NOT_SUBMITTED", "PENDING_REVIEW", "APPROVED", "COVERED_BY_SCHOLARSHIP"] as const) {
      for (const term of [{ id: "running", fee: 1900 }, { id: "coming", fee: 2000 }]) {
        const seen = { amountDue: 1700, paid: status === "APPROVED", covered: status === "COVERED_BY_SCHOLARSHIP" };
        expect(amountAfterChange({ termId: "running", seen }, term)).toBe(feesAfterChange(registration(status), term).amountDue);
      }
    }
  });
});

describe("what the popup says", () => {
  it("enrolled on HSU: the tick goes, and what to do there", () => {
    expect(enrolledWarning("Bible Study", "Term running")).toBe(
      "This student is enrolled on HSU for Bible Study, Term running. Take them out of it there too. The tick is removed here, so they are in “Not enrolled” again.",
    );
  });

  it("about the amount", () => {
    expect(amountText({ amountDue: 1700, paid: false, covered: false }, 2000)).toBe("The amount due changes from 1,700 to 2,000 birr.");
    expect(amountText({ amountDue: 1700, paid: false, covered: false }, 1700)).toBe("The amount due stays 1,700 birr.");
    expect(amountText({ amountDue: 1700, paid: true, covered: false }, 1700)).toBe("It stays paid. The amount stays 1,700 birr.");
  });
});

describe("the registration changed since the popup was opened", () => {
  const seen: ChangeSeen = { termCourseId: "bible@running", enrolled: false, paid: false, covered: false, amountDue: 1700 };
  const now = { ...seen, courseNameEn: "Bible Study", termLabel: "Term running" };

  it("null when it is what was confirmed", () => {
    expect(changedSince(seen, now)).toBeNull();
  });

  it.each([
    ["another course or term", { termCourseId: "science@coming", courseNameEn: "Science and Religion", termLabel: "Term coming" }, "It is for Science and Religion, Term coming now."],
    ["ticked meanwhile", { enrolled: true }, "The student was marked as enrolled on HSU meanwhile."],
    ["approved meanwhile", { paid: true }, "The payment was approved meanwhile."],
    ["another amount", { amountDue: 1500 }, "The amount due is 1,500 birr now."],
  ])("%s", (_what, over, text) => {
    expect(changedSince(seen, { ...now, ...over })).toBe(`This registration changed. ${text}`);
  });

  it("unticked, and the approval undone", () => {
    expect(changedSince({ ...seen, enrolled: true, paid: true }, now)).toBe(
      "This registration changed. The student isn't marked as enrolled on HSU any more. The payment isn't approved any more.",
    );
  });
});
