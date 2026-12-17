import {
  RECEIPT_MAX_BYTES,
  RECEIPT_MIME_TYPES,
  type ReceiptMimeType,
} from "@/lib/file-rules";
import { fail, ok, type Result } from "@/lib/result";

/** e.g. `1,600 Birr` / `1,600 ብር` — no scholarship % on the New form. */
export function formatFeeAmount(amount: number, lang: "am" | "en"): string {
  const formatted = new Intl.NumberFormat("en-US").format(amount);
  return lang === "am" ? `${formatted} ብር` : `${formatted} Birr`;
}

export function isAllowedReceiptMime(mimeType: string): mimeType is ReceiptMimeType {
  return (RECEIPT_MIME_TYPES as readonly string[]).includes(mimeType.toLowerCase());
}

export function validateReceiptFile(input: {
  mimeType: string;
  sizeBytes: number;
}): Result<{ mimeType: ReceiptMimeType; sizeBytes: number }> {
  const mimeType = input.mimeType.toLowerCase();
  if (!isAllowedReceiptMime(mimeType)) {
    return fail("FILE_TYPE");
  }
  if (input.sizeBytes <= 0) {
    return fail("FILE_EMPTY");
  }
  if (input.sizeBytes > RECEIPT_MAX_BYTES) {
    return fail("FILE_TOO_LARGE");
  }
  return ok({ mimeType, sizeBytes: input.sizeBytes });
}
