import { beforeEach, describe, expect, it } from "vitest";
import { createCourse, setCourseActive } from "@/lib/courses";
import { getNewFormEligibility, primaryContactTaken, primaryPhoneTaken, submitNewStudentForm } from "@/lib/new-student";
import { updateContacts } from "@/lib/settings";
import type { TermRowInput } from "@/lib/term-rules";
import { openTermNow } from "@/lib/terms";
import { createStaff, db, makeTerm, resetDatabase } from "./helpers";

const FALL_3 = "2026-2027: Fall 3 (11-12/2026)";
const SPRING_1 = "2026-2027: Spring 1 (1-2/2027)";
const SPRING_3 = "2026-2027: Spring 3 (3-4/2027)";
const now = new Date("2026-11-15T12:00:00.000Z");

let adminId: string;
let courseIds: string[];

async function makeOpenTerm({ label = FALL_3, ...overrides }: Partial<TermRowInput> & { label?: string } = {}) {
  const termId = await makeTerm(adminId, label, { courseIds, ...overrides });
  const opened = await openTermNow(adminId, termId, true, now);
  if (!opened.ok) throw new Error(opened.error);
  return termId;
}

const scholarshipAnswers = {
  situation: "employed" as const,
  canPay: "no" as const,
  needReason: "Need help with the fee.",
  courseHelp: "Want to study carefully.",
  other: "Nothing else.",
};

function basic(overrides: Record<string, unknown> = {}) {
  return {
    firstName: "Mulu",
    middleName: "Bekele",
    lastName: "Ayele",
    phone: "+251 911-234-567",
    email: "Mulu@Example.com",
    termId: "",
    wantsScholarship: true as boolean,
    scholarshipAnswers,
    ...overrides,
  };
}

beforeEach(async () => {
  await resetDatabase();
  adminId = (await createStaff("ADMIN")).id;
  courseIds = [];
  for (const [code, nameEn, nameAm] of [
    ["HMA-ETHM-501", "Bible Study", "መጽሐፍ ቅዱስ ጥናት"],
    ["HMA-ETHM-502", "Science and Religion", "ሳይንስ እና ሃይማኖት"],
    ["HMA-ETHM-503", "Apologetics", "ዕቅበተ እምነት"],
  ] as const) {
    const result = await createCourse(adminId, { code, nameAm, nameEn });
    if (!result.ok) throw new Error(result.error);
    courseIds.push(result.value.courseId);
  }
  const contacts = await updateContacts(adminId, {
    supportEmail: "help@example.com",
    supportPhone: "+251 911 000 000",
    supportTelegram: "hsu_help",
    lateMediaTelegram: "",
  });
  if (!contacts.ok) throw new Error(contacts.error);
});

describe("getNewFormEligibility", () => {
  it("lists open terms that include the first active catalog course", async () => {
    const termId = await makeOpenTerm({ courseIds: [courseIds[0], courseIds[1]] });
    await makeOpenTerm({
      label: SPRING_1,
      fee: "1800",
      courseIds: [courseIds[1]],
    });

    const { starter, eligibleTerms } = await getNewFormEligibility(now);
    expect(starter?.id).toBe(courseIds[0]);
    expect(eligibleTerms.map((t) => t.id)).toEqual([termId]);
  });

  it("lists the open terms by start date, soonest first", async () => {
    const [spring3, fall3, spring1] = [
      await makeOpenTerm({ label: SPRING_3, courseIds: [courseIds[0]] }),
      await makeOpenTerm({ courseIds: [courseIds[0]] }),
      await makeOpenTerm({ label: SPRING_1, courseIds: [courseIds[0]] }),
    ];
    const { eligibleTerms } = await getNewFormEligibility(now);
    expect(eligibleTerms.map((t) => t.id)).toEqual([fall3, spring1, spring3]);
    // For the "Current" / "Upcoming" tag.
    expect(eligibleTerms.map(({ startsOn, started }) => [startsOn, started])).toEqual([
      ["2026-11-01", true],
      ["2027-01-01", false],
      ["2027-03-01", false],
    ]);
  });

  it("skips a retired first course and uses the next active one", async () => {
    await setCourseActive(adminId, courseIds[0], false);
    const termId = await makeOpenTerm({ courseIds: [courseIds[1]] });
    const { starter, eligibleTerms } = await getNewFormEligibility(now);
    expect(starter?.id).toBe(courseIds[1]);
    expect(eligibleTerms.map((t) => t.id)).toEqual([termId]);
  });
});

