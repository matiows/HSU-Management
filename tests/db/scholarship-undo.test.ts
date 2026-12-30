import type { StaffRole } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { editExistingFormByToken, getExistingThankYouByToken, cancelExistingFormByToken } from "@/lib/existing-student-edit";
import { enrollmentView, listEnrolled } from "@/lib/enrollment";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken, getThankYouByToken } from "@/lib/new-student";
import { countNotPaid, listNotPaid, notPaidMessage } from "@/lib/not-paid";
import { paymentLinkMessage, sendPaymentLink } from "@/lib/payment-link";
import { getPaymentPage } from "@/lib/payment-page";
import { countReceiptsToReview, getReceipt, listReceiptsToReview, listReviewedReceipts } from "@/lib/payments";
import { studentScholarship } from "@/lib/scholarship-giving";
import { undoScholarship, undoScholarshipOffers } from "@/lib/scholarship-undo";
import { UNDO_SCHOLARSHIP } from "@/lib/scholarship-undo-rules";
import { applicationMessage, countToReview, getApplication, listCoveredBySite, listReviewed, listToReview } from "@/lib/scholarships";
import { ensurePrivateBucket } from "@/lib/storage";
import { recordStudentMessage } from "@/lib/student-messages";
import { getStudentPage, setStudentStatus } from "@/lib/students";
import { undoApproval, undoOffer } from "@/lib/undo-approval";
import { approve as approveReceipt, moved, tick } from "./course-change-helpers";
import { createCatalog, createTermWith, registerIn, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { declined, existingForm, linkSent, load, newForm, nextNow, sendReceipt, type Term } from "./registered-helpers";
import {
  applicationOf,
  applied,
  appliedToo,
  claimOf,
  covered,
  give,
  given,
  grantsOf,
  hasEnded,
  historyOf,
  NOTE,
  onScholarship,
  offeredTo,
  putBack,
  staffCancel,
  standsAt,
  statusOf,
  takenBack,
  ticked,
  turnedDown,
  UNDO_REASON,
  undoIt,
  undoOfferFor,
  undoSeen,
} from "./scholarship-helpers";

/** Slice 8 ticket 05: an Admin undoes a scholarship given by mistake, and everything stands as it did before. */

assertLocalSupabase(process.env);

const COVERED = "COVERED_BY_SCHOLARSHIP";
const WINTER = "2026-2027: Winter 1 (test-undo-s)";
const SPRING = "2026-2027: Spring 1 (test-undo-s)";
const GOES = "The scholarship goes too, as if it was never given.";
const STAYS = "Only this course is taken back. The scholarship itself stays until an Admin ends it.";
const CAN_COVER_AGAIN =
  "The site can cover this course again when the student registers again or changes their registration. To prevent that, end the scholarship too.";
const DUE = "The amount due is 1,700 birr again.";
const APPLICATION = "The application is in “To review” again.";
const CLAIM = "“I already have a scholarship” waits for an answer again.";
const RECEIPT = "The receipt waits for review again, in Payment review. If the money was given back already, decline it there.";
const NOT_PAID = "The student is in “Not paid” in Payment review again.";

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
  term = await createTermWith(every, { open: true, fee: 1700, label: WINTER, startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: SPRING, startsOn: "2027-03-01" });
});

type Who = { studentId: string; registrationId: string };
const admin = () => createStaff("ADMIN");
const undoEntries = () => db.auditEntry.findMany({ where: { action: UNDO_SCHOLARSHIP }, orderBy: { createdAt: "asc" } });

/** Every list of staff that names this registration or its student. */
async function listsOf({ studentId, registrationId }: Who): Promise<string[]> {
  const theirs = <T extends { studentId: string }>(rows: T[]) => rows.filter((row) => row.studentId === studentId);
  const toReview = theirs((await listToReview(1)).rows).map(({ kind }) => `Scholarship review: ${kind}`);
  const payments = (await db.paymentSubmission.findMany({ where: { registrationId }, select: { id: true } })).map(({ id }) => id);
  const receipt = (await listReceiptsToReview()).filter(({ id }) => payments.includes(id)).map(() => "Payment review: To review");
  const unpaid = (await listNotPaid()).rows.filter((row) => row.registrationId === registrationId).map(() => "Payment review: Not paid");
  const decided = theirs((await listReviewed(1)).rows).map(({ status }) => `Scholarship review: Reviewed, ${status}`);
  return [...toReview, ...receipt, ...unpaid, ...decided];
}

/** Everything stored about a registration, its student's status, and the lists it is in. */
async function everything(made: Who) {
  const registration = await load(made.registrationId);
  const courseIds = await db.scholarshipApplicationCourse.findMany({ where: { application: { registrationId: made.registrationId } } });
  const stored = JSON.parse(JSON.stringify({ registration, courseIds }, (key, value) => (key === "updatedAt" ? undefined : value)));
  return { ...stored, status: await statusOf(made.studentId), lists: await listsOf(made) };
}

type State = {
  make: () => Promise<Who>;
  /** Covers it, as an Admin would for this state. */
  cover: (made: Who) => Promise<unknown>;
  /** What the popup says about the application, the claim and the payment. */
  says: string[];
  lists: string[];
};
const approveIt = async (made: Who) => covered({ ...made, applicationId: await applicationOf(made.registrationId) } as Parameters<typeof covered>[0]);
const giveIt = (made: Who) => given(made);
const giveForClaim = async (made: Who) => given(made, { registrationId: made.registrationId, claimId: (await claimOf(made.registrationId)).id });
const noReceipt = { withReceipt: false };

