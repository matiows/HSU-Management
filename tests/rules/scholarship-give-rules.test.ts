import type { CourseResult, PaymentStatus, RegistrationChoice } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { COVER, receiptNote } from "@/lib/scholarship-review-rules";
import {
  alreadyCoveredText,
  claimAnsweredText,
  claimKnown,
  coursesToGive,
  coveredText,
  GIVE_NOTE_MAX,
  GIVE_SCHOLARSHIP,
  givenText,
  giveReceiptNote,
  giveWords,
  linkPopupText,
  nextChangedSince,
  nothingToGiveText,
  parseGiveNote,
  scholarshipStanding,
  standingText,
  waitingText,
  whatGivingDoes,
  type GrantRow,
} from "@/lib/scholarship-give-rules";
import { isMessageKind, messageTexts } from "@/lib/staff-message-texts";
import { formatStudentAuditAction, studentAuditDetail } from "@/lib/student-audit-rules";

/** Slice 8 ticket 03: an Admin gives a scholarship without an application. */

const bible = { id: "bible", nameEn: "Bible Study", sequence: 1, active: true };
const science = { id: "science", nameEn: "Science and Religion", sequence: 2, active: true };
const apologetics = { id: "apologetics", nameEn: "Apologetics", sequence: 3, active: true };
const catalog = [apologetics, bible, science]; // the order they come in says nothing

let count = 0;
/** One registration per term, each term later than the one before. */
function registration(
  courseId: string,
  paymentStatus: PaymentStatus,
  { choice = "NEXT_COURSE", result = "UNSET" }: { choice?: RegistrationChoice; result?: CourseResult } = {},
) {
  count += 1;
  const id = `${courseId}-${count}`;
  return { id, courseId, choice, result, paymentStatus, termId: `t${count}`, term: { startsOn: new Date(Date.UTC(2026, count, 1)) } };
}
const past = (courseId: string, result: CourseResult) => registration(courseId, "NOT_SUBMITTED", { choice: "IMPORTED_HISTORY", result });

describe("the courses an Admin can give a scholarship for", () => {
  const offered = (registrations: ReturnType<typeof registration>[], hasScholarship = false, courses = catalog) => {
    const { registered, next } = coursesToGive({ catalog: courses, registrations, hasScholarship });
    return { registered: registered.map(({ courseId }) => courseId), next: next?.id ?? null };
  };

  it.each([
    ["nothing on file: the first course", [], [], "bible"],
    ["passed the first one before this site", [past("bible", "PASSED")], [], "science"],
    ["failed it: the next one, as on the Existing form", [past("bible", "FAILED")], [], "science"],
    ["no result yet", [past("bible", "UNSET")], [], "science"],
    ["the last course is behind them", [past("science", "PASSED"), past("apologetics", "PASSED")], [], null],
    ["added by staff: never one that wasn't paid here", [registration("bible", "NOT_SUBMITTED", { choice: "STAFF_SELECTED" })], [], "science"],
    ["registered, waits for a scholarship", [registration("science", "AWAITING_SCHOLARSHIP")], ["science"], "apologetics"],
    ["registered, not paid", [registration("science", "NOT_SUBMITTED")], ["science"], "apologetics"],
    ["registered, a receipt waits", [registration("science", "PENDING_REVIEW")], ["science"], "apologetics"],
    ["registered, the receipt was declined", [registration("science", "DECLINED")], ["science"], "apologetics"],
    ["finished without ever paying", [registration("science", "NOT_SUBMITTED", { result: "PASSED" })], ["science"], "apologetics"],
    ["registered and paid", [registration("science", "APPROVED")], [], "apologetics"],
    ["registered for the last one, not paid", [registration("apologetics", "NOT_SUBMITTED")], ["apologetics"], null],
    [
      "a repeat of an earlier course: the next one follows the furthest course, not the last",
      [past("bible", "FAILED"), past("science", "PASSED"), registration("bible", "AWAITING_SCHOLARSHIP", { choice: "RETAKE" })],
      ["bible"],
      "apologetics",
    ],
    [
      "two courses not paid: the newest term first",
      [registration("bible", "NOT_SUBMITTED"), registration("science", "AWAITING_SCHOLARSHIP")],
      ["science", "bible"],
      "apologetics",
    ],
  ] as [string, ReturnType<typeof registration>[], string[], string | null][])("%s", (_what, registrations, registered, next) => {
    expect(offered(registrations)).toEqual({ registered, next });
  });

  it("a retired course is never the next one", () => {
    expect(offered([past("science", "PASSED")], false, [bible, science, { ...apologetics, active: false }])).toEqual({ registered: [], next: null });
    expect(offered([], false, [{ ...bible, active: false }, science])).toEqual({ registered: [], next: "science" });
  });

  it("a student who has a scholarship: only courses they are registered for, never a next one", () => {
    expect(offered([registration("bible", "COVERED_BY_SCHOLARSHIP"), registration("science", "PENDING_REVIEW")], true)).toEqual({
      registered: ["science"],
      next: null,
    });
    expect(offered([registration("science", "COVERED_BY_SCHOLARSHIP")], true)).toEqual({ registered: [], next: null });
    expect(offered([], true)).toEqual({ registered: [], next: null });
  });

  it("says why nothing is offered", () => {
    const nothing = "Nothing to give a scholarship for: no course they are registered for still has to be paid, and there is no next course";
    expect(nothingToGiveText({ catalog, registrations: [past("apologetics", "PASSED")] })).toBe(`${nothing} after Apologetics.`);
    expect(nothingToGiveText({ catalog: [], registrations: [] })).toBe(`${nothing}.`);
  });
});

