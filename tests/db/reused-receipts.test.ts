import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken } from "@/lib/new-student";
import { approveReceipt, backToReview, declineReceipt, getReceipt, listReceiptsToReview, listReviewedReceipts } from "@/lib/payments";
import { cancelRegistration } from "@/lib/registration-cancel";
import { ensurePrivateBucket } from "@/lib/storage";
import { addPastHistory } from "@/lib/students";
import { undoApproval, undoOffer } from "@/lib/undo-approval";
import {
  HEIC_BYTES,
  addHistory,
  createCatalog,
  createStudent,
  createTermWith,
  otherFile,
  receipt,
  storedBytes,
  type Courses,
  type Upload,
} from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import {
  UNREADABLE,
  decline,
  declined,
  existingForm,
  linkSent,
  load,
  newForm,
  nextNow,
  sendReceipt,
  type Made,
  type Term,
} from "./registered-helpers";

/** Slice 7 ticket 07: a receipt that was already used, and a course the student chose with nothing on file. */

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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-reused)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 2 (test-reused)", startsOn: "2027-03-01" });
});

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const receiptsOf = async (registrationId: string) => (await load(registrationId))!.payments;

describe("every way a receipt comes in stores the fingerprint of the file that is stored", () => {
  const WAYS: Record<string, (upload: Upload) => Promise<string>> = {
    "the New form": async (upload) => (await newForm(place(), { upload })).registrationId,
    "the Existing form": async (upload) => (await existingForm(place(), { upload })).registrationId,
    "the Existing form's edit link, unticking the scholarship": async (upload) => {
      const { editToken, registrationId } = await existingForm(place(), { claims: true, withReceipt: false });
      const edit = { termId: term.id, courseId: courses.science.id, hasScholarship: false };
      expect(await editExistingFormByToken(editToken, { ...edit, ...(await receipt(upload)) }, nextNow())).toEqual({ ok: true });
      return registrationId;
    },
    "the payment page, after a decline (New form)": async (upload) => {
      const { paymentToken, registrationId } = await declined(place(), "new");
      expect(await sendReceipt(paymentToken, upload)).toEqual({ ok: true });
      return registrationId;
    },
    "the payment page, after a decline (Existing form)": async (upload) => {
      const { paymentToken, registrationId } = await declined(place(), "existing");
      expect(await sendReceipt(paymentToken, upload)).toEqual({ ok: true });
      return registrationId;
    },
    "the payment page, after staff sent the link": async (upload) => {
      const { paymentToken, registrationId } = await linkSent(place());
      expect(await sendReceipt(paymentToken, upload)).toEqual({ ok: true });
      return registrationId;
    },
  };

  it.each(Object.keys(WAYS))("%s", async (way) => {
    const bytes = otherFile();
    const { receiptFile } = (await receiptsOf(await WAYS[way]({ bytes }))).at(-1)!;
    expect(receiptFile.sha256).toBe(sha256(bytes));
    expect((await storedBytes(receiptFile.path)).equals(bytes)).toBe(true);
    expect(await db.storedFile.count({ where: { sha256: null } })).toBe(0);
  });

  it("an iPhone picture sent twice becomes the same JPEG, to the last byte, with the real converter", async () => {
    const [first, second] = [await newForm(place(), { upload: { heic: true } }), await existingForm(place(), { upload: { heic: true } })];
    const files = [];
    for (const { registrationId } of [first, second]) files.push((await receiptsOf(registrationId))[0].receiptFile);
    const [one, two] = await Promise.all(files.map((file) => storedBytes(file.path)));

    expect(one.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff])); // a JPEG, not the picture as it was sent
    expect(one.equals(two)).toBe(true);
    expect(files.map((file) => file.sha256)).toEqual([sha256(one), sha256(one)]);
    expect(files[0].sha256).not.toBe(sha256(HEIC_BYTES));
  });
});