const STATES: Record<string, State> = {
  "an application (Existing form)": { make: () => applied(place()), cover: approveIt, says: [APPLICATION, DUE], lists: ["Scholarship review: application"] },
  "an application (New form)": { make: () => applied(place(), "new"), cover: approveIt, says: [APPLICATION, DUE], lists: ["Scholarship review: application"] },
  "an application and a receipt that waits": {
    make: () => applied(place(), "existing", { withReceipt: true }),
    cover: approveIt,
    says: [APPLICATION, RECEIPT, DUE],
    lists: ["Scholarship review: application", "Payment review: To review"],
  },
  "an application and an approved receipt": {
    make: async () => {
      const made = await applied(place(), "new", { withReceipt: true });
      await approveReceipt(made);
      return made;
    },
    cover: approveIt,
    says: [APPLICATION, "The course is paid again: the receipt was approved. If the money was given back already, undo that approval too."],
    lists: ["Scholarship review: application"],
  },
  "an application and a declined receipt": {
    make: () => declined(place(), "existing", { applied: true }),
    cover: approveIt,
    says: [APPLICATION, NOT_PAID, DUE],
    lists: ["Scholarship review: application", "Payment review: Not paid"],
  },
  "a claim": { make: () => existingForm(place(), { claims: true, ...noReceipt }), cover: giveForClaim, says: [CLAIM, DUE], lists: ["Scholarship review: claim"] },
  "a claim, covered from the section": { make: () => existingForm(place(), { claims: true, ...noReceipt }), cover: giveIt, says: [CLAIM, DUE], lists: ["Scholarship review: claim"] },
  "a claim and a receipt that waits": {
    make: () => existingForm(place(), { claims: true }),
    cover: giveForClaim,
    says: [CLAIM, RECEIPT, DUE],
    lists: ["Scholarship review: claim", "Payment review: To review"],
  },
  "a claim and a declined receipt": {
    make: () => declined(place(), "existing", { claims: true }),
    cover: giveIt,
    says: [CLAIM, NOT_PAID, DUE],
    lists: ["Scholarship review: claim", "Payment review: Not paid"],
  },
  "a receipt that waits": { make: () => newForm(place()), cover: giveIt, says: [RECEIPT, DUE], lists: ["Payment review: To review"] },
  "a declined receipt": { make: () => declined(place(), "new"), cover: giveIt, says: [NOT_PAID, DUE], lists: ["Payment review: Not paid"] },
  "a payment link that was sent": { make: () => linkSent(place()), cover: giveIt, says: [NOT_PAID, DUE], lists: ["Payment review: Not paid"] },
  "a declined application": {
    make: async () => turnedDown(await applied(place())),
    cover: giveIt,
    says: [NOT_PAID, DUE],
    lists: ["Payment review: Not paid", "Scholarship review: Reviewed, DECLINED"],
  },
  "a declined application and a receipt that waits": {
    make: async () => turnedDown(await applied(place(), "existing", { withReceipt: true })),
    cover: giveIt,
    says: [RECEIPT, DUE],
    lists: ["Payment review: To review", "Scholarship review: Reviewed, DECLINED"],
  },
  "nobody asked them to pay, e.g. from an import": {
    make: async () => {
      const student = await db.student.create({ data: { firstName: "Liya", lastName: "Import", source: "CSV_IMPORT", status: "DEFERRED" } });
      const { id } = await registerIn(student.id, term, courses.science.id);
      await db.registration.update({ where: { id }, data: { feeAmount: 1700, amountDue: 1700 } });
      return { studentId: student.id, registrationId: id };
    },
    cover: giveIt,
    says: ["The course isn't paid.", DUE],
    lists: [],
  },
};

