import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { approveReceipt, getReceipt } from "@/lib/payments";
import { coveredMessage, giveScholarship } from "@/lib/scholarship-giving";
import { countCoveredToTell, listCoveredBySite } from "@/lib/scholarships";
import { ensurePrivateBucket } from "@/lib/storage";
import { getStudentPage } from "@/lib/students";
import { recordStudentMessage } from "@/lib/student-messages";
import { moved } from "./course-change-helpers";
import { createCatalog, createTermWith, receipt, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { decline, existingForm, load, newForm, nextNow, type Made, type Term } from "./registered-helpers";
import { appliedToo, give, given, giveInput, hasEnded, onScholarship, queued, standsAt, staffCancel, ticked } from "./scholarship-helpers";

/** Slice 8 ticket 04: who still has to be told, and the warning on a receipt of somebody who has a scholarship. */

assertLocalSupabase(process.env);

let courses: Courses;
let term: Term;
let nextTerm: Term;
const place = () => ({ term, courses });

beforeAll(async () => {
  await ensurePrivateBucket();
});

// An open term left behind would change what the browser tests see.
afterAll(resetDatabase);

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
  const every = [courses.bible.id, courses.science.id, courses.apologetics.id];
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-auto)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-auto)", startsOn: "2027-03-01" });
});

const covering = async () => ticked(place(), (await onScholarship(courses.bible)).studentId, courses.science);
/** An Admin copies message 4. */
async function told({ registrationId }: Pick<Made, "registrationId">, name = "Hana Test") {
  const admin = await db.staffUser.create({ data: { email: `${registrationId}@test.local`, name, role: "ADMIN" } });
  const result = await recordStudentMessage(admin.id, { registrationId, receiptId: null, kind: "scholarshipCovers" });
  if (!result.ok) throw new Error(result.error);
}
const listed = async (page = 1, open?: string) => {
  const list = await listCoveredBySite(page, open);
  return { ...list, ids: list.rows.map(({ registrationId }) => registrationId) };
};

