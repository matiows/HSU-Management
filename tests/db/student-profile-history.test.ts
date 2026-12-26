import { beforeEach, describe, expect, it } from "vitest";
import { createStaff, db, resetDatabase, termDates } from "./helpers";
import { addPastHistory, deleteStaffHistory, updateStudentProfile } from "@/lib/students";
import { PROFILE_FIELDS, dateToInputValue, type ProfileInput } from "@/lib/student-profile-rules";

function profileInput(overrides: Partial<ProfileInput> = {}): ProfileInput {
  const blank = Object.fromEntries(PROFILE_FIELDS.map((field) => [field, ""])) as ProfileInput;
  return { ...blank, firstName: "Mulu", lastName: "Ayele", ...overrides };
}

async function student(data: Partial<Parameters<typeof db.student.create>[0]["data"]> = {}) {
  return db.student.create({
    data: { firstName: "Mulu", lastName: "Ayele", source: "CSV_IMPORT", applicationId: "APP-1", ...data },
  });
}

async function course(code: string, sequence = 1) {
  return db.course.create({ data: { code, nameAm: code, nameEn: `Course ${code}`, sequence } });
}

const PAST = new Date("2020-01-01T00:00:00.000Z");
/** During Fall 1 2025 (1 Sep – 31 Oct), before its halfway day (1 Oct). */
const FALL_1_2025 = new Date("2025-09-15T09:00:00Z");

