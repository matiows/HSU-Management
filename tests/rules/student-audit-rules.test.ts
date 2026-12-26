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