describe("the tab “Covered automatically”", () => {
  it("who wasn't told yet first, then the newest first; the tab counts them", async () => {
    const [one, two, three, four] = [await covering(), await covering(), await covering(), await covering()];
    expect([(await listed()).ids, await countCoveredToTell()]).toEqual([[four, three, two, one].map(({ registrationId }) => registrationId), 4]);
    await told(two);
    await told(four);
    const { rows, ids, total } = await listed();
    expect(ids).toEqual([three, one, four, two].map(({ registrationId }) => registrationId));
    expect([total, await countCoveredToTell()]).toEqual([4, 2]);
    expect(rows[0]).toMatchObject({
      registrationId: three.registrationId,
      studentId: three.studentId,
      studentName: expect.stringMatching(/^Marta[0-9a-f]{8} Kebede$/),
      courseNameEn: "Science and Religion",
      termLabel: term.label,
      coveredAt: (await db.scholarshipGrant.findUniqueOrThrow({ where: { registrationId: three.registrationId } })).createdAt,
      told: "Not told yet",
    });
    expect(rows[3].told).toMatch(/^Message: .+ by Hana Test$/);
    // The row whose message is open keeps its place while it is sent.
    expect((await listed(1, two.registrationId)).ids).toEqual([three, two, one, four].map(({ registrationId }) => registrationId));
  });

  it("only what the site covered itself, and covers now", async () => {
    const byAdmin = await given(await existingForm(place()));
    await given(await newForm(place(), { withReceipt: true }));
    const [cancelled, unticked, repeated, byStaff, staysHere, ended] = [await covering(), await covering(), await covering(), await covering(), await covering(), await covering()];
    expect((await listed()).total).toBe(6);
    expect(await cancelExistingFormByToken(cancelled.editToken, nextNow())).toEqual({ ok: true });
    const here = { termId: term.id, courseId: courses.science.id };
    expect(await editExistingFormByToken(unticked.editToken, { ...here, hasScholarship: false, ...(await receipt()) }, nextNow())).toEqual({ ok: true });
    await db.registration.updateMany({ where: { studentId: repeated.studentId, id: { not: repeated.registrationId } }, data: { result: "FAILED" } });
    expect(await editExistingFormByToken(repeated.editToken, { ...here, courseId: courses.bible.id, hasScholarship: true }, nextNow())).toEqual({ ok: true });
    expect((await staffCancel((await createStaff("ADMIN")).id, byStaff.registrationId)).ok).toBe(true);
    // Moved by staff, and the scholarship ended since: both are still covered by the site.
    await moved(staysHere.registrationId, nextTerm, courses.apologetics);
    await hasEnded(ended.studentId);
    const { ids, rows } = await listed();
    expect(ids).toEqual([ended.registrationId, staysHere.registrationId]);
    expect(rows[1]).toMatchObject({ courseNameEn: "Apologetics", termLabel: nextTerm.label });
    expect(ids).not.toContain(byAdmin.registrationId);
    expect(await countCoveredToTell()).toBe(2);
    // An Admin covers one that the student took out of the cover: it is theirs then.
    expect((await give((await createStaff("ADMIN")).id, repeated.studentId, repeated)).ok).toBe(true);
    expect((await listed()).total).toBe(2);
  });

  it("covered again after an edit: a new message, the old one doesn't count", async () => {
    const made = await ticked(place(), (await onScholarship(courses.bible, { result: "FAILED" })).studentId, courses.science);
    await told(made);
    expect(await countCoveredToTell()).toBe(0);
    for (const course of [courses.bible, courses.science]) {
      expect(await editExistingFormByToken(made.editToken, { termId: term.id, courseId: course.id, hasScholarship: true }, nextNow())).toEqual({ ok: true });
    }
    expect([await countCoveredToTell(), (await listed()).rows[0].told]).toEqual([1, "Not told yet"]);
  });

  it("50 per page, and the order goes over all pages", async () => {
    const first = await covering();
    // 60 before it, straight in the database: only the order is in question.
    const at = Date.now() - 3_600_000;
    let oldest = "";
    for (let i = 0; i < 60; i++) {
      const student = await db.student.create({ data: { firstName: `N${i}`, lastName: "Test", source: "CSV_IMPORT" } });
      const { id } = await db.registration.create({
        data: { studentId: student.id, termId: term.id, termCourseId: first.termCourseId, choice: "NEXT_COURSE", feeAmount: 1700, amountDue: 0, paymentStatus: "COVERED_BY_SCHOLARSHIP" },
      });
      await db.scholarshipGrant.create({ data: { studentId: student.id, courseId: courses.science.id, percent: 100, registrationId: id, createdAt: new Date(at + 1000 * i) } });
      oldest ||= id;
    }
    expect((await listed()).ids[0]).toBe(first.registrationId);
    await told(first);
    const [one, two, past] = [await listed(1), await listed(2), await listed(9)];
    expect([one.ids.length, two.ids.length, one.total, one.pageCount, past.page]).toEqual([50, 11, 61, 2, 2]);
    // The newest of all was told, so it comes last of all; the oldest, who wasn't, just before.
    expect(two.ids.slice(-2)).toEqual([oldest, first.registrationId]);
    expect(await countCoveredToTell()).toBe(60);
  });

  it("message 4 is only for whoever may give a scholarship, and only while the course is covered", async () => {
    const made = await covering();
    for (const role of ["TEACHER", "ASSISTANT"] as const) expect(await coveredMessage((await createStaff(role)).id, made.registrationId)).toBeNull();
    const admin = await createStaff("ADMIN");
    expect(await coveredMessage(admin.id, made.registrationId)).toMatchObject({ about: { registrationId: made.registrationId, kind: "scholarshipCovers" }, told: null });
    await cancelExistingFormByToken(made.editToken, nextNow());
    expect(await coveredMessage(admin.id, made.registrationId)).toBeNull();
  });
});