/** The last receipt of a registration, as its page shows it. */
const lastReceipt = async ({ registrationId }: Pick<Made, "registrationId">) => (await receiptsOf(registrationId)).at(-1)!;
const open = async (receiptId: string) => (await getReceipt(receiptId))!;
const usedBefore = async (receiptId: string) => (await open(receiptId)).usedBefore;
const marked = async () => (await listReceiptsToReview()).filter((row) => row.usedBefore).map((row) => row.id);
const fullName = ({ basic }: Made) => `${basic.firstName} ${basic.middleName} ${basic.lastName}`;

async function approve(receiptId: string) {
  const { amountDue } = await open(receiptId);
  const result = await approveReceipt((await createStaff("ASSISTANT")).id, receiptId, amountDue, nextNow());
  if (!result.ok) throw new Error(result.error);
}

/** Staff cancel a registration; its receipts have to be declined first. */
async function staffCancel(registrationId: string) {
  const registration = (await load(registrationId))!;
  const seen = {
    termCourseId: registration.termCourseId,
    enrolled: false,
    declinedReceipts: registration.payments.length,
    moneyReceipts: 0,
    hasApplication: registration.scholarshipApplications.length > 0,
    covered: false,
  };
  const admin = await createStaff("ADMIN");
  const result = await cancelRegistration(admin.id, registrationId, { reason: "Never paid", deleteStudent: false, seen });
  if (!result.ok) throw new Error(result.error);
}