describe("everything stands as it did before", () => {
  it.each(Object.entries(STATES))("%s", async (_state, { make, cover, says, lists }) => {
    const made = await make();
    await db.student.update({ where: { id: made.studentId }, data: { status: "DEFERRED" } });
    const before = await everything(made);
    expect(before.lists).toEqual(lists);
    await cover(made);
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: COVERED, amountDue: 0, openClaims: 0 });
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
    expect((await listsOf(made)).filter((list) => !list.startsWith("Scholarship review: Reviewed"))).toEqual([]);
    // Finished meanwhile, in a term that is over: it works, and nobody drops out of the lists.
    await db.registration.update({ where: { id: made.registrationId }, data: { result: "PASSED" } });
    await db.term.update({ where: { id: term.id }, data: { startsOn: new Date("2026-01-05"), endsOn: new Date("2026-03-01") } });

    const { id, name } = await admin();
    const offer = (await undoOfferFor(id, made.registrationId))!;
    expect(offer).toMatchObject({ refused: null, told: null, does: [GOES, ...says, expect.stringMatching(/ goes back from Active to Deferred\.$/)] });
    expect(await undoIt(made.registrationId, { actorId: id, reason: `  ${UNDO_REASON}\n` })).toEqual({ ok: true, value: expect.objectContaining({ studentId: made.studentId }) });

    expect(await everything(made)).toEqual({ ...before, registration: { ...before.registration, result: "PASSED" } });
    expect(await grantsOf(made.studentId)).toEqual([
      expect.objectContaining({ status: "REVOKED", registrationId: null, revokedById: id, revokedAt: expect.any(Date), undoneAt: expect.any(Date) }),
    ]);
    const section = (await studentScholarship(id, made.studentId))!;
    expect(section).toMatchObject({ hasScholarship: false, text: "No scholarship on file.", waiting: null, note: null, covered: [], end: null });
    // The button is gone with it, and history has who and why.
    expect(await undoOfferFor(id, made.registrationId)).toBeNull();
    expect((await historyOf(made.studentId))[0]).toEqual([
      name,
      "Undid the scholarship for a course",
      expect.stringMatching(new RegExp(`· 2026-2027: Winter 1 \\(test-undo-s\\)\nThe scholarship itself was taken back too\nStudent's status: from Active to Deferred\nReason: ${UNDO_REASON}$`)),
    ]);
  });

  it("a paid course that was moved to a dearer term while it was covered is paid as it was", async () => {
    const made = await applied(place(), "existing", { withReceipt: true });
    await approveReceipt(made);
    await approveIt(made);
    await moved(made.registrationId, nextTerm, courses.science);
    expect(await standsAt(made.registrationId)).toMatchObject({ feeAmount: 2000, amountDue: 0 });
    await takenBack(made.registrationId);
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "APPROVED", feeAmount: 1700, amountDue: 1700 });
  });

  it("moved to another course and a dearer term meanwhile: the full fee of that term, and the application is for that course", async () => {
    const made = await applied(place(), "existing", { withReceipt: true });
    await approveIt(made);
    await moved(made.registrationId, nextTerm, courses.apologetics);
    expect((await load(made.registrationId))!.payments[0].amountExpected).toBe(0);
    const { id } = await admin();
    const offer = (await undoOfferFor(id, made.registrationId))!;
    expect(offer).toMatchObject({ courseNameEn: "Apologetics", termLabel: SPRING, does: expect.arrayContaining(["The amount due is 2,000 birr again."]) });
    await takenBack(made.registrationId, id);
    const registration = (await load(made.registrationId))!;
    expect(registration).toMatchObject({ paymentStatus: "PENDING_REVIEW", feeAmount: 2000, amountDue: 2000, scholarshipPercent: 0 });
    expect(registration.payments).toMatchObject([{ status: "PENDING", amountExpected: 2000 }]);
    const page = (await getApplication(id, made.applicationId))!;
    expect(page).toMatchObject({ status: "PENDING", courseNameEn: "Apologetics", termLabel: SPRING, fee: 2000, reviewedBy: null, reviewedAt: null });
    expect(await db.scholarshipApplicationCourse.findMany({ where: { applicationId: made.applicationId } })).toEqual([
      { applicationId: made.applicationId, courseId: courses.apologetics.id },
    ]);
    // Reviewed again like any other: about what they owe by now.
    await approveReceipt(made);
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "APPROVED", amountDue: 2000 });
  });

  it("the answers and the receipt are untouched, and the note stays out of the history", async () => {
    const made = await given(await existingForm(place(), { claims: true }));
    await takenBack(made.registrationId);
    expect(JSON.stringify(await db.auditEntry.findMany())).not.toContain(NOTE);
    expect(JSON.stringify(await historyOf(made.studentId))).not.toContain(NOTE);
    const [entry] = await undoEntries();
    expect(entry).toMatchObject({
      entityType: "Registration",
      entityId: made.registrationId,
      before: { studentId: made.studentId, paymentStatus: COVERED, amountDue: 0, studentStatus: "ACTIVE" },
      after: { studentId: made.studentId, paymentStatus: "PENDING_REVIEW", amountDue: 1700, scholarship: "goes", reason: UNDO_REASON },
    });
  });
});

describe("who may, and why", () => {
  it("only an Admin or Super Admin, also on the server; the others get no button", async () => {
    const made = await given(await existingForm(place(), { claims: true }));
    const seen = await undoSeen((await admin()).id, made.registrationId);
    const before = await everything(made);
    for (const role of ["ASSISTANT", "TEACHER"] satisfies StaffRole[]) {
      const { id } = await createStaff(role);
      expect(await undoScholarshipOffers(id, made.studentId)).toEqual(new Map());
      expect(await undoScholarship(id, made.registrationId, { reason: UNDO_REASON, seen })).toEqual({ ok: false, error: "Only Admins and Super Admins can review scholarships." });
      // They read who and why in the history.
      expect((await studentScholarship(id, made.studentId))!.end).toBeNull();
    }
    const gone = await db.staffUser.create({ data: { email: "gone@undo.local", name: "Gone", role: "ADMIN", active: false } });
    for (const id of [gone.id, "nobody"]) expect((await undoScholarship(id, made.registrationId, { reason: UNDO_REASON, seen })).ok).toBe(false);
    expect(await everything(made)).toEqual(before);
    expect(await undoIt(made.registrationId, { actorId: (await createStaff("SUPER_ADMIN")).id })).toMatchObject({ ok: true });
  });

  it("without a reason, or with one that is too long, nothing happens", async () => {
    const made = await given(await existingForm(place()));
    const before = await everything(made);
    expect(await undoIt(made.registrationId, { reason: "  \n" })).toEqual({ ok: false, error: "Write the reason." });
    expect(await undoIt(made.registrationId, { reason: "x".repeat(501) })).toEqual({ ok: false, error: "Keep the reason under 500 characters." });
    expect([await everything(made), await undoEntries()]).toEqual([before, []]);
  });

  it("a course that no scholarship covers, and one that doesn't exist: no button, and refused", async () => {
    const made = await given(await existingForm(place()));
    const seen = await undoSeen((await admin()).id, made.registrationId);
    const other = await existingForm(place());
    expect(await undoOfferFor((await admin()).id, other.registrationId)).toBeNull();
    expect(await undoIt(other.registrationId, { seen })).toEqual({ ok: false, error: "No scholarship covers this course any more. Nothing was changed." });
    expect(await undoIt("gone", { seen })).toEqual({ ok: false, error: "This registration was cancelled." });
  });
});

