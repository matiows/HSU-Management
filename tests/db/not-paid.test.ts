import { randomUUID } from "node:crypto";
import type { PaymentStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { editExistingFormByToken } from "@/lib/existing-student-edit";
import { markEnrolled } from "@/lib/enrollment";
import { assertLocalSupabase } from "@/lib/local-only";
import { NOT_PAID_PAGE_SIZE, countNotPaid, listNotPaid, notPaidMessage } from "@/lib/not-paid";
import { paymentLinkMessage, sendPaymentLink } from "@/lib/payment-link";
import { approveReceipt, backToReview, listReviewedReceipts } from "@/lib/payments";
import { ensurePrivateBucket } from "@/lib/storage";
import { recordStudentMessage } from "@/lib/student-messages";
import { setRegistrationResult } from "@/lib/students";
import { createStaff, db, resetDatabase } from "./helpers";
import { NOW, createCatalog, createStudent, createTermWith, type Courses } from "./existing-helpers";
import { UNREADABLE, decline, declined, existingForm, forms, linkSent, load, nextNow, sendReceipt, type Term } from "./registered-helpers";

/** Slice 7 ticket 05: the tab "Not paid" in Payment review. */

assertLocalSupabase(process.env);

const SITE = "https://college.example";
const MINUTE = 60_000;

let courses: Courses;
let term: Term;
const place = () => ({ term, courses });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  term = await createTermWith([courses.bible.id, courses.science.id], {
    open: true,
    fee: 1700,
    label: "2026-2027: Winter 1 (test-not-paid)",
    startsOn: "2027-01-04",
  });
});

const listed = async () => (await listNotPaid()).rows.map((row) => row.registrationId);

/** Written straight to the database. */
async function register(data: { paymentStatus: PaymentStatus; paymentToken?: string | null; choice?: "NEXT_COURSE" | "STAFF_SELECTED" | "IMPORTED_HISTORY" }) {
  const student = await createStudent({ firstName: `Hana${randomUUID().slice(0, 6)}` });
  return db.registration.create({
    data: {
      studentId: student.id,
      termId: term.id,
      termCourseId: term.termCourses[0].id,
      choice: "NEXT_COURSE",
      feeAmount: 1700,
      amountDue: 1700,
      createdAt: nextNow(),
      ...data,
    },
  });
}

describe("who is in “Not paid”", () => {
  it("a declined receipt, or a payment link that was sent; decided by the registration", async () => {
    const withLink = (paymentStatus: PaymentStatus) => register({ paymentStatus, paymentToken: randomUUID() });
    const inList = [await withLink("DECLINED"), await withLink("NOT_SUBMITTED")];
    for (const status of ["PENDING_REVIEW", "APPROVED", "AWAITING_SCHOLARSHIP", "COVERED_BY_SCHOLARSHIP"] as const) await withLink(status);
    await register({ paymentStatus: "NOT_SUBMITTED" }); // nobody asked them to pay
    for (const choice of ["STAFF_SELECTED", "IMPORTED_HISTORY"] as const) {
      await register({ paymentStatus: "NOT_SUBMITTED", choice, paymentToken: randomUUID() });
    }
    expect(await listed()).toEqual(inList.map(({ id }) => id));
    expect(await countNotPaid()).toBe(2);
  });

  it("a new receipt takes them off, a second decline puts them back, an approval takes them off for good", async () => {
    const student = await declined(place());
    expect(await listed()).toEqual([student.registrationId]);

    expect(await sendReceipt(student.paymentToken)).toEqual({ ok: true });
    expect(await listed()).toEqual([]);
    await decline(student.registrationId);
    expect(await listed()).toEqual([student.registrationId]);

    await sendReceipt(student.paymentToken);
    const waiting = (await load(student.registrationId))!.payments.find((payment) => payment.status === "PENDING")!;
    expect((await approveReceipt((await createStaff("ASSISTANT")).id, waiting.id, 1700)).ok).toBe(true);
    expect(await listed()).toEqual([]);
    expect(await countNotPaid()).toBe(0);
  });

  it("“Back to review” takes them off, and so does ticking “I already have a scholarship”", async () => {
    const [one, two] = [await declined(place()), await declined(place())];
    const { payments } = (await load(one.registrationId))!;
    await backToReview((await createStaff("ASSISTANT")).id, payments[0].id);
    expect(await listed()).toEqual([two.registrationId]);
    await editExistingFormByToken(two.editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: true }, nextNow());
    expect(await listed()).toEqual([]);
  });

  it("somebody whose course has a pass or fail stays until they pay, marked as finished, without a way to cancel", async () => {
    const student = await declined(place());
    const teacher = await createStaff("TEACHER");
    for (const result of ["PASSED", "FAILED"] as const) {
      expect((await setRegistrationResult(teacher.id, student.registrationId, result)).ok).toBe(true);
      expect((await listNotPaid()).rows).toMatchObject([{ registrationId: student.registrationId, result, cancel: null }]);
    }
    expect(await sendReceipt(student.paymentToken)).toEqual({ ok: true });
    expect(await listed()).toEqual([]);
  });
});

