import type { PaymentStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { feesAfterChange } from "@/lib/course-change-rules";
import { isEditTokenActive, type EditTokenRegistration } from "@/lib/new-student-rules";
import { coverageFor, coveredOrder, RECEIPT_WITH_SCHOLARSHIP, receiptNeedsAdmin, type CoverageGrant } from "@/lib/scholarship-cover-rules";
import { claimKnown, scholarshipStanding } from "@/lib/scholarship-give-rules";
import { COVER } from "@/lib/scholarship-review-rules";
import { formatStudentAuditAction, studentAuditDetail } from "@/lib/student-audit-rules";

/** Slice 8 ticket 04: the site covers the next course by itself. */

const COVERED = "COVERED_BY_SCHOLARSHIP";

// ---------- The rule ----------

let day = 0;
/** One row per course; each later than the one before. `admin`: given by an Admin, not by the site. */
function row(id: string, courseId: string, over: Partial<CoverageGrant> & { admin?: boolean } = {}): CoverageGrant {
  day += 1;
  const { admin = false, ...rest } = over;
  return {
    id,
    courseId,
    status: "ACTIVE",
    createdAt: new Date(Date.UTC(2026, 0, day)),
    registrationId: `registration-${id}`,
    carriedFromId: null,
    grantedById: admin ? "admin" : null,
    undoneAt: null,
    ...rest,
  };
}

/** It covered Bible Study, and goes on. */
const running = [row("bible", "BIBLE", { admin: true })];
const ended = [row("bible", "BIBLE", { admin: true, status: "REVOKED" })];
const next = { ticked: true, hasReceipt: false, kind: "next", courseId: "SCIENCE", grants: running } as const;
const repeat = { ...next, kind: "again", courseId: "BIBLE" } as const;
/** Nothing on file about them: the form offers every course, and nobody knows which one is the next. */
const anyCourse = { ...next, kind: "choose" } as const;

const gift = row("gift", "BIBLE", { admin: true, registrationId: null });
const again = row("again", "BIBLE", { carriedFromId: "gift", registrationId: null });
const third = row("third", "BIBLE", { carriedFromId: "again", registrationId: null });
const later = row("later", "SCIENCE", { carriedFromId: "gift", registrationId: null });
const paidFor = [row("start", "BIBLE", { admin: true }), row("site", "SCIENCE", { carriedFromId: "start", registrationId: null })];

describe("which course the site covers by itself", () => {
  it.each<[string, Parameters<typeof coverageFor>[0], string | null]>([
    // The next course.
    ["the next course", next, "bible"],
    ["a first course, with a scholarship that waits for it", { ...next, kind: "starter", courseId: "BIBLE", grants: [gift] }, "gift"],
    ["the next course, while the scholarship still waits for another one", { ...next, grants: [gift] }, "gift"],
    ["it goes on from the newest row, whatever order they come in", { ...next, courseId: "APOLOGETICS", grants: [later, gift] }, "later"],
    // What always comes first.
    ["without the tick", { ...next, ticked: false }, null],
    ["with a receipt", { ...next, hasReceipt: true }, null],
    ["no scholarship on file", { ...next, grants: [] }, null],
    ["the scholarship ended", { ...next, grants: ended }, null],
    ["one ended, and a new one runs", { ...next, grants: [...ended, later] }, "later"],
    ["the form doesn't offer them this course any more", { ...next, kind: null }, null],
    ["not even the exact one", { ...repeat, kind: null, grants: [gift] }, null],
    // Nothing on file: only what an Admin gave it for.
    ["nothing on file, another course than the one it was given for", { ...anyCourse, grants: [gift] }, null],
    ["nothing on file, the first course, but it was given for another one", { ...next, kind: "starter", courseId: "BIBLE", grants: [{ ...gift, courseId: "SCIENCE" }] }, null],
    ["nothing on file, exactly the one it was given for", { ...anyCourse, grants: [{ ...gift, courseId: "SCIENCE" }] }, "gift"],
    // A repeated course.
    ["a repeated course", repeat, null],
    ["a repeated course that an Admin gave it for", { ...repeat, grants: [gift] }, "gift"],
    ["the same, with a receipt", { ...repeat, hasReceipt: true, grants: [gift] }, null],
    ["the same, without the tick", { ...repeat, ticked: false, grants: [gift] }, null],
    ["the same, once it ended", { ...repeat, grants: [{ ...gift, status: "REVOKED" }] }, null],
    ["a repeat given by an Admin, cancelled, registered again", { ...repeat, grants: [gift, again] }, "again"],
    ["and a second time", { ...repeat, grants: [third, again, gift] }, "third"],
    ["a repeat that an Admin covers in another term", { ...repeat, grants: [{ ...gift, registrationId: "other" }] }, null],
    ["an Admin gave it for this repeat, but it went on to the next course since", { ...repeat, grants: [gift, later] }, null],
    ["another repeat than the one it was given for", { ...repeat, courseId: "SCIENCE", grants: [gift] }, null],
    ["the site covered it once, the student cancelled, paid for it and failed", { ...repeat, courseId: "SCIENCE", grants: paidFor }, null],
  ])("%s", (_what, input, goesOnFrom) => {
    expect(coverageFor(input)).toBe(goesOnFrom);
  });

  it("rows that point at each other don't hang it", () => {
    const [a, b] = [row("a", "BIBLE", { carriedFromId: "b", registrationId: null }), row("b", "BIBLE", { carriedFromId: "a", registrationId: null })];
    expect(coverageFor({ ...repeat, grants: [a, b] })).toBeNull();
  });
});

// ---------- The edit link ----------

describe("the edit link of a covered course", () => {
  const now = new Date("2026-11-15T12:00:00.000Z");
  const link: EditTokenRegistration = {
    editToken: "secret",
    editTokenExpiresAt: new Date("2026-11-17T12:00:00.000Z"),
    paymentStatus: COVERED,
    enrolledOnHsuAt: null,
    scholarshipApplications: [],
    grant: { grantedById: null },
  };

  it("stays open when the site covered it, or it would show that a scholarship was found", () => {
    expect(isEditTokenActive(link, now)).toBe(true);
  });

  it.each<[string, Partial<EditTokenRegistration>]>([
    ["an Admin covered it", { grant: { grantedById: "admin" } }],
    ["nobody knows who did", { grant: null }],
    ["its 48 hours are over", { editTokenExpiresAt: now }],
    ["they are enrolled on HSU", { enrolledOnHsuAt: now }],
    ["an application was decided", { scholarshipApplications: [{ status: "DECLINED" }] }],
  ])("ends when %s", (_what, over) => {
    expect(isEditTokenActive({ ...link, ...over }, now)).toBe(false);
  });

  it("goes by the payment once nothing covers the course any more", () => {
    expect(isEditTokenActive({ ...link, paymentStatus: "PENDING_REVIEW", grant: null }, now)).toBe(true);
    expect(isEditTokenActive({ ...link, paymentStatus: "APPROVED", grant: null }, now)).toBe(false);
  });
});

describe("another term for a covered course", () => {
  it("nothing is due, and the full fee is the new term's: it is asked for again once nothing covers the course", () => {
    const covered = { termId: "winter", paymentStatus: COVERED, feeAmount: 1700, amountDue: 0 } as const;
    expect(feesAfterChange(covered, { id: "spring", fee: 2000 })).toEqual({ feeAmount: 2000, amountDue: 0 });
    expect(feesAfterChange(covered, { id: "winter", fee: 1900 })).toEqual({ feeAmount: 1700, amountDue: 0 });
  });
});

// ---------- What staff read ----------

describe("a scholarship and a receipt", () => {
  const standing = scholarshipStanding([
    {
      id: "a",
      status: "ACTIVE",
      createdAt: new Date("2027-01-03T13:05:00.000Z"),
      carriedFromId: null,
      registrationId: "r",
      course: { id: "BIBLE", nameEn: "Bible Study" },
      grantedBy: { name: "Sara Test" },
      revokedAt: null,
      revokedBy: null,
      undoneAt: null,
    },
  ]);

  it.each([
    ["NEXT_COURSE", "PENDING_REVIEW", "Has a scholarship and sent a receipt"],
    ["NEXT_COURSE", "APPROVED", "Has a scholarship and sent a receipt"],
    ["RETAKE", "PENDING_REVIEW", "Has a scholarship and sent a receipt, but this is a repeated course"],
    // A declined one is no receipt any more.
    ["NEXT_COURSE", "DECLINED", "Has a scholarship, but it doesn't cover this course yet"],
    ["RETAKE", "DECLINED", "Has a scholarship, but this is a repeated course"],
    ["RETAKE", "AWAITING_SCHOLARSHIP", "Has a scholarship, but this is a repeated course"],
  ] as const)("the claim, %s, %s", (choice, paymentStatus, label) => {
    expect(claimKnown(standing, { choice, paymentStatus })).toEqual({ label, detail: "Since 3 Jan 2027, given by Sara Test." });
  });

  it("the warning, word for word (spec 5)", () => {
    expect(RECEIPT_WITH_SCHOLARSHIP).toBe("This student has a scholarship. Ask an Admin before approving.");
  });

  it.each<[PaymentStatus, boolean, boolean]>([
    ["PENDING_REVIEW", true, true],
    ["PENDING_REVIEW", false, false],
    [COVERED, true, false],
    ["APPROVED", true, false],
    ["DECLINED", true, false],
    ["NOT_SUBMITTED", true, false],
    ["AWAITING_SCHOLARSHIP", true, false],
  ])("only while the receipt waits and nothing covers the course: %s, a scholarship %s", (paymentStatus, hasScholarship, warns) => {
    expect(receiptNeedsAdmin(paymentStatus, hasScholarship)).toBe(warns);
  });
});

describe("the list “Covered automatically”", () => {
  const covered = (id: string, at: number, told: boolean) => ({ id, registrationId: `r-${id}`, coveredAt: new Date(Date.UTC(2027, 0, at)), told });
  const list = [covered("a", 1, false), covered("b", 2, true), covered("c", 3, false), covered("d", 4, true), covered("e", 3, false)];
  const ids = (open?: string) => coveredOrder(list, open).map(({ id }) => id);

  it("who wasn't told yet first, then the newest first", () => {
    expect(ids()).toEqual(["e", "c", "a", "d", "b"]);
  });

  it("the row whose message is open keeps its place once it was used", () => {
    expect(ids("r-b")).toEqual(["e", "c", "b", "a", "d"]);
  });
});

// ---------- The history ----------

describe("the change history", () => {
  const winter = { course: "Science and Religion", term: "Winter 1" };
  const spring = { ...winter, term: "Spring 1" };
  const bible = { course: "Bible Study", term: "Winter 1" };
  const waiting = { claimsSponsorship: true, hasReceipt: false, paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, studentStatus: "DEFERRED" };
  const covered = { ...waiting, paymentStatus: COVERED, amountDue: 0, studentStatus: "ACTIVE" };
  const edit = (after: object, before: object) => studentAuditDetail("registration.existingForm.edit", after, before);

  it("says that the site covered a course by itself, and why", () => {
    expect(formatStudentAuditAction(COVER)).toBe("Covered a course with a scholarship");
    expect(studentAuditDetail(COVER, { ...winter, why: "ticked" })).toBe(
      "The student ticked “I already have a scholarship”, and has one\nScience and Religion · Winter 1",
    );
  });

  it("an edit: from what to what, and what became of the cover", () => {
    expect(edit({ ...covered, ...spring }, { ...covered, ...winter })).toBe(
      "From: Science and Religion · Winter 1\nTo: Science and Religion · Spring 1\nStill covered by the scholarship",
    );
    expect(edit({ ...waiting, ...bible }, { ...covered, ...winter })).toBe(
      [
        "From: Science and Religion · Winter 1",
        "To: Bible Study · Winter 1",
        "Not covered by the scholarship any more",
        "Amount due: from 0 to 1,700 birr",
        "Student's status: from Active to Deferred",
      ].join("\n"),
    );
    // Covered by this edit: that has an entry of its own.
    expect(edit({ ...waiting, ...winter }, { ...waiting, ...bible })).toBe("From: Bible Study · Winter 1\nTo: Science and Religion · Winter 1");
  });

  it("an edit of the tick", () => {
    expect(edit({ ...waiting, ...winter, claimsSponsorship: false, hasReceipt: true, paymentStatus: "PENDING_REVIEW" }, { ...covered, ...winter })).toBe(
      [
        "Took back “I already have a scholarship”",
        "Sent a receipt",
        "Not covered by the scholarship any more",
        "Amount due: from 0 to 1,700 birr",
        "Student's status: from Active to Deferred",
      ].join("\n"),
    );
    expect(edit({ ...waiting, ...winter }, { ...waiting, ...winter, claimsSponsorship: false })).toBe("Ticked “I already have a scholarship”");
  });

  it("an older entry, which didn't keep the names, says only what it knows", () => {
    const old = { termId: "a", courseId: "b", amountDue: 1600, claimsSponsorship: true, paymentStatus: "AWAITING_SCHOLARSHIP", hasReceipt: false };
    expect(edit({ ...old, termId: "c", amountDue: 1700 }, old)).toBe("Amount due: from 1,600 to 1,700 birr");
    expect(edit({ ...old, termId: "c" }, old)).toBeNull();
    for (const odd of [null, "text", {}]) expect(studentAuditDetail("registration.existingForm.edit", odd, odd)).toBeNull();
  });

  it("a cancel by the student: which course, how it stood, and the status when it went back", () => {
    const cancel = (before: object, after: object = {}) => studentAuditDetail("registration.existingForm.cancel", { cancelled: true, ...after }, before);
    expect(cancel({ ...covered, ...winter, receipts: 0 }, { studentStatus: "DEFERRED" })).toBe(
      "Science and Religion · Winter 1\nCovered by scholarship\nStudent's status: from Active to Deferred",
    );
    expect(cancel({ ...winter, paymentStatus: "PENDING_REVIEW", receipts: 1 })).toBe("Science and Religion · Winter 1\nReceipt to review · 1 receipt deleted");
    // As before, for those from before this.
    expect(cancel({ paymentStatus: "PENDING_REVIEW" })).toBeNull();
  });

  it("a receipt on the payment page of a covered course", () => {
    const sent = (before: object, after: object) => studentAuditDetail("registration.paymentPage.receipt", after, before);
    expect(sent({ paymentStatus: COVERED, studentStatus: "ACTIVE" }, { paymentStatus: "PENDING_REVIEW", studentStatus: "DEFERRED" })).toBe(
      "Not covered by the scholarship any more\nStudent's status: from Active to Deferred",
    );
    expect(sent({ paymentStatus: "DECLINED" }, { paymentStatus: "PENDING_REVIEW" })).toBeNull();
  });
});