describe("what is taken back", () => {
  it("a course the site covered: only that one, the claim is raised, and the scholarship runs on", async () => {
    const { studentId, grantId, registrationId: first } = await onScholarship(courses.bible);
    const made = await ticked(place(), studentId, courses.science);
    const { id } = await admin();
    const offer = (await undoOfferFor(id, made.registrationId))!;
    expect(offer.does).toEqual([STAYS, CAN_COVER_AGAIN, CLAIM, DUE, "The student's status stays Active, as it was before this course was covered."]);
    await takenBack(made.registrationId, id);
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, openClaims: 1 });
    expect(await listsOf(made)).toEqual(["Scholarship review: claim"]);
    expect((await listCoveredBySite(1)).rows).toEqual([]);
    expect(await grantsOf(studentId)).toMatchObject([
      { id: grantId, status: "ACTIVE", registrationId: first, undoneAt: null },
      { status: "REVOKED", registrationId: null, undoneAt: expect.any(Date), revokedById: id },
    ]);
    const section = (await studentScholarship(id, studentId))!;
    expect(section).toMatchObject({ hasScholarship: true, text: expect.stringMatching(/^Has a scholarship since .+, given by Test ADMIN\.$/), waiting: null });
    expect(section.covered.map(({ registrationId }) => registrationId)).toEqual([first]);
    expect(section.give!.options.map((option) => option.id)).toEqual([made.registrationId]);
    expect((await getStudentPage(studentId))!.scholarshipClaims[0].label).toBe("Has a scholarship, but it doesn't cover this course yet");
    expect((await historyOf(studentId))[0][2]).toBe(`Science and Religion · ${WINTER}\nOnly this course; the scholarship itself stayed\nReason: ${UNDO_REASON}`);
  });

  it("“Cover with their scholarship” and an application of somebody who had one: the same", async () => {
    const one = await onScholarship(courses.bible, { result: "FAILED" });
    const repeat = await given(await ticked(place(), one.studentId, courses.bible));
    expect((await undoOfferFor((await admin()).id, repeat.registrationId))!.does!.slice(0, 2)).toEqual([STAYS, CLAIM]);
    await takenBack(repeat.registrationId);
    expect((await grantsOf(one.studentId)).map(({ status }) => status)).toEqual(["ACTIVE", "REVOKED"]);

    const two = await onScholarship(courses.bible);
    const asked = await covered(await appliedToo(place(), two.studentId, courses.science.id));
    await takenBack(asked.registrationId);
    expect((await grantsOf(two.studentId)).map(({ status }) => status)).toEqual(["ACTIVE", "REVOKED"]);
    // Approved again: the same scholarship goes on.
    await covered(asked);
    const rows = await grantsOf(two.studentId);
    expect(rows.map(({ status, carriedFromId }) => [status, carriedFromId])).toEqual([["ACTIVE", null], ["REVOKED", rows[0].id], ["ACTIVE", rows[0].id]]);
  });

  it("the first course, after the next one was cancelled: what waits goes along, nothing comes from a mistake", async () => {
    const made = await given(await newForm(place()));
    const next = await ticked({ term: nextTerm, courses }, made.studentId, courses.science);
    const { id } = await admin();
    const later = `The scholarship went on to Science and Religion · ${SPRING}. Undo that course first.`;
    expect(await undoOfferFor(id, made.registrationId)).toMatchObject({ refused: later });
    expect(await cancelExistingFormByToken(next.editToken, nextNow())).toEqual({ ok: true });
    expect((await studentScholarship(id, made.studentId))!.waiting).toMatchObject({ text: "Will cover Science and Religion when they register." });
    await takenBack(made.registrationId, id);
    const rows = await grantsOf(made.studentId);
    expect(rows.map(({ status, registrationId, undoneAt }) => [status, registrationId, undoneAt])).toEqual([
      ["REVOKED", null, rows[0].undoneAt],
      ["REVOKED", null, rows[0].undoneAt],
    ]);
    expect((await studentScholarship(id, made.studentId))!).toMatchObject({ text: "No scholarship on file.", waiting: null });
    // Registers again with the tick: a normal claim.
    const again = await ticked({ term: nextTerm, courses }, made.studentId, courses.science);
    expect(await standsAt(again.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", openClaims: 1 });
    expect((await getStudentPage(made.studentId))!.scholarshipClaims[0].label).toBe("Says they have a scholarship, but none is on file");
  });

  it("refused while a later course is covered, however far and also once it ended: the last one first, then the next", async () => {
    const { studentId, registrationId: first } = await onScholarship(courses.bible);
    const cancelled = await ticked(place(), studentId, courses.science);
    expect(await cancelExistingFormByToken(cancelled.editToken, nextNow())).toEqual({ ok: true });
    const second = await ticked(place(), studentId, courses.science);
    await db.registration.update({ where: { id: second.registrationId }, data: { result: "PASSED" } });
    const third = await ticked({ term: nextTerm, courses }, studentId, courses.apologetics);
    const { id } = await admin();
    const refusedOf = async (registrationId: string) => (await undoOfferFor(id, registrationId))!.refused;
    expect(await refusedOf(first)).toBe(
      `The scholarship went on to later courses. Undo those first: Apologetics · ${SPRING}, then Science and Religion · ${WINTER}.`,
    );
    expect(await refusedOf(second.registrationId)).toBe(`The scholarship went on to Apologetics · ${SPRING}. Undo that course first.`);
    await hasEnded(studentId, id);
    expect(await refusedOf(second.registrationId)).toBe(`The scholarship went on to Apologetics · ${SPRING}. Undo that course first.`);

    // From the last to the first, once it ended: each course alone, then the scholarship itself.
    expect((await undoOfferFor(id, third.registrationId))!.does![0]).toBe("Only this course is taken back. The scholarship itself has ended already.");
    await takenBack(third.registrationId, id);
    await takenBack(second.registrationId, id);
    const text = async () => (await studentScholarship(id, studentId))!.text;
    expect(await text()).toMatch(/^No scholarship now\. The last one ended .+, by Test ADMIN\.$/);
    expect((await undoOfferFor(id, first))!.does![0]).toBe(GOES);
    await takenBack(first, id);
    expect(await text()).toBe("No scholarship on file.");
    expect((await grantsOf(studentId)).every(({ undoneAt }) => undoneAt !== null)).toBe(true);
    expect(await listsOf({ studentId, registrationId: third.registrationId })).toEqual(["Scholarship review: claim", "Scholarship review: claim"]);
  });

  it("the later course was covered since the popup was opened: refused, and named", async () => {
    const made = await given(await newForm(place()));
    const { id } = await admin();
    const seen = await undoSeen(id, made.registrationId);
    await ticked({ term: nextTerm, courses }, made.studentId, courses.science);
    expect(await undoIt(made.registrationId, { actorId: id, seen })).toEqual({
      ok: false,
      error: `This changed since you opened it. The scholarship went on to Science and Religion · ${SPRING}. Undo that course first. Nothing was undone.`,
    });
    expect(await undoEntries()).toEqual([]);
  });

  it("another scholarship of the same student, from before or since, is left alone", async () => {
    const { studentId, registrationId: old } = await onScholarship(courses.bible);
    await hasEnded(studentId);
    const made = await given(await ticked(place(), studentId, courses.science));
    await takenBack(made.registrationId);
    expect((await studentScholarship((await admin()).id, studentId))!).toMatchObject({
      text: expect.stringMatching(/^No scholarship now\. The last one ended/),
      covered: [{ registrationId: old }],
    });
    expect((await getStudentPage(studentId))!.scholarshipClaims[0].label).toBe("Had a scholarship that ended");
  });
});

