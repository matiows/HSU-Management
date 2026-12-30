import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken } from "@/lib/new-student";
import { submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt, declineReceipt } from "@/lib/payments";
import { APPLICATION_BACK, COVER, DECLINE_APPLICATION } from "@/lib/scholarship-review-rules";
import { ensurePrivateBucket } from "@/lib/storage";
import { change, inputFor } from "./course-change-helpers";
import { createCatalog, createTermWith, receipt, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { FORMS, UNREADABLE, decline, load, nextNow, storedReceipts, type Term } from "./registered-helpers";
import {
  applied,
  approve,
  backSeen,
  cancelSeen,
  declineIt,
  grantsOf,
  pageSeen,
  putBack,
  queued,
  staffCancel,
  statusOf,
  turnedDown,
  type Applied,
} from "./scholarship-helpers";

/**
 * Slice 8 ticket 02: an Admin declines an application, or takes that back, at the same moment as
 * something else happens to the registration. Real calls against the database, in both orders: what
 * came first counts, the other gets a sentence that says why, and nothing is ever half done.
 */

assertLocalSupabase(process.env);

const ROUNDS = 6;
const CANCELLED = { ok: false, error: "This registration was cancelled." };
const refused = (what: string) => ({ ok: false, error: `This changed since you opened it. ${what} Nothing was declined. Check it again.` });
const decidedAlready = (how: string) => ({ ok: false, error: expect.stringMatching(new RegExp(`^Already decided\\. ${how} by Test ADMIN, .+\\. Nothing was changed\\.$`)) });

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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-decline-race)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-decline-race)", startsOn: "2027-03-01" });
});

type Form = (typeof FORMS)[number];
type Answer = { ok: boolean };

/** Everything that belongs together does: the application, the payment, the link, History, the files and the course. */
async function expectWhole(made: Applied) {
  const registration = await load(made.registrationId);
  const lines = (action: string) => db.auditEntry.count({ where: { action, entityId: made.registrationId } });
  const [declines, backs, covers] = [await lines(DECLINE_APPLICATION), await lines(APPLICATION_BACK), await lines(COVER)];
  if (!registration) {
    expect(await db.scholarshipApplication.count({ where: { id: made.applicationId } })).toBe(0);
    expect(await storedReceipts(made.basic.firstName)).toEqual([]);
    return "gone" as const;
  }
  expect(await storedReceipts(made.basic.firstName)).toEqual(registration.payments.map(({ receiptFile }) => receiptFile.path).sort());
  const [application] = registration.scholarshipApplications;
  const { status, reviewedById, reviewedAt } = application;
  if (status === "APPROVED") {
    expect(registration).toMatchObject({ paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 });
    expect([declines - backs, covers, (await grantsOf(made.studentId)).length]).toEqual([0, 1, 1]);
    return status;
  }
  expect([await grantsOf(made.studentId), covers, registration.scholarshipPercent]).toEqual([[], 0, 0]);
  expect(registration.amountDue).toBe(registration.feeAmount);
  const last = registration.payments.at(-1)?.status;
  const withoutReceipt = status === "DECLINED" ? "NOT_SUBMITTED" : "AWAITING_SCHOLARSHIP";
  expect(registration.paymentStatus).toBe(last ? { PENDING: "PENDING_REVIEW", APPROVED: "APPROVED", DECLINED: "DECLINED" }[last] : withoutReceipt);
  expect(declines - backs).toBe(status === "DECLINED" ? 1 : 0);
  expect([reviewedById !== null, reviewedAt !== null]).toEqual([status === "DECLINED", status === "DECLINED"]);
  if (status === "DECLINED" && !last) expect(registration.paymentToken).not.toBeNull();
  if (status === "PENDING") {
    const { courseId } = await db.termCourse.findUniqueOrThrow({ where: { id: registration.termCourseId } });
    expect(await db.scholarshipApplicationCourse.findMany({ where: { applicationId: application.id }, select: { courseId: true } })).toEqual([{ courseId }]);
  }
  return status;
}

