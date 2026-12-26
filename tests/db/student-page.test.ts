import { beforeEach, describe, expect, it } from "vitest";
import { getStudentPage, setRegistrationResult } from "@/lib/students";
import { createStaff, db, resetDatabase, termDates } from "./helpers";

async function course(code: string, nameEn: string, sequence: number) {
  return db.course.create({ data: { code, nameAm: nameEn, nameEn, sequence } });
}

async function term(label: string, courseIds: string[]) {
  return db.term.create({
    data: {
      label,
      academicYear: label.slice(0, 9),
      season: "Fall",
      seasonNumber: 3,
      ...termDates(label),
      fee: 1600,
      termCourses: { create: courseIds.map((courseId) => ({ courseId })) },
    },
    include: { termCourses: true },
  });
}

beforeEach(async () => {
  await resetDatabase();
});

describe("getStudentPage", () => {
  it("returns null when the student does not exist", async () => {
    await createStaff("ASSISTANT");
    expect(await getStudentPage("missing")).toBeNull();
  });

  it("returns profile fields and empty history", async () => {
    await createStaff("ASSISTANT");
    const student = await db.student.create({
      data: {
        title: "Dn.",
        firstName: "Mulu",
        middleName: "Kassa",
        lastName: "Ayele",
        phone: "0911234567",
        secondaryPhone: "0911000000",
        email: "mulu@test.local",
        secondaryEmail: "mulu.work@test.local",
        gender: "Male",
        dateOfBirth: new Date("1998-01-03T00:00:00.000Z"),
        address: "Addis Ababa",
        education: "BA",
        churchServiceRole: "Deacon",
        churchParish: "St. Mary",
        program: "Amharic Diploma",
        applicationTerm: "2025-2026: Fall 3",
        applicationId: "APP-100",
        status: "ACTIVE",
        source: "CSV_IMPORT",
        telegramChatId: "should-hide",
        telegramLinkToken: "secret-token",
      },
    });

    const page = await getStudentPage(student.id);
    expect(page).not.toBeNull();
    expect(page!.name).toBe("Dn. Mulu Kassa Ayele");
    expect(page!.profile).toMatchObject({
      title: "Dn.",
      firstName: "Mulu",
      middleName: "Kassa",
      lastName: "Ayele",
      phone: "0911234567",
      secondaryPhone: "0911000000",
      email: "mulu@test.local",
      secondaryEmail: "mulu.work@test.local",
      gender: "Male",
      dateOfBirthLabel: "3 Jan 1998",
      address: "Addis Ababa",
      education: "BA",
      churchServiceRole: "Deacon",
      churchParish: "St. Mary",
      program: "Amharic Diploma",
      applicationTerm: "2025-2026: Fall 3",
      applicationId: "APP-100",
      status: "ACTIVE",
      statusLabel: "Active",
      source: "CSV_IMPORT",
      sourceLabel: "CSV import",
    });
    expect(page!.profile).not.toHaveProperty("telegramChatId");
    expect(page!.profile).not.toHaveProperty("telegramLinkToken");
    expect(page!.history).toEqual([]);
    expect(page!.conflicts).toEqual([]);
  });

  it("returns course history newest first with result and choice labels", async () => {
    await createStaff("ASSISTANT");
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const science = await course("HMA-ETHM-502", "Science and Religion", 2);
    const olderTerm = await term("2025-2026: Fall 3 (page)", [bible.id]);
    const newerTerm = await term("2026-2027: Fall 3 (page)", [science.id]);
    const student = await db.student.create({
      data: { firstName: "Has", lastName: "History", status: "ACTIVE", source: "STAFF" },
    });

    const older = await db.registration.create({
      data: {
        studentId: student.id,
        termId: olderTerm.id,
        termCourseId: olderTerm.termCourses[0]!.id,
        choice: "NEW_STUDENT",
        result: "PASSED",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.update({
      where: { id: older.id },
      data: { createdAt: new Date("2025-11-01T00:00:00Z"), updatedAt: new Date("2025-12-01T00:00:00Z") },
    });

    const newer = await db.registration.create({
      data: {
        studentId: student.id,
        termId: newerTerm.id,
        termCourseId: newerTerm.termCourses[0]!.id,
        choice: "NEXT_COURSE",
        result: "UNSET",
        feeAmount: 1600,
        amountDue: 1600,
      },
    });
    await db.registration.update({
      where: { id: newer.id },
      data: { createdAt: new Date("2026-11-01T00:00:00Z"), updatedAt: new Date("2026-11-02T00:00:00Z") },
    });

    const page = await getStudentPage(student.id);
    expect(page!.history.map((row) => row.id)).toEqual([newer.id, older.id]);
    expect(page!.history[0]).toMatchObject({
      termLabel: newerTerm.label,
      courseNameEn: "Science and Religion",
      result: "UNSET",
      resultLabel: "Not set",
      choice: "NEXT_COURSE",
      choiceLabel: "Next course",
      unresolvedConflictCount: 0,
    });
    expect(page!.history[1]).toMatchObject({
      resultLabel: "Passed",
      choiceLabel: "New student",
      unresolvedConflictCount: 0,
    });
    expect(page!.conflicts).toEqual([]);
  });

  it("keeps the history in term order, newest first, when rows are added and edited out of order", async () => {
    const teacher = await createStaff("TEACHER");
    const bible = await course("HMA-ETHM-501", "Bible Study", 1);
    const student = await db.student.create({
      data: { firstName: "Out", lastName: "Of Order", status: "ACTIVE", source: "STAFF" },
    });
    const labels = {
      oldest: "2025-2026: Fall 1 (order)",
      middle: "2025-2026: Spring 1 (order)",
      newest: "2026-2027: Fall 1 (order)",
      upcoming: "2090-2091: Fall 1 (order)",
    };
    // Added middle, upcoming, oldest, newest.
    const ids: Record<string, string> = {};
    for (const [index, label] of [labels.middle, labels.upcoming, labels.oldest, labels.newest].entries()) {
      const { id, termCourses } = await term(label, [bible.id]);
      const at = new Date(Date.UTC(2026, 9, index + 1));
      const row = await db.registration.create({
        data: {
          studentId: student.id,
          termId: id,
          termCourseId: termCourses[0]!.id,
          choice: "STAFF_SELECTED",
          feeAmount: 1600,
          amountDue: 1600,
          createdAt: at,
          updatedAt: at,
        },
      });
      ids[label] = row.id;
    }
    const history = async () => (await getStudentPage(student.id))!.history.map((row) => row.termLabel);
    const expected = [labels.upcoming, labels.newest, labels.middle, labels.oldest];
    expect(await history()).toEqual(expected);

    // Editing an old result doesn't move it.
    expect((await setRegistrationResult(teacher.id, ids[labels.oldest], "PASSED")).ok).toBe(true);
    expect(await history()).toEqual(expected);
  });
});
