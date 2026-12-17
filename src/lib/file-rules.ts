import { parseTermLabel } from "@/lib/catalog-rules";

/** Folder / TermShort segment from a Populi label, e.g. `2026-2027_Fall_3`. */
export function termSlugFromLabel(label: string): string {
  const parsed = parseTermLabel(label);
  if (!parsed.ok) throw new Error(parsed.error);
  return `${parsed.value.academicYear}_${parsed.value.season}_${parsed.value.seasonNumber}`;
}

/**
 * Keep Latin and Ethiopic letters, digits, and `_`. Spaces become `_`;
 * other punctuation is stripped.
 */
export function sanitizeFileNamePart(text: string): string {
  const cleaned = text
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^\p{Script=Latin}\p{Script=Ethiopic}0-9_]/gu, "")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return cleaned || "Student";
}

/** First + last when last exists; otherwise first + middle; otherwise first. */
export function personNameForFile(input: {
  firstName: string;
  middleName?: string | null;
  lastName?: string | null;
}): string {
  const first = sanitizeFileNamePart(input.firstName);
  const last = input.lastName?.trim() ? sanitizeFileNamePart(input.lastName) : "";
  const middle = input.middleName?.trim() ? sanitizeFileNamePart(input.middleName) : "";
  if (last) return `${first}_${last}`;
  if (middle) return `${first}_${middle}`;
  return first;
}

/** Africa/Addis_Ababa (UTC+3) as `YYYYMMDD-HHMMSS`. */
export function addisFileTimestamp(date: Date): string {
  const addis = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const y = addis.getUTCFullYear();
  const mo = String(addis.getUTCMonth() + 1).padStart(2, "0");
  const d = String(addis.getUTCDate()).padStart(2, "0");
  const h = String(addis.getUTCHours()).padStart(2, "0");
  const mi = String(addis.getUTCMinutes()).padStart(2, "0");
  const s = String(addis.getUTCSeconds()).padStart(2, "0");
  return `${y}${mo}${d}-${h}${mi}${s}`;
}

export function normalizeExtension(ext: string): string {
  return ext.replace(/^\./, "").trim().toLowerCase();
}

export function receiptFileName(input: {
  firstName: string;
  middleName?: string | null;
  lastName?: string | null;
  termLabel: string;
  courseCode: string;
  ext: string;
  at: Date;
}): string {
  const person = personNameForFile(input);
  const term = termSlugFromLabel(input.termLabel);
  const course = input.courseCode.trim().toUpperCase();
  const stamp = addisFileTimestamp(input.at);
  const ext = normalizeExtension(input.ext);
  return `${person}_${term}_${course}_receipt_${stamp}.${ext}`;
}

export function receiptFinalPath(input: {
  termLabel: string;
  courseCode: string;
  fileName: string;
}): string {
  const term = termSlugFromLabel(input.termLabel);
  const course = input.courseCode.trim().toUpperCase();
  return `HSU/${term}/${course}/receipt/${input.fileName}`;
}

export function receiptTempPath(uploadId: string, ext: string): string {
  return `tmp/${uploadId}.${normalizeExtension(ext)}`;
}

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;

export const RECEIPT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "image/heic",
  "image/heif",
] as const;

export type ReceiptMimeType = (typeof RECEIPT_MIME_TYPES)[number];

export function isHeicMime(mimeType: string): boolean {
  const mime = mimeType.toLowerCase();
  return mime === "image/heic" || mime === "image/heif";
}

export function extensionForReceiptMime(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "application/pdf":
      return "pdf";
    case "image/heic":
    case "image/heif":
      return "heic";
    default:
      return "bin";
  }
}
