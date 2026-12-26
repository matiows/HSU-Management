import type { Prisma } from "@prisma/client";
import { termsCoursesActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import {
  DEFAULT_FEE,
  FORM_STUDENTS,
  STUDENT_FORMS,
  adminOpening,
  closeNowWindow,
  halfwayProblem,
  isClosed,
  isOpen,
  openNowProblem,
  openNowWindow,
  openingAfterClosing,
  openingColumns,
  parseAddisTime,
  windowProblem,
  windowState,
  type StudentForm,
  type TermSurroundings,
  type TimeInput,
  type Window,
} from "@/lib/catalog-rules";
import { db } from "@/lib/db";
import { fail, ok, type Result } from "@/lib/result";
import {
  createQuestion,
  deleteQuestion,
  overlapsOf,
  questionKey,
  scheduleQuestion,
  updateQuestion,
  type Overlap,
  type PlannedTerm,
  type SaveQuestion,
} from "@/lib/save-question-rules";
import {
  academicYears,
  checkTermRows,
  pickedTerm,
  suggestedTerm,
  termName,
  termsTabOrder,
  withWindows,
  type SavedTerm,
  type TermRowInput,
} from "@/lib/term-rules";
import { withWindow } from "@/lib/term-window";

export const LABEL_LOCKED = "The year and term can't change: students have registered in this term.";
const DELETE_LOCKED = "This term can't be deleted: students have registered in it.";
const NEEDS_COURSE = "Add at least one course to this term before opening or scheduling it.";

const termInclude = {
  termCourses: {
    include: { course: true, _count: { select: { registrations: true } } },
    orderBy: { course: { sequence: "asc" } },
  },
  _count: { select: { registrations: true } },
} satisfies Prisma.TermInclude;

export type TermWithCourses = Prisma.TermGetPayload<{ include: typeof termInclude }> & TermSurroundings;

/** The columns an Admin sets for registration, for the audit history. */
const savedWindow = ({ opensAt, newOpensAt, existingOpensAt, closesAt, opensAutomatically }: Window): Window => ({
  opensAt,
  newOpensAt,
  existingOpensAt,
  closesAt,
  opensAutomatically,
});

function snapshot(term: TermWithCourses) {
  return {
    label: term.label,
    startsOn: term.startsOn,
    endsOn: term.endsOn,
    fee: term.fee,
    ...savedWindow(term),
    courses: term.termCourses.map((tc) => tc.course.code),
  };
}

async function findTerm(termId: string, client: Prisma.TransactionClient = db): Promise<TermWithCourses | null> {
  const term = await client.term.findUnique({ where: { id: termId }, include: termInclude });
  return term && withWindow(term, client);
}

/** Every term in the order of the Terms tab. */
export async function listTerms(now = new Date()) {
  return termsTabOrder(withWindows(await db.term.findMany({ include: termInclude })), now);
}

export { findTerm as getTerm };

/** Labels and dates of the saved terms, oldest first, to check new dates against. */
function savedTerms(client: Prisma.TransactionClient, exceptId?: string): Promise<SavedTerm[]> {
  return client.term.findMany({
    where: { id: { not: exceptId } },
    select: { label: true, startsOn: true, endsOn: true },
    orderBy: { startsOn: "asc" },
  });
}

/** What the New term page starts from: the suggested term, the last added term's fee, every active course. */
export async function newTermDefaults(now = new Date()) {
  const [last, courses, terms] = await Promise.all([
    // Terms saved together can share a millisecond; then the later term counts as the last added.
    db.term.findFirst({ orderBy: [{ createdAt: "desc" }, { startsOn: "desc" }], select: { fee: true } }),
    db.course.findMany({ where: { active: true }, orderBy: { sequence: "asc" } }),
    savedTerms(db),
  ]);
  const taken = terms.map((term) => term.label);
  return { fee: last?.fee ?? DEFAULT_FEE, courses, taken, years: academicYears(now), suggested: suggestedTerm(taken, now) };
}

/** Labels that a term on its own page can't change into. */
export async function otherTermLabels(termId: string): Promise<string[]> {
  return (await savedTerms(db, termId)).map((term) => term.label);
}

/** The chosen courses that aren't in the term yet must exist and not be retired. */
async function addedCoursesProblem(courseIds: string[], client: Prisma.TransactionClient): Promise<string | null> {
  if (courseIds.length === 0) return null;
  const courses = await client.course.findMany({ where: { id: { in: courseIds } } });
  if (courses.length !== courseIds.length) return "One of the chosen courses doesn't exist.";
  const retired = courses.find((course) => !course.active);
  return retired ? `${retired.nameEn} is retired and can't be added to a term.` : null;
}

const sameMoment = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/**
 * Lets one change to terms, their dates or their opening times run at a time, so two Admins can't
 * save terms that overlap, or an opening time after the halfway day of dates changed meanwhile.
 * Automatic opening times depend on the term before, so deleting a term waits its turn as well.
 */
function lockTerms(tx: Prisma.TransactionClient) {
  return tx.$executeRaw`select pg_advisory_xact_lock(hashtext('term_dates'))`;
}

/** Every term with what decides when it is open, to compare before and after a change (`save-question-rules.ts`). */
function allTerms(tx: Prisma.TransactionClient): Promise<PlannedTerm[]> {
  return tx.term.findMany({ include: { termCourses: { select: { id: true } } }, orderBy: { startsOn: "asc" } });
}

/** Not saved while the Admin still has to confirm: `question` is what the save would do. */
export type SaveOutcome = { saved: true } | { saved: false; question: SaveQuestion };

/**
 * What the Admin confirmed: the `questionKey` of the question they read. When the save would do
 * something else by now, that is asked. `true` confirms whatever it is (tests and scripts only).
 */
export type Confirmed = boolean | string;

const isConfirmed = (question: SaveQuestion, confirmed: Confirmed) => confirmed === true || confirmed === questionKey(question);

/** What a new term starts with: nothing set by an Admin, opening by itself. */
const NEW_TERM_WINDOW: Window = {
  opensAt: null,
  newOpensAt: null,
  existingOpensAt: null,
  closesAt: null,
  opensAutomatically: true,
};

export type CreateTermsResult =
  | { ok: true; value: { saved: true; termIds: string[] } | { saved: false; question: SaveQuestion } }
  /** `problems`: one message or null for each term sent. */
  | { ok: false; error: string; problems?: (string | null)[] };

/**
 * Stores every term on the New term page, or none of them when one has a problem. Asks first when
 * one opens right away, or moves the opening of a term that is there already.
 */
export async function createTerms(
  actorId: string,
  rows: TermRowInput[],
  confirmed: Confirmed = false,
  now = new Date(),
): Promise<CreateTermsResult> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  if (rows.length === 0) return fail("Add at least one term.");

  return db.$transaction(async (tx) => {
    await lockTerms(tx);
    const { problems, terms } = checkTermRows(rows, await savedTerms(tx), academicYears(now));
    const courseIds = rows.map((row) => [...new Set(row.courseIds)]);
    for (const [index, ids] of courseIds.entries()) problems[index] ??= await addedCoursesProblem(ids, tx);
    if (problems.some(Boolean)) {
      const names = rows.flatMap((row, index) =>
        problems[index] ? [pickedTerm(row)?.label ?? `term ${index + 1} on the page`] : [],
      );
      return { ok: false, error: `Nothing was saved. See the message under ${names.join(" and ")}.`, problems };
    }

    const saved = await allTerms(tx);
    const added = terms.map((term, index) => ({ ...term, ...NEW_TERM_WINDOW, id: `new ${index}`, termCourses: courseIds[index] }));
    const question = createQuestion(saved, [...saved, ...added], now);
    if (question && !isConfirmed(question, confirmed)) return { ok: true, value: { saved: false, question } };

    const termIds: string[] = [];
    for (const [index, term] of terms.entries()) {
      const change = { staffUserId: actor.value.id, action: "term.create", entityType: "Term" };
      const termId = await auditedChangeIn(tx, change, async () => {
        const { id } = await tx.term.create({
          data: { ...term, ...NEW_TERM_WINDOW, termCourses: { create: courseIds[index].map((courseId) => ({ courseId })) } },
        });
        const created = (await findTerm(id, tx))!;
        return { before: null, after: snapshot(created), result: id, entityId: id };
      });
      termIds.push(termId);
    }
    return { ok: true, value: { saved: true, termIds } };
  });
}