describe("submitNewStudentForm", () => {
  it("creates a prospective NEW_FORM student and NEW_STUDENT registration with fee snapshot and edit token", async () => {
    const termId = await makeOpenTerm({ fee: "1700" });
    const result = await submitNewStudentForm(basic({ termId }), now);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const student = await db.student.findUniqueOrThrow({ where: { id: result.value.studentId } });
    expect(student).toMatchObject({
      firstName: "Mulu",
      middleName: "Bekele",
      lastName: "Ayele",
      phone: "+251 911-234-567",
      email: "mulu@example.com",
      status: "PROSPECTIVE",
      source: "NEW_FORM",
    });

    const registration = await db.registration.findUniqueOrThrow({
      where: { id: result.value.registrationId },
      include: { termCourse: true },
    });
    expect(registration).toMatchObject({
      choice: "NEW_STUDENT",
      termId,
      termCourseId: expect.any(String),
      feeAmount: 1700,
      amountDue: 1700,
      scholarshipPercent: 0,
      paymentStatus: "AWAITING_SCHOLARSHIP",
      wantsScholarship: true,
      claimsSponsorship: false,
      editToken: result.value.editToken,
      editTokenExpiresAt: new Date("2026-11-17T12:00:00.000Z"),
    });
    expect(registration.termCourse.courseId).toBe(courseIds[0]);
    expect(result.value.thankYouPath).toBe(`/register/new/thanks/${result.value.editToken}`);
    expect(result.value.thankYouPathKind).toBe("scholarship");
    expect(result.value.summary).toMatchObject({
      email: "mulu@example.com",
      termLabel: FALL_3,
      courseNameEn: "Bible Study",
    });

    expect(
      await db.auditEntry.count({ where: { entityType: { in: ["Student", "Registration"] } } }),
    ).toBe(0);
  });

  it("rejects a duplicate primary phone", async () => {
    const termId = await makeOpenTerm();
    const first = await submitNewStudentForm(basic({ termId, email: "one@example.com" }), now);
    expect(first.ok).toBe(true);

    const second = await submitNewStudentForm(
      basic({ termId, firstName: "Other", email: "two@example.com", phone: "251911234567" }),
      now,
    );
    expect(second).toMatchObject({
      ok: false,
      code: "DUPLICATE",
      contacts: { supportEmail: "help@example.com" },
    });
    expect(await db.student.count()).toBe(1);
  });

  it("recognises a returning student whose number is on file with the country code", async () => {
    const termId = await makeOpenTerm();
    await db.student.create({
      data: { firstName: "Sara", lastName: "Tadesse", phone: "+251 911 777 666", email: "sara@example.com", source: "CSV_IMPORT", status: "ACTIVE" },
    });
    for (const phone of ["0911777666", "0911 777 666", "251911777666"]) {
      expect(await primaryPhoneTaken(phone)).toBe(true);
      expect(await primaryContactTaken(phone, "another@example.com")).toBe(true);
      const again = await submitNewStudentForm(basic({ termId, phone, email: "another@example.com" }), now);
      expect(again).toMatchObject({ ok: false, code: "DUPLICATE" });
    }
    expect(await primaryPhoneTaken("0911777667")).toBe(false);
    expect(await db.student.count()).toBe(1);
    expect(await db.registration.count()).toBe(0);
  });

  it("rejects a duplicate primary email ignoring case", async () => {
    const termId = await makeOpenTerm();
    expect((await submitNewStudentForm(basic({ termId }), now)).ok).toBe(true);

    const second = await submitNewStudentForm(
      basic({ termId, phone: "09110000000", email: "MULU@example.com" }),
      now,
    );
    expect(second).toMatchObject({ ok: false, code: "DUPLICATE" });
    expect(await primaryContactTaken("09119999999", "mulu@example.com")).toBe(true);
  });

  it("rejects when no eligible open term exists", async () => {
    const result = await submitNewStudentForm(basic({ termId: "missing" }), now);
    expect(result).toMatchObject({
      ok: false,
      code: "UNAVAILABLE",
      contacts: { supportTelegram: "hsu_help" },
    });
    expect(await db.student.count()).toBe(0);
  });

  it("takes registrations until the end of the term's halfway day, then refuses, though nobody closed the term", async () => {
    const termId = await makeOpenTerm(); // 1 Nov – 31 Dec 2026: the last day is 1 Dec
    const late = await submitNewStudentForm(basic({ termId }), new Date("2026-12-01T21:00:00Z"));
    expect(late).toMatchObject({ ok: false, code: "UNAVAILABLE" });
    // With another term open, the message is about the chosen term.
    await makeOpenTerm({ label: SPRING_1 });
    const other = await submitNewStudentForm(basic({ termId }), new Date("2026-12-01T21:00:00Z"));
    expect(other).toMatchObject({ ok: false, code: "INELIGIBLE_TERM" });
    expect(await db.registration.count()).toBe(0);

    expect(await submitNewStudentForm(basic({ termId }), new Date("2026-12-01T20:59:30Z"))).toMatchObject({ ok: true });
  });

  it("rejects a term that is open but does not include the starter course", async () => {
    const bad = await makeOpenTerm({
      label: SPRING_1,
      courseIds: [courseIds[1]],
    });
    await makeOpenTerm({ courseIds: [courseIds[0]] });

    const result = await submitNewStudentForm(basic({ termId: bad }), now);
    expect(result).toMatchObject({ ok: false, code: "INELIGIBLE_TERM" });
    expect(await db.registration.count()).toBe(0);
  });

  it("rejects validation failures without writing rows", async () => {
    const termId = await makeOpenTerm();
    const result = await submitNewStudentForm(basic({ termId, email: "not-an-email", phone: "123" }), now);
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await db.student.count()).toBe(0);
  });

  it("does not create two students when concurrent submits share a contact", async () => {
    const termId = await makeOpenTerm();
    const payload = basic({ termId });
    const [a, b] = await Promise.all([
      submitNewStudentForm({ ...payload, firstName: "A" }, now),
      submitNewStudentForm({ ...payload, firstName: "B", middleName: "X" }, now),
    ]);
    const oks = [a, b].filter((r) => r.ok);
    const fails = [a, b].filter((r) => !r.ok);
    expect(oks).toHaveLength(1);
    expect(fails).toHaveLength(1);
    expect(fails[0]).toMatchObject({ ok: false, code: "DUPLICATE" });
    expect(await db.student.count()).toBe(1);
  });

  it("nor when one writes the shared phone with 0 and the other with the country code", async () => {
    const termId = await makeOpenTerm();
    for (let round = 0; round < 5; round++) {
      const number = `91155500${round}`;
      const results = await Promise.all([
        submitNewStudentForm(basic({ termId, phone: `0${number}`, email: `a${round}@example.com` }), now),
        submitNewStudentForm(basic({ termId, phone: `+251${number}`, email: `b${round}@example.com` }), now),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.find((r) => !r.ok)).toMatchObject({ code: "DUPLICATE" });
      expect(await db.student.count()).toBe(round + 1);
    }
  });
});
