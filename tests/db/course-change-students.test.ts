import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelExistingFormByToken, editExistingFormByToken, getExistingThankYouByToken } from "@/lib/existing-student-edit";
import { assertLocalSupabase } from "@/lib/local-only";
import { cancelNewFormByToken, editNewFormByToken, getThankYouByToken } from "@/lib/new-student";
import { getReceipt } from "@/lib/payments";
import { cancelRegistration } from "@/lib/registration-cancel";
import { ensurePrivateBucket } from "@/lib/storage";
import { approve, moved, placeOf, somebody, tick } from "./course-change-helpers";
import { addHistory, createCatalog, createTermWith, otherFile, registerIn, type Courses } from "./existing-helpers";
import { createStaff, db, resetDatabase } from "./helpers";
import { decline, existingForm, load, newForm, nextNow, sendReceipt, type Made, type Term } from "./registered-helpers";

/** Slice 7 ticket 08: what a student and a reviewer see after staff changed the course or term. */

assertLocalSupabase(process.env);

let courses: Courses;
let term: Term;
let open: Term;
let closed: Term;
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
  term = await createTermWith(every, { open: true, fee: 1700, label: "2026-2027: Winter 1 (test-moved)", startsOn: "2027-01-04" });
  open = await createTermWith(every, { open: true, fee: 1900, label: "2026-2027: Winter 2 (test-moved)", startsOn: "2027-03-01" });
  closed = await createTermWith(every, { fee: 2000, label: "2026-2027: Winter 3 (test-moved)", startsOn: "2027-05-01" });
});

describe("the Existing form's edit link", () => {
  const view = async (made: Made) => {
    const page = await getExistingThankYouByToken(made.editToken, nextNow());
    if (page.status === "missing") throw new Error("missing");
    return page;
  };
  const edit = (made: Made, over: Partial<Parameters<typeof editExistingFormByToken>[1]>) =>
    editExistingFormByToken(made.editToken, { termId: term.id, courseId: courses.science.id, hasScholarship: false, ...over }, nextNow());

  it("shows the new course, term and fee, and can be used as before", async () => {
    const made = await existingForm(place());
    await moved(made.registrationId, open, courses.science);
    expect(await view(made)).toMatchObject({
      status: "editable",
      summary: { termLabel: open.label, courseNameEn: "Science and Religion" },
      edit: { termId: open.id, courseId: courses.science.id, fee: 1900, termCourseId: placeOf(open, courses.science) },
    });
    expect(await edit(made, { termId: term.id, seenTermCourseId: placeOf(open, courses.science) })).toEqual({ ok: true });
    expect(await load(made.registrationId)).toMatchObject({ termId: term.id, amountDue: 1700 });
  });

  it("a term that isn't open for registration: the page can only be read, as for any such term", async () => {
    const made = await existingForm(place());
    await moved(made.registrationId, closed, courses.science);
    expect(await view(made)).toMatchObject({ status: "readonly", edit: null, summary: { termLabel: closed.label } });
    expect(await edit(made, {})).toMatchObject({ ok: false, code: "EXPIRED" });
    expect(await cancelExistingFormByToken(made.editToken, nextNow())).toMatchObject({ ok: false, code: "EXPIRED" });
  });

  it("a course that form wouldn't offer them stays a choice, so the rest can be edited without leaving it", async () => {
    const made = await existingForm(place()); // passed Bible Study: only Science is offered
    await moved(made.registrationId, term, courses.apologetics);
    const { edit: choices } = await view(made);
    expect(choices!.terms.find(({ id }) => id === term.id)!.cards.map(({ courseId, kind }) => [courseId, kind])).toEqual([
      [courses.science.id, "next"],
      [courses.apologetics.id, "choose"],
    ]);
    expect(choices!.terms.find(({ id }) => id === open.id)!.cards.map(({ courseId }) => courseId)).toEqual([courses.science.id]);
    expect(await edit(made, { courseId: courses.apologetics.id, hasScholarship: true, seenTermCourseId: placeOf(term, courses.apologetics) })).toEqual({ ok: true });
    expect(await load(made.registrationId)).toMatchObject({ termCourseId: placeOf(term, courses.apologetics), claimsSponsorship: true, choice: "NEXT_COURSE" });
  });

  it("a page from before the change doesn't move them back, and doesn't cancel what it doesn't show", async () => {
    const made = await existingForm(place());
    await moved(made.registrationId, open, courses.apologetics);
    const before = await load(made.registrationId);
    // They only ticked the scholarship box; the page still sends the old term and course.
    expect(await edit(made, { hasScholarship: true, seenTermCourseId: made.termCourseId })).toMatchObject({ ok: false, code: "MOVED" });
    expect(await cancelExistingFormByToken(made.editToken, nextNow(), made.termCourseId)).toMatchObject({ ok: false, code: "MOVED" });
    expect(await load(made.registrationId)).toEqual(before);
    // With the page as it is now, both work.
    expect((await cancelExistingFormByToken(made.editToken, nextNow(), placeOf(open, courses.apologetics))).ok).toBe(true);
  });

  it("an approval still ends it; a tick that was removed gives it back", async () => {
    const made = await existingForm(place());
    await tick(made);
    expect((await view(made)).status).toBe("readonly");
    await moved(made.registrationId, open, courses.science);
    expect((await view(made)).status).toBe("editable");
    await approve(made);
    expect((await view(made)).status).toBe("readonly");
  });
});

