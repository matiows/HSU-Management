import { describe, expect, it } from "vitest";
import { RECEIPT_MAX_BYTES } from "@/lib/file-rules";
import { formatFeeAmount, validateReceiptFile } from "@/lib/payment-display-rules";

describe("formatFeeAmount", () => {
  it("formats with Birr / ብር and thousands separators", () => {
    expect(formatFeeAmount(1600, "en")).toBe("1,600 Birr");
    expect(formatFeeAmount(1600, "am")).toBe("1,600 ብር");
    expect(formatFeeAmount(10000, "en")).toBe("10,000 Birr");
  });
});

describe("validateReceiptFile", () => {
  it("accepts allowed types under 10 MB", () => {
    expect(validateReceiptFile({ mimeType: "image/jpeg", sizeBytes: 100 })).toEqual({
      ok: true,
      value: { mimeType: "image/jpeg", sizeBytes: 100 },
    });
    expect(validateReceiptFile({ mimeType: "image/HEIC", sizeBytes: RECEIPT_MAX_BYTES }).ok).toBe(true);
    expect(validateReceiptFile({ mimeType: "application/pdf", sizeBytes: 1 }).ok).toBe(true);
  });

  it("rejects disallowed types and oversize files", () => {
    expect(validateReceiptFile({ mimeType: "image/gif", sizeBytes: 10 })).toEqual({
      ok: false,
      error: "FILE_TYPE",
    });
    expect(validateReceiptFile({ mimeType: "image/png", sizeBytes: RECEIPT_MAX_BYTES + 1 })).toEqual({
      ok: false,
      error: "FILE_TOO_LARGE",
    });
  });
});
