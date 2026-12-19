/** Local-only sample data for the built student flows; never production. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { CourseResult, RegistrationChoice, StudentStatus, type Prisma, type PrismaClient, type Course, type Term } from "@prisma/client";
import { seed, SEED_COURSES, sampleTermDates } from "../prisma/seed-data";
import { assertLocalDatabase, assertLocalSupabase } from "../src/lib/local-only";
import { createAdminClient } from "../src/lib/supabase";
import { ensurePrivateBucket, storageBucket } from "../src/lib/storage";
import { conflictNoteFor } from "../src/lib/result-conflict-rules";

export type StudentRecord = {
  title?: string | null;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email?: string | null;
  secondaryEmail?: string | null;
  phone?: string | null;
  secondaryPhone?: string | null;
  gender?: string | null;
  dateOfBirth?: string | null;
  address?: string | null;
  education?: string | null;
  churchServiceRole?: string | null;
  churchParish?: string | null;
  program?: string | null;
  applicationTerm?: string | null;
  applicationStatus?: string | null;
  applicationId?: string | null;
};

export const SCENARIO_CYCLE = [
  "active_no_history",
  "active_passed_bible",
  "active_failed_bible",
  "active_passed_two",
  "active_on_open_term",
  "prospective",
  "graduated",
  "not_active",
  "deferred",
  "withdrawal",
  "active_pending_result",
  "active_retake",
  "active_continue_after_fail",
  "earlier_retake_after_science",
  "active_feedback",
  "result_conflict",
  "scholarship_claim",
  "new_scholarship",
  "existing_scholarship",
  "new_receipt",
  "new_receipt_and_scholarship",
  "claim_with_receipt",
] as const;
type Scenario = typeof SCENARIO_CYCLE[number];
const RECEIPT_SCENARIOS: readonly Scenario[] = ["new_receipt", "new_receipt_and_scholarship", "claim_with_receipt"];

function toDate(dob?: string | null): Date | null {
  if (!dob?.trim()) return null;
  const d = new Date(`${dob.trim()}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function ensureCatalog(db: Prisma.TransactionClient, now: Date) {
  await seed(db);
  const courses = [];
  for (const { code, nameAm, nameEn, sequence } of SEED_COURSES) {
    courses.push(
      await db.course.upsert({
        where: { code },
        update: { nameAm, nameEn, sequence, active: true },
        create: { code, nameAm, nameEn, sequence, active: true },
      }),
    );
  }

  const definitions = [
    { label: "2025-2026: Fall 3 (11-12/2025)", academicYear: "2025-2026", season: "Fall", seasonNumber: 3 },
    { label: "2025-2026: Spring 1 (1-2/2026)", academicYear: "2025-2026", season: "Spring", seasonNumber: 1 },
    { label: "2026-2027: Fall 3 (11-12/2026)", academicYear: "2026-2027", season: "Fall", seasonNumber: 3 },
    { label: "2026-2027: Spring 1 (1-2/2027)", academicYear: "2026-2027", season: "Spring", seasonNumber: 1 },
  ];
  const terms = [];
  for (const [index, definition] of definitions.entries()) {
    const data = { ...definition, ...sampleTermDates(definition.label), fee: 1600,
      opensAt: index === 3 ? new Date(now.getTime() - 60_000) : null, closesAt: null };
    terms.push(await db.term.upsert({ where: { label: definition.label }, update: data, create: data }));
  }
  const [past, mid, recent, open] = terms;

  for (const term of [past, mid, recent, open]) {
    for (const course of courses) {
      await db.termCourse.upsert({
        where: { termId_courseId: { termId: term.id, courseId: course.id } },
        update: {},
        create: { termId: term.id, courseId: course.id },
      });
    }
  }

  return { courses, past, mid, recent, open };
}

async function termCourseId(db: Prisma.TransactionClient, termId: string, courseId: string) {
  const row = await db.termCourse.findUniqueOrThrow({
    where: { termId_courseId: { termId, courseId } },
  });
  return row.id;
}

async function addHistory(
  db: Prisma.TransactionClient,
  studentId: string,
  term: Term,
  course: Course,
  result: CourseResult,
  choice: RegistrationChoice,
) {
  const fee = term.fee;
  return db.registration.create({
    data: {
      studentId,
      termId: term.id,
      termCourseId: await termCourseId(db, term.id, course.id),
      choice,
      result,
      feeAmount: fee,
      amountDue: fee,
      paymentStatus: "APPROVED",
    },
  });
}

function statusFor(scenario: Scenario): StudentStatus {
  switch (scenario) {
    case "new_scholarship":
    case "new_receipt":
    case "new_receipt_and_scholarship":
    case "prospective":
      return StudentStatus.PROSPECTIVE;
    case "graduated":
      return StudentStatus.GRADUATED;
    case "not_active":
      return StudentStatus.NOT_ACTIVE;
    case "deferred":
      return StudentStatus.DEFERRED;
    case "withdrawal":
      return StudentStatus.WITHDRAWAL_SUBMITTED;
    default:
      return StudentStatus.ACTIVE;
  }
}

async function applyScenario(
  db: Prisma.TransactionClient,
  studentId: string,
  scenario: Scenario,
  catalog: Awaited<ReturnType<typeof ensureCatalog>>,
  now: Date,
  receipt: ReceiptFixture | undefined,
) {
  const { courses, past, mid, recent, open } = catalog;
  const [bible, science, apologetics] = courses;

  switch (scenario) {
    case "active_no_history":
    case "prospective":
    case "not_active":
    case "deferred":
    case "withdrawal":
      return;
    case "active_passed_bible":
      await addHistory(db, studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      return;
    case "active_failed_bible":
      await addHistory(db, studentId, past, bible, "FAILED", "IMPORTED_HISTORY");
      return;
    case "active_passed_two":
      await addHistory(db, studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      await addHistory(db, studentId, mid, science, "PASSED", "IMPORTED_HISTORY");
      return;
    case "active_on_open_term":
      await addHistory(db, studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      await addHistory(db, studentId, open, science, "UNSET", "NEXT_COURSE");
      // Open-term reg should look unpaid for payment testing later
      await db.registration.updateMany({
        where: { studentId, termId: open.id },
        data: { paymentStatus: "NOT_SUBMITTED", amountDue: open.fee, feeAmount: open.fee },
      });
      return;
    case "graduated":
      await addHistory(db, studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      await addHistory(db, studentId, mid, science, "PASSED", "IMPORTED_HISTORY");
      await addHistory(db, studentId, recent, apologetics, "PASSED", "IMPORTED_HISTORY");
      return;
    case "active_pending_result":
      await addHistory(db, studentId, past, bible, "UNSET", "IMPORTED_HISTORY");
      return;
    case "active_retake":
      await addHistory(db, studentId, past, bible, "FAILED", "IMPORTED_HISTORY");
      await addHistory(db, studentId, mid, bible, "PASSED", "RETAKE");
      return;
    case "active_continue_after_fail":
      await addHistory(db, studentId, past, bible, "FAILED", "IMPORTED_HISTORY");
      await addHistory(db, studentId, mid, science, "UNSET", "CONTINUE_AFTER_FAIL");
      return;
    case "earlier_retake_after_science":
      await addHistory(db, studentId, past, bible, "FAILED", "IMPORTED_HISTORY");
      await addHistory(db, studentId, mid, science, "PASSED", "CONTINUE_AFTER_FAIL");
      await addHistory(db, studentId, recent, bible, "UNSET", "RETAKE");
      return;
    case "result_conflict": {
      const earlier = await addHistory(db, studentId, past, bible, "FAILED", "IMPORTED_HISTORY");
      const later = await addHistory(db, studentId, mid, science, "UNSET", "NEXT_COURSE");
      await db.staffFlag.create({ data: {
        registrationId: earlier.id, type: "RESULT_CONFLICT",
        note: conflictNoteFor({ laterRegistrationId: later.id, choice: later.choice,
          courseNameEn: science.nameEn, termLabel: mid.label }),
      } });
      return;
    }
    default: {
      const newStudent = scenario.startsWith("new_");
      const previous = newStudent ? null : await addHistory(db, studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      const course = newStudent ? bible : science;
      const wantsScholarship = ["new_scholarship", "existing_scholarship", "new_receipt_and_scholarship"].includes(scenario);
      const claimsSponsorship = ["scholarship_claim", "claim_with_receipt"].includes(scenario);
      const hasReceipt = RECEIPT_SCENARIOS.includes(scenario);
      const registration = await db.registration.create({ data: {
        studentId, termId: open.id, termCourseId: await termCourseId(db, open.id, course.id),
        choice: newStudent ? "NEW_STUDENT" : "NEXT_COURSE", feeAmount: open.fee, amountDue: open.fee,
        paymentStatus: hasReceipt ? "PENDING_REVIEW" : "AWAITING_SCHOLARSHIP",
        wantsScholarship, claimsSponsorship,
        editToken: randomBytes(32).toString("base64url"),
        editTokenExpiresAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
        ...(scenario === "active_feedback" && previous ? { feedbackAnswers: {
          aboutRegistrationId: previous.id, rating: 4, comment: "Local sample: more worked examples would help.",
        }, paymentStatus: "NOT_SUBMITTED" } : {}),
      } });
      if (wantsScholarship) {
        await db.scholarshipApplication.create({ data: {
          studentId, registrationId: registration.id,
          answers: { situation: "studying_other", canPay: "no",
            needReason: "Local sample: I cannot cover this course fee.",
            courseHelp: "Local sample: I want to serve my parish.", other: "Local sample: no additional information." },
          courses: { create: { courseId: course.id } },
        } });
      }
      if (claimsSponsorship) {
        await db.staffFlag.create({ data: { registrationId: registration.id, type: "SPONSORSHIP_CLAIM_MISMATCH" } });
      }
      if (hasReceipt) {
        if (!receipt) throw new Error("Missing local receipt fixture.");
        const file = await db.storedFile.create({ data: { ...receipt, studentId, kind: "PAYMENT_RECEIPT", provider: "SUPABASE" } });
        await db.paymentSubmission.create({ data: {
          registrationId: registration.id, amountExpected: open.fee, receiptFileId: file.id,
        } });
      }
      return;
    }
  }
}

type ReceiptFixture = { bucket: string; path: string; fileName: string; originalName: string; mimeType: string; sizeBytes: number };

async function uploadReceiptFixture(): Promise<ReceiptFixture> {
  const bytes = readFileSync(new URL("./fixtures/local-sample-receipt.pdf", import.meta.url));
  const fixture = { bucket: storageBucket(), path: `HSU/Local_Seed/receipt/${randomBytes(16).toString("hex")}.pdf`,
    fileName: "local-sample-receipt.pdf", originalName: "local-sample-receipt.pdf",
    mimeType: "application/pdf", sizeBytes: bytes.length };
  const { error } = await createAdminClient().storage.from(fixture.bucket).upload(fixture.path, bytes, {
    contentType: fixture.mimeType, upsert: true,
  });
  if (error) throw new Error(`Local receipt upload failed: ${error.message}`);
  return fixture;
}

/** Replaces local students only; keeps staff, Auth, audit history and Admin settings. */
export async function seedLocalStudents(db: PrismaClient, records: StudentRecord[], now = new Date()) {
  assertLocalDatabase(process.env);
  assertLocalSupabase(process.env);
  if (records.length === 0) throw new Error("No student records supplied; refusing to clear local students.");
  const ensured = await ensurePrivateBucket();
  if (!ensured.ok) throw new Error(ensured.error);
  const receipts = new Map<number, ReceiptFixture>();
  let result;
  try {
    // Each registration owns an object: cancelling one must not remove another's receipt.
    for (const [index] of records.entries()) {
      if (RECEIPT_SCENARIOS.includes(SCENARIO_CYCLE[index % SCENARIO_CYCLE.length])) {
        receipts.set(index, await uploadReceiptFixture());
      }
    }
    result = await db.$transaction(async (tx) => {
      const oldFiles = await tx.storedFile.findMany({ select: { provider: true, bucket: true, path: true } });
      await tx.staffFlag.deleteMany();
      await tx.paymentSubmission.deleteMany();
      await tx.scholarshipGrant.deleteMany();
      await tx.scholarshipApplicationCourse.deleteMany();
      await tx.scholarshipApplication.deleteMany();
      await tx.lateSubmission.deleteMany();
      await tx.storedFile.deleteMany();
      await tx.registration.deleteMany();
      await tx.student.deleteMany();
      const catalog = await ensureCatalog(tx, now);
      const counts: Partial<Record<Scenario, number>> = {};
      const scenarios = [];
      for (const [index, r] of records.entries()) {
        const scenario = SCENARIO_CYCLE[index % SCENARIO_CYCLE.length];
        counts[scenario] = (counts[scenario] ?? 0) + 1;
        const student = await tx.student.create({ data: {
          title: r.title || null, firstName: r.firstName.trim(), middleName: r.middleName || null, lastName: r.lastName.trim(),
          email: r.email?.trim().toLowerCase() || null, secondaryEmail: r.secondaryEmail?.trim().toLowerCase() || null,
          phone: r.phone?.trim() || null, secondaryPhone: r.secondaryPhone?.trim() || null,
          gender: r.gender || null, dateOfBirth: toDate(r.dateOfBirth), address: r.address || null,
          education: r.education || null, churchServiceRole: r.churchServiceRole || null, churchParish: r.churchParish || null,
          program: r.program || null, applicationTerm: r.applicationTerm || null, applicationId: r.applicationId?.trim() || null,
          status: statusFor(scenario), source: scenario.startsWith("new_") ? "NEW_FORM" : "CSV_IMPORT",
        } });
        await applyScenario(tx, student.id, scenario, catalog, now, receipts.get(index));
        scenarios.push({ scenario, studentId: student.id,
          name: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(" "),
          directoryPath: `/students/${student.id}` });
      }
      const settings = await tx.settings.findUniqueOrThrow({ where: { id: "global" } });
      await tx.settings.update({ where: { id: "global" }, data: {
        supportEmail: settings.supportEmail ?? "help@localhost.test",
        supportPhone: settings.supportPhone ?? "+251 911 000 000",
        supportTelegram: settings.supportTelegram ?? "hsu_local_help",
      } });
      return { counts, scenarios, openTerm: catalog.open.label, oldFiles };
    }, { timeout: 30_000 });
  } catch (error) {
    if (receipts.size) {
      const cleanup = await createAdminClient().storage.from(storageBucket()).remove([...receipts.values()].map((r) => r.path));
      if (cleanup.error) console.error(`Local seed rollback Storage cleanup failed: ${cleanup.error.message}`);
    }
    throw error;
  }
  // Storage is outside the DB transaction. Only remove replaced objects after commit.
  const buckets = new Map<string, string[]>();
  for (const file of result.oldFiles) {
    if (file.provider !== "SUPABASE") continue;
    buckets.set(file.bucket, [...(buckets.get(file.bucket) ?? []), file.path]);
  }
  for (const [bucket, paths] of buckets) {
    const { error } = await createAdminClient().storage.from(bucket).remove([...new Set(paths)]);
    if (error) throw new Error(`Students seeded, but old local Storage cleanup failed: ${error.message}`);
  }
  return { counts: result.counts, scenarios: result.scenarios, openTerm: result.openTerm };
}