// ---------- What is on file ----------

const at = new Date("2027-01-03T13:05:00.000Z"); // 4:05 PM in Addis Ababa
const later = new Date("2027-02-04T08:00:00.000Z");
const evenLater = new Date("2027-04-05T08:00:00.000Z");
const grant = (id: string, over: Partial<GrantRow> = {}): GrantRow => ({
  id,
  status: "ACTIVE",
  createdAt: at,
  carriedFromId: null,
  registrationId: `reg-${id}`,
  course: science,
  grantedBy: { name: "Sara Test" },
  revokedAt: null,
  revokedBy: null,
  undoneAt: null,
  ...over,
});

describe("whether a student has a scholarship", () => {
  it("none on file", () => {
    const standing = scholarshipStanding([]);
    expect(standing).toEqual({ running: null, ended: null });
    expect(standingText(standing)).toBe("No scholarship on file.");
  });

  it("one that goes on from course to course is one scholarship: since the first, given by who gave that", () => {
    const rows = [
      grant("c", { createdAt: evenLater, carriedFromId: "b", course: apologetics, grantedBy: null }),
      grant("a", { course: bible }),
      grant("b", { createdAt: later, carriedFromId: "a", grantedBy: { name: "Dawit Test" } }),
    ];
    const standing = scholarshipStanding(rows);
    expect(standing.running).toMatchObject({ since: { at, by: "Sara Test" }, waitsFor: null });
    expect(standingText(standing)).toBe("Has a scholarship since 3 Jan 2027, given by Sara Test.");
  });

  it("waits for a course they aren't registered for: only the newest one says so", () => {
    const waiting = grant("w", { registrationId: null, course: apologetics });
    expect(scholarshipStanding([waiting]).running?.waitsFor).toMatchObject({ id: "apologetics", nameEn: "Apologetics" });
    // It covered another course since, so it goes on from there.
    const covers = grant("x", { createdAt: later, carriedFromId: "w" });
    expect(scholarshipStanding([waiting, covers]).running?.waitsFor).toBeNull();
    expect(waitingText("Apologetics", false)).toBe("Will cover Apologetics when they register.");
    expect(waitingText("Apologetics", true)).toBe("It is for Apologetics. They are registered for that course, but it isn't covered yet.");
  });

  it("one that ended: when and by whom; a new one counts again", () => {
    const over = { status: "REVOKED", revokedAt: later, revokedBy: { name: "Dawit Test" } } as const;
    const standing = scholarshipStanding([grant("a", over), grant("old", { ...over, revokedAt: at })]);
    expect(standing).toEqual({ running: null, ended: { at: later, by: "Dawit Test" } });
    expect(standingText(standing)).toBe("No scholarship now. The last one ended 4 Feb 2027, by Dawit Test.");
    expect(scholarshipStanding([grant("a", over), grant("b", { createdAt: evenLater })])).toMatchObject({ running: { id: "b" }, ended: null });
  });

  it("a covered course says since when and by whom, also when the site did it", () => {
    expect(coveredText({ at, by: "Sara Test" })).toBe("Covered 3 Jan 2027 by Sara Test");
    expect(coveredText({ at, by: null })).toBe("Covered 3 Jan 2027 by the site");
  });
});