describe("what a row says", () => {
  it("who, the course and term, the payment, and whether they are enrolled on HSU", async () => {
    const student = await declined(place(), "new");
    const row = async () => (await listNotPaid()).rows[0];
    expect(await row()).toMatchObject({
      studentId: student.studentId,
      studentName: `${student.basic.firstName} Bekele Ayele`,
      courseNameEn: "Bible Study",
      termLabel: term.label,
      paymentState: "DECLINED",
      enrolled: false,
      result: "UNSET",
      told: "Not told yet",
    });
    await markEnrolled((await createStaff("TEACHER")).id, [{ ...student, name: "x" }]);
    expect(await row()).toMatchObject({ enrolled: true });
    expect((await listNotPaid()).rows).toHaveLength(1);
  });

  it("how long they waited: since the last decline, or since the link was sent, the longest first", async () => {
    // Registered in this order, but they wait in the opposite one.
    const [late, link, early] = [await existingForm(place()), await linkSent(place()), await existingForm(place())];
    const sentAt = (await db.auditEntry.findFirstOrThrow({ where: { action: "registration.sendPaymentLink" } })).createdAt;
    const before = (minutes: number) => new Date(sentAt.getTime() - minutes * MINUTE);
    await decline(early.registrationId, UNREADABLE, before(90));
    await decline(late.registrationId, UNREADABLE, new Date(sentAt.getTime() + 5 * MINUTE));
    const rows = async () => (await listNotPaid()).rows.map(({ registrationId, waitingSince }) => [registrationId, waitingSince]);
    expect(await rows()).toEqual([
      [early.registrationId, before(90)],
      [link.registrationId, sentAt],
      [late.registrationId, new Date(sentAt.getTime() + 5 * MINUTE)],
    ]);

    // Another receipt, declined too: they wait since that one.
    const { paymentToken } = (await load(early.registrationId))!;
    await sendReceipt(paymentToken!);
    await decline(early.registrationId, UNREADABLE, new Date(sentAt.getTime() + 9 * MINUTE));
    expect((await rows()).map(([id]) => id)).toEqual([link.registrationId, late.registrationId, early.registrationId]);
  });

  it("a link sent a second time counts from then", async () => {
    const student = await linkSent(place());
    const first = (await listNotPaid()).rows[0].waitingSince;
    // They came back with a claim that has to be answered again.
    await db.registration.update({ where: { id: student.registrationId }, data: { paymentStatus: "AWAITING_SCHOLARSHIP" } });
    const claim = await db.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: student.registrationId } });
    expect(await listed()).toEqual([]);
    expect((await sendPaymentLink((await createStaff("ADMIN")).id, claim.id)).ok).toBe(true);
    expect((await listNotPaid()).rows[0].waitingSince.getTime()).toBeGreaterThan(first.getTime());
  });

  it("50 at a time, and how many there are", async () => {
    const count = NOT_PAID_PAGE_SIZE + 3;
    expect(NOT_PAID_PAGE_SIZE).toBe(50);
    const all: string[] = [];
    for (let i = 0; i < count; i++) all.push((await register({ paymentStatus: "DECLINED", paymentToken: randomUUID() })).id);
    const [first, second, beyond] = [await listNotPaid(), await listNotPaid(2), await listNotPaid(99)];
    expect(first).toMatchObject({ total: count, page: 1, pageSize: 50, pageCount: 2 });
    expect([...first.rows, ...second.rows].map((row) => row.registrationId)).toEqual(all);
    expect(beyond).toMatchObject({ page: 2, rows: second.rows });
    expect(await countNotPaid()).toBe(count);
  });
});

