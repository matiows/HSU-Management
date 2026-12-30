import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { submitExistingStudentForm, type ExistingFormSubmitInput } from "@/lib/existing-student";
import {
  getStudentPage,
  listStudentChangeHistory,
  resolveResultConflict,
  resolveScholarshipClaim,
} from "@/lib/students";
import { createStaff, db, resetDatabase } from "./helpers";
import {
  NOW,
  addHistory,
  createCatalog,
  createStudent,
  createTermWith,
  receipt,
  type Courses,
} from "./existing-helpers";

/** Slice 6 ticket 06: staff side of the Existing form (feedback on history, scholarship claim flag). */

let courses: Courses;

function input(
  over: Partial<ExistingFormSubmitInput> & Pick<ExistingFormSubmitInput, "studentId" | "termId" | "courseId">,
): ExistingFormSubmitInput {
  return { considerMe: false, hasScholarship: false, bankAccountId: null, scholarshipAnswers: null, feedback: null, ...over };
}

/** A student who passed Bible Study, then used the Existing form with the tick and feedback. */
async function claimedScholarship(
  feedback: ExistingFormSubmitInput["feedback"] = { rating: "4", comment: "More examples" },
  extra: Partial<ExistingFormSubmitInput> = {},
) {
  // A unique name keeps the receipt path unique: storage is not wiped between runs.
  const student = await createStudent({ firstName: `Selam${randomUUID().slice(0, 6)}`, lastName: "Tesfaye" });
  const previous = await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
  const term = await createTermWith([courses.science.id], { open: true, label: "2026-2027: Fall 3 (staff-06)" });
  const submitted = await submitExistingStudentForm(
    input({ studentId: student.id, termId: term.id, courseId: courses.science.id, hasScholarship: true, feedback, ...extra }),
    NOW,
  );
  if (!submitted.ok) throw new Error(`submit failed: ${submitted.error}`);
  const flag = await db.staffFlag.findFirstOrThrow({
    where: { registrationId: submitted.value.registrationId, type: "SPONSORSHIP_CLAIM_MISMATCH" },
  });
  return { student, previous, term, registrationId: submitted.value.registrationId, flag };
}

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
});

describe("student page: feedback on the course-history row", () => {
  it("shows the rating, comment and the registration it came with on the row it is about", async () => {
    const { student, previous, registrationId } = await claimedScholarship({ rating: "4", comment: " More examples " });
    const page = await getStudentPage(student.id);
    expect(page).not.toBeNull();
    const aboutRow = page!.history.find((row) => row.id === previous.id)!;
    expect(aboutRow.feedback).toEqual([
      {
        fromRegistrationId: registrationId,
        fromTermLabel: "2026-2027: Fall 3 (staff-06)",
        fromCourseNameEn: "Science and Religion",
        rating: 4,
        ratingLabel: "4/5",
        comment: "More examples",
      },
    ]);
    // The registration holding the feedback has none about itself.
    expect(page!.history.find((row) => row.id === registrationId)!.feedback).toEqual([]);
  });

  it("shows a comment without a rating, and nothing when feedback was skipped", async () => {
    const { student, previous } = await claimedScholarship({ rating: "", comment: "Slower please" });
    const page = await getStudentPage(student.id);
    expect(page!.history.find((row) => row.id === previous.id)!.feedback).toMatchObject([
      { rating: null, ratingLabel: "No rating", comment: "Slower please" },
    ]);

    await resetDatabase();
    courses = await createCatalog();
    const skipped = await claimedScholarship(null);
    const skippedPage = await getStudentPage(skipped.student.id);
    expect(skippedPage!.history.every((row) => row.feedback.length === 0)).toBe(true);
  });
});

describe("student page: \"I already have a scholarship\" flag", () => {
  it("lists the unresolved flag with its registration and marks the history row", async () => {
    const { student, registrationId, flag } = await claimedScholarship();
    const page = await getStudentPage(student.id);
    expect(page!.scholarshipClaims).toEqual([
      {
        id: flag.id,
        registrationId,
        label: "Says they have a scholarship, but none is on file",
        detail: null,
        linkPopup: ["No scholarship was found for Science and Religion · 2026-2027: Fall 3 (staff-06)."],
        termLabel: "2026-2027: Fall 3 (staff-06)",
        courseNameEn: "Science and Religion",
        paymentState: "WAITING_FOR_SCHOLARSHIP",
      },
    ]);
    const row = page!.history.find((r) => r.id === registrationId)!;
    expect(row.scholarshipClaim).toBe("Says they have a scholarship, but none is on file");
    expect(page!.history.filter((r) => r.id !== registrationId).every((r) => r.scholarshipClaim === null)).toBe(true);
    // Not mixed into the result conflicts.
    expect(page!.conflicts).toEqual([]);
    expect(row.unresolvedConflictCount).toBe(0);
  });

  it("says whether a receipt came with the claim", async () => {
    const { student } = await claimedScholarship(null, await receipt());
    const page = await getStudentPage(student.id);
    expect(page!.scholarshipClaims).toMatchObject([{ paymentState: "TO_REVIEW" }]);
  });

  it("hides a flag once it is resolved (e.g. the student unticked on the edit link)", async () => {
    const { student, flag, registrationId } = await claimedScholarship();
    await db.staffFlag.update({ where: { id: flag.id }, data: { resolved: true, resolvedAt: new Date() } });
    const page = await getStudentPage(student.id);
    expect(page!.scholarshipClaims).toEqual([]);
    expect(page!.history.find((r) => r.id === registrationId)!.scholarshipClaim).toBeNull();
  });
});

