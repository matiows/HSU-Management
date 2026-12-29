import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken, editExistingFormByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken } from "@/lib/new-student";
import { submitPaymentReceipt } from "@/lib/payment-page";
import { approveReceipt, backToReview, declineReceipt } from "@/lib/payments";
import { lockRegistration } from "@/lib/registration-submit";
import { COVER } from "@/lib/scholarship-review-rules";
import { ensurePrivateBucket } from "@/lib/storage";
import { undoApproval, undoOffer } from "@/lib/undo-approval";
import { change, approve as approveLastReceipt, inputFor } from "./course-change-helpers";
import { createCatalog, createTermWith, receipt, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { UNREADABLE, decline, load, nextNow, storedReceipts, type Term } from "./registered-helpers";
import { applied, appliedToo, approve, cancelSeen, grantsOf, pageSeen, staffCancel, statusOf, type Applied } from "./scholarship-helpers";

/**
 * Slice 8 ticket 01: an Admin approves an application at the same moment as something else happens to
 * the registration. Real calls against the database; of the two exactly one counts, whichever was
 * first, and the other gets a sentence that says why.
 */

assertLocalSupabase(process.env);

const ROUNDS = 6;
const COVERED_BY_NOW = "A scholarship covers this course now. Nothing was changed.";
const CANCELLED = "This registration was cancelled.";
const refused = (what: string) => ({ ok: false, error: `This changed since you opened it. ${what} Nothing was approved. Check it again.` });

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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-race)", startsOn: "2027-01-04" });
  nextTerm = await createTermWith(every, { open: true, fee: 2000, label: "2026-2027: Winter 2 (test-race)", startsOn: "2027-03-01" });
});

type Answer = { ok: boolean };

/** Both wait for the registration while somebody else holds it, `first` in front: so `first` counts. */
async function queued<A, B>(registrationId: string, first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
  let both: Promise<[A, B]> | undefined;
  const pause = () => new Promise((resolve) => setTimeout(resolve, 400));
  await db.$transaction(async (tx) => {
    await lockRegistration(tx, registrationId);
    const one = first();
    await pause();
    const two = second();
    both = Promise.all([one, two]);
    both.catch(() => {});
    await pause();
  });
  return both!;
}

/** Covered with exactly one scholarship and one line in History, or none of it; never anything in between. */
async function expectWhole(made: Applied) {
  const registration = await load(made.registrationId);
  const grants = await grantsOf(made.studentId);
  const lines = await db.auditEntry.count({ where: { action: COVER, entityId: made.registrationId } });
  if (!registration) {
    expect(await db.scholarshipApplication.count({ where: { id: made.applicationId } })).toBe(0);
    expect(grants.filter(({ registrationId }) => registrationId)).toEqual([]);
    expect(grants).toHaveLength(lines);
    expect(await storedReceipts(made.basic.firstName)).toEqual([]);
    return "gone" as const;
  }
  const [application] = registration.scholarshipApplications;
  expect(await storedReceipts(made.basic.firstName)).toEqual(registration.payments.map(({ receiptFile }) => receiptFile.path).sort());
  if (registration.paymentStatus === "COVERED_BY_SCHOLARSHIP") {
    expect(registration).toMatchObject({ amountDue: 0, scholarshipPercent: 100 });
    const { courseId } = await db.termCourse.findUniqueOrThrow({ where: { id: registration.termCourseId } });
    expect(grants).toMatchObject([{ registrationId: made.registrationId, status: "ACTIVE", applicationId: made.applicationId, courseId }]);
    expect(application.status).toBe("APPROVED");
    expect(lines).toBe(1);
    expect(await statusOf(made.studentId)).toBe("ACTIVE");
    return "covered" as const;
  }
  expect(grants).toEqual([]);
  expect(application.status).toBe("PENDING");
  expect(registration.scholarshipPercent).toBe(0);
  expect(registration.amountDue).toBe(registration.feeAmount);
  expect(lines).toBe(0);
  const last = registration.payments.at(-1)?.status;
  expect(registration.paymentStatus).toBe(last ? { PENDING: "PENDING_REVIEW", APPROVED: "APPROVED", DECLINED: "DECLINED" }[last] : "AWAITING_SCHOLARSHIP");
  return "open" as const;
}

/** An approval by an Admin, built from the page as it is now. */
async function approval(made: Applied) {
  const admin = await createStaff("ADMIN");
  const seen = await pageSeen(admin.id, made.applicationId);
  return () => approve(admin.id, made.applicationId, seen);
}

/** Runs both at once, taking turns at who starts: one of them counts. */
async function rounds(make: () => Promise<{ made: Applied; other: () => Promise<Answer> }>) {
  for (let round = 0; round < ROUNDS; round++) {
    const { made, other } = await make();
    const approving = await approval(made);
    const [scholarship, rest] = await (round % 2 ? Promise.all([approving(), other()]) : Promise.all([other(), approving()]).then(([b, a]) => [a, b] as const));
    expect([scholarship.ok, rest.ok].filter(Boolean)).toHaveLength(1);
    const outcome = await expectWhole(made);
    expect(outcome === "covered").toBe(scholarship.ok);
  }
}