async function term(label: string, courseIds: string[], window: { opensAt?: Date; closesAt?: Date } = {}) {
  return db.term.create({
    data: {
      label,
      academicYear: label.slice(0, 9),
      season: "Fall",
      seasonNumber: 3,
      ...termDates(label),
      fee: 1800,
      ...window,
      termCourses: { create: courseIds.map((courseId) => ({ courseId })) },
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
});

describe("updateStudentProfile", () => {
  it("lets a Super Admin edit the profile and audits only the changed fields", async () => {
    const superAdmin = await createStaff("SUPER_ADMIN");
    const s = await student({ phone: "0911000000", address: "Old street" });

    const result = await updateStudentProfile(
      superAdmin.id,
      s.id,
      profileInput({ phone: "0911000000", address: "New street", dateOfBirth: "1998-01-03", gender: "Male" }),
    );
    expect(result).toEqual({ ok: true, value: { saved: true, studentId: s.id } });

    const updated = await db.student.findUniqueOrThrow({ where: { id: s.id } });
    expect(updated).toMatchObject({
      address: "New street",
      gender: "Male",
      phone: "0911000000",
      source: "CSV_IMPORT",
      applicationId: "APP-1",
    });
    expect(dateToInputValue(updated.dateOfBirth)).toBe("1998-01-03");

    const audit = await db.auditEntry.findFirstOrThrow({
      where: { entityType: "Student", entityId: s.id, action: "student.updateProfile" },
    });
    expect(audit.staffUserId).toBe(superAdmin.id);
    expect(audit.before).toEqual({ address: "Old street", gender: null, dateOfBirth: null });
    expect(audit.after).toMatchObject({ address: "New street", gender: "Male" });
  });

  it("rejects Teacher, Assistant and Admin and changes nothing", async () => {
    const s = await student({ address: "Same" });
    for (const role of ["TEACHER", "ASSISTANT", "ADMIN"] as const) {
      const actor = await createStaff(role);
      const result = await updateStudentProfile(actor.id, s.id, profileInput({ address: "Hacked" }));
      expect(result.ok).toBe(false);
    }
    expect((await db.student.findUniqueOrThrow({ where: { id: s.id } })).address).toBe("Same");
    expect(await db.auditEntry.count({ where: { action: "student.updateProfile" } })).toBe(0);
  });

  it("requires first and last name", async () => {
    const superAdmin = await createStaff("SUPER_ADMIN");
    const s = await student();
    expect((await updateStudentProfile(superAdmin.id, s.id, profileInput({ firstName: " " }))).ok).toBe(false);
    expect((await updateStudentProfile(superAdmin.id, s.id, profileInput({ lastName: "" }))).ok).toBe(false);
    expect((await db.student.findUniqueOrThrow({ where: { id: s.id } })).firstName).toBe("Mulu");
  });

  it("never touches source, application id or Telegram fields", async () => {
    const superAdmin = await createStaff("SUPER_ADMIN");
    const s = await student({ telegramChatId: "tg-1" });
    await updateStudentProfile(superAdmin.id, s.id, profileInput({ firstName: "Changed" }));
    const updated = await db.student.findUniqueOrThrow({ where: { id: s.id } });
    expect(updated).toMatchObject({ firstName: "Changed", source: "CSV_IMPORT", applicationId: "APP-1", telegramChatId: "tg-1" });
  });

  it("warns naming the other student when a phone or email is already taken, and saves after confirming", async () => {
    const superAdmin = await createStaff("SUPER_ADMIN");
    const other = await student({
      firstName: "Abel",
      lastName: "Tesfaye",
      applicationId: "APP-2",
      phone: "+251 911-234-567",
      email: "abel@example.com",
    });
    const s = await student();

    const warned = await updateStudentProfile(
      superAdmin.id,
      s.id,
      profileInput({ phone: "0911234567".replace(/^0/, "251"), email: "ABEL@example.com" }),
    );
    expect(warned.ok).toBe(true);
    if (!warned.ok) return;
    expect(warned.value.saved).toBe(false);
    if (warned.value.saved) return;
    expect(warned.value.duplicates).toEqual([
      { field: "phone", value: "251911234567", studentId: other.id, studentName: "Abel Tesfaye" },
      { field: "email", value: "ABEL@example.com", studentId: other.id, studentName: "Abel Tesfaye" },
    ]);
    expect((await db.student.findUniqueOrThrow({ where: { id: s.id } })).phone).toBeNull();

    const confirmed = await updateStudentProfile(
      superAdmin.id,
      s.id,
      profileInput({ phone: "251911234567", email: "ABEL@example.com" }),
      true,
    );
    expect(confirmed).toEqual({ ok: true, value: { saved: true, studentId: s.id } });
    expect((await db.student.findUniqueOrThrow({ where: { id: s.id } })).phone).toBe("251911234567");
  });

  it("does not warn about a phone the student already had, or about their own contacts", async () => {
    const superAdmin = await createStaff("SUPER_ADMIN");
    await student({ firstName: "Abel", applicationId: "APP-2", phone: "0911234567" });
    const s = await student({ phone: "0911234567", secondaryPhone: "0922000000" });

    const result = await updateStudentProfile(
      superAdmin.id,
      s.id,
      profileInput({ phone: "0911234567", secondaryPhone: "0922000000", address: "Bole" }),
    );
    expect(result).toEqual({ ok: true, value: { saved: true, studentId: s.id } });
    expect((await db.student.findUniqueOrThrow({ where: { id: s.id } })).address).toBe("Bole");
  });
});

describe("addPastHistory", () => {
  it("adds a STAFF_SELECTED registration with the term's fee, unsubmitted payment and the chosen result", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (hist)", [c.id], { opensAt: PAST, closesAt: new Date("2020-02-01T00:00:00.000Z") });
    const s = await student();

    const result = await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "PASSED" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.termCourseAdded).toBe(false);

    const reg = await db.registration.findUniqueOrThrow({ where: { id: result.value.registrationId } });
    expect(reg).toMatchObject({
      studentId: s.id,
      termId: t.id,
      choice: "STAFF_SELECTED",
      result: "PASSED",
      feeAmount: 1800,
      amountDue: 1800,
      paymentStatus: "NOT_SUBMITTED",
    });

    const audit = await db.auditEntry.findFirstOrThrow({
      where: { entityType: "Registration", entityId: reg.id, action: "registration.addHistory" },
    });
    expect(audit.staffUserId).toBe(teacher.id);
  });

  it("rejects an Assistant", async () => {
    const assistant = await createStaff("ASSISTANT");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (a)", [c.id]);
    const s = await student();
    const result = await addPastHistory(assistant.id, s.id, { termId: t.id, courseId: c.id, result: "UNSET" });
    expect(result.ok).toBe(false);
    expect(await db.registration.count()).toBe(0);
  });

  it("allows only one course per student per term", async () => {
    const admin = await createStaff("ADMIN");
    const c1 = await course("C-1", 1);
    const c2 = await course("C-2", 2);
    const t = await term("2025-2026: Fall 1 (one)", [c1.id, c2.id]);
    const s = await student();
    expect((await addPastHistory(admin.id, s.id, { termId: t.id, courseId: c1.id, result: "UNSET" })).ok).toBe(true);
    const second = await addPastHistory(admin.id, s.id, { termId: t.id, courseId: c2.id, result: "UNSET" });
    expect(second.ok).toBe(false);
    expect(await db.registration.count({ where: { studentId: s.id } })).toBe(1);
  });

  it("adds the course to a closed term (audited) when it's missing, keeping the other courses", async () => {
    const teacher = await createStaff("TEACHER");
    const existing = await course("C-1", 1);
    const missing = await course("C-2", 2);
    // never opened: closed
    const t = await term("2025-2026: Fall 1 (closed)", [existing.id]);
    const s = await student();

    const result = await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: missing.id, result: "FAILED" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.termCourseAdded).toBe(true);

    const termCourses = await db.termCourse.findMany({ where: { termId: t.id } });
    expect(termCourses.map((tc) => tc.courseId).sort()).toEqual([existing.id, missing.id].sort());

    const added = termCourses.find((tc) => tc.courseId === missing.id)!;
    const reg = await db.registration.findUniqueOrThrow({ where: { id: result.value.registrationId } });
    expect(reg.termCourseId).toBe(added.id);
    const audit = await db.auditEntry.findFirst({
      where: { entityType: "TermCourse", entityId: added.id },
    });
    expect(audit?.staffUserId).toBe(teacher.id);
  });

  it("also adds the course to a scheduled (not yet open) term", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (sched)", [], { opensAt: new Date("2025-09-20T06:00:00Z") });
    const s = await student();
    const result = await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "UNSET" }, FALL_1_2025);
    expect(result.ok).toBe(true);
  });

  it("blocks with a clear message when the term is open and the course is missing", async () => {
    const teacher = await createStaff("TEACHER");
    const existing = await course("C-1", 1);
    const missing = await course("C-2", 2);
    const t = await term("2025-2026: Fall 1 (open)", [existing.id], { opensAt: PAST });
    const s = await student();

    const add = (now: Date) => addPastHistory(teacher.id, s.id, { termId: t.id, courseId: missing.id, result: "UNSET" }, now);
    const result = await add(FALL_1_2025);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/open for registration/);
    expect(result.error).toMatch(/Admin/);
    expect(await db.termCourse.count({ where: { termId: t.id } })).toBe(1);
    expect(await db.registration.count()).toBe(0);
    // Past the halfway day (1 Oct) the term is closed, though nobody closed it.
    expect(await add(new Date("2025-10-01T21:00:00Z"))).toMatchObject({ ok: true, value: { termCourseAdded: true } });
  });

  it("still adds history on an open term when the course is already on it", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (open2)", [c.id], { opensAt: PAST });
    const s = await student();
    const result = await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "UNSET" }, FALL_1_2025);
    expect(result.ok).toBe(true);
  });

  it("refuses a term that hasn't started, open or not, until its first day in Addis Ababa", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    // Fall 1 2026 starts on 1 Sep; in Addis Ababa that is from 21:00 UTC on 31 Aug.
    const t = await term("2026-2027: Fall 1 (soon)", [c.id], { opensAt: PAST });
    const s = await student();
    const add = (now: string) =>
      addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "UNSET" }, new Date(now));

    expect(await add("2026-08-31T20:59:59Z")).toEqual({
      ok: false,
      error: "That term hasn't started yet. Choose a term that has started.",
    });
    expect(await db.registration.count()).toBe(0);
    expect(await db.auditEntry.count({ where: { action: "registration.addHistory" } })).toBe(0);
    expect((await add("2026-08-31T21:00:00Z")).ok).toBe(true);
  });

  it("rejects an unknown student, term, course or result", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (bad)", [c.id]);
    const s = await student();
    expect((await addPastHistory(teacher.id, "nope", { termId: t.id, courseId: c.id, result: "UNSET" })).ok).toBe(false);
    expect((await addPastHistory(teacher.id, s.id, { termId: "nope", courseId: c.id, result: "UNSET" })).ok).toBe(false);
    expect((await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: "nope", result: "UNSET" })).ok).toBe(false);
    expect((await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "MAYBE" })).ok).toBe(false);
    expect(await db.registration.count()).toBe(0);
  });
});