describe("resolveScholarshipClaim (a claim that came with a receipt)", () => {
  for (const role of ["ADMIN", "SUPER_ADMIN"] as const) {
    it(`${role} resolves the flag with an optional note, audited`, async () => {
      const actor = await createStaff(role);
      const { student, flag } = await claimedScholarship(null, await receipt());

      const result = await resolveScholarshipClaim(actor.id, flag.id, "  Grant confirmed by phone  ");
      expect(result).toEqual({ ok: true, value: { flagId: flag.id, studentId: student.id } });

      const saved = await db.staffFlag.findUniqueOrThrow({ where: { id: flag.id } });
      expect(saved).toMatchObject({ resolved: true, resolvedById: actor.id, note: "Resolved: Grant confirmed by phone" });
      expect(saved.resolvedAt).toBeInstanceOf(Date);

      const audit = await db.auditEntry.findMany({ where: { entityType: "StaffFlag", entityId: flag.id } });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ staffUserId: actor.id, action: "staffFlag.resolveScholarshipClaim" });
      expect(audit[0]!.before).toMatchObject({ resolved: false, note: null });
      expect(audit[0]!.after).toMatchObject({
        resolved: true,
        note: "Resolved: Grant confirmed by phone",
        resolvedById: actor.id,
      });

      const history = await listStudentChangeHistory(student.id);
      expect(history.entries.map((e) => e.summary)).toContain("Marked a scholarship claim as checked");
      expect((await getStudentPage(student.id))!.scholarshipClaims).toEqual([]);
    });
  }

  it("resolves without a note, and a second resolve changes nothing", async () => {
    const admin = await createStaff("ADMIN");
    const { flag } = await claimedScholarship(null, await receipt());
    expect((await resolveScholarshipClaim(admin.id, flag.id)).ok).toBe(true);
    expect((await db.staffFlag.findUniqueOrThrow({ where: { id: flag.id } })).note).toBeNull();
    expect((await resolveScholarshipClaim(admin.id, flag.id, "again")).ok).toBe(true);
    expect((await db.staffFlag.findUniqueOrThrow({ where: { id: flag.id } })).note).toBeNull();
    expect(await db.auditEntry.count({ where: { entityType: "StaffFlag", entityId: flag.id } })).toBe(1);
  });

  for (const role of ["TEACHER", "ASSISTANT"] as const) {
    it(`refuses a ${role} on the server, with no change and no audit row`, async () => {
      const actor = await createStaff(role);
      const { flag } = await claimedScholarship(null, await receipt());
      const result = await resolveScholarshipClaim(actor.id, flag.id, "Trying");
      expect(result).toEqual({
        ok: false,
        error: "Only Admins and Super Admins can mark scholarship claims as checked.",
      });
      expect(await db.staffFlag.findUniqueOrThrow({ where: { id: flag.id } })).toMatchObject({
        resolved: false,
        resolvedById: null,
        note: null,
      });
      expect(await db.auditEntry.count({ where: { entityType: "StaffFlag" } })).toBe(0);
    });
  }

  it("refuses a deactivated Admin", async () => {
    const admin = await createStaff("ADMIN");
    await db.staffUser.update({ where: { id: admin.id }, data: { active: false } });
    const { flag } = await claimedScholarship(null, await receipt());
    expect((await resolveScholarshipClaim(admin.id, flag.id)).ok).toBe(false);
    expect((await db.staffFlag.findUniqueOrThrow({ where: { id: flag.id } })).resolved).toBe(false);
  });

  it("only resolves scholarship claim flags; the result-conflict resolve refuses this flag", async () => {
    const admin = await createStaff("ADMIN");
    const teacher = await createStaff("TEACHER");
    const { flag, registrationId } = await claimedScholarship(null, await receipt());
    const conflict = await db.staffFlag.create({ data: { type: "RESULT_CONFLICT", registrationId, note: "x" } });

    expect((await resolveScholarshipClaim(admin.id, conflict.id)).ok).toBe(false);
    expect((await resolveScholarshipClaim(admin.id, "missing-id")).ok).toBe(false);
    // A Teacher can resolve result conflicts, but not this flag through that route.
    expect((await resolveResultConflict(teacher.id, flag.id)).ok).toBe(false);
    expect((await db.staffFlag.findUniqueOrThrow({ where: { id: flag.id } })).resolved).toBe(false);
    expect((await db.staffFlag.findUniqueOrThrow({ where: { id: conflict.id } })).resolved).toBe(false);
  });
});