describe("the New form's edit link", () => {
  const view = async (made: Made) => {
    const page = await getThankYouByToken(made.editToken, nextNow());
    if (page.status !== "editable" && page.status !== "readonly") throw new Error(page.status);
    return page;
  };
  const edit = (made: Made, termId: string, seenTermCourseId?: string, phone = made.basic.phone) =>
    editNewFormByToken(made.editToken, { ...made.basic, phone, termId, seenTermCourseId }, nextNow());

  it("after a change of course, another term keeps that course: only open terms that have it are offered", async () => {
    const without = await createTermWith([courses.bible.id], { open: true, label: "2026-2027: Winter 4 (test-moved)", startsOn: "2027-07-01" });
    const made = await newForm(place());
    expect((await view(made)).eligibleTerms.map(({ id }) => id)).toEqual([term.id, open.id, without.id]);
    await moved(made.registrationId, term, courses.science);
    const page = await view(made);
    expect(page).toMatchObject({ status: "editable", currentTermId: term.id, termCourseId: placeOf(term, courses.science), summary: { courseNameEn: "Science and Religion" } });
    expect(page.eligibleTerms.map(({ id }) => id)).toEqual([term.id, open.id]);

    expect(await edit(made, without.id)).toMatchObject({ ok: false, code: "INELIGIBLE_TERM" });
    expect(await edit(made, open.id)).toEqual({ ok: true });
    expect(await load(made.registrationId)).toMatchObject({ termId: open.id, termCourseId: placeOf(open, courses.science), choice: "NEXT_COURSE", amountDue: 1900 });
  });

  it("a term that isn't open: their details can still be edited, and they stay in it", async () => {
    const made = await newForm(place());
    await moved(made.registrationId, closed, courses.science);
    const page = await view(made);
    expect(page).toMatchObject({ status: "editable", currentTermId: closed.id });
    expect(page.eligibleTerms.map(({ id }) => id)).toEqual([term.id, open.id]);
    expect(await edit(made, closed.id, page.termCourseId, "0911 555 666")).toEqual({ ok: true });
    expect(await load(made.registrationId)).toMatchObject({ termId: closed.id, termCourseId: placeOf(closed, courses.science), amountDue: 2000 });
    expect((await db.student.findUniqueOrThrow({ where: { id: made.studentId } })).phone).toContain("555 666");
  });

  it("a page from before the change doesn't move them back, and doesn't cancel what it doesn't show", async () => {
    const made = await newForm(place());
    await moved(made.registrationId, open, courses.science);
    const before = await load(made.registrationId);
    expect(await edit(made, term.id, made.termCourseId, "0911 555 666")).toMatchObject({ ok: false, code: "MOVED" });
    expect(await cancelNewFormByToken(made.editToken, nextNow(), made.termCourseId)).toMatchObject({ ok: false, code: "MOVED" });
    expect(await load(made.registrationId)).toEqual(before);
    expect((await db.student.findUniqueOrThrow({ where: { id: made.studentId } })).phone).not.toContain("555 666");
    expect(await cancelNewFormByToken(made.editToken, nextNow(), placeOf(open, courses.science))).toEqual({ ok: true, deletedStudent: true });
  });

  it("a term they have another course in isn't offered, and never an error", async () => {
    const made = await newForm(place());
    await registerIn(made.studentId, open, courses.science.id);
    expect((await view(made)).eligibleTerms.map(({ id }) => id)).toEqual([term.id]);
    expect(await edit(made, open.id)).toMatchObject({ ok: false, code: "INELIGIBLE_TERM" });
    expect((await load(made.registrationId))!.termId).toBe(term.id);
  });
});