describe("a course that an Admin took back, when the student ticks again (owner, 30 Dec 2026)", () => {
  const edit = (made: { editToken: string }, into: Term, course: { id: string }) =>
    editExistingFormByToken(made.editToken, { termId: into.id, courseId: course.id, hasScholarship: true }, nextNow());

  it("the site covers it again, on the edit link and after they cancel and register again", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const made = await ticked(place(), studentId, courses.science);
    await takenBack(made.registrationId);
    // Nothing happens by itself: it waits for an Admin until the student does something.
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, openClaims: 1 });
    expect(await edit(made, nextTerm, courses.science)).toEqual({ ok: true });
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: COVERED, openClaims: 0 });
    // Undone once more, and registered anew.
    await takenBack(made.registrationId);
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 2000, openClaims: 1 });
    expect(await cancelExistingFormByToken(made.editToken, nextNow())).toEqual({ ok: true });
    const again = await ticked(place(), studentId, courses.science);
    expect(await standsAt(again.registrationId)).toMatchObject({ paymentStatus: COVERED, openClaims: 0 });
    expect((await listCoveredBySite(1)).rows).toMatchObject([{ registrationId: again.registrationId, told: "Not told yet" }]);
  });

  it("not once the scholarship itself was ended too", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const made = await ticked(place(), studentId, courses.science);
    await takenBack(made.registrationId);
    await hasEnded(studentId);
    expect(await edit(made, nextTerm, courses.science)).toEqual({ ok: true });
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 2000, openClaims: 1 });
    expect(await cancelExistingFormByToken(made.editToken, nextNow())).toEqual({ ok: true });
    const again = await ticked(place(), studentId, courses.science);
    expect(await standsAt(again.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", openClaims: 1 });
  });

  it("when it was given for exactly that course, the section says so, and it is true", async () => {
    const { studentId } = await onScholarship(courses.bible, { has: false });
    const { id } = await admin();
    expect((await give(id, studentId, { courseId: courses.science.id })).ok).toBe(true);
    const made = await ticked(place(), studentId, courses.science);
    expect((await standsAt(made.registrationId))!.paymentStatus).toBe(COVERED);
    await takenBack(made.registrationId);
    const waiting = async () => (await studentScholarship(id, studentId))!.waiting;
    expect(await waiting()).toMatchObject({ text: "It is for Science and Religion. They are registered for that course, but it isn't covered yet." });
    expect(await cancelExistingFormByToken(made.editToken, nextNow())).toEqual({ ok: true });
    expect(await waiting()).toMatchObject({ text: "Will cover Science and Religion when they register." });
    const again = await ticked(place(), studentId, courses.science);
    expect((await standsAt(again.registrationId))!.paymentStatus).toBe(COVERED);
  });
});