/**
 * Changes a term's details. Asks first when the closing date moves, when it opens or closes this
 * term by its automatic time, or when it moves another term's opening.
 */
export async function updateTerm(
  actorId: string,
  termId: string,
  input: TermRowInput,
  confirmed: Confirmed = false,
  now = new Date(),
): Promise<Result<SaveOutcome>> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;

  return db.$transaction(async (tx) => {
    await lockTerms(tx);
    const term = await findTerm(termId, tx);
    if (!term) return fail("That term doesn't exist.");
    const pickChanges = input.academicYear !== term.academicYear || input.term !== termName(term);
    if (pickChanges && term._count.registrations > 0) return fail(LABEL_LOCKED);
    const { problems, terms } = checkTermRows([input], await savedTerms(tx, term.id), academicYears(now, term.academicYear));
    if (problems[0]) return fail(problems[0]);
    const { startsOn, endsOn, fee, ...label } = terms[0];

    const wanted = new Set(input.courseIds);
    const removed = term.termCourses.filter((tc) => !wanted.has(tc.courseId));
    const used = removed.find((tc) => tc._count.registrations > 0);
    if (used) return fail(`${used.course.nameEn} can't be removed: students have registered for it in this term.`);
    const current = new Set(term.termCourses.map((tc) => tc.courseId));
    const added = [...wanted].filter((courseId) => !current.has(courseId));
    const coursesProblem = await addedCoursesProblem(added, tx);
    if (coursesProblem) return fail(coursesProblem);
    const datesChange = !sameMoment(startsOn, term.startsOn) || !sameMoment(endsOn, term.endsOn);
    const saved = await allTerms(tx);
    const after = saved.map((other) => (other.id === term.id ? { ...other, startsOn, endsOn, termCourses: [...wanted] } : other));
    const planned = withWindows(after).find(({ id }) => id === term.id)!;
    // Without courses a term doesn't open by itself, so only an Admin's time or being open already counts.
    const openAlready = isOpen({ ...planned, hasCourses: term.hasCourses }, now);
    if (wanted.size === 0 && (openAlready || !isClosed(planned, now))) {
      return fail("A term that's open or scheduled needs at least one course.");
    }
    const tooEarly = datesChange ? openingAfterClosing(planned, now) : null;
    if (tooEarly) return fail(tooEarly);

    const unchanged = !pickChanges && !datesChange && fee === term.fee && removed.length === 0 && added.length === 0;
    if (unchanged) return ok({ saved: true });
    const question = updateQuestion(saved, after, term.id, now);
    if (question && !isConfirmed(question, confirmed)) return ok({ saved: false, question });

    const change = { staffUserId: actor.value.id, action: "term.update", entityType: "Term", entityId: term.id };
    await auditedChangeIn(tx, change, async () => {
      await tx.termCourse.deleteMany({ where: { termId: term.id, id: { in: removed.map((tc) => tc.id) } } });
      await tx.termCourse.createMany({ data: added.map((courseId) => ({ termId: term.id, courseId })) });
      await tx.term.update({ where: { id: term.id }, data: { ...(pickChanges ? label : {}), startsOn, endsOn, fee } });
      const updated = (await findTerm(term.id, tx))!;
      return { before: snapshot(term), after: snapshot(updated), result: undefined };
    });
    return ok({ saved: true });
  });
}

