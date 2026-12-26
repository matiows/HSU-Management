import type { Prisma } from "@prisma/client";
import { termsCoursesActor } from "@/lib/admin-actor";
import { auditedChange, auditedChangeIn } from "@/lib/audit";
import {
  DEFAULT_FEE,
  closeNowWindow,
  closingChange,
  describeWindow,
  halfwayProblem,
  openNowProblem,
  openNowWindow,
  openingAfterClosing,
  parseAddisTime,
  windowProblem,
  windowState,
  windowsOverlap,
  type ClosingChange,
  type TermWindow,
  type TimeInput,
  type Window,
} from "@/lib/catalog-rules";
import { db } from "@/lib/db";
import { fail, ok, type Result } from "@/lib/result";
import {
  academicYears,
  checkTermRows,
  pickedTerm,
  suggestedTerm,
  termName,
  termsTabOrder,
  type SavedTerm,
  type TermRowInput,
} from "@/lib/term-rules";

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

export type TermWithCourses = Prisma.TermGetPayload<{ include: typeof termInclude }>;

function snapshot(term: TermWithCourses) {
  return {
    label: term.label,
    startsOn: term.startsOn,
    endsOn: term.endsOn,
    fee: term.fee,
    opensAt: term.opensAt,
    closesAt: term.closesAt,
    courses: term.termCourses.map((tc) => tc.course.code),
  };
}

function findTerm(termId: string, client: Prisma.TransactionClient = db) {
  return client.term.findUnique({ where: { id: termId }, include: termInclude });
}

/** Every term in the order of the Terms tab. */
export async function listTerms(now = new Date()) {
  return termsTabOrder(await db.term.findMany({ include: termInclude }), now);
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
 */
function lockTerms(tx: Prisma.TransactionClient) {
  return tx.$executeRaw`select pg_advisory_xact_lock(hashtext('term_dates'))`;
}

export type CreateTermsResult =
  | { ok: true; value: { termIds: string[] } }
  /** `problems`: one message or null for each term sent. */
  | { ok: false; error: string; problems?: (string | null)[] };

/** Stores every term on the New term page, or none of them when one has a problem. */
export async function createTerms(actorId: string, rows: TermRowInput[], now = new Date()): Promise<CreateTermsResult> {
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

    const termIds: string[] = [];
    for (const [index, term] of terms.entries()) {
      const change = { staffUserId: actor.value.id, action: "term.create", entityType: "Term" };
      const termId = await auditedChangeIn(tx, change, async () => {
        const { id } = await tx.term.create({
          data: { ...term, termCourses: { create: courseIds[index].map((courseId) => ({ courseId })) } },
        });
        const created = (await findTerm(id, tx))!;
        return { before: null, after: snapshot(created), result: id, entityId: id };
      });
      termIds.push(termId);
    }
    return { ok: true, value: { termIds } };
  });
}

export type Overlap = { label: string; description: string };
/** What the Admin is asked before new dates move the closing date; `overlaps`: terms that would now be open at the same time. */
export type ClosingQuestion = ClosingChange & { overlaps: Overlap[] };
/** Not saved yet when the closing date would move: the Admin sees the new date and confirms. */
export type UpdateOutcome = { saved: true } | { saved: false; closing: ClosingQuestion };

export async function updateTerm(
  actorId: string,
  termId: string,
  input: TermRowInput,
  confirmed = false,
  now = new Date(),
): Promise<Result<UpdateOutcome>> {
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
    const withNewDates = { ...term, startsOn, endsOn };
    if (wanted.size === 0 && windowState(withNewDates, now).state !== "closed") {
      return fail("A term that's open or scheduled needs at least one course.");
    }
    const tooEarly = datesChange ? openingAfterClosing(withNewDates, now) : null;
    if (tooEarly) return fail(tooEarly);

    const unchanged = !pickChanges && !datesChange && fee === term.fee && removed.length === 0 && added.length === 0;
    if (unchanged) return ok({ saved: true });
    const closing = confirmed ? null : closingChange(term, withNewDates, now);
    if (closing) {
      const already = (await overlapsWith(tx, term.id, term, now)).map((overlap) => overlap.label);
      const overlaps = (await overlapsWith(tx, term.id, withNewDates, now)).filter(({ label }) => !already.includes(label));
      return ok({ saved: false, closing: { ...closing, overlaps } });
    }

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

export async function deleteTerm(actorId: string, termId: string): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const term = await findTerm(termId);
  if (!term) return fail("That term doesn't exist.");
  if (term._count.registrations > 0) return fail(DELETE_LOCKED);

  await auditedChange(
    { staffUserId: actor.value.id, action: "term.delete", entityType: "Term", entityId: term.id },
    async (tx) => {
      await tx.termCourse.deleteMany({ where: { termId: term.id } });
      await tx.term.delete({ where: { id: term.id } });
      return { before: snapshot(term), after: null, result: undefined };
    },
  );
  return ok(undefined);
}