describe("the message from the list", () => {
  it("message 2 after a decline, for that receipt, so “Reviewed” agrees", async () => {
    const student = await declined(place());
    const staff = await createStaff("ASSISTANT");
    const receiptId = (await load(student.registrationId))!.payments[0].id;
    const message = (await notPaidMessage(staff.id, student.registrationId, SITE))!;
    expect(message.about).toEqual({ registrationId: student.registrationId, receiptId, kind: "paymentDeclined" });
    expect(message.texts.en.body).toContain("wasn't accepted. Reason: The receipt can't be read clearly. Upload a new receipt");
    expect(message.texts.en.body).toContain(`${SITE}/register/payment/${student.paymentToken}`);

    expect((await recordStudentMessage(staff.id, message.about, new Date("2027-01-10T08:00:00Z"))).ok).toBe(true);
    const told = `Message: 10 Jan by ${staff.name}`;
    expect((await listNotPaid()).rows[0].told).toBe(told);
    expect((await listReviewedReceipts(1)).rows[0].told).toBe(told);

    // Declined again: they don't know about that one yet.
    await sendReceipt(student.paymentToken);
    await decline(student.registrationId, { reason: "own", ownWords: "Zebra-Quilt" }, new Date("2027-01-11T08:00:00Z"));
    expect((await listNotPaid()).rows[0].told).toBe("Not told yet");
    const second = (await notPaidMessage(staff.id, student.registrationId, SITE))!;
    expect(second.about.receiptId).not.toBe(receiptId);
    expect(JSON.stringify(second)).not.toContain("Zebra-Quilt");
    expect(second.texts.en.body).not.toContain("Reason:");
  });

  it("message 3 after the link was sent, also from an Assistant; “told” is the last message that asked them to pay", async () => {
    const student = await linkSent(place());
    const [assistant, admin] = [await createStaff("ASSISTANT"), await createStaff("ADMIN")];
    const { registrationId } = student;
    const message = async () => (await notPaidMessage(assistant.id, registrationId, SITE))!;
    const told = async () => {
      const [fromBox, fromRow] = [(await message()).told, (await listNotPaid()).rows[0].told];
      return [fromBox?.at.toISOString().slice(0, 10) ?? null, fromRow];
    };
    expect((await message()).about).toEqual({ registrationId, receiptId: null, kind: "notPaidYet" });
    expect((await message()).texts).toMatchObject({
      am: { subject: "የኮርስ ክፍያ · St. Philip College" },
      en: {
        body:
          `Hello ${student.basic.firstName} Tadesse Wolde, you're registered for Science and Religion (${term.label}), ` +
          `but we haven't received your payment yet. Pay 1,700 birr and upload a receipt screenshot with this link: ${SITE}/register/payment/${student.paymentToken}`,
      },
    });
    expect(await told()).toEqual([null, "Not told yet"]);

    // Message 4, which only Admins send, was the first; then two reminders.
    const four = (await paymentLinkMessage(admin.id, registrationId, SITE))!;
    await recordStudentMessage(admin.id, four.about, new Date("2027-01-10T08:00:00Z"));
    expect(await told()).toEqual(["2027-01-10", `Message: 10 Jan by ${admin.name}`]);
    for (const [who, day] of [[admin, "12"], [assistant, "14"]] as const) {
      expect((await recordStudentMessage(who.id, (await message()).about, new Date(`2027-01-${day}T08:00:00Z`))).ok).toBe(true);
    }
    expect(await told()).toEqual(["2027-01-14", `Message: 14 Jan by ${assistant.name}`]);
  });

  it("an earlier message 2 still counts once the link was sent for a claim", async () => {
    const student = await declined(place());
    const [assistant, admin] = [await createStaff("ASSISTANT"), await createStaff("ADMIN")];
    const { about } = (await notPaidMessage(assistant.id, student.registrationId, SITE))!;
    await recordStudentMessage(assistant.id, about, new Date("2027-01-10T08:00:00Z"));
    await editExistingFormByToken(student.editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: true }, nextNow());
    await sendPaymentLink(admin.id, (await load(student.registrationId))!.flags[0].id);
    expect((await notPaidMessage(assistant.id, student.registrationId, SITE))!.about.kind).toBe("notPaidYet");
    expect((await listNotPaid()).rows[0].told).toBe(`Message: 10 Jan by ${assistant.name}`);
  });

  it("none for a Teacher, nor for anyone who isn't in the list", async () => {
    const student = await linkSent(place());
    const assistant = await createStaff("ASSISTANT");
    const teacher = await createStaff("TEACHER");
    expect(await notPaidMessage(teacher.id, student.registrationId, SITE)).toBeNull();
    expect(await recordStudentMessage(teacher.id, { registrationId: student.registrationId, receiptId: null, kind: "notPaidYet" })).toEqual({
      ok: false,
      error: "Only Assistants, Admins and Super Admins can review payments.",
    });
    expect(await notPaidMessage(assistant.id, "nothing", SITE)).toBeNull();
    await sendReceipt(student.paymentToken);
    expect(await notPaidMessage(assistant.id, student.registrationId, SITE)).toBeNull();
    const waiting = await existingForm(place(), { claims: true, withReceipt: false });
    expect(await notPaidMessage(assistant.id, waiting.registrationId, SITE)).toBeNull();
  });
});

