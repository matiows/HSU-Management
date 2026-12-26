import { beforeAll, describe, expect, it } from "vitest";
import { seedLocalStudents, SCENARIO_CYCLE } from "../../scripts/local-student-seed";
import { createStaff, db, resetDatabase } from "./helpers";
import { isOpen } from "@/lib/catalog-rules";
import { courseCardsForTerm, existingRegistrationBlock } from "@/lib/existing-student-rules";
import { withWindows } from "@/lib/term-rules";

// Whatever ran before may have left courses in the positions the sample needs.
beforeAll(async () => {
  await resetDatabase();
  await createStaff("ADMIN");
});

describe("local student scenarios", () => {
  it("replaces students twice, preserves staff and creates consistent linked examples", async () => {
    const staffBefore = await db.staffUser.findMany({ orderBy: { id: "asc" } });
    const records = SCENARIO_CYCLE.map((scenario, i) => ({
      firstName: "Seed", lastName: scenario, email: `scenario-${i}@localhost.test`,
    }));
    await seedLocalStudents(db, records);
    // A grant/file left by manual testing must not break the next seed.
    const student = await db.student.findFirstOrThrow();
    const course = await db.course.findFirstOrThrow();
    await db.scholarshipGrant.create({ data: { studentId: student.id, courseId: course.id, percent: 100 } });
    await seedLocalStudents(db, records);

    expect(await db.student.count()).toBe(records.length);
    expect(await db.staffUser.findMany({ orderBy: { id: "asc" } })).toEqual(staffBefore);
    expect(await db.scholarshipGrant.count()).toBe(0);
    const students = await db.student.findMany({ include: {
      registrations: { include: { term: true, termCourse: true, payments: { include: { receiptFile: true } },
        scholarshipApplications: { include: { courses: true } }, flags: true } },
    } });
    const byScenario = (name: string) => students.find((s) => s.lastName === name)!;
    expect(new Set(students.map((s) => s.status)).size).toBe(6);
    expect(byScenario("active_pending_result").registrations[0].result).toBe("UNSET");
    expect(byScenario("active_retake").registrations.some((r) => r.choice === "RETAKE")).toBe(true);
    expect(byScenario("active_continue_after_fail").registrations.some((r) => r.choice === "CONTINUE_AFTER_FAIL")).toBe(true);
    const conflict = byScenario("result_conflict").registrations.flatMap((r) => r.flags);
    expect(conflict).toEqual([expect.objectContaining({ type: "RESULT_CONFLICT", resolved: false })]);
    expect(conflict[0].note).toMatch(/^later:/);
    expect(byScenario("scholarship_claim").registrations.flatMap((r) => r.flags)).toEqual([
      expect.objectContaining({ type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false }),
    ]);
    const feedback = byScenario("active_feedback").registrations.find((r) => r.feedbackAnswers);
    expect(feedback?.feedbackAnswers).toMatchObject({ rating: 4, aboutRegistrationId: expect.any(String) });
    for (const student of students) {
      for (const r of student.registrations) {
        expect(r.termCourse.termId).toBe(r.termId);
        expect(r.amountDue).toBe(r.feeAmount);
        for (const app of r.scholarshipApplications) {
          expect(app.courses.map((c) => c.courseId)).toEqual([r.termCourse.courseId]);
        }
        for (const payment of r.payments) {
          expect(payment.amountExpected).toBe(r.amountDue);
          expect(payment.receiptFile.studentId).toBe(student.id);
          expect(payment.receiptFile.sizeBytes).toBeGreaterThan(0);
        }
      }
    }
    expect(await db.paymentSubmission.count()).toBe(3);
    expect(await db.scholarshipApplication.count()).toBe(3);
    expect(await db.storedFile.count()).toBe(3);
    const files = await db.storedFile.findMany();
    expect(new Set(files.map((file) => file.path)).size).toBe(3);
    const courses = await db.course.findMany({ orderBy: { sequence: "asc" } });
    const retaker = byScenario("earlier_retake_after_science");
    const cards = courseCardsForTerm({ catalog: courses, termCourseIds: courses.map((c) => c.id),
      registrations: retaker.registrations.map((r) => ({ ...r, courseId: r.termCourse.courseId })) });
    expect(cards.find((card) => card.kind === "next")?.courseId).toBe(courses[2].id);
    expect(existingRegistrationBlock({ catalog: courses, terms: [], now: new Date(),
      registrations: byScenario("graduated").registrations.map((r) => ({ ...r, courseId: r.termCourse.courseId })),
    }).state).toBe("FINISHED");
    const terms = withWindows(await db.term.findMany({ include: { termCourses: true } }));
    expect(terms.filter((term) => isOpen(term, new Date()))).toHaveLength(1);
    const { createAdminClient } = await import("@/lib/supabase");
    for (const file of files) {
      const downloaded = await createAdminClient().storage.from(file.bucket).download(file.path);
      expect(downloaded.error).toBeNull();
      expect(await downloaded.data?.text()).toContain("LOCAL SAMPLE");
    }
  }, 30_000);

  it("rolls back clearing and partial imports when a record is invalid", async () => {
    const before = await db.student.findMany({ orderBy: { id: "asc" } });
    const filesBefore = await db.storedFile.findMany({ orderBy: { id: "asc" } });
    const { createAdminClient } = await import("@/lib/supabase");
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || "hsu-files";
    const objectsBefore = await createAdminClient().storage.from(bucket).list("HSU/Local_Seed/receipt");
    await expect(seedLocalStudents(db, [
      ...SCENARIO_CYCLE.map((scenario) => ({ firstName: "Valid", lastName: scenario })),
      { firstName: "Invalid", lastName: null as unknown as string },
    ])).rejects.toThrow();
    expect(await db.student.findMany({ orderBy: { id: "asc" } })).toEqual(before);
    expect(await db.storedFile.findMany({ orderBy: { id: "asc" } })).toEqual(filesBefore);
    const objectsAfter = await createAdminClient().storage.from(bucket).list("HSU/Local_Seed/receipt");
    expect(objectsAfter.error).toBeNull();
    expect(objectsAfter.data?.map((o) => o.name)).toEqual(objectsBefore.data?.map((o) => o.name));
  });
});
