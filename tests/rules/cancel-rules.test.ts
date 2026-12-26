import { describe, expect, it } from "vitest";
import {
  CANCEL_REASON_MAX,
  cancelStatements,
  canDeleteStudentToo,
  changedSince,
  parseCancelReason,
  whyNotCancelled,
  type CancelStanding,
  type StudentRecords,
} from "@/lib/cancel-rules";

/** Slice 7 ticket 05: staff cancel a registration. */

const standing = (over: Partial<CancelStanding> = {}): CancelStanding => ({
  choice: "NEXT_COURSE",
  paymentStatus: "NOT_SUBMITTED",
  result: "UNSET",
  receipts: [],
  lateSubmissions: 0,
  ...over,
});

describe("the reason", () => {
  it("has to be written", () => {
    for (const empty of ["", "   ", "\n\t"]) expect(parseCancelReason(empty)).toEqual({ ok: false, error: "Write the reason." });
  });

  it("is kept as written, without the spaces around it, up to 500 characters", () => {
    expect(parseCancelReason("  Never paid.\nNo answer. ")).toEqual({ ok: true, value: "Never paid.\nNo answer." });
    expect(CANCEL_REASON_MAX).toBe(500);
    expect(parseCancelReason("x".repeat(500)).ok).toBe(true);
    expect(parseCancelReason("x".repeat(501))).toEqual({ ok: false, error: "Keep the reason under 500 characters." });
  });
});

describe("why a registration can't be cancelled", () => {
  it.each([
    ["not paid", standing()],
    ["declined receipts", standing({ paymentStatus: "DECLINED", receipts: ["DECLINED", "DECLINED"] })],
    ["waiting for a scholarship", standing({ paymentStatus: "AWAITING_SCHOLARSHIP" })],
    ["covered by a scholarship (Slice 8)", standing({ paymentStatus: "COVERED_BY_SCHOLARSHIP" })],
  ])("nothing in the way: %s", (_what, now) => {
    expect(whyNotCancelled(now)).toBeNull();
  });

  it("a receipt waits for review, by the registration or by the receipt itself", () => {
    const waiting = "A receipt is waiting for review. Approve or decline it first.";
    expect(whyNotCancelled(standing({ paymentStatus: "PENDING_REVIEW", receipts: ["PENDING"] }))).toBe(waiting);
    expect(whyNotCancelled(standing({ paymentStatus: "PENDING_REVIEW" }))).toBe(waiting);
    // Covered by a scholarship while a receipt still waits (Slice 8): nobody has looked at that money yet.
    expect(whyNotCancelled(standing({ paymentStatus: "COVERED_BY_SCHOLARSHIP", receipts: ["PENDING"] }))).toBe(waiting);
  });

  it("the payment was approved", () => {
    const paid = "The payment was approved, so this registration can't be cancelled.";
    expect(whyNotCancelled(standing({ paymentStatus: "APPROVED", receipts: ["DECLINED", "APPROVED"] }))).toBe(paid);
    expect(whyNotCancelled(standing({ receipts: ["APPROVED"] }))).toBe(paid);
  });

  it("the course has a pass or fail, whatever was paid", () => {
    expect(whyNotCancelled(standing({ result: "PASSED" }))).toBe(
      "This course already has a result: Passed. Cancelling would erase it.",
    );
    expect(whyNotCancelled(standing({ result: "FAILED", paymentStatus: "APPROVED" }))).toBe(
      "This course already has a result: Failed. Cancelling would erase it.",
    );
  });

  it("records this doesn't know how to remove, and past courses, which never came from a form", () => {
    expect(whyNotCancelled(standing({ lateSubmissions: 1 }))).toBe(
      "The student already sent late work for this course, so this registration can't be cancelled.",
    );
    for (const choice of ["STAFF_SELECTED", "IMPORTED_HISTORY"] as const) {
      expect(whyNotCancelled(standing({ choice }))).toBe("This is a past course from the student's history, not a registration.");
    }
  });
});

describe("what the popup says", () => {
  const says = (over: Partial<Parameters<typeof cancelStatements>[0]> = {}) =>
    cancelStatements({ enrolled: false, declinedReceipts: 0, hasApplication: false, ...over });

  it("nothing more when there is nothing more", () => {
    expect(says()).toEqual([]);
  });

  it("enrolled on HSU", () => {
    expect(says({ enrolled: true })).toEqual(["This student is enrolled on HSU. Remove them there too."]);
  });

  it("the declined receipts, counted", () => {
    expect(says({ declinedReceipts: 1 })).toEqual(["Their declined receipt is deleted too."]);
    expect(says({ declinedReceipts: 2 })).toEqual(["Their 2 declined receipts are deleted too."]);
  });

  it("a scholarship application; the warning about HSU comes first", () => {
    expect(says({ enrolled: true, declinedReceipts: 3, hasApplication: true })).toEqual([
      "This student is enrolled on HSU. Remove them there too.",
      "Their 3 declined receipts are deleted too.",
      "Their scholarship application is deleted too.",
    ]);
  });
});

describe("the registration changed since the popup was opened", () => {
  const seen = { termCourseId: "bible-spring-1", enrolled: false, declinedReceipts: 1, hasApplication: false };
  const now = { ...seen, courseNameEn: "Bible Study", termLabel: "2026-2027: Spring 1 (1-2/2027)" };

  it("null when it is what was confirmed", () => {
    expect(changedSince(seen, now)).toBeNull();
  });

  it.each([
    ["enrolled meanwhile", { enrolled: true }, "The student was marked as enrolled on HSU meanwhile."],
    ["another decline", { declinedReceipts: 2 }, "There are 2 declined receipts now."],
    ["back to review and paid another way", { declinedReceipts: 0 }, "There are no declined receipts any more."],
    ["an application meanwhile", { hasApplication: true }, "The student applied for a scholarship meanwhile."],
    [
      "another course or term",
      { termCourseId: "science-spring-3", courseNameEn: "Science and Religion", termLabel: "2026-2027: Spring 3 (3-4/2027)" },
      "It is for Science and Religion, 2026-2027: Spring 3 (3-4/2027) now.",
    ],
  ])("%s", (_what, over, text) => {
    expect(changedSince(seen, { ...now, ...over })).toBe(`This registration changed. ${text}`);
  });

  it("the application is gone", () => {
    expect(changedSince({ ...seen, hasApplication: true }, now)).toBe(
      "This registration changed. There is no scholarship application any more.",
    );
  });

  it("not enrolled any more, and one receipt", () => {
    expect(changedSince({ ...seen, enrolled: true, declinedReceipts: 0 }, now)).toBe(
      "This registration changed. The student isn't marked as enrolled on HSU any more. There is 1 declined receipt now.",
    );
  });
});

describe("deleting the student too", () => {
  const records = (over: Partial<StudentRecords> = {}): StudentRecords => ({
    source: "NEW_FORM",
    otherRegistrations: 0,
    wasApproved: false,
    otherRecords: 0,
    ...over,
  });

  it("only somebody from the New form with nothing else on file", () => {
    expect(canDeleteStudentToo(records())).toBe(true);
  });

  it.each([
    ["loaded from Populi", { source: "CSV_IMPORT" }],
    ["added by staff", { source: "STAFF" }],
    ["has another course", { otherRegistrations: 1 }],
    ["had a payment approved once", { wasApproved: true }],
    ["has a scholarship, an application, late work or a file elsewhere", { otherRecords: 1 }],
  ] as [string, Partial<StudentRecords>][])("not when the student %s", (_why, over) => {
    expect(canDeleteStudentToo(records(over))).toBe(false);
  });
});
