import { describe, expect, it } from "vitest";
import { formatStudentAuditAction, studentAuditDetail } from "@/lib/student-audit-rules";

describe("change history of a declined receipt (Slice 7 ticket 03)", () => {
  it("names the decline, the way back and the message", () => {
    expect(formatStudentAuditAction("registration.declineReceipt")).toBe("Declined a receipt");
    expect(formatStudentAuditAction("registration.backToReview")).toBe("Put a receipt back to review");
    expect(formatStudentAuditAction("registration.studentMessage")).toBe("Copied or opened a message to the student");
  });

  it("a decline keeps its reason, ready or own words; other entries have no detail", () => {
    const decline = (after: unknown) => studentAuditDetail("registration.declineReceipt", after);
    expect(decline({ reviewReason: "unreadable", reviewMessage: null })).toBe("Reason: The receipt can't be read clearly.");
    expect(decline({ reviewReason: null, reviewMessage: "Looks edited." })).toBe("Reason: Looks edited.");
    for (const odd of [null, "text", {}, { reviewMessage: 5 }]) expect(decline(odd)).toBeNull();
    expect(studentAuditDetail("registration.approveReceipt", { reviewMessage: "x" })).toBeNull();
  });
});

describe("change history of the mark “enrolled on HSU” (Slice 7 ticket 04)", () => {
  it("says which way, and for which course", () => {
    expect(formatStudentAuditAction("registration.markEnrolled")).toBe("Marked as enrolled on HSU");
    expect(formatStudentAuditAction("registration.markNotEnrolled")).toBe("Marked as not enrolled on HSU");
    const after = { course: "Bible Study", term: "2026-2027: Spring 1 (1-2/2027)" };
    for (const action of ["registration.markEnrolled", "registration.markNotEnrolled"]) {
      expect(studentAuditDetail(action, after)).toBe("Bible Study · 2026-2027: Spring 1 (1-2/2027)");
      for (const odd of [null, "text", {}, { course: 5, term: "x" }]) expect(studentAuditDetail(action, odd)).toBeNull();
    }
  });
});

describe("change history of a registration that staff cancelled (Slice 7 ticket 05)", () => {
  const CANCEL = "registration.staffCancel";
  const before = {
    course: "Bible Study",
    term: "2026-2027: Spring 1 (1-2/2027)",
    paymentStatus: "DECLINED",
    receipts: 2,
    enrolledOnHsuAt: "2027-01-03T08:00:00.000Z",
  };
  const after = { cancelled: true, reason: "Never paid.\nNo answer to 3 messages." };

  it("says which course, why, and how it stood", () => {
    expect(formatStudentAuditAction(CANCEL)).toBe("Cancelled a registration");
    expect(studentAuditDetail(CANCEL, after, before)).toBe(
      "Bible Study · 2026-2027: Spring 1 (1-2/2027)\nReason: Never paid.\nNo answer to 3 messages.\n" +
        "Receipt declined · 2 receipts deleted · Was enrolled on HSU",
    );
  });

  it("without receipts, and not enrolled", () => {
    expect(studentAuditDetail(CANCEL, after, { ...before, paymentStatus: "NOT_SUBMITTED", receipts: 0, enrolledOnHsuAt: null })).toBe(
      "Bible Study · 2026-2027: Spring 1 (1-2/2027)\nReason: Never paid.\nNo answer to 3 messages.\nNot paid",
    );
    expect(studentAuditDetail(CANCEL, after, { ...before, receipts: 1, enrolledOnHsuAt: null })).toContain("\nReceipt declined · 1 receipt deleted");
  });

  it("an entry it can't read is left without a detail, never an error", () => {
    for (const odd of [null, "text", {}, { course: 5 }]) {
      expect(studentAuditDetail(CANCEL, odd, odd)).toBeNull();
      expect(studentAuditDetail(CANCEL, after, odd)).toBe("Reason: Never paid.\nNo answer to 3 messages.");
    }
  });
});

describe("change history of an approval that was undone (Slice 7 ticket 06)", () => {
  const UNDO = "registration.undoApproval";

  it("says so, with the reason", () => {
    expect(formatStudentAuditAction(UNDO)).toBe("Undid the approval of a receipt");
    expect(studentAuditDetail(UNDO, { reason: "Wrong student.\nSame name.", studentStatus: "PROSPECTIVE" })).toBe("Reason: Wrong student.\nSame name.");
  });

  it("an entry it can't read is left without a detail", () => {
    for (const odd of [null, "text", {}, { reason: 5 }]) expect(studentAuditDetail(UNDO, odd)).toBeNull();
  });
});

describe("change history of another course or term (Slice 7 ticket 08)", () => {
  const CHANGE = "registration.changeCourse";
  const from = { course: "Bible Study", term: "2026-2027: Spring 1 (1-2/2027)", amountDue: 1700 };
  const to = { course: "Science and Religion", term: "2026-2027: Spring 3 (3-4/2027)", amountDue: 1700 };

  it("says from what to what", () => {
    expect(formatStudentAuditAction(CHANGE)).toBe("Changed the course or term");
    expect(studentAuditDetail(CHANGE, to, from)).toBe(
      "From: Bible Study · 2026-2027: Spring 1 (1-2/2027)\nTo: Science and Religion · 2026-2027: Spring 3 (3-4/2027)",
    );
  });

  it("with the amount when it changed", () => {
    expect(studentAuditDetail(CHANGE, { ...to, amountDue: 2000 }, from)).toContain("\nAmount due: from 1,700 to 2,000 birr");
  });

  it("an entry it can't read is left without a detail", () => {
    for (const odd of [null, "text", {}, { course: 5 }]) expect(studentAuditDetail(CHANGE, odd, odd)).toBeNull();
  });
});

describe("change history labels for the payment link (Slice 7)", () => {
  it("names who sent the link and where the receipt came from", () => {
    expect(formatStudentAuditAction("registration.sendPaymentLink")).toBe("Sent a payment link");
    expect(formatStudentAuditAction("registration.paymentPage.receipt")).toBe("Uploaded a receipt");
  });
});

describe("change history labels for flags (UI fixes 09)", () => {
  it("says Mark as checked, as the button does", () => {
    expect(formatStudentAuditAction("staffFlag.resolve")).toBe("Marked a result conflict as checked");
    expect(formatStudentAuditAction("staffFlag.resolveScholarshipClaim")).toBe("Marked a scholarship claim as checked");
  });
});
