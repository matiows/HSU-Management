import { beforeEach, describe, expect, it } from "vitest";
import { createCourse } from "@/lib/courses";
import {
  cancelNewFormByToken,
  editNewFormByToken,
  getThankYouByToken,
  submitNewStudentForm,
} from "@/lib/new-student";
import { NEW_FORM_ACTOR_LABEL } from "@/lib/new-student-rules";
import { updateContacts } from "@/lib/settings";
import type { TermRowInput } from "@/lib/term-rules";
import { openTermNow } from "@/lib/terms";
import { createStaff, db, makeTerm, resetDatabase } from "./helpers";

const FALL_3 = "2026-2027: Fall 3 (11-12/2026)";
const SPRING_1 = "2026-2027: Spring 1 (1-2/2027)";
const now = new Date("2026-11-15T12:00:00.000Z");

let adminId: string;
let courseIds: string[];

async function makeOpenTerm({ label = FALL_3, ...overrides }: Partial<TermRowInput> & { label?: string } = {}) {
  const termId = await makeTerm(adminId, label, { courseIds, ...overrides });
  const opened = await openTermNow(adminId, termId, true, now);
  if (!opened.ok) throw new Error(opened.error);
  return termId;
}

async function submit(overrides: Record<string, string> = {}) {
  const termId = overrides.termId ?? (await makeOpenTerm({ fee: overrides.fee ?? "1600" }));
  const result = await submitNewStudentForm(
    {
      firstName: "Mulu",
      middleName: "Bekele",
      lastName: "Ayele",
      phone: "+251 911-234-567",
      email: "mulu@example.com",
      termId,
      wantsScholarship: true,
      scholarshipAnswers: {
        situation: "employed",
        canPay: "no",
        needReason: "Need help with the fee.",
        courseHelp: "Want to study carefully.",
        other: "Nothing else.",
      },
      ...overrides,
    },
    now,
  );
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

beforeEach(async () => {
  await resetDatabase();
  adminId = (await createStaff("ADMIN")).id;
  courseIds = [];
  for (const [code, nameEn, nameAm] of [
    ["HMA-ETHM-501", "Bible Study", "መጽሐፍ ቅዱስ ጥናት"],
    ["HMA-ETHM-502", "Science and Religion", "ሳይንስ"],
    ["HMA-ETHM-503", "Apologetics", "ዕቅበተ"],
  ] as const) {
    const result = await createCourse(adminId, { code, nameAm, nameEn });
    if (!result.ok) throw new Error(result.error);
    courseIds.push(result.value.courseId);
  }
  await updateContacts(adminId, {
    supportEmail: "help@example.com",
    supportPhone: "0911000000",
    supportTelegram: "help_bot",
    lateMediaTelegram: "",
  });
});

describe("edit and cancel via edit token", () => {
  it("edits basic info and re-snapshots fee when the term changes", async () => {
    const fallId = await makeOpenTerm({ fee: "1600" });
    const springId = await makeOpenTerm({ label: SPRING_1, fee: "1900" });
    const created = await submit({ termId: fallId });

    const edited = await editNewFormByToken(
      created.editToken,
      {
        firstName: "Mulu",
        middleName: "Bekele",
        lastName: "Ayele",
        phone: "09119876543",
        email: "MULU.NEW@Example.com",
        termId: springId,
      },
      now,
    );
    expect(edited).toEqual({ ok: true });

    const student = await db.student.findUniqueOrThrow({ where: { id: created.studentId } });
    expect(student).toMatchObject({
      phone: "09119876543",
      email: "mulu.new@example.com",
    });

    const registration = await db.registration.findUniqueOrThrow({ where: { id: created.registrationId } });
    expect(registration).toMatchObject({
      termId: springId,
      feeAmount: 1900,
      amountDue: 1900,
    });

    const audits = await db.auditEntry.findMany({
      where: { actorLabel: NEW_FORM_ACTOR_LABEL },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((a) => a.action)).toEqual(["student.newForm.edit", "registration.newForm.edit"]);
    expect(audits.every((a) => a.staffUserId === null)).toBe(true);
  });

  it("can't move to a term past its halfway day; the student's own details still save", async () => {
    const [fallId, springId] = [await makeOpenTerm(), await makeOpenTerm({ label: SPRING_1 })];
    const created = await submit({ termId: springId });
    const afterHalfway = new Date("2026-12-01T21:00:00Z"); // Fall 3 ends registration on 1 Dec
    await db.registration.update({ where: { id: created.registrationId }, data: { editTokenExpiresAt: new Date("2026-12-03T00:00:00Z") } });
    const save = (termId: string, firstName = "Mulu") =>
      editNewFormByToken(
        created.editToken,
        { firstName, middleName: "Bekele", lastName: "Ayele", phone: "+251 911-234-567", email: "mulu@example.com", termId },
        afterHalfway,
      );
    const view = await getThankYouByToken(created.editToken, afterHalfway);
    expect(view.status === "editable" && view.eligibleTerms.map((t) => t.id)).toEqual([springId]);
    expect(await save(fallId)).toMatchObject({ ok: false, code: "INELIGIBLE_TERM" });
    expect(await save(springId, "Muluken")).toEqual({ ok: true });
  });

  it("rejects duplicate phone on edit", async () => {
    await db.student.create({
      data: {
        firstName: "Other",
        lastName: "Person",
        phone: "09110001111",
        email: "other@example.com",
        source: "CSV_IMPORT",
      },
    });
    const created = await submit();
    const registration = await db.registration.findUniqueOrThrow({ where: { id: created.registrationId } });
    const result = await editNewFormByToken(
      created.editToken,
      {
        firstName: "Mulu",
        middleName: "Bekele",
        lastName: "Ayele",
        phone: "0911-000-1111",
        email: "mulu@example.com",
        termId: registration.termId,
      },
      now,
    );
    expect(result).toMatchObject({ ok: false, code: "DUPLICATE" });
  });

  it("rejects on edit another student's phone that is on file with the country code, and accepts their own", async () => {
    await db.student.create({
      data: { firstName: "Other", lastName: "Person", phone: "+251 911 777 666", email: "other@example.com", source: "CSV_IMPORT" },
    });
    const created = await submit();
    const { termId, student } = await db.registration.findUniqueOrThrow({ where: { id: created.registrationId }, include: { student: true } });
    const save = (phone: string) =>
      editNewFormByToken(created.editToken, { firstName: "Mulu", middleName: "Bekele", lastName: "Ayele", phone, email: "mulu@example.com", termId }, now);
    expect(await save("0911777666")).toMatchObject({ ok: false, code: "DUPLICATE" });
    const own = student.phone!.replace(/\D/g, "").slice(-9);
    expect(await save(`0${own}`)).toEqual({ ok: true });
    expect(await save(`+251${own}`)).toEqual({ ok: true });
  });

  it("cancels the registration and deletes a NEW_FORM student with no other regs", async () => {
    const created = await submit();
    const cancelled = await cancelNewFormByToken(created.editToken, now);
    expect(cancelled).toEqual({ ok: true, deletedStudent: true });

    expect(await db.registration.findUnique({ where: { id: created.registrationId } })).toBeNull();
    expect(await db.student.findUnique({ where: { id: created.studentId } })).toBeNull();
    expect(await loadRegistrationByTokenGone(created.editToken)).toBeNull();

    const audits = await db.auditEntry.findMany({ where: { actorLabel: NEW_FORM_ACTOR_LABEL } });
    expect(audits.map((a) => a.action).sort()).toEqual(["registration.newForm.cancel", "student.newForm.cancel"]);
  });

  it("treats an expired token as read-only and refuses edit", async () => {
    const created = await submit();
    const later = new Date("2026-11-18T12:00:00.000Z");
    const view = await getThankYouByToken(created.editToken, later);
    expect(view.status).toBe("readonly");

    const edited = await editNewFormByToken(
      created.editToken,
      {
        firstName: "X",
        middleName: "Y",
        lastName: "Z",
        phone: "09112223334",
        email: "x@example.com",
        termId: (await db.registration.findUniqueOrThrow({ where: { id: created.registrationId } })).termId,
      },
      later,
    );
    expect(edited).toMatchObject({ ok: false, code: "EXPIRED" });
  });

  it("freezes edit when paymentStatus is APPROVED even inside 48h", async () => {
    const created = await submit();
    await db.registration.update({
      where: { id: created.registrationId },
      data: { paymentStatus: "APPROVED" },
    });
    const view = await getThankYouByToken(created.editToken, now);
    expect(view.status).toBe("readonly");
    expect(await cancelNewFormByToken(created.editToken, now)).toMatchObject({ ok: false, code: "EXPIRED" });
  });
});

async function loadRegistrationByTokenGone(token: string) {
  return db.registration.findUnique({ where: { editToken: token } });
}