describe("the claims box: what the site knows", () => {
  const none = scholarshipStanding([]);
  const running = scholarshipStanding([grant("a", { course: bible })]);
  const ended = scholarshipStanding([grant("a", { status: "REVOKED", revokedAt: later, revokedBy: { name: "Dawit Test" } })]);
  const course = { choice: "NEXT_COURSE", paymentStatus: "AWAITING_SCHOLARSHIP" } as const;

  it.each([
    ["none on file", none, course, "Says they have a scholarship, but none is on file", null],
    ["has one, a repeated course", running, { ...course, choice: "RETAKE" }, "Has a scholarship, but this is a repeated course", "Since 3 Jan 2027, given by Sara Test."],
    ["has one", running, course, "Has a scholarship, but it doesn't cover this course yet", "Since 3 Jan 2027, given by Sara Test."],
    ["it covers the course already", running, { ...course, paymentStatus: "COVERED_BY_SCHOLARSHIP" }, "Has a scholarship that covers this course", "Since 3 Jan 2027, given by Sara Test."],
    ["had one that ended", ended, course, "Had a scholarship that ended", "It ended 4 Feb 2027, by Dawit Test."],
    ["a repeat of a course, and it ended", ended, { ...course, choice: "RETAKE" }, "Had a scholarship that ended", "It ended 4 Feb 2027, by Dawit Test."],
    ["a repeat, and none on file", none, { ...course, choice: "RETAKE" }, "Says they have a scholarship, but none is on file", null],
  ] as const)("%s", (_what, standing, registered, label, detail) => {
    expect(claimKnown(standing, registered)).toEqual({ label, detail });
  });

  it("the popup of “Send payment link” never says that none was found when there is or was one", () => {
    const place = "Science and Religion · 2026-2027: Spring 1 (1-2/2027)";
    const change = "The message says that we couldn't find a scholarship. Change that before you send it.";
    expect(linkPopupText(none, place)).toEqual([`No scholarship was found for ${place}.`]);
    expect(linkPopupText(running, place)).toEqual([`The student has a scholarship, but it doesn't cover ${place}.`, change]);
    expect(linkPopupText(ended, place)).toEqual([`The student's scholarship ended, so it doesn't cover ${place}.`, change]);
  });

  it("answered by somebody else meanwhile", () => {
    expect(claimAnsweredText({ at, by: "Sara Test" })).toBe("This claim was answered meanwhile by Sara Test, 3 Jan 2027, 4:05 PM.");
    expect(claimAnsweredText(null)).toBe("This claim isn't open any more.");
  });
});

// ---------- The popup ----------

