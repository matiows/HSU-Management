import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createStaff, db, makeTerm, registerStudent, resetDatabase } from "./helpers";
import { removeReceiptTempAction } from "@/app/(student)/register/shared/receipt-actions";
import { createCourse } from "@/lib/courses";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { assertLocalSupabase } from "@/lib/local-only";
import { DEFAULT_PAYMENT_NOTE_AM, DEFAULT_PAYMENT_NOTE_EN } from "@/lib/payment-note-defaults";
import {
  cleanupAbandonedTemps,
  createTempUploadUrl,
  ensurePrivateBucket,
  promoteTempReceipt,
  storageBucket,
} from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase";
import { seed } from "../../prisma/seed-data";

assertLocalSupabase(process.env);

const JPEG_BYTES = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAT8hf//Z",
  "base64",
);

const HEIC_BYTES = readFileSync(join(__dirname, "../fixtures/sample.heic"));

async function openRegistration() {
  const admin = await createStaff("ADMIN");
  const course = await createCourse(admin.id, {
    code: "HMA-ETHM-501",
    nameAm: "መጽሐፍ ቅዱስ ጥናት",
    nameEn: "Bible Study",
  });
  if (!course.ok) throw new Error(course.error);
  const termId = await makeTerm(admin.id, "2026-2027: Fall 3 (11-12/2026)", { courseIds: [course.value.courseId] });
  const registration = await registerStudent(termId, course.value.courseId);
  return { registration, courseCode: "HMA-ETHM-501", termLabel: "2026-2027: Fall 3 (11-12/2026)" };
}

async function putTempObject(path: string, body: Buffer, contentType: string) {
  const admin = createAdminClient();
  const { error } = await admin.storage.from(storageBucket()).upload(path, body, {
    contentType,
    upsert: true,
  });
  if (error) throw new Error(error.message);
}

beforeAll(async () => {
  await ensurePrivateBucket();
});

beforeEach(async () => {
  await resetDatabase();
});

describe("an address made up to reach another student's receipt", () => {
  const stored = `HSU/test-${randomUUID()}/receipt/someone.jpg`;
  const madeUp = `tmp/../${stored}`;
  const files = () => createAdminClient().storage.from(storageBucket());

  it("is refused for a receipt, an upload and Remove, and the stored receipt stays", async () => {
    await putTempObject(stored, JPEG_BYTES, "image/jpeg");
    const copied = await promoteTempReceipt({
      tempPath: madeUp,
      originalName: "receipt.jpg",
      mimeType: "image/jpeg",
      studentId: "nobody",
      firstName: "Made",
      lastName: "Up",
      termLabel: "2026-2027: Fall 3 (11-12/2026)",
      courseCode: "HMA-ETHM-501",
    });
    const upload = await createTempUploadUrl(madeUp);
    const removed = await removeReceiptTempAction(madeUp);
    expect([copied.ok, upload.ok, removed.ok]).toEqual([false, false, false]);
    expect((await files().download(stored)).error).toBeNull();
    await files().remove([stored]);
  });
});