// ---------- Opening window ----------

/** Not saved yet when other terms' windows overlap: the Admin sees a warning and may save anyway. */
export type WindowOutcome = { saved: true } | { saved: false; overlaps: Overlap[] };

async function overlapsWith(tx: Prisma.TransactionClient, termId: string, window: TermWindow, now: Date): Promise<Overlap[]> {
  const others = await tx.term.findMany({
    where: { id: { not: termId }, opensAt: { not: null } },
    orderBy: { opensAt: "asc" },
  });
  return others
    .filter((other) => windowsOverlap(window, other))
    .map((other) => ({ label: other.label, description: describeWindow(windowState(other, now)) }));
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
  window: Window,
) {
  await auditedChangeIn(tx, { staffUserId, action, entityType: "Term", entityId: term.id }, async () => {
    await tx.term.update({ where: { id: term.id }, data: window });
    return {
      before: { opensAt: term.opensAt, closesAt: term.closesAt },
      after: window,
      result: undefined,
    };
  });
}

export type WindowInput = { opens: TimeInput; closes: TimeInput };

/** The form shows whole minutes; a time saved to the second by "Open now" stays as it was. */
function keepSavedMinute(picked: Date | null, saved: Date | null): Date | null {
  return picked && saved && Math.floor(picked.getTime() / 60_000) === Math.floor(saved.getTime() / 60_000) ? saved : picked;
}

/** Sets or clears the scheduled opening and closing times. */
export async function setTermWindow(
  actorId: string,
  termId: string,
  input: WindowInput,
  confirmed: boolean,
  now = new Date(),
): Promise<Result<WindowOutcome>> {
  return changeWindow<WindowOutcome>(actorId, termId, async (tx, term, staffUserId) => {
    const opensAt = parseAddisTime(input.opens, "opening");
    if (!opensAt.ok) return opensAt;
    const closesAt = parseAddisTime(input.closes, "closing");
    if (!closesAt.ok) return closesAt;
    const window = {
      opensAt: keepSavedMinute(opensAt.value, term.opensAt),
      closesAt: keepSavedMinute(closesAt.value, term.closesAt),
    };
    const problem = windowProblem(window);
    if (problem) return fail(problem);
    if (sameMoment(window.opensAt, term.opensAt) && sameMoment(window.closesAt, term.closesAt)) return ok({ saved: true });
    const planned = { ...term, ...window };
    const tooLate = halfwayProblem(planned);
    if (tooLate) return fail(tooLate);
    if (window.opensAt && term.termCourses.length === 0) return fail(NEEDS_COURSE);
    const overlaps = confirmed ? [] : await overlapsWith(tx, term.id, planned, now);
    if (overlaps.length > 0) return ok({ saved: false, overlaps });
    await saveWindow(tx, staffUserId, term, "term.schedule", window);
    return ok({ saved: true });
  });
}

export async function openTermNow(
  actorId: string,
  termId: string,
  confirmed: boolean,
  now = new Date(),
): Promise<Result<WindowOutcome>> {
  return changeWindow<WindowOutcome>(actorId, termId, async (tx, term, staffUserId) => {
    if (windowState(term, now).state === "open") return fail("This term is already open.");
    const tooLate = openNowProblem(term, now);
    if (tooLate) return fail(tooLate);
    if (term.termCourses.length === 0) return fail(NEEDS_COURSE);
    const window = openNowWindow(term, now);
    const overlaps = confirmed ? [] : await overlapsWith(tx, term.id, { ...term, ...window }, now);
    if (overlaps.length > 0) return ok({ saved: false, overlaps });
    await saveWindow(tx, staffUserId, term, "term.open_now", window);
    return ok({ saved: true });
  });
}

export async function closeTermNow(actorId: string, termId: string, now = new Date()): Promise<Result> {
  return changeWindow(actorId, termId, async (tx, term, staffUserId) => {
    if (windowState(term, now).state !== "open") return fail("This term isn't open right now.");
    await saveWindow(tx, staffUserId, term, "term.close_now", closeNowWindow(term, now));
    return ok(undefined);
  });
}