describe("the message that goes with the payment link (owner, 30 Dec 2026)", () => {
  /** What an Admin gets after "Send payment link" for this claim. */
  async function linkMessage({ registrationId }: { registrationId: string }) {
    const { id } = await admin();
    const flag = await db.staffFlag.findFirstOrThrow({ where: { registrationId, resolved: false } });
    expect((await sendPaymentLink(id, flag.id)).ok).toBe(true);
    const message = (await paymentLinkMessage(id, registrationId, "https://college.example"))!;
    return { id, kind: message.about.kind, text: message.texts.en.body, message };
  }
  const NOT_COVERED = "your scholarship doesn't cover";
  const NOT_FOUND = "but we couldn't find it in our records";

  it("their scholarship ended, or it is a repeat: it doesn't cover this course, and Not paid knows they were told", async () => {
    const ended = await onScholarship(courses.bible);
    await hasEnded(ended.studentId);
    const one = await ticked(place(), ended.studentId, courses.science);
    const sent = await linkMessage(one);
    expect(sent.kind).toBe("scholarshipDoesntCover");
    expect(sent.text).toContain(`${NOT_COVERED} Science and Religion (${WINTER}). To continue your registration, pay 1,700 birr`);
    expect(sent.text).toMatch(/https:\/\/college\.example\/register\/payment\/[\w-]{43}/);
    expect(sent.message.told).toBeNull();
    expect((await recordStudentMessage(sent.id, { ...sent.message.about })).ok).toBe(true);
    expect((await paymentLinkMessage(sent.id, one.registrationId, "https://college.example"))!.told).toMatchObject({ by: "Test ADMIN" });
    expect((await listNotPaid(1)).rows).toMatchObject([{ registrationId: one.registrationId, told: expect.stringMatching(/^Message: .+ by Test ADMIN$/) }]);

    const repeats = await onScholarship(courses.bible, { result: "FAILED" });
    expect((await linkMessage(await ticked(place(), repeats.studentId, courses.bible))).text).toContain(`${NOT_COVERED} Bible Study`);
  });

  it("none on file, or only one that was undone: none was found, as before", async () => {
    const student = await db.student.create({ data: { firstName: "Never", lastName: "Had", source: "CSV_IMPORT" } });
    const never = await linkMessage(await ticked(place(), student.id, courses.bible));
    expect([never.kind, never.text]).toEqual(["noScholarship", expect.stringContaining(NOT_FOUND)]);

    const other = await db.student.create({ data: { firstName: "Undone", lastName: "Had", source: "CSV_IMPORT" } });
    const made = await given(await ticked(place(), other.id, courses.bible));
    await takenBack(made.registrationId);
    expect((await linkMessage(made)).kind).toBe("noScholarship");
  });
});

describe("the student's status", () => {
  const says = async (registrationId: string) => (await undoOfferFor((await admin()).id, registrationId))!.does!.at(-1);

  it("someone changed it since, also when it says Active again: it stays", async () => {
    const made = await given(await newForm(place()));
    const teacher = await createStaff("TEACHER");
    for (const status of ["NOT_ACTIVE", "ACTIVE"]) expect((await setStudentStatus(teacher.id, made.studentId, status)).ok).toBe(true);
    expect(await says(made.registrationId)).toBe("The student's status stays Active, because someone changed it after this course was covered.");
    await takenBack(made.registrationId);
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
  });

  it("another payment was approved, or another course covered, since: it stays; undone the other way round it goes back", async () => {
    const one = await given(await newForm(place()));
    const paid = await existingForm({ term: nextTerm, courses }, {}, one.studentId, courses.science.id);
    await approveReceipt(paid);
    expect(await says(one.registrationId)).toBe("The student's status stays Active, because a payment of theirs was approved after this course was covered.");
    // The approval is undone first: it was Active before that one, so nothing changes, and then the cover takes it back.
    const receiptId = (await load(paid.registrationId))!.payments[0].id;
    const { id } = await admin();
    const offer = (await undoOffer(id, receiptId))!;
    expect(offer.status).toEqual({ from: "ACTIVE", to: "ACTIVE", why: "SAME" });
    expect((await undoApproval(id, receiptId, { reason: "Wrong slip.", seen: { approvedAt: offer.approvedAt, from: "ACTIVE", to: "ACTIVE" } })).ok).toBe(true);
    await takenBack(one.registrationId);
    expect(await statusOf(one.studentId)).toBe("PROSPECTIVE");
  });

  it("an approval from before the scholarship can be undone again after the undo, and takes the status back", async () => {
    const made = await applied(place(), "new", { withReceipt: true });
    await approveReceipt(made);
    await approveIt(made);
    const receiptId = (await load(made.registrationId))!.payments[0].id;
    const { id } = await admin();
    expect(await undoOffer(id, receiptId)).toBeNull();
    expect(await says(made.registrationId)).toBe("The student's status stays Active, as it was before this course was covered.");
    await takenBack(made.registrationId);
    expect((await getReceipt(receiptId))!).toMatchObject({ status: "APPROVED" });
    expect((await undoOffer(id, receiptId))!.status).toEqual({ from: "ACTIVE", to: "PROSPECTIVE", why: null });
  });

  it("a scholarship from before that was undone doesn't keep them Active, one that covers does", async () => {
    const paid = await newForm(place());
    await approveReceipt(paid);
    const next = await given(await existingForm({ term: nextTerm, courses }, { claims: true, ...noReceipt }, paid.studentId, courses.science.id));
    const receiptId = (await load(paid.registrationId))!.payments[0].id;
    const { id } = await admin();
    expect((await undoOffer(id, receiptId))!.status).toMatchObject({ to: "ACTIVE", why: "COVERED_SINCE" });
    await takenBack(next.registrationId);
    expect((await undoOffer(id, receiptId))!.status).toEqual({ from: "ACTIVE", to: "PROSPECTIVE", why: null });
  });
});

