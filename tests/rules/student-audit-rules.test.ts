import { describe, expect, it } from "vitest";
import { formatStudentAuditAction } from "@/lib/student-audit-rules";

describe("change history labels for flags (UI fixes 09)", () => {
  it("says Mark as checked, as the button does", () => {
    expect(formatStudentAuditAction("staffFlag.resolve")).toBe("Marked a result conflict as checked");
    expect(formatStudentAuditAction("staffFlag.resolveScholarshipClaim")).toBe("Marked a scholarship claim as checked");
  });
});