/** A decline by an Admin, built from the page as it is now. */
async function declining(made: Applied) {
  const admin = await createStaff("ADMIN");
  const seen = await pageSeen(admin.id, made.applicationId);
  return () => declineIt(admin.id, made.applicationId, seen);
}

/** "Back to review" by an Admin, built from the page as it is now. */
async function backing(made: Applied) {
  const admin = await createStaff("ADMIN");
  const page = await backSeen(admin.id, made.applicationId);
  return () => putBack(admin.id, made.applicationId, page);
}

type Pair<A, B> = { made: Applied; one: () => Promise<A>; other: () => Promise<B> };

/** Runs both at once, taking turns at who starts. `count`: how many of them may count. */
async function rounds(make: () => Promise<Pair<Answer, Answer>>, count: number[] = [1]) {
  for (let round = 0; round < ROUNDS; round++) {
    const { made, one, other } = await make();
    const results = await Promise.all(round % 2 ? [one(), other()] : [other(), one()]);
    expect(count).toContain(results.filter(({ ok }) => ok).length);
    await expectWhole(made);
  }
}

/** One after the other in the order asked for, everything else at the same moment. */
const inOrder = <A, B>({ made, one, other }: Pair<A, B>) => queued(made.registrationId, one, other);
const turned = <A, B>({ made, one, other }: Pair<A, B>) => queued(made.registrationId, other, one);

describe("two Admins at the same moment", () => {
  it("decline the same application: one counts, the others read who decided, and one link was made", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await applied(place());
      const results = await Promise.all([await declining(made), await declining(made), await declining(made)].map((go) => go()));
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      for (const result of results) if (!result.ok) expect(result).toEqual(decidedAlready("Declined"));
      expect(await expectWhole(made)).toBe("DECLINED");
    }
  });

  it("one approves and the other declines: the first counts, the other reads who decided", async () => {
    const make = async () => {
      const made = await applied(place());
      const admin = await createStaff("ADMIN");
      const seen = await pageSeen(admin.id, made.applicationId);
      return { made, one: await declining(made), other: () => approve(admin.id, made.applicationId, seen) };
    };
    const first = await make();
    expect(await inOrder(first)).toMatchObject([{ ok: true }, decidedAlready("Declined")]);
    expect(await expectWhole(first.made)).toBe("DECLINED");
    const second = await make();
    expect(await turned(second)).toMatchObject([{ ok: true }, decidedAlready("Approved")]);
    expect(await expectWhole(second.made)).toBe("APPROVED");
    expect(await statusOf(second.made.studentId)).toBe("ACTIVE");
    await rounds(make);
  });

  it("put it back: one counts, the other reads who did", async () => {
    const make = async () => {
      const made = await turnedDown(await applied(place()));
      return { made, one: await backing(made), other: await backing(made) };
    };
    const pair = await make();
    expect(await inOrder(pair)).toEqual([
      { ok: true, value: expect.anything() },
      { ok: false, error: expect.stringMatching(/^This application was already put back to review by Test ADMIN, .+\. Nothing was changed\.$/) },
    ]);
    expect(await expectWhole(pair.made)).toBe("PENDING");
    await rounds(make);
  });
});