describe("deleteStaffHistory", () => {
  it("deletes a staff-added row and audits it", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (del)", [c.id]);
    const s = await student();
    const added = await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "PASSED" });
    if (!added.ok) throw new Error("setup failed");

    const result = await deleteStaffHistory(teacher.id, added.value.registrationId);
    expect(result).toEqual({ ok: true, value: { registrationId: added.value.registrationId, studentId: s.id } });
    expect(await db.registration.count()).toBe(0);
    const audit = await db.auditEntry.findFirstOrThrow({
      where: { entityId: added.value.registrationId, action: "registration.deleteHistory" },
    });
    expect(audit.before).toMatchObject({ studentId: s.id, choice: "STAFF_SELECTED", result: "PASSED" });
  });

  it("takes the messages remembered for it along", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (msg)", [c.id]);
    const s = await student();
    const added = await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "PASSED" });
    if (!added.ok) throw new Error("setup failed");
    const { registrationId } = added.value;
    await db.studentMessage.create({ data: { registrationId, kind: "noScholarship", staffUserId: teacher.id } });
    expect((await deleteStaffHistory(teacher.id, registrationId)).ok).toBe(true);
    expect(await db.studentMessage.count()).toBe(0);
  });

  it("cannot delete a registration made by a student form or an import", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (keep)", [c.id]);
    const tc = await db.termCourse.findFirstOrThrow({ where: { termId: t.id } });
    for (const choice of ["NEW_STUDENT", "NEXT_COURSE", "RETAKE", "CONTINUE_AFTER_FAIL", "IMPORTED_HISTORY"] as const) {
      const s = await student({ applicationId: `APP-${choice}` });
      const reg = await db.registration.create({
        data: { studentId: s.id, termId: t.id, termCourseId: tc.id, choice, feeAmount: 1800, amountDue: 1800 },
      });
      const result = await deleteStaffHistory(teacher.id, reg.id);
      expect(result.ok).toBe(false);
      expect(await db.registration.findUnique({ where: { id: reg.id } })).not.toBeNull();
    }
  });

  it("rejects an Assistant and a missing row", async () => {
    const assistant = await createStaff("ASSISTANT");
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (role)", [c.id]);
    const s = await student();
    const added = await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "UNSET" });
    if (!added.ok) throw new Error("setup failed");
    expect((await deleteStaffHistory(assistant.id, added.value.registrationId)).ok).toBe(false);
    expect(await db.registration.count()).toBe(1);
    expect((await deleteStaffHistory(teacher.id, "missing")).ok).toBe(false);
  });

  it("removes the row's staff flags with it", async () => {
    const teacher = await createStaff("TEACHER");
    const c = await course("C-1");
    const t = await term("2025-2026: Fall 1 (flag)", [c.id]);
    const s = await student();
    const added = await addPastHistory(teacher.id, s.id, { termId: t.id, courseId: c.id, result: "UNSET" });
    if (!added.ok) throw new Error("setup failed");
    await db.staffFlag.create({
      data: { type: "RESULT_CONFLICT", registrationId: added.value.registrationId, note: "x" },
    });
    expect((await deleteStaffHistory(teacher.id, added.value.registrationId)).ok).toBe(true);
    expect(await db.staffFlag.count()).toBe(0);
  });
});