describe("what the popup said is what happens", () => {
  const changed = (what: string | RegExp) => ({ ok: false, error: expect.stringMatching(what) });

  it("the course was moved, the status set, the student told, or the scholarship ended meanwhile: nothing is undone", async () => {
    const { studentId } = await onScholarship(courses.bible);
    const made = await ticked(place(), studentId, courses.science);
    const { id } = await admin();
    const during = async (what: () => Promise<unknown>, says: RegExp) => {
      const seen = await undoSeen(id, made.registrationId);
      await what();
      const before = await everything(made);
      expect(await undoIt(made.registrationId, { actorId: id, seen })).toEqual(changed(says));
      expect(await everything(made)).toEqual(before);
    };
    await during(
      () => moved(made.registrationId, nextTerm, courses.apologetics),
      /^This changed since you opened it\. It is for Apologetics, 2026-2027: Spring 1 \(test-undo-s\) now\. The amount due would be 2,000 birr now\. Nothing was undone\. Check it again\.$/,
    );
    await during(async () => setStudentStatus((await createStaff("TEACHER")).id, studentId, "NOT_ACTIVE"), /^This changed since you opened it\. The student's status stays Not active, because .+ Nothing was undone\. Check it again\.$/);
    await during(
      () => recordStudentMessage(id, { registrationId: made.registrationId, receiptId: null, kind: "scholarshipCovers" }),
      /The student was told meanwhile, by Test ADMIN, that a scholarship covers this course\./,
    );
    await during(() => hasEnded(studentId, id), /The scholarship itself ended meanwhile\./);
    expect(await undoEntries()).toEqual([]);
    await takenBack(made.registrationId, id);
  });

  it("undone by a colleague: who and when; and covered again since: that one stays", async () => {
    const made = await given(await existingForm(place(), { claims: true }));
    const { id } = await admin();
    const seen = await undoSeen(id, made.registrationId);
    const hanna = await db.staffUser.create({ data: { email: "hanna@undo.local", name: "Hanna Undo", role: "ADMIN" } });
    await takenBack(made.registrationId, hanna.id);
    expect(await undoIt(made.registrationId, { actorId: id, seen })).toEqual(changed(/^This was already undone by Hanna Undo, .+\. Nothing was changed\.$/));
    await given(made);
    expect(await undoIt(made.registrationId, { actorId: id, seen })).toEqual(
      changed(/^The course was covered again since you opened this: given by Test ADMIN, .+\. Nothing was undone\. Check it again\.$/),
    );
    expect((await standsAt(made.registrationId))!.paymentStatus).toBe(COVERED);
    expect(await undoEntries()).toHaveLength(1);
  });
});

describe("telling the student", () => {
  it("the popup says when and by whom, for an application and for any other; covered again, nobody told them yet", async () => {
    const asked = await covered(await applied(place()));
    const direct = await given(await existingForm(place(), { claims: true }));
    const { id } = await admin();
    for (const [made, kind] of [[asked, "scholarshipApproved"], [direct, "scholarshipCovers"]] as const) {
      expect((await undoOfferFor(id, made.registrationId))!.told).toBeNull();
      expect((await recordStudentMessage(id, { registrationId: made.registrationId, receiptId: null, kind })).ok).toBe(true);
      expect((await undoOfferFor(id, made.registrationId))!.told).toMatch(/^The student was already told on \d+ \w+, by Test ADMIN, that a scholarship covers this course\.$/);
      await takenBack(made.registrationId, id);
    }
    expect(await applicationMessage(id, asked.applicationId, "https://test.local")).toBeNull();
    await db.student.updateMany({ data: { status: "DEFERRED" } });
    // The clock of these tests runs behind: decided again counts from then.
    await db.studentMessage.updateMany({ data: { createdAt: new Date("2026-01-01") } });
    await covered(asked);
    await given(direct);
    for (const made of [asked, direct]) {
      expect((await undoOfferFor(id, made.registrationId))!.told).toBeNull();
      expect((await studentScholarship(id, made.studentId))!.covered[0].told).toBe("Not told yet");
    }
  });
});

describe("the student after an undo", () => {
  it("New form: the edit link works again, for an edit and for a cancel, and the student goes with it", async () => {
    const made = await covered(await applied(place(), "new"));
    const edit = () => editNewFormByToken(made.editToken, { ...made.basic, termId: nextTerm.id }, nextNow());
    expect(await edit()).toMatchObject({ ok: false, code: "EXPIRED" });
    await takenBack(made.registrationId);
    expect((await getThankYouByToken(made.editToken, nextNow())).status).toBe("editable");
    expect(await edit()).toEqual({ ok: true });
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 2000 });
    expect(await cancelNewFormByToken(made.editToken, nextNow())).toEqual({ ok: true, deletedStudent: true });
    expect([await db.student.count({ where: { id: made.studentId } }), await grantsOf(made.studentId)]).toEqual([0, []]);
  });

  it("Existing form: the same, except after 48 hours, once the term closed, or once they are enrolled on HSU", async () => {
    const make = async () => {
      const made = await given(await existingForm(place(), { claims: true, ...noReceipt }));
      await takenBack(made.registrationId);
      return made;
    };
    const made = await make();
    const status = async (token: string) => (await getExistingThankYouByToken(token, nextNow())).status;
    expect(await status(made.editToken)).toBe("editable");
    expect(await cancelExistingFormByToken(made.editToken, nextNow())).toEqual({ ok: true });
    expect(await db.student.count({ where: { id: made.studentId } })).toBe(1);
    const enrolled = await make();
    await tick(enrolled);
    expect(await status(enrolled.editToken)).toBe("readonly");
    const late = await make();
    await db.registration.update({ where: { id: late.registrationId }, data: { editTokenExpiresAt: new Date("2026-11-01") } });
    expect(await status(late.editToken)).toBe("readonly");
  });

  it("their payment link works again", async () => {
    const made = await given(await linkSent(place()));
    expect((await sendReceipt(made.paymentToken)).ok).toBe(false);
    await takenBack(made.registrationId);
    expect((await getPaymentPage(made.paymentToken, nextNow())).status).toBe("upload");
    expect(await notPaidMessage((await admin()).id, made.registrationId, "https://test.local")).toMatchObject({ about: { kind: "notPaidYet" } });
    expect(await sendReceipt(made.paymentToken)).toEqual({ ok: true });
    expect(await standsAt(made.registrationId)).toMatchObject({ paymentStatus: "PENDING_REVIEW", amountDue: 1700 });
  });
});