describe("a decline and a receipt at the same moment", () => {
  const reviewed = {
    approved: (staffId: string, receiptId: string) => approveReceipt(staffId, receiptId, 1700, nextNow()),
    declined: (staffId: string, receiptId: string) => declineReceipt(staffId, receiptId, 1700, UNREADABLE, nextNow()),
  };

  it.each(["approved", "declined"] as const)("%s by a colleague: it stays the payment, so both count; or the Admin first reads it", async (how) => {
    const make = async () => {
      const made = await applied(place(), "existing", { withReceipt: true });
      const [assistant, { payments }] = [await createStaff("ASSISTANT"), (await load(made.registrationId))!];
      return { made, one: await declining(made), other: () => reviewed[how](assistant.id, payments[0].id) };
    };
    const first = await make();
    expect(await inOrder(first)).toMatchObject([{ ok: true }, { ok: true }]);
    expect(await expectWhole(first.made)).toBe("DECLINED");
    const second = await make();
    expect(await turned(second)).toMatchObject([{ ok: true }, refused(`Their receipt was ${how} meanwhile.`)]);
    expect(await expectWhole(second.made)).toBe("PENDING");
    await rounds(make, [1, 2]);
  });

  it("sent by the student: they still have to pay, so both count; or the Admin first reads that it came in", async () => {
    const make = async () => {
      const made = await applied(place(), "existing", { withReceipt: true });
      await decline(made.registrationId);
      const [{ paymentToken }, upload] = [(await load(made.registrationId))!, await receipt()];
      return { made, one: await declining(made), other: () => submitPaymentReceipt(paymentToken!, upload, nextNow()) };
    };
    const first = await make();
    expect(await inOrder(first)).toMatchObject([{ ok: true }, { ok: true }]);
    expect(await expectWhole(first.made)).toBe("DECLINED");
    expect((await load(first.made.registrationId))!.paymentStatus).toBe("PENDING_REVIEW");
    const second = await make();
    expect(await turned(second)).toMatchObject([{ ok: true }, refused("The student sent another receipt meanwhile.")]);
    expect(await expectWhole(second.made)).toBe("PENDING");
    await rounds(make, [1, 2]);
  });
});

describe("“Back to review” and a receipt the student sends at the same moment", () => {
  it("the page takes none any more and keeps no file; or the Admin first reads that it came in", async () => {
    const make = async () => {
      const made = await turnedDown(await applied(place()));
      const [{ paymentToken }, upload] = [(await load(made.registrationId))!, await receipt()];
      return { made, one: await backing(made), other: () => submitPaymentReceipt(paymentToken!, upload, nextNow()) };
    };
    const first = await make();
    expect(await inOrder(first)).toMatchObject([{ ok: true }, { ok: false, code: "CLOSED" }]);
    expect(await expectWhole(first.made)).toBe("PENDING");
    expect((await load(first.made.registrationId))!.paymentStatus).toBe("AWAITING_SCHOLARSHIP");
    const second = await make();
    expect(await turned(second)).toMatchObject([
      { ok: true },
      { ok: false, error: "This changed since you opened it. The student sent a receipt meanwhile. Nothing was changed. Check it again." },
    ]);
    expect(await expectWhole(second.made)).toBe("DECLINED");
    // The next try counts, and the receipt stays the payment.
    expect((await (await backing(second.made))()).ok).toBe(true);
    expect(await expectWhole(second.made)).toBe("PENDING");
    expect((await load(second.made.registrationId))!.paymentStatus).toBe("PENDING_REVIEW");
    await rounds(make);
  });

  it("a cancel by staff: there is nothing left to put back, or it is cancelled as it waits again", async () => {
    const make = async () => {
      const made = await turnedDown(await applied(place()));
      const [assistant, seen] = [await createStaff("ASSISTANT"), await cancelSeen(made.registrationId)];
      return { made, one: await backing(made), other: () => staffCancel(assistant.id, made.registrationId, seen) };
    };
    const pair = await make();
    expect(await turned(pair)).toMatchObject([{ ok: true }, CANCELLED]);
    expect(await expectWhole(pair.made)).toBe("gone");
    await rounds(make, [1, 2]);
  });
});

