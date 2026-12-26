import { describe, expect, it } from "vitest";
import { formatStudentAuditAction } from "@/lib/student-audit-rules";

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
