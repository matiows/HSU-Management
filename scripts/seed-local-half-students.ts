/**
 * Local-only: import about half of .research/students_confirmed.json and
 * attach light, feasible history so directory / filters / student pages
 * can be tried. Never writes to production.
 *
 * Usage: npx tsx scripts/seed-local-half-students.ts
 */
import { existsSync } from "node:fs";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CourseResult,
  PrismaClient,
  RegistrationChoice,
  StudentStatus,
  type Course,
  type Term,
} from "@prisma/client";
import { sampleTermDates } from "../prisma/seed-data";
import { assertLocalDatabase } from "../src/lib/local-only";

if (existsSync(".env")) process.loadEnvFile(".env");
assertLocalDatabase(process.env);

type StudentRecord = {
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

type Scenario =
  | "active_no_history"
  | "active_passed_bible"
  | "active_failed_bible"
  | "active_passed_two"
  | "active_on_open_term"
  | "prospective"
  | "graduated"
  | "not_active"
  | "deferred"
  | "withdrawal";

const SCENARIO_CYCLE: Scenario[] = [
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
];

const db = new PrismaClient();

function toDate(dob?: string | null): Date | null {
  if (!dob?.trim()) return null;
  const d = new Date(`${dob.trim()}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function ensureCatalog() {
  const courses = [];
  for (const [code, nameAm, nameEn, sequence] of [
    ["HMA-ETHM-501", "መጽሐፍ ቅዱስ ጥናት", "Bible Study", 1],
    ["HMA-ETHM-502", "ሳይንስ እና ሃይማኖት", "Science and Religion", 2],
    ["HMA-ETHM-503", "ዕቅበተ እምነት", "Apologetics", 3],
  ] as const) {
    courses.push(
      await db.course.upsert({
        where: { code },
        update: { nameAm, nameEn, sequence, active: true },
        create: { code, nameAm, nameEn, sequence, active: true },
      }),
    );
  }

  const past = await db.term.upsert({
    where: { label: "2025-2026: Fall 3 (11-12/2025)" },
    update: {
      ...sampleTermDates("2025-2026: Fall 3 (11-12/2025)"),
      fee: 1600,
      opensAt: new Date("2025-11-01T00:00:00.000Z"),
      closesAt: new Date("2025-12-01T00:00:00.000Z"),
    },
    create: {
      label: "2025-2026: Fall 3 (11-12/2025)",
      ...sampleTermDates("2025-2026: Fall 3 (11-12/2025)"),
      academicYear: "2025-2026",
      season: "Fall",
      seasonNumber: 3,
      fee: 1600,
      opensAt: new Date("2025-11-01T00:00:00.000Z"),
      closesAt: new Date("2025-12-01T00:00:00.000Z"),
    },
  });

  const mid = await db.term.upsert({
    where: { label: "2025-2026: Spring 1 (1-2/2026)" },
    update: {
      ...sampleTermDates("2025-2026: Spring 1 (1-2/2026)"),
      fee: 1600,
      opensAt: new Date("2026-01-01T00:00:00.000Z"),
      closesAt: new Date("2026-02-01T00:00:00.000Z"),
    },
    create: {
      label: "2025-2026: Spring 1 (1-2/2026)",
      ...sampleTermDates("2025-2026: Spring 1 (1-2/2026)"),
      academicYear: "2025-2026",
      season: "Spring",
      seasonNumber: 1,
      fee: 1600,
      opensAt: new Date("2026-01-01T00:00:00.000Z"),
      closesAt: new Date("2026-02-01T00:00:00.000Z"),
    },
  });

  const open = await db.term.upsert({
    where: { label: "2026-2027: Fall 3 (11-12/2026)" },
    update: {
      ...sampleTermDates("2026-2027: Fall 3 (11-12/2026)"),
      fee: 1600,
      opensAt: new Date(Date.now() - 60_000),
      closesAt: null,
    },
    create: {
      label: "2026-2027: Fall 3 (11-12/2026)",
      ...sampleTermDates("2026-2027: Fall 3 (11-12/2026)"),
      academicYear: "2026-2027",
      season: "Fall",
      seasonNumber: 3,
      fee: 1600,
      opensAt: new Date(Date.now() - 60_000),
      closesAt: null,
    },
  });

  for (const term of [past, mid, open]) {
    for (const course of courses) {
      await db.termCourse.upsert({
        where: { termId_courseId: { termId: term.id, courseId: course.id } },
        update: {},
        create: { termId: term.id, courseId: course.id },
      });
    }
  }

  return { courses, past, mid, open };
}

async function termCourseId(termId: string, courseId: string) {
  const row = await db.termCourse.findUniqueOrThrow({
    where: { termId_courseId: { termId, courseId } },
  });
  return row.id;
}

async function addHistory(
  studentId: string,
  term: Term,
  course: Course,
  result: CourseResult,
  choice: RegistrationChoice,
) {
  const fee = term.fee;
  await db.registration.create({
    data: {
      studentId,
      termId: term.id,
      termCourseId: await termCourseId(term.id, course.id),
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
  studentId: string,
  scenario: Scenario,
  catalog: Awaited<ReturnType<typeof ensureCatalog>>,
) {
  const { courses, past, mid, open } = catalog;
  const [bible, science, apologetics] = courses;

  switch (scenario) {
    case "active_no_history":
    case "prospective":
    case "not_active":
    case "deferred":
    case "withdrawal":
      return;
    case "active_passed_bible":
      await addHistory(studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      return;
    case "active_failed_bible":
      await addHistory(studentId, past, bible, "FAILED", "IMPORTED_HISTORY");
      return;
    case "active_passed_two":
      await addHistory(studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      await addHistory(studentId, mid, science, "PASSED", "IMPORTED_HISTORY");
      return;
    case "active_on_open_term":
      await addHistory(studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      await addHistory(studentId, open, science, "UNSET", "NEXT_COURSE");
      // Open-term reg should look unpaid for payment testing later
      await db.registration.updateMany({
        where: { studentId, termId: open.id },
        data: { paymentStatus: "NOT_SUBMITTED", amountDue: open.fee, feeAmount: open.fee },
      });
      return;
    case "graduated":
      await addHistory(studentId, past, bible, "PASSED", "IMPORTED_HISTORY");
      await addHistory(studentId, mid, science, "PASSED", "IMPORTED_HISTORY");
      await addHistory(studentId, open, apologetics, "PASSED", "IMPORTED_HISTORY");
      await db.registration.updateMany({
        where: { studentId, termId: open.id },
        data: { paymentStatus: "APPROVED", choice: "IMPORTED_HISTORY" },
      });
      return;
  }
}

async function main() {
  const file = path.resolve(".research/students_confirmed.json");
  if (!existsSync(file)) {
    console.error("Missing .research/students_confirmed.json");
    process.exit(1);
  }

  const records = JSON.parse(readFileSync(file, "utf8")) as StudentRecord[];
  const half = Math.ceil(records.length / 2);
  const selected = records.slice(0, half);

  console.log(`Clearing local students/registrations, then importing ${selected.length} of ${records.length}…`);

  await db.staffFlag.deleteMany();
  await db.paymentSubmission.deleteMany();
  await db.scholarshipApplicationCourse.deleteMany();
  await db.scholarshipApplication.deleteMany();
  await db.lateSubmission.deleteMany();
  await db.registration.deleteMany();
  await db.student.deleteMany();

  const catalog = await ensureCatalog();
  const counts: Record<Scenario, number> = {
    active_no_history: 0,
    active_passed_bible: 0,
    active_failed_bible: 0,
    active_passed_two: 0,
    active_on_open_term: 0,
    prospective: 0,
    graduated: 0,
    not_active: 0,
    deferred: 0,
    withdrawal: 0,
  };

  for (const [index, r] of selected.entries()) {
    const scenario = SCENARIO_CYCLE[index % SCENARIO_CYCLE.length];
    counts[scenario]++;

    const student = await db.student.create({
      data: {
        title: r.title || null,
        firstName: r.firstName.trim(),
        middleName: r.middleName || null,
        lastName: r.lastName.trim(),
        email: r.email ? r.email.trim().toLowerCase() : null,
        secondaryEmail: r.secondaryEmail ? r.secondaryEmail.trim().toLowerCase() : null,
        phone: r.phone ? r.phone.trim() : null,
        secondaryPhone: r.secondaryPhone ? r.secondaryPhone.trim() : null,
        gender: r.gender || null,
        dateOfBirth: toDate(r.dateOfBirth),
        address: r.address || null,
        education: r.education || null,
        churchServiceRole: r.churchServiceRole || null,
        churchParish: r.churchParish || null,
        program: r.program || null,
        applicationTerm: r.applicationTerm || null,
        applicationId: r.applicationId ? r.applicationId.trim() : null,
        status: statusFor(scenario),
        source: "CSV_IMPORT",
      },
    });

    await applyScenario(student.id, scenario, catalog);
  }

  await db.settings.upsert({
    where: { id: "global" },
    update: {
      supportEmail: "help@localhost.test",
      supportPhone: "+251 911 000 000",
      supportTelegram: "hsu_local_help",
    },
    create: {
      id: "global",
      supportEmail: "help@localhost.test",
      supportPhone: "+251 911 000 000",
      supportTelegram: "hsu_local_help",
    },
  });

  console.log("Done. Scenario counts:");
  for (const [name, count] of Object.entries(counts)) {
    if (count) console.log(`  ${name}: ${count}`);
  }
  console.log(`Total students: ${await db.student.count()}`);
  console.log(`Total registrations: ${await db.registration.count()}`);
  console.log("Open term for New form: 2026-2027: Fall 3 (11-12/2026)");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