describe("private storage helpers (local only)", () => {
  it("uses the configured private bucket name", () => {
    expect(storageBucket()).toBe(process.env.SUPABASE_STORAGE_BUCKET ?? "hsu-files");
  });

  it("mints a signed temp upload URL under tmp/ (2h)", async () => {
    const path = `tmp/${randomUUID()}.jpg`;
    const result = await createTempUploadUrl(path);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.value.path).toBe(path);
    expect(result.value.signedUrl).toMatch(/^https?:\/\//);
    expect(result.value.token.length).toBeGreaterThan(10);
    expect(result.value.expiresInSeconds).toBe(2 * 60 * 60);

    const upload = await createAdminClient()
      .storage.from(storageBucket())
      .uploadToSignedUrl(path, result.value.token, JPEG_BYTES, { contentType: "image/jpeg" });
    expect(upload.error).toBeNull();
  });

  it("promotes a JPEG temp object to the final receipt path and returns StoredFile-shaped metadata", async () => {
    const { registration, courseCode, termLabel } = await openRegistration();
    const tempPath = `tmp/${randomUUID()}.jpg`;
    await putTempObject(tempPath, JPEG_BYTES, "image/jpeg");

    const tag = randomUUID().slice(0, 6);
    const at = new Date();
    const promoted = await promoteTempReceipt({
      tempPath,
      originalName: "bank-slip.jpg",
      mimeType: "image/jpeg",
      studentId: registration.studentId,
      firstName: `Abebe${tag}`,
      middleName: null,
      lastName: "Kebede",
      termLabel,
      courseCode,
      at,
    });
    expect(promoted.ok).toBe(true);
    if (!promoted.ok) return;

    expect(promoted.value).toMatchObject({
      kind: "PAYMENT_RECEIPT",
      provider: "SUPABASE",
      bucket: storageBucket(),
      studentId: registration.studentId,
      originalName: "bank-slip.jpg",
      mimeType: "image/jpeg",
      sizeBytes: JPEG_BYTES.length,
    });
    expect(promoted.value.fileName).toMatch(/\.jpg$/);
    expect(promoted.value.path).toBe(
      `HSU/2026-2027_Fall_3/HMA-ETHM-501/receipt/${promoted.value.fileName}`,
    );

    const admin = createAdminClient();
    const { data: finalObj, error: finalErr } = await admin.storage.from(storageBucket()).download(promoted.value.path);
    expect(finalErr).toBeNull();
    expect(Buffer.from(await finalObj!.arrayBuffer()).equals(JPEG_BYTES)).toBe(true);

    const { error: tempErr } = await admin.storage.from(storageBucket()).download(tempPath);
    expect(tempErr).not.toBeNull();
  });

  it("two receipts of the same person in the same second both keep their own file (Slice 7)", async () => {
    const { registration, courseCode, termLabel } = await openRegistration();
    const person = { studentId: registration.studentId, firstName: `Twin${randomUUID().slice(0, 6)}`, lastName: "Kebede" };
    const at = new Date("2027-01-03T10:00:59.000Z");
    const promote = async () => {
      const tempPath = `tmp/${randomUUID()}.jpg`;
      await putTempObject(tempPath, JPEG_BYTES, "image/jpeg");
      return promoteTempReceipt({ tempPath, originalName: "a.jpg", mimeType: "image/jpeg", ...person, termLabel, courseCode, at });
    };
    const results = await Promise.all([promote(), promote(), promote()]);
    const names = results.map((r) => (r.ok ? r.value.fileName : r.error)).sort();
    expect(names.map((name) => name.slice(-19))).toEqual(["20270103-130059.jpg", "20270103-130100.jpg", "20270103-130101.jpg"]);
  });

  it("converts HEIC to JPEG bytes and .jpg on promote", async () => {
    const { registration, courseCode, termLabel } = await openRegistration();
    const tempPath = `tmp/${randomUUID()}.heic`;
    await putTempObject(tempPath, HEIC_BYTES, "image/heic");

    const tag = randomUUID().slice(0, 6);
    const promoted = await promoteTempReceipt({
      tempPath,
      originalName: "IMG_0001.HEIC",
      mimeType: "image/heic",
      studentId: registration.studentId,
      firstName: `Sara${tag}`,
      middleName: "Mulu",
      lastName: "",
      termLabel,
      courseCode,
      at: new Date(),
    });
    if (!promoted.ok) {
      throw new Error(`HEIC promote failed: ${promoted.error}`);
    }

    expect(promoted.value.fileName.endsWith(".jpg")).toBe(true);
    expect(promoted.value.path.endsWith(".jpg")).toBe(true);
    expect(promoted.value.mimeType).toBe("image/jpeg");
    expect(promoted.value.fileName).toContain(`Sara${tag}_Mulu`);

    const admin = createAdminClient();
    const { data, error } = await admin.storage.from(storageBucket()).download(promoted.value.path);
    expect(error).toBeNull();
    const bytes = Buffer.from(await data!.arrayBuffer());
    expect(bytes.subarray(0, 2).equals(Buffer.from([0xff, 0xd8]))).toBe(true);
    expect(bytes.equals(HEIC_BYTES)).toBe(false);
  });

  it("deletes tmp/ objects older than 24 hours and keeps newer ones", async () => {
    const admin = createAdminClient();
    const bucket = storageBucket();
    const oldPath = `tmp/old-${randomUUID()}.jpg`;
    const newPath = `tmp/new-${randomUUID()}.jpg`;

    expect((await admin.storage.from(bucket).upload(oldPath, JPEG_BYTES, { contentType: "image/jpeg", upsert: true })).error).toBeNull();
    expect((await admin.storage.from(bucket).upload(newPath, JPEG_BYTES, { contentType: "image/jpeg", upsert: true })).error).toBeNull();

    const now = new Date();
    const result = await cleanupAbandonedTemps({
      now,
      olderThanMs: 24 * 60 * 60 * 1000,
      treatAsCreatedAt: { [oldPath]: new Date(now.getTime() - 25 * 60 * 60 * 1000) },
    });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.value.deleted).toBeGreaterThanOrEqual(1);

    expect((await admin.storage.from(bucket).download(oldPath)).error).not.toBeNull();
    expect((await admin.storage.from(bucket).download(newPath)).error).toBeNull();
  });
});

describe("default payment notes seed", () => {
  it("seeds working EN + AM why-we-charge notes (AM keeps USD)", async () => {
    await seed(db);
    const settings = await db.settings.findUniqueOrThrow({ where: { id: "global" } });
    expect(settings.paymentNoteEn).toBe(DEFAULT_PAYMENT_NOTE_EN);
    expect(settings.paymentNoteAm).toBe(DEFAULT_PAYMENT_NOTE_AM);
    expect(settings.paymentNoteAm).toMatch(/USD/);
    expect(settings.paymentNoteEn).toMatch(/USD/);
  });

  it("does not overwrite notes an Admin already set", async () => {
    await seed(db);
    await db.settings.update({
      where: { id: "global" },
      data: { paymentNoteEn: "Custom note", paymentNoteAm: "ብጁ" },
    });
    await seed(db);
    const settings = await db.settings.findUniqueOrThrow({ where: { id: "global" } });
    expect(settings.paymentNoteEn).toBe("Custom note");
    expect(settings.paymentNoteAm).toBe("ብጁ");
  });
});

describe("cron auth", () => {
  it("rejects missing or wrong secrets", () => {
    const previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "test-cron-secret";
    try {
      expect(isAuthorizedCronRequest(new Headers())).toBe(false);
      expect(isAuthorizedCronRequest(new Headers({ authorization: "Bearer wrong" }))).toBe(false);
      expect(isAuthorizedCronRequest(new Headers({ authorization: "Bearer test-cron-secret" }))).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previous;
    }
  });
});