/** Always asks first, and says what it does to the terms that stay. */
export async function deleteTerm(
  actorId: string,
  termId: string,
  confirmed: Confirmed = false,
  now = new Date(),
): Promise<Result<SaveOutcome>> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  return db.$transaction(async (tx) => {
    await lockTerms(tx);
    const term = await findTerm(termId, tx);
    if (!term) return fail("That term doesn't exist.");
    if (term._count.registrations > 0) return fail(DELETE_LOCKED);
    const saved = await allTerms(tx);
    const question = deleteQuestion(saved, saved.filter(({ id }) => id !== term.id), now);
    if (!isConfirmed(question, confirmed)) return ok({ saved: false, question });

    const change = { staffUserId: actor.value.id, action: "term.delete", entityType: "Term", entityId: term.id };
    await auditedChangeIn(tx, change, async () => {
      await tx.termCourse.deleteMany({ where: { termId: term.id } });
      await tx.term.delete({ where: { id: term.id } });
      return { before: snapshot(term), after: null, result: undefined };
    });
    return ok({ saved: true });
  });
}

// ---------- Opening window ----------

/** Open now only: not saved yet when another term is open at the same time. */
export type OpenNowOutcome = { saved: true } | { saved: false; overlaps: Overlap[] };

/** Every term before and after a change to one term's window. */
async function withNewWindow(tx: Prisma.TransactionClient, termId: string, window: Partial<Window>) {
  const saved = await allTerms(tx);
  return { saved, after: saved.map((term) => (term.id === termId ? { ...term, ...window } : term)) };
}

/** Runs one change to a term's opening window: Admins only, one at a time (see `lockTerms`). */
async function changeWindow<T>(
  actorId: string,
  termId: string,
  change: (tx: Prisma.TransactionClient, term: TermWithCourses, staffUserId: string) => Promise<Result<T>>,
): Promise<Result<T>> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  return db.$transaction(async (tx) => {
    await lockTerms(tx);
    const term = await findTerm(termId, tx);
    return term ? change(tx, term, actor.value.id) : fail("That term doesn't exist.");
  });
}