describe("two Admins approve the same application", () => {
  it("one decision counts; the other reads who decided", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const made = await applied(place());
      const results = await Promise.all([await approval(made), await approval(made), await approval(made)].map((go) => go()));
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      for (const result of results) {
        if (!result.ok) expect(result.error).toMatch(/^Already decided\. Approved by Test ADMIN, .+\. Nothing was changed\.$/);
      }
      expect(await expectWhole(made)).toBe("covered");
    }
  });

  it("two applications of one student: the second Admin first reads that there is a scholarship by now", async () => {
    const one = await applied(place());
    const two = await appliedToo({ term: nextTerm, courses }, one.studentId, courses.apologetics.id);
    const results = await Promise.all([await approval(one), await approval(two)].map((go) => go()));
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results.find(({ ok }) => !ok)).toEqual(refused("The student has a scholarship by now."));
    expect(await grantsOf(one.studentId)).toHaveLength(1);
  });
});

describe("a receipt at the same moment", () => {
  const withReceipt = () => applied(place(), "existing", { withReceipt: true });
  const lastReceipt = async ({ registrationId }: Applied) => (await load(registrationId))!.payments.at(-1)!.id;

  /** A new receipt after a decline, through the payment page. */
  async function readyToSend() {
    const made = await withReceipt();
    await decline(made.registrationId);
    const { paymentToken } = (await load(made.registrationId))!;
    const upload = await receipt();
    return { made, send: () => submitPaymentReceipt(paymentToken!, upload, nextNow()) };
  }

  it("approved by a colleague: whichever comes first counts", async () => {
    for (const scholarshipFirst of [true, false]) {
      const made = await withReceipt();
      const receiptId = await lastReceipt(made);
      const assistant = await createStaff("ASSISTANT");
      const reviewing = () => approveReceipt(assistant.id, receiptId, 1700, nextNow());
      const approving = await approval(made);
      if (scholarshipFirst) {
        const [first, second] = await queued(made.registrationId, approving, reviewing);
        expect(first.ok).toBe(true);
        expect(second).toEqual({ ok: false, error: COVERED_BY_NOW });
        expect(await expectWhole(made)).toBe("covered");
      } else {
        const [first, second] = await queued(made.registrationId, reviewing, approving);
        expect(first.ok).toBe(true);
        expect(second).toEqual(refused("Their receipt was approved meanwhile."));
        expect(await expectWhole(made)).toBe("open");
      }
    }
    await rounds(async () => {
      const made = await withReceipt();
      const receiptId = await lastReceipt(made);
      const assistant = await createStaff("ASSISTANT");
      return { made, other: () => approveReceipt(assistant.id, receiptId, 1700, nextNow()) };
    });
  });

  it("declined by a colleague: whichever comes first counts", async () => {
    for (const scholarshipFirst of [true, false]) {
      const made = await withReceipt();
      const receiptId = await lastReceipt(made);
      const assistant = await createStaff("ASSISTANT");
      const reviewing = () => declineReceipt(assistant.id, receiptId, 1700, UNREADABLE, nextNow());
      const approving = await approval(made);
      if (scholarshipFirst) {
        const [first, second] = await queued(made.registrationId, approving, reviewing);
        expect([first.ok, second]).toEqual([true, { ok: false, error: COVERED_BY_NOW }]);
        expect(await expectWhole(made)).toBe("covered");
      } else {
        const [first, second] = await queued(made.registrationId, reviewing, approving);
        expect([first.ok, second]).toEqual([true, refused("Their receipt was declined meanwhile.")]);
        expect(await expectWhole(made)).toBe("open");
      }
    }
  });

  it("a review taken back: a decline, and an approval", async () => {
    for (const reviewed of ["declined", "approved"] as const) {
      await rounds(async () => {
        const made = await withReceipt();
        const receiptId = reviewed === "declined" ? await decline(made.registrationId) : await approveLastReceipt(made);
        const admin = await createStaff("ADMIN");
        if (reviewed === "declined") return { made, other: () => backToReview(admin.id, receiptId) };
        const { approvedAt, status } = (await undoOffer(admin.id, receiptId))!;
        const seen = { approvedAt, from: status.from, to: status.to };
        return { made, other: () => undoApproval(admin.id, receiptId, { reason: "Wrong student.", seen }) };
      });
    }
  });

  it("sent by the student: it is refused without a reason, or the Admin reads that it came in", async () => {
    for (const scholarshipFirst of [true, false]) {
      const { made, send } = await readyToSend();
      const approving = await approval(made);
      if (scholarshipFirst) {
        const [first, second] = await queued(made.registrationId, approving, send);
        expect([first.ok, second]).toEqual([true, { ok: false, code: "CLOSED" }]);
        expect(await expectWhole(made)).toBe("covered");
      } else {
        const [first, second] = await queued(made.registrationId, send, approving);
        expect([first.ok, second]).toEqual([true, refused("The student sent another receipt meanwhile.")]);
        expect(await expectWhole(made)).toBe("open");
      }
    }
    await rounds(async () => {
      const { made, send } = await readyToSend();
      return { made, other: send };
    });
  });
});