describe("every page of staff after an undo", () => {
  it("the numbers, the tick for HSU, the receipt, the directory page and “Back to review”", async () => {
    const made = await covered(await applied(place(), "existing", { withReceipt: true }));
    await tick(made);
    expect([await countToReview(), await countReceiptsToReview(), await countNotPaid()]).toEqual([0, 0, 0]);
    const [id, receiptId] = [(await admin()).id, (await load(made.registrationId))!.payments[0].id];
    await takenBack(made.registrationId, id);
    expect([await countToReview(), await countReceiptsToReview(), await countNotPaid()]).toEqual([1, 1, 0]);
    expect((await listReviewed(1)).rows).toEqual([]);
    expect((await listReviewedReceipts(1)).rows).toEqual([]);
    // The tick stays, so they are still among the enrolled of their term, by now with a receipt to review.
    expect((await enrollmentView(term.id, nextNow())).term?.id).toBe(term.id);
    expect((await listEnrolled(term.id)).rows).toMatchObject([{ registrationId: made.registrationId, paymentState: "TO_REVIEW" }]);
    expect((await getReceipt(receiptId))!).toMatchObject({ status: "PENDING", covered: false });
    const page = (await getStudentPage(made.studentId))!;
    expect(page.history.find((row) => row.id === made.registrationId)).toMatchObject({ paymentState: "TO_REVIEW" });
    expect((await getApplication(id, made.applicationId))!).toMatchObject({ status: "PENDING", scholarship: null, seen: { hasScholarship: false } });
    // It waits because of the undo: that is what somebody with an old page reads.
    expect(await putBack(id, made.applicationId)).toEqual({
      ok: false,
      error: expect.stringMatching(/^This application was already put back to review by Test ADMIN, .+\. Nothing was changed\.$/),
    });
    // Decided again, either way.
    await turnedDown(made, id);
    expect((await offeredTo(id, made.studentId)).options.map((option) => option.id)).toContain(made.registrationId);
  });

  it("a student from the New form can be deleted with their registration again, as if it was never given", async () => {
    const made = await given(await newForm(place()));
    await takenBack(made.registrationId);
    await db.paymentSubmission.updateMany({ data: { status: "DECLINED" } });
    await db.registration.update({ where: { id: made.registrationId }, data: { paymentStatus: "DECLINED" } });
    const { rows } = await listNotPaid(1, { withDelete: true });
    expect(rows[0].cancel!.canDeleteStudent).toBe(true);
    expect(await staffCancel((await admin()).id, made.registrationId, undefined, true)).toEqual({ ok: true, value: { studentId: made.studentId, studentDeleted: true } });
    expect([await db.student.count({ where: { id: made.studentId } }), await db.scholarshipGrant.count()]).toEqual([0, 0]);
  });
});