describe("a receipt that is exactly the same file as an earlier one", () => {
  it("another student: the later receipt names the earlier one, and only the later one is marked", async () => {
    const bytes = otherFile();
    const first = await newForm(place(), { upload: { bytes } });
    const other = await newForm(place(), { upload: { bytes: otherFile() } });
    const second = await existingForm({ term: nextTerm, courses }, { upload: { bytes } });
    const [earlier, later] = [await lastReceipt(first), await lastReceipt(second)];

    expect(await usedBefore(later.id)).toEqual([
      { id: earlier.id, studentName: fullName(first), termLabel: term.label, statusLabel: "To review" },
    ]);
    expect(await usedBefore(earlier.id)).toEqual([]);
    expect(await usedBefore((await lastReceipt(other)).id)).toEqual([]);
    expect(await marked()).toEqual([later.id]);
  });

  it("the same student in another term, and after a decline: every earlier one, newest first, each with its state", async () => {
    const bytes = otherFile();
    const student = await existingForm(place(), { upload: { bytes } });
    const first = await lastReceipt(student);
    await approve(first.id);
    const again = await existingForm({ term: nextTerm, courses }, { upload: { bytes } }, student.studentId, courses.apologetics.id);
    const second = await lastReceipt(again);
    await decline(again.registrationId);
    expect(await sendReceipt((await load(again.registrationId))!.paymentToken!, { bytes })).toEqual({ ok: true });
    const third = await lastReceipt(again);

    const studentName = fullName(student);
    expect(await usedBefore(third.id)).toEqual([
      { id: second.id, studentName, termLabel: nextTerm.label, statusLabel: "Declined" },
      { id: first.id, studentName, termLabel: term.label, statusLabel: "Approved" },
    ]);
    expect(await usedBefore(second.id)).toEqual([{ id: first.id, studentName, termLabel: term.label, statusLabel: "Approved" }]);
    expect(await marked()).toEqual([third.id]);
  });

  it("an iPhone picture that a friend sends too", async () => {
    const first = await newForm(place(), { upload: { heic: true } });
    const second = await newForm(place(), { upload: { heic: true } });
    expect(await usedBefore((await lastReceipt(second)).id)).toMatchObject([{ studentName: fullName(first) }]);
  });

  it("another screenshot of the same payment gives no warning, not even with one byte of difference", async () => {
    const bytes = otherFile();
    const almost = Buffer.from(bytes);
    almost[almost.length - 1] ^= 1;
    await newForm(place(), { upload: { bytes } });
    const second = await newForm(place(), { upload: { bytes: almost } });
    expect(await usedBefore((await lastReceipt(second)).id)).toEqual([]);
    expect(await marked()).toEqual([]);
  });

  it("two that came in at the same moment: exactly one of them is the later one, the same on the page and in the list", async () => {
    for (let round = 0; round < 8; round++) {
      const bytes = otherFile();
      const receipts = [];
      for (const student of [await newForm(place(), { upload: { bytes } }), await newForm(place(), { upload: { bytes } })]) {
        receipts.push(await lastReceipt(student));
      }
      const ids = receipts.map(({ id }) => id);
      await db.paymentSubmission.updateMany({ where: { id: { in: ids } }, data: { createdAt: receipts[0].createdAt } });

      const warned = [];
      for (const id of ids) if ((await usedBefore(id)).length > 0) warned.push(id);
      expect(warned).toHaveLength(1);
      expect((await marked()).filter((id) => ids.includes(id))).toEqual(warned);
      // The one further down the list, which is where its place in the line is too.
      const inLine = (await listReceiptsToReview()).map((row) => row.id).filter((id) => ids.includes(id));
      expect(inLine[1]).toBe(warned[0]);
    }
  });

  it("sent by two students at the same moment: the second in line is warned about, once both are there", async () => {
    for (let round = 0; round < 4; round++) {
      const bytes = otherFile();
      const both = await Promise.all([newForm(place(), { upload: { bytes } }), newForm(place(), { upload: { bytes } })]);
      const ids = await Promise.all(both.map(async (student) => (await lastReceipt(student)).id));
      const warnings = await Promise.all(ids.map(usedBefore));
      expect(warnings.map((list) => list.length).sort()).toEqual([0, 1]);
      expect(warnings.flat()[0].id).toBe(ids[warnings.findIndex((list) => list.length === 0)]);
    }
  });

  it("the state of the earlier one is read each time: approved, undone, declined, back to review", async () => {
    const bytes = otherFile();
    const first = await newForm(place(), { upload: { bytes } });
    const second = await newForm(place(), { upload: { bytes } });
    const [earlier, later] = [await lastReceipt(first), await lastReceipt(second)];
    const state = async () => (await usedBefore(later.id)).map(({ statusLabel }) => statusLabel);
    const admin = await createStaff("ADMIN");

    expect(await state()).toEqual(["To review"]);
    await approve(earlier.id);
    expect(await state()).toEqual(["Approved"]);
    const { approvedAt, status } = (await undoOffer(admin.id, earlier.id))!;
    const undone = await undoApproval(admin.id, earlier.id, { reason: "The wrong student", seen: { approvedAt, from: status.from, to: status.to } });
    expect(undone.ok).toBe(true);
    expect(await state()).toEqual(["To review"]);
    await decline(first.registrationId);
    expect(await state()).toEqual(["Declined"]);
    expect((await backToReview(admin.id, earlier.id)).ok).toBe(true);
    expect(await state()).toEqual(["To review"]);
    expect(await marked()).toEqual([later.id]);
  });

  it("the reviewer still decides: it can be approved or declined, and stays warned about afterwards", async () => {
    const bytes = otherFile();
    await newForm(place(), { upload: { bytes } });
    const [second, third] = [await newForm(place(), { upload: { bytes } }), await newForm(place(), { upload: { bytes } })];
    const [approved, declinedOne] = [await lastReceipt(second), await lastReceipt(third)];
    await approve(approved.id);
    expect((await declineReceipt((await createStaff("ASSISTANT")).id, declinedOne.id, 1700, UNREADABLE)).ok).toBe(true);
    expect((await load(second.registrationId))!.paymentStatus).toBe("APPROVED");
    expect(await usedBefore(approved.id)).toHaveLength(1);
    expect(await usedBefore(declinedOne.id)).toHaveLength(2);
    expect((await listReviewedReceipts(1)).rows).toHaveLength(2);
  });

  it("once the earlier registration is cancelled there is no warning, and the next one in line counts as the first", async () => {
    const bytes = otherFile();
    const first = await newForm(place(), { upload: { bytes } });
    const [second, third] = [await newForm(place(), { upload: { bytes } }), await newForm(place(), { upload: { bytes } })];
    const [middle, last] = [await lastReceipt(second), await lastReceipt(third)];
    expect(await usedBefore(last.id)).toHaveLength(2);
    expect(await cancelNewFormByToken(first.editToken, nextNow())).toEqual({ ok: true, deletedStudent: true });
    expect(await usedBefore(middle.id)).toEqual([]);
    expect(await usedBefore(last.id)).toMatchObject([{ id: middle.id }]);
    expect(await marked()).toEqual([last.id]);
  });

  it("a receipt without a fingerprint, from before this ticket or the code that is live now, never warns", async () => {
    const students = [await newForm(place()), await newForm(place()), await newForm(place())];
    const [first, second, third] = await Promise.all(students.map(lastReceipt));
    await db.storedFile.updateMany({ data: { sha256: null } });
    expect(await marked()).toEqual([]);
    expect(await usedBefore(second.id)).toEqual([]);
    // Nor when only one of the two has one.
    await db.storedFile.update({ where: { id: third.receiptFileId }, data: { sha256: "a".repeat(64) } });
    expect(await usedBefore(third.id)).toEqual([]);
    expect(await usedBefore(first.id)).toEqual([]);
    expect(await marked()).toEqual([]);
  });

  it("late work that is the same file isn't a receipt", async () => {
    const made = await newForm(place());
    const receiptFile = (await lastReceipt(made)).receiptFile;
    const { id: _id, createdAt, ...copy } = receiptFile;
    const file = await db.storedFile.create({
      data: { ...copy, kind: "LATE_WORK", path: "HSU/test/late.jpg", createdAt: new Date(createdAt.getTime() - 1000) },
    });
    await db.lateSubmission.create({
      data: { studentId: made.studentId, registrationId: made.registrationId, week: 1, assignmentType: "DISCUSSION", lateReason: "Ill", fileId: file.id },
    });
    expect(await usedBefore((await lastReceipt(made)).id)).toEqual([]);
    expect(await marked()).toEqual([]);
  });

  it("students cancel while staff open the list and a receipt: never an error, and nobody is named twice", async () => {
    const bytes = otherFile();
    const later = await newForm(place(), { upload: { bytes } });
    const { id } = await lastReceipt(later);
    await db.paymentSubmission.update({ where: { id }, data: { createdAt: new Date(Date.now() + 60 * 60 * 1000) } });
    let isReading = true;
    const comeAndGo = async () => {
      while (isReading) {
        const { editToken } = await newForm(place(), { upload: { bytes } });
        expect((await cancelNewFormByToken(editToken, nextNow())).ok).toBe(true);
      }
    };
    const students = Promise.all([comeAndGo(), comeAndGo()]);
    let named = 0;
    try {
      for (let i = 0; i < 80; i++) {
        const [page, rows] = await Promise.all([open(id), listReceiptsToReview()]);
        named += page.usedBefore.length;
        expect(new Set(page.usedBefore.map((earlier) => earlier.id)).size).toBe(page.usedBefore.length);
        expect(rows.some((row) => row.id === id)).toBe(true);
      }
    } finally {
      isReading = false;
      await students;
    }
    expect(named).toBeGreaterThan(0); // some were really there at that moment
  }, 60_000);
});