describe("the popup", () => {
  it("a receipt comes first: the money goes back outside the site, in the words of an application", () => {
    expect(giveReceiptNote("PENDING", false)).toBe("A receipt for this course waits for review. If you give the scholarship, give the money back outside the site.");
    expect(giveReceiptNote("DECLINED", false)).toBe("Their receipt for this course was declined. If you give the scholarship and money came in, give it back outside the site.");
    expect(giveReceiptNote("PENDING", true)).toBe("A receipt for this course waits for review. If you cover the course, give the money back outside the site.");
    expect(giveReceiptNote(null, false)).toBeNull();
    // The application page keeps its own words.
    expect(receiptNote("PENDING", "PENDING_REVIEW", "PENDING")).toBe("If you approve this application, give the money back outside the site.");
  });

  it("nobody reads “give” for somebody who has a scholarship already", () => {
    expect(Object.values(giveWords(false))).toEqual(["Give scholarship", "Give a scholarship", "Give scholarship"]);
    expect(Object.values(giveWords(true))).toEqual(["Cover with their scholarship", "Cover with their scholarship", "Cover this course"]);
  });

  it("then says what was done: covered with a message to send, or waiting without one", () => {
    expect(givenText("Apologetics", true)).toBe("The scholarship covers Apologetics. The message for the student is below.");
    expect(givenText("Apologetics", false)).toBe("Scholarship given. It will cover Apologetics when they register.");
  });

  it("says what happens, for a course they are registered for, with the scholarship they have, and for the next one", () => {
    const now = "Science and Religion is covered at once: the student doesn't have to pay 1,600 birr.";
    const message = "You get a message to send to the student.";
    const registered = { courseNameEn: "Science and Religion", amountDue: 1600 };
    expect(whatGivingDoes(registered, false)).toEqual([now, message]);
    expect(whatGivingDoes(registered, true)).toEqual(["It is the scholarship they already have, not a second one.", now, message]);
    expect(whatGivingDoes({ courseNameEn: "Apologetics", amountDue: null }, false)).toEqual([
      "Will cover Apologetics when they register. Nothing changes until then, and there is no message for the student.",
    ]);
  });

  it("asks for a short note", () => {
    expect(parseGiveNote("  Had one before.  ")).toEqual({ ok: true, value: "Had one before." });
    for (const empty of ["", "  \n "]) expect(parseGiveNote(empty)).toEqual({ ok: false, error: "Write a short note." });
    expect(parseGiveNote("x".repeat(GIVE_NOTE_MAX)).ok).toBe(true);
    expect(parseGiveNote("x".repeat(GIVE_NOTE_MAX + 1))).toEqual({ ok: false, error: "Keep the note under 500 characters." });
  });

  it("the next course isn't what the Admin read any more", () => {
    const seen = apologetics;
    expect(nextChangedSince(seen, { next: apologetics, registeredIn: null })).toBeNull();
    const text = (what: string) => `This changed since you opened it. ${what}`;
    expect(nextChangedSince(seen, { next: null, registeredIn: "2026-2027: Spring 1 (1-2/2027)" })).toBe(
      text("The student registered for Apologetics, 2026-2027: Spring 1 (1-2/2027) meanwhile."),
    );
    expect(nextChangedSince(seen, { next: science, registeredIn: null })).toBe(text("Their next course is Science and Religion now."));
    expect(nextChangedSince(seen, { next: null, registeredIn: null })).toBe(text("There is no next course for them any more."));
  });

  it("tells the second Admin who covered it", () => {
    expect(alreadyCoveredText({ at, by: "Sara Test" })).toBe("A scholarship covers this course by now: given by Sara Test, 3 Jan 2027, 4:05 PM. Nothing was changed.");
    expect(alreadyCoveredText({ at, by: null })).toBe("A scholarship covers this course by now: given by the site, 3 Jan 2027, 4:05 PM. Nothing was changed.");
  });
});

// ---------- Message and history ----------

describe("message 4: a scholarship covers the course (approved by the owner, 26 Dec 2026)", () => {
  it("word for word, in both languages; about the course, without a link or an amount", () => {
    const { am, en } = messageTexts("scholarshipCovers", {
      name: "Mulu Bekele Ayele",
      courseNameAm: "ሳይንስ እና ሃይማኖት",
      courseNameEn: "Science and Religion",
      termLabel: "2026-2027: Spring 1 (1-2/2027)",
      amountDue: 0,
      link: "",
      reason: null,
    });
    expect(am).toEqual({
      subject: "ሳይንስ እና ሃይማኖት · St. Philip College",
      body: "ሰላም Mulu Bekele Ayele፣ የሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) ክፍያዎ በስኮላርሺፕዎ ተሸፍኗል። ለዚህ ኮርስ ምንም መክፈል አይጠበቅብዎትም።",
    });
    expect(en).toEqual({
      subject: "Science and Religion · St. Philip College",
      body:
        "Hello Mulu Bekele Ayele, your scholarship covers Science and Religion (2026-2027: Spring 1 (1-2/2027)). " +
        "You don't have to pay anything for this course.",
    });
    expect(isMessageKind("scholarshipCovers")).toBe(true);
  });
});

describe("the change history", () => {
  const course = { course: "Bible Study", term: "2026-2027: Spring 1 (1-2/2027)", note: "private" };

  it("says how a course came to be covered, never the note", () => {
    expect(studentAuditDetail(COVER, { why: "direct", ...course })).toBe("Given by an Admin, without an application\nBible Study · 2026-2027: Spring 1 (1-2/2027)");
    expect(studentAuditDetail(COVER, { why: "claim", ...course })).toBe("Given for “I already have a scholarship”\nBible Study · 2026-2027: Spring 1 (1-2/2027)");
    expect(studentAuditDetail(COVER, { why: "application", ...course })).toContain("Scholarship application approved");
  });

  it("and says for which course one waits", () => {
    expect(formatStudentAuditAction(GIVE_SCHOLARSHIP)).toBe("Gave a scholarship");
    expect(studentAuditDetail(GIVE_SCHOLARSHIP, course)).toBe("Will cover Bible Study when they register.");
    for (const odd of [null, "text", {}]) expect(studentAuditDetail(GIVE_SCHOLARSHIP, odd)).toBeNull();
  });
});