describe("a decline while the student edits or cancels", () => {
  type ByForm = Record<Form, (made: Applied) => () => Promise<Answer>>;
  const editTo: ByForm = {
    new: ({ editToken, basic }: Applied) => () => editNewFormByToken(editToken, { ...basic, termId: nextTerm.id }, nextNow()),
    existing: ({ editToken }: Applied) => () =>
      editExistingFormByToken(editToken, { termId: nextTerm.id, courseId: courses.science.id, hasScholarship: false }, nextNow()),
  };
  const cancel: ByForm = {
    new: ({ editToken }: Applied) => () => cancelNewFormByToken(editToken, nextNow()),
    existing: ({ editToken }: Applied) => () => cancelExistingFormByToken(editToken, nextNow()),
  };

  it.each(FORMS)("%s form, another term: refused as an ended link, or the Admin reads the new term", async (form) => {
    const make = async () => {
      const made = await applied(place(), form);
      return { made, one: await declining(made), other: editTo[form](made) };
    };
    const first = await make();
    expect(await inOrder(first)).toMatchObject([{ ok: true }, { ok: false, code: "EXPIRED", error: "This response can no longer be edited." }]);
    expect(await expectWhole(first.made)).toBe("DECLINED");
    const second = await make();
    const course = form === "new" ? "Bible Study" : "Science and Religion";
    expect(await turned(second)).toMatchObject([{ ok: true }, refused(`It is for ${course}, ${nextTerm.label} now.`)]);
    expect(await expectWhole(second.made)).toBe("PENDING");
    await rounds(make);
  });

  it.each(FORMS)("%s form, a cancel: refused as an ended link, or nothing is left behind", async (form) => {
    for (const withReceipt of [false, true]) {
      const make = async () => {
        const made = await applied(place(), form, { withReceipt });
        return { made, one: await declining(made), other: cancel[form](made) };
      };
      const first = await make();
      expect(await inOrder(first)).toMatchObject([{ ok: true }, { ok: false, code: "EXPIRED" }]);
      expect(await expectWhole(first.made)).toBe("DECLINED");
      const second = await make();
      expect(await turned(second)).toMatchObject([{ ok: true }, CANCELLED]);
      expect(await expectWhole(second.made)).toBe("gone");
      expect(await db.auditEntry.count({ where: { action: DECLINE_APPLICATION, entityId: second.made.registrationId } })).toBe(0);
      await rounds(make);
    }
  });
});

describe("a decline while staff change the registration", () => {
  it("a cancel: there is nothing left to decline, or the declined application goes with it", async () => {
    const make = async () => {
      const made = await applied(place());
      const [assistant, seen] = [await createStaff("ASSISTANT"), await cancelSeen(made.registrationId)];
      return { made, one: await declining(made), other: () => staffCancel(assistant.id, made.registrationId, seen) };
    };
    const first = await make();
    // Both count: what the cancel said is still true, the application goes too.
    expect(await inOrder(first)).toMatchObject([{ ok: true }, { ok: true }]);
    expect(await expectWhole(first.made)).toBe("gone");
    const second = await make();
    expect(await turned(second)).toMatchObject([{ ok: true }, CANCELLED]);
    expect(await expectWhole(second.made)).toBe("gone");
    await rounds(make, [1, 2]);
  });

  it("another course or term: the Admin first reads the new one, or the declined one is moved", async () => {
    const make = async () => {
      const made = await applied(place());
      const [teacher, input] = [await createStaff("TEACHER"), await inputFor(made.registrationId, nextTerm, courses.apologetics)];
      return { made, one: await declining(made), other: () => change(teacher.id, made.registrationId, nextTerm, courses.apologetics, input) };
    };
    const first = await make();
    // Both count: the student is asked for what the new term costs.
    expect(await inOrder(first)).toMatchObject([{ ok: true }, { ok: true }]);
    expect(await expectWhole(first.made)).toBe("DECLINED");
    expect(await load(first.made.registrationId)).toMatchObject({ paymentStatus: "NOT_SUBMITTED", amountDue: 2000 });
    const second = await make();
    expect(await turned(second)).toMatchObject([{ ok: true }, refused(`It is for Apologetics, ${nextTerm.label} now.`)]);
    expect(await expectWhole(second.made)).toBe("PENDING");
    await rounds(make, [1, 2]);
  });
});