/** Saves the window with its audit entry. */
async function saveWindow(
  tx: Prisma.TransactionClient,
  staffUserId: string,
  term: TermWithCourses,
  action: string,
  change: Partial<Window>,
) {
  await auditedChangeIn(tx, { staffUserId, action, entityType: "Term", entityId: term.id }, async () => {
    await tx.term.update({ where: { id: term.id }, data: change });
    return { before: savedWindow(term), after: savedWindow({ ...term, ...change }), result: undefined };
  });
}

/** A blank opening time means automatic, or never when `automatic` is off. */
export type WindowInput = { automatic: boolean; opens: Record<StudentForm, TimeInput>; closes: TimeInput };

/** The form shows whole minutes; a time saved to the second by "Open now" stays as it was. */
function keepSavedMinute(picked: Date | null, saved: Date | null): Date | null {
  return picked && saved && Math.floor(picked.getTime() / 60_000) === Math.floor(saved.getTime() / 60_000) ? saved : picked;
}

/**
 * Turns automatic opening on or off, and sets or clears each form's opening time and the closing
 * time. Asks first when a form opens or closes right away because of its automatic time, or another
 * term is open at the same time.
 */
export async function setTermWindow(
  actorId: string,
  termId: string,
  input: WindowInput,
  confirmed: Confirmed,
  now = new Date(),
): Promise<Result<SaveOutcome>> {
  return changeWindow<SaveOutcome>(actorId, termId, async (tx, term, staffUserId) => {
    const opens = { new: adminOpening(term, "new"), existing: adminOpening(term, "existing") };
    for (const form of STUDENT_FORMS) {
      const picked = parseAddisTime(input.opens[form], "opening", ` for ${FORM_STUDENTS[form]}`);
      if (!picked.ok) return picked;
      opens[form] = keepSavedMinute(picked.value, opens[form]);
    }
    const closes = parseAddisTime(input.closes, "closing");
    if (!closes.ok) return closes;
    const window: Window = {
      ...openingColumns(opens),
      closesAt: keepSavedMinute(closes.value, term.closesAt),
      opensAutomatically: input.automatic,
    };
    const planned = { ...term, ...window };
    const problem = windowProblem(planned, term);
    if (problem) return fail(problem);
    const unchanged =
      window.opensAutomatically === term.opensAutomatically &&
      sameMoment(window.closesAt, term.closesAt) &&
      STUDENT_FORMS.every((form) => sameMoment(opens[form], adminOpening(term, form)));
    if (unchanged) return ok({ saved: true });
    const tooLate = halfwayProblem(planned);
    if (tooLate) return fail(tooLate);
    if ((opens.new || opens.existing) && !term.hasCourses) return fail(NEEDS_COURSE);
    const { saved, after } = await withNewWindow(tx, term.id, window);
    const question = scheduleQuestion(saved, after, term.id, now);
    if (question && !isConfirmed(question, confirmed)) return ok({ saved: false, question });
    await saveWindow(tx, staffUserId, term, "term.schedule", window);
    return ok({ saved: true });
  });
}

/** Opens the term for both forms, also when it was open for one of them. */
export async function openTermNow(
  actorId: string,
  termId: string,
  confirmed: boolean,
  now = new Date(),
): Promise<Result<OpenNowOutcome>> {
  return changeWindow<OpenNowOutcome>(actorId, termId, async (tx, term, staffUserId) => {
    if (STUDENT_FORMS.every((form) => windowState(term, form, now).state === "open")) return fail("This term is already open.");
    const tooLate = openNowProblem(term, now);
    if (tooLate) return fail(tooLate);
    if (!term.hasCourses) return fail(NEEDS_COURSE);
    const window = openNowWindow(term, now);
    const { after } = await withNewWindow(tx, term.id, window);
    const overlaps = confirmed ? [] : overlapsOf(withWindows(after), [term.id], now);
    if (overlaps.length > 0) return ok({ saved: false, overlaps });
    await saveWindow(tx, staffUserId, term, "term.open_now", window);
    return ok({ saved: true });
  });
}

/** Closes the term for both forms; it doesn't open again by itself. */
export async function closeTermNow(actorId: string, termId: string, now = new Date()): Promise<Result> {
  return changeWindow(actorId, termId, async (tx, term, staffUserId) => {
    if (!isOpen(term, now)) return fail("This term isn't open right now.");
    await saveWindow(tx, staffUserId, term, "term.close_now", closeNowWindow(term, now));
    return ok(undefined);
  });
}