describe("the receipt page", () => {
  const lastReceipt = async (made: Pick<Made, "registrationId">) => (await load(made.registrationId))!.payments.at(-1)!.id;
  const checkCourse = async (made: Pick<Made, "registrationId">) => (await getReceipt(await lastReceipt(made)))!.checkCourse;

  it("an earlier receipt with the same file shows the new term", async () => {
    const upload = { bytes: otherFile() };
    const first = await existingForm(place(), { upload });
    const second = await existingForm(place(), { upload });
    await moved(first.registrationId, closed, courses.science);
    expect((await getReceipt(await lastReceipt(second)))!.usedBefore).toMatchObject([{ id: await lastReceipt(first), termLabel: closed.label }]);
  });

  it("a receipt sent after the change is expected at the new fee", async () => {
    const made = await existingForm(place());
    await decline(made.registrationId);
    const { paymentToken } = (await load(made.registrationId))!;
    await moved(made.registrationId, closed, courses.science);
    expect((await sendReceipt(paymentToken!, { bytes: otherFile() })).ok).toBe(true);
    expect(await load(made.registrationId)).toMatchObject({ payments: [{ amountExpected: 1700 }, { amountExpected: 2000 }] });
  });

  describe("“No past courses on file”", () => {
    const cancelByStaff = async (made: Made) => {
      await decline(made.registrationId);
      const { termCourseId, payments } = (await load(made.registrationId))!;
      const result = await cancelRegistration((await createStaff("ADMIN")).id, made.registrationId, {
        reason: "Test.",
        deleteStudent: false,
        seen: { termCourseId, enrolled: false, declinedReceipts: payments.length, moneyReceipts: 0, hasApplication: false, covered: false },
      });
      if (!result.ok) throw new Error(result.error);
    };

    it("a New-form registration stays one, whatever its course", async () => {
      const made = await newForm(place());
      for (const [where, course] of [[term, courses.science], [closed, courses.apologetics], [term, courses.bible]] as const) {
        await moved(made.registrationId, where, course);
        expect(await checkCourse(made)).toBe(false);
      }
    });

    it("both forms, the New-form one moved, and the other cancelled later: still from the New form", async () => {
      const made = await newForm(place());
      const next = await existingForm({ term: open, courses }, {}, made.studentId, courses.science.id);
      await moved(made.registrationId, closed, courses.apologetics);
      expect((await load(made.registrationId))!.choice).not.toBe("NEW_STUDENT");
      expect((await cancelExistingFormByToken(next.editToken, nextNow())).ok).toBe(true);
      expect(await checkCourse(made)).toBe(false);
    });

    it("both forms, the New-form one cancelled, and the other moved to the first course: still from the Existing form", async () => {
      const made = await newForm(place());
      const next = await existingForm({ term: open, courses }, {}, made.studentId, courses.science.id);
      await cancelByStaff(made);
      expect(await checkCourse(next)).toBe(true);
      await moved(next.registrationId, open, courses.bible);
      expect((await load(next.registrationId))!.choice).toBe("NEW_STUDENT");
      expect(await checkCourse(next)).toBe(true);
    });

    it("the Existing form with nothing on file: also after a change", async () => {
      const student = await somebody();
      const made = await existingForm(place(), {}, student.id, courses.science.id);
      await moved(made.registrationId, closed, courses.bible);
      expect(await checkCourse(made)).toBe(true);
      await addHistory(student.id, courses.apologetics.id, "FAILED", "2026-01-01");
      expect(await checkCourse(made)).toBe(false);
    });
  });
});