describe("the warning on a receipt of a student with a scholarship", () => {
  const lastReceipt = async (registrationId: string) => (await load(registrationId))!.payments.at(-1)!.id;
  const warned = async ({ registrationId, studentId }: Pick<Made, "registrationId" | "studentId">) => {
    const row = (await getStudentPage(studentId))!.history.find(({ id }) => id === registrationId)!;
    return [(await getReceipt(await lastReceipt(registrationId)))!.needsAdmin, row.receiptNeedsAdmin];
  };

  it("with or without the tick, for the next course or a repeat, with an application, and for one that was given since", async () => {
    const student = await onScholarship(courses.bible, { result: "FAILED" });
    expect(await warned(await existingForm(place(), {}, student.studentId, courses.science.id))).toEqual([true, true]);
    expect(await warned(await ticked({ term: nextTerm, courses }, student.studentId, courses.bible, { withReceipt: true }))).toEqual([true, true]);
    const applying = await onScholarship(courses.bible);
    expect(await warned(await appliedToo(place(), applying.studentId, courses.science.id, { withReceipt: true }))).toEqual([true, true]);
    const made = await newForm(place(), { withReceipt: true });
    expect(await warned(made)).toEqual([false, false]);
    await given(made, { courseId: courses.science.id });
    expect(await warned(made)).toEqual([true, true]);
  });

  it("not without a scholarship, with an ended one, once it is covered, and once the receipt was reviewed", async () => {
    const paying = await existingForm(place());
    expect(await warned(paying)).toEqual([false, false]);
    const student = await onScholarship(courses.bible);
    const made = await existingForm(place(), {}, student.studentId);
    const receiptId = await lastReceipt(made.registrationId);
    await decline(made.registrationId);
    expect(await warned(made)).toEqual([false, false]);
    await db.paymentSubmission.update({ where: { id: receiptId }, data: { status: "PENDING", reviewedAt: null } });
    await db.registration.update({ where: { id: made.registrationId }, data: { paymentStatus: "PENDING_REVIEW" } });
    expect(await warned(made)).toEqual([true, true]);
    await hasEnded(student.studentId);
    expect(await warned(made)).toEqual([false, false]);

    const other = await onScholarship(courses.bible);
    const covered = await given(await existingForm(place(), {}, other.studentId));
    expect(await warned(covered)).toEqual([false, false]);
  });

  it("it only warns: an Assistant may approve; and when an Admin covers the course at the same moment, one of the two counts", async () => {
    for (const adminFirst of [true, false]) {
      const student = await onScholarship(courses.bible);
      const made = await existingForm(place(), {}, student.studentId);
      const [assistant, admin, receiptId] = [await createStaff("ASSISTANT"), await createStaff("ADMIN"), await lastReceipt(made.registrationId)];
      const input = await giveInput(admin.id, made.studentId, made);
      const approve = () => approveReceipt(assistant.id, receiptId, 1700, nextNow());
      const cover = () => giveScholarship(admin.id, input);
      if (adminFirst) {
        const [covered, late] = await queued(made.registrationId, cover, approve);
        expect([covered.ok, late]).toEqual([true, { ok: false, error: "A scholarship covers this course now. Nothing was changed." }]);
        expect((await standsAt(made.registrationId))!.paymentStatus).toBe("COVERED_BY_SCHOLARSHIP");
      } else {
        const [approved, late] = await queued(made.registrationId, approve, cover);
        expect([approved.ok, late]).toEqual([true, { ok: false, error: "This changed since you opened it. Their receipt was approved meanwhile. Nothing was given. Check it again." }]);
        expect((await standsAt(made.registrationId))!.paymentStatus).toBe("APPROVED");
      }
    }
  });
});