describe("what a row offers to cancel", () => {
  it("what the popup needs to say, read with the row", async () => {
    const student = await declined(place(), "new", { applied: true });
    await sendReceipt(student.paymentToken);
    await decline(student.registrationId);
    await markEnrolled((await createStaff("TEACHER")).id, [{ ...student, name: "x" }]);
    expect((await listNotPaid()).rows[0].cancel).toEqual({
      registrationId: student.registrationId,
      courseNameEn: "Bible Study",
      termLabel: term.label,
      refused: null,
      seen: { termCourseId: student.termCourseId, enrolled: true, declinedReceipts: 2, moneyReceipts: 0, hasApplication: true, covered: false },
      scholarshipEnded: false,
      canDeleteStudent: false,
    });
  });

  it("deleting the student only when asked for, and only for somebody from the New form with nothing else", async () => {
    const fake = await declined(place(), "new");
    const real = await declined(place(), "existing");
    const offers = async (withDelete: boolean) =>
      Object.fromEntries((await listNotPaid(1, { withDelete })).rows.map((row) => [row.registrationId, row.cancel!.canDeleteStudent]));
    expect(await offers(true)).toEqual({ [fake.registrationId]: true, [real.registrationId]: false });
    expect(await offers(false)).toEqual({ [fake.registrationId]: false, [real.registrationId]: false });
  });
});

describe("a student cancels while staff open the page", () => {
  it("“Not paid” still loads, and so does its message", async () => {
    const assistant = await createStaff("ASSISTANT");
    let isReading = true;
    let newest = "";
    const comeAndGo = async () => {
      while (isReading) {
        const registration = await register({ paymentStatus: Math.random() < 0.5 ? "DECLINED" : "NOT_SUBMITTED", paymentToken: randomUUID() });
        newest = registration.id;
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 6));
        await db.$transaction([
          db.registration.delete({ where: { id: registration.id } }),
          db.student.delete({ where: { id: registration.studentId } }),
        ]);
      }
    };
    const students = Promise.all([comeAndGo(), comeAndGo(), comeAndGo()]);
    try {
      for (let i = 0; i < 150; i++) {
        await Promise.all([1, 2, 3].map(() => Promise.all([listNotPaid(1, { withDelete: true }), notPaidMessage(assistant.id, newest, SITE)])));
      }
    } finally {
      isReading = false;
      await students;
    }
  });
});

it("a student from each form lands in the list the same way", async () => {
  for (const form of ["new", "existing"] as const) {
    const { registrationId } = await forms[form](place());
    expect(await listed()).not.toContain(registrationId);
    await decline(registrationId, UNREADABLE, NOW);
    expect(await listed()).toContain(registrationId);
  }
});
