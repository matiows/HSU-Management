import { createHash } from "node:crypto";
import type { FileKind, StorageProvider } from "@prisma/client";
import {
  extensionForReceiptMime,
  isHeicMime,
  isReceiptTempPath,
  receiptFileName,
  receiptFinalPath,
} from "@/lib/file-rules";
import { fail, ok, type Result } from "@/lib/result";
import { createAdminClient } from "@/lib/supabase";

/** Supabase signed upload URLs expire after this many seconds (platform default). */
export const TEMP_UPLOAD_EXPIRES_SECONDS = 2 * 60 * 60;

/** Abandoned `tmp/` objects are deleted after this age. */
export const TEMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** A download address made for staff stops working after this many seconds. */
export const DOWNLOAD_LINK_SECONDS = 5 * 60;

const DEFAULT_BUCKET = "hsu-files";

export type StoredFileMetadata = {
  kind: FileKind;
  provider: StorageProvider;
  bucket: string;
  path: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  studentId: string;
};

/** `StoredFile.sha256`: always of the bytes as they are stored. Exactly the same file gives the same one. */
export function fileFingerprint(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function storageBucket(): string {
  return process.env.SUPABASE_STORAGE_BUCKET?.trim() || DEFAULT_BUCKET;
}

/** Creates the private `hsu-files` bucket when missing (local + first deploy). */
export async function ensurePrivateBucket(): Promise<Result> {
  const admin = createAdminClient();
  const bucket = storageBucket();
  const { data: existing, error: listError } = await admin.storage.listBuckets();
  if (listError) return fail(listError.message);

  if (existing?.some((row) => row.name === bucket)) {
    return ok(undefined);
  }

  const { error } = await admin.storage.createBucket(bucket, {
    public: false,
    fileSizeLimit: "10MB",
    allowedMimeTypes: [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
      "image/heic",
      "image/heif",
    ],
  });
  if (error && !/already exists/i.test(error.message)) return fail(error.message);
  return ok(undefined);
}

export type TempUploadUrl = {
  signedUrl: string;
  token: string;
  path: string;
  expiresInSeconds: number;
};

/** Short-lived signed upload URL into a `tmp/…` path (2 hours). */
export async function createTempUploadUrl(tempPath: string): Promise<Result<TempUploadUrl>> {
  if (!isReceiptTempPath(tempPath)) {
    return fail("Temp uploads must use a path under tmp/.");
  }
  const ensured = await ensurePrivateBucket();
  if (!ensured.ok) return ensured;

  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(storageBucket()).createSignedUploadUrl(tempPath, {
    upsert: true,
  });
  if (error || !data) return fail(error?.message ?? "Could not create a signed upload URL.");

  return ok({
    signedUrl: data.signedUrl,
    token: data.token,
    path: data.path,
    expiresInSeconds: TEMP_UPLOAD_EXPIRES_SECONDS,
  });
}

async function heicToJpeg(bytes: Buffer): Promise<Result<Buffer>> {
  try {
    // Lazy-load so server routes that never promote HEIC don't pull in libheif.
    const mod = await import("heic-convert");
    const convert = typeof mod.default === "function" ? mod.default : (mod as unknown as typeof mod.default);
    const output = await convert({
      buffer: Buffer.from(bytes),
      format: "JPEG",
      quality: 0.9,
    });
    return ok(Buffer.from(output));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown HEIC conversion error.";
    return fail(`Could not convert HEIC to JPEG: ${message}`);
  }
}

/** How many further seconds are tried when a receipt's name is taken. */
const SAME_SECOND_TRIES = 5;

/** Storage answers this when a file with that name is already there. */
function isNameTaken(error: { message: string } | null): boolean {
  return error !== null && /already exists/i.test(error.message);
}

export type PromoteTempReceiptInput = {
  tempPath: string;
  originalName: string;
  mimeType: string;
  studentId: string;
  firstName: string;
  middleName?: string | null;
  lastName?: string | null;
  termLabel: string;
  courseCode: string;
  at?: Date;
};

/**
 * Moves a temp receipt into the final `HSU/…/receipt/…` path.
 * HEIC/HEIF is converted to JPEG; the final key and mime are `.jpg` / `image/jpeg`.
 * Returns the shape needed to create a `StoredFile` row (caller writes the DB).
 */
export async function promoteTempReceipt(
  input: PromoteTempReceiptInput,
): Promise<Result<StoredFileMetadata>> {
  if (!isReceiptTempPath(input.tempPath)) {
    return fail("Only temp paths under tmp/ can be promoted.");
  }

  const admin = createAdminClient();
  const bucket = storageBucket();
  const { data: blob, error: downloadError } = await admin.storage.from(bucket).download(input.tempPath);
  if (downloadError || !blob) {
    return fail(downloadError?.message ?? "Temp receipt was not found.");
  }

  let bytes: Buffer = Buffer.from(await blob.arrayBuffer());
  let mimeType = input.mimeType.toLowerCase();
  let ext = extensionForReceiptMime(mimeType);

  if (isHeicMime(mimeType) || ext === "heic") {
    const converted = await heicToJpeg(bytes);
    if (!converted.ok) return converted;
    bytes = Buffer.from(converted.value);
    mimeType = "image/jpeg";
    ext = "jpg";
  }

  const at = input.at ?? new Date();
  const store = async (secondsLater: number) => {
    const fileName = receiptFileName({
      firstName: input.firstName,
      middleName: input.middleName,
      lastName: input.lastName,
      termLabel: input.termLabel,
      courseCode: input.courseCode,
      ext,
      at: new Date(at.getTime() + secondsLater * 1000),
    });
    const path = receiptFinalPath({ termLabel: input.termLabel, courseCode: input.courseCode, fileName });
    const { error } = await admin.storage.from(bucket).upload(path, bytes, { contentType: mimeType, upsert: false });
    return { fileName, path, error };
  };
  // A name ends in its second, so a receipt sent in the same second as another takes the next free one.
  let final = await store(0);
  for (let later = 1; later <= SAME_SECOND_TRIES && isNameTaken(final.error); later++) final = await store(later);
  const { fileName, path } = final;
  if (final.error) return fail(final.error.message);

  const { error: removeError } = await admin.storage.from(bucket).remove([input.tempPath]);
  if (removeError) {
    // Final object is already in place; surface the cleanup failure so submit can retry/log.
    return fail(removeError.message);
  }

  return ok({
    kind: "PAYMENT_RECEIPT",
    provider: "SUPABASE",
    bucket,
    path,
    fileName,
    originalName: input.originalName,
    mimeType,
    sizeBytes: bytes.length,
    sha256: fileFingerprint(bytes),
    studentId: input.studentId,
  });
}

/**
 * Address of a private file that anyone can open until it ends (`DOWNLOAD_LINK_SECONDS`): make one
 * only after checking the role, each time the file is opened, and never store it.
 */
export async function createDownloadLink(file: { bucket: string; path: string }): Promise<Result<string>> {
  const { data, error } = await createAdminClient()
    .storage.from(file.bucket)
    .createSignedUrl(file.path, DOWNLOAD_LINK_SECONDS);
  if (error || !data) return fail(error?.message ?? "Could not create a signed download URL.");
  return ok(data.signedUrl);
}

export type CleanupTempsOptions = {
  now?: Date;
  olderThanMs?: number;
  /** Test-only: pretend these object paths were created at the given times. */
  treatAsCreatedAt?: Record<string, Date>;
};

/** Deletes abandoned `tmp/` objects older than 24 hours. */
export async function cleanupAbandonedTemps(
  options: CleanupTempsOptions = {},
): Promise<Result<{ deleted: number }>> {
  const admin = createAdminClient();
  const bucket = storageBucket();
  const now = options.now ?? new Date();
  const olderThanMs = options.olderThanMs ?? TEMP_MAX_AGE_MS;
  const overrides = options.treatAsCreatedAt ?? {};

  const { data: objects, error } = await admin.storage.from(bucket).list("tmp", {
    limit: 1000,
    sortBy: { column: "created_at", order: "asc" },
  });
  if (error) return fail(error.message);
  if (!objects?.length) return ok({ deleted: 0 });

  const stalePaths: string[] = [];
  for (const object of objects) {
    if (!object.name || object.name.endsWith("/")) continue;
    const path = `tmp/${object.name}`;
    const createdAt = overrides[path] ?? (object.created_at ? new Date(object.created_at) : null);
    if (!createdAt || Number.isNaN(createdAt.getTime())) continue;
    if (now.getTime() - createdAt.getTime() >= olderThanMs) {
      stalePaths.push(path);
    }
  }

  if (stalePaths.length === 0) return ok({ deleted: 0 });

  const { error: removeError } = await admin.storage.from(bucket).remove(stalePaths);
  if (removeError) return fail(removeError.message);
  return ok({ deleted: stalePaths.length });
}