describe("the student edits or cancels at the same moment", () => {
  type ByForm = Record<"new" | "existing", (made: Applied) => () => Promise<Answer>>;
  const editTo: ByForm = {
    new: ({ editToken, basic }: Applied) => () => editNewFormByToken(editToken, { ...basic, termId: nextTerm.id }, nextNow()),
    existing: ({ editToken }: Applied) => () =>
      editExistingFormByToken(editToken, { termId: nextTerm.id, courseId: courses.science.id, hasScholarship: false }, nextNow()),
  };
  const cancel: ByForm = {
    new: ({ editToken }: Applied) => () => cancelNewFormByToken(editToken, nextNow()),
    existing: ({ editToken }: Applied) => () => cancelExistingFormByToken(editToken, nextNow()),
  };

  it.each(["new", "existing"] as const)("%s form, another term: refused as an ended link, or the Admin reads the new term", async (form) => {
    const one = await applied(place(), form);
    const [covering, late] = await queued(one.registrationId, await approval(one), editTo[form](one));
    expect(covering.ok).toBe(true);
    expect(late).toMatchObject({ ok: false, code: "EXPIRED", error: "This response can no longer be edited." });
    expect(await expectWhole(one)).toBe("covered");

    const two = await applied(place(), form);
    const [edited, refusal] = await queued(two.registrationId, editTo[form](two), await approval(two));
    expect(edited).toEqual({ ok: true });
    const course = form === "new" ? "Bible Study" : "Science and Religion";
    expect(refusal).toEqual(refused(`It is for ${course}, ${nextTerm.label} now.`));
    expect(await expectWhole(two)).toBe("open");

    await rounds(async () => {
      const made = await applied(place(), form);
      return { made, other: editTo[form](made) };
    });
  });

  it.each(["new", "existing"] as const)("%s form, a cancel: refused as an ended link, or there is nothing left to approve", async (form) => {
    const one = await applied(place(), form, { withReceipt: true });
    const [covering, late] = await queued(one.registrationId, await approval(one), cancel[form](one));
    expect(covering.ok).toBe(true);
    expect(late).toMatchObject({ ok: false, code: "EXPIRED" });
    expect(await expectWhole(one)).toBe("covered");

    const two = await applied(place(), form, { withReceipt: true });
    const [cancelled, refusal] = await queued(two.registrationId, cancel[form](two), await approval(two));
    expect(cancelled.ok).toBe(true);
    expect(refusal).toEqual({ ok: false, error: CANCELLED });
    expect(await expectWhole(two)).toBe("gone");

    await rounds(async () => {
      const made = await applied(place(), form, { withReceipt: true });
      return { made, other: cancel[form](made) };
    });
  });
});

describe("staff change the registration at the same moment", () => {
  it("a cancel: it first has to say that a scholarship covers the course, or there is nothing left to approve", async () => {
    const make = async () => {
      const made = await applied(place());
      const [assistant, seen] = [await createStaff("ASSISTANT"), await cancelSeen(made.registrationId)];
      return { made, other: () => staffCancel(assistant.id, made.registrationId, seen) };
    };
    const one = await make();
    const [covering, late] = await queued(one.made.registrationId, await approval(one.made), one.other);
    expect([covering.ok, late]).toEqual([
      true,
      { ok: false, error: "This registration changed. A scholarship covers the course now. Nothing was cancelled. Check it again." },
    ]);
    expect(await expectWhole(one.made)).toBe("covered");

    const two = await make();
    const [cancelled, refusal] = await queued(two.made.registrationId, two.other, await approval(two.made));
    expect([cancelled.ok, refusal]).toEqual([true, { ok: false, error: CANCELLED }]);
    expect(await expectWhole(two.made)).toBe("gone");
    await rounds(make);
  });

  it("another course or term: refused once, or the Admin reads the new one", async () => {
    const make = async () => {
      const made = await applied(place());
      const [teacher, input] = [await createStaff("TEACHER"), await inputFor(made.registrationId, nextTerm, courses.apologetics)];
      return { made, other: () => change(teacher.id, made.registrationId, nextTerm, courses.apologetics, input) };
    };
    const one = await make();
    const [covering, late] = await queued(one.made.registrationId, await approval(one.made), one.other);
    expect([covering.ok, late]).toEqual([
      true,
      { ok: false, error: "This registration changed. A scholarship covers the course now. Nothing was changed. Check it again." },
    ]);
    expect(await expectWhole(one.made)).toBe("covered");

    const two = await make();
    const [changed, refusal] = await queued(two.made.registrationId, two.other, await approval(two.made));
    expect([changed.ok, refusal]).toEqual([true, refused(`It is for Apologetics, ${nextTerm.label} now.`)]);
    expect(await expectWhole(two.made)).toBe("open");
    await rounds(make);
  });
});