describe("the course was chosen with nothing on file", () => {
  const checkCourse = async (made: Pick<Made, "registrationId">) => (await open((await lastReceipt(made)).id)).checkCourse;
  /** Registers through the Existing form with this course. */
  const again = (studentId: string, courseId: string, at = term) => existingForm({ term: at, courses }, {}, studentId, courseId);
  // A name of their own: files from an earlier run stay in Storage, named after the student.
  const nobody = () => createStudent({ firstName: `Lidya${randomUUID().slice(0, 8)}`, lastName: "Test" });

  it("the Existing form with nothing on file: whichever course they chose", async () => {
    for (const course of [courses.bible, courses.science, courses.apologetics]) {
      expect(await checkCourse(await again((await nobody()).id, course.id))).toBe(true);
    }
  });

  it("the New form, also after the student moved to another term: no", async () => {
    const made = await newForm(place());
    expect(await checkCourse(made)).toBe(false);
    expect(await editNewFormByToken(made.editToken, { ...made.basic, termId: nextTerm.id }, nextNow())).toEqual({ ok: true });
    expect((await load(made.registrationId))!.termId).toBe(nextTerm.id);
    expect(await checkCourse(made)).toBe(false);
  });

  it("a course on file, whenever it was: no", async () => {
    const student = await nobody();
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    expect(await checkCourse(await again(student.id, courses.science.id))).toBe(false);
  });

  it("goes once staff added a past course, or the student registers for a second term", async () => {
    const [one, two] = [await nobody(), await nobody()];
    const [first, second] = [await again(one.id, courses.science.id), await again(two.id, courses.science.id)];
    expect([await checkCourse(first), await checkCourse(second)]).toEqual([true, true]);

    const past = await createTermWith([courses.bible.id], { startsOn: "2026-01-01" });
    const added = await addPastHistory((await createStaff("TEACHER")).id, one.id, { courseId: courses.bible.id, termId: past.id, result: "PASSED" });
    expect(added.ok).toBe(true);
    await again(two.id, courses.apologetics.id, nextTerm);
    expect([await checkCourse(first), await checkCourse(second)]).toEqual([false, false]);
  });

  it.each(["bible", "science"] as const)("came through the New form, was cancelled by staff, and registered again: yes (%s)", async (course) => {
    const made = await newForm(place());
    await decline(made.registrationId);
    await staffCancel(made.registrationId);
    const student = await db.student.findUniqueOrThrow({ where: { id: made.studentId } });
    expect(student.source).toBe("NEW_FORM");
    expect(await checkCourse(await again(made.studentId, courses[course].id))).toBe(true);
  });

  it("both forms, and then the one from the New form was cancelled: yes for the other", async () => {
    const byStaff = await newForm(place());
    const next = await again(byStaff.studentId, courses.science.id, nextTerm);
    expect(await checkCourse(next)).toBe(false); // the first one is still on file
    await decline(byStaff.registrationId);
    await staffCancel(byStaff.registrationId);
    expect(await checkCourse(next)).toBe(true);

    const byStudent = await newForm(place());
    const other = await again(byStudent.studentId, courses.bible.id, nextTerm); // a retake
    expect(await cancelNewFormByToken(byStudent.editToken, nextNow())).toEqual({ ok: true, deletedStudent: false });
    expect(await checkCourse(other)).toBe(true);
  });

  it("both forms, and then the one from the Existing form was cancelled: no for the New one", async () => {
    const made = await newForm(place());
    const next = await again(made.studentId, courses.science.id, nextTerm);
    expect((await cancelExistingFormByToken(next.editToken, nextNow())).ok).toBe(true);
    expect(await checkCourse(made)).toBe(false);

    const third = await again(made.studentId, courses.science.id, nextTerm);
    await decline(third.registrationId);
    await staffCancel(third.registrationId);
    expect(await checkCourse(made)).toBe(false);
  });

  it("approving stays possible, and the check stays with it", async () => {
    const made = await again((await nobody()).id, courses.apologetics.id);
    await approve((await lastReceipt(made)).id);
    expect(await checkCourse(made)).toBe(true);
  });
});
