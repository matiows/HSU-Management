import type { Prisma } from "@prisma/client";
import { isUniqueViolation, termsCoursesActor } from "@/lib/admin-actor";
import { auditedChange } from "@/lib/audit";
import {
  DEFAULT_FEE,
  closeNowWindow,
  describeWindow,
  openNowWindow,
  parseAddisTime,
  parseDate,
  parseFee,
  parseTermLabel,
  termDatesProblem,
  windowProblem,
  windowState,
  windowsOverlap,
  type TermLabel,
  type TimeInput,
  type Window,
} from "@/lib/catalog-rules";
import { db } from "@/lib/db";
import { fail, ok, type Result } from "@/lib/result";

const DUPLICATE_LABEL = "A term with this label already exists.";
export const LABEL_LOCKED = "The label can't change: students have registered in this term.";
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

/** Newest start date first; terms without a start date on top, newest added first. */
export function listTerms() {
  return db.term.findMany({
    include: termInclude,
    orderBy: [{ startsOn: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
  });
}

export { findTerm as getTerm };

/** Starting values for a new term: the last added term's fee, every active course ticked. */
export async function newTermDefaults() {
  const [last, courses] = await Promise.all([
    db.term.findFirst({ orderBy: { createdAt: "desc" }, select: { fee: true } }),
    db.course.findMany({ where: { active: true }, orderBy: { sequence: "asc" } }),
  ]);
  return { fee: last?.fee ?? DEFAULT_FEE, courses };
}

export type TermInput = { label: string; startsOn: string; endsOn: string; fee: string; courseIds: string[] };
type CleanTerm = { label: TermLabel; startsOn: Date | null; endsOn: Date | null; fee: number };

function cleanTerm(input: TermInput): Result<CleanTerm> {
  const label = parseTermLabel(input.label);
  if (!label.ok) return label;
  const startsOn = parseDate(input.startsOn, "start date");
  if (!startsOn.ok) return startsOn;
  const endsOn = parseDate(input.endsOn, "end date");
  if (!endsOn.ok) return endsOn;
  const datesProblem = termDatesProblem(startsOn.value, endsOn.value);
  if (datesProblem) return fail(datesProblem);
  const fee = parseFee(input.fee);
  if (!fee.ok) return fee;
  return ok({ label: label.value, startsOn: startsOn.value, endsOn: endsOn.value, fee: fee.value });
}

/** The chosen courses that aren't in the term yet must exist and not be retired. */
async function checkAddedCourses(courseIds: string[]): Promise<Result> {
  if (courseIds.length === 0) return ok(undefined);
  const courses = await db.course.findMany({ where: { id: { in: courseIds } } });
  if (courses.length !== courseIds.length) return fail("One of the chosen courses doesn't exist.");
  const retired = courses.find((course) => !course.active);
  if (retired) return fail(`${retired.nameEn} is retired and can't be added to a term.`);
  return ok(undefined);
}

const sameMoment = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

export async function createTerm(actorId: string, input: TermInput): Promise<Result<{ termId: string }>> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const clean = cleanTerm(input);
  if (!clean.ok) return clean;
  const { label, startsOn, endsOn, fee } = clean.value;
  if (await db.term.findUnique({ where: { label: label.label } })) return fail(DUPLICATE_LABEL);
  const courseIds = [...new Set(input.courseIds)];
  const courses = await checkAddedCourses(courseIds);
  if (!courses.ok) return courses;

  try {
    const term = await auditedChange(
      { staffUserId: actor.value.id, action: "term.create", entityType: "Term" },
      async (tx) => {
        const created = await tx.term.create({
          data: { ...label, startsOn, endsOn, fee, termCourses: { create: courseIds.map((courseId) => ({ courseId })) } },
        });
        const full = (await findTerm(created.id, tx))!;
        return { before: null, after: snapshot(full), result: created, entityId: created.id };
      },
    );
    return ok({ termId: term.id });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(DUPLICATE_LABEL);
    throw error;
  }
}

export async function updateTerm(actorId: string, termId: string, input: TermInput): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const term = await findTerm(termId);
  if (!term) return fail("That term doesn't exist.");
  const clean = cleanTerm(input);
  if (!clean.ok) return clean;
  const { label, startsOn, endsOn, fee } = clean.value;

  const labelChanges = label.label !== term.label;
  if (labelChanges && term._count.registrations > 0) return fail(LABEL_LOCKED);
  if (labelChanges && (await db.term.findUnique({ where: { label: label.label } }))) return fail(DUPLICATE_LABEL);

  const wanted = new Set(input.courseIds);
  const removed = term.termCourses.filter((tc) => !wanted.has(tc.courseId));
  const used = removed.find((tc) => tc._count.registrations > 0);
  if (used) return fail(`${used.course.nameEn} can't be removed: students have registered for it in this term.`);
  const current = new Set(term.termCourses.map((tc) => tc.courseId));
  const added = [...wanted].filter((courseId) => !current.has(courseId));
  const courses = await checkAddedCourses(added);
  if (!courses.ok) return courses;
  if (wanted.size === 0 && windowState(term, new Date()).state !== "closed") {
    return fail("A term that's open or scheduled needs at least one course.");
  }

  const unchanged =
    !labelChanges && sameMoment(startsOn, term.startsOn) && sameMoment(endsOn, term.endsOn) && fee === term.fee &&
    removed.length === 0 && added.length === 0;
  if (unchanged) return ok(undefined);

  try {
    await auditedChange(
      { staffUserId: actor.value.id, action: "term.update", entityType: "Term", entityId: term.id },
      async (tx) => {
        await tx.termCourse.deleteMany({ where: { termId: term.id, id: { in: removed.map((tc) => tc.id) } } });
        await tx.termCourse.createMany({ data: added.map((courseId) => ({ termId: term.id, courseId })) });
        await tx.term.update({ where: { id: term.id }, data: { ...label, startsOn, endsOn, fee } });
        const updated = (await findTerm(term.id, tx))!;
        return { before: snapshot(term), after: snapshot(updated), result: undefined };
      },
    );
  } catch (error) {
    if (isUniqueViolation(error)) return fail(DUPLICATE_LABEL);
    throw error;
  }
  return ok(undefined);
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

export type Overlap = { label: string; description: string };
/** Not saved yet when other terms' windows overlap: the Admin sees a warning and may save anyway. */
export type WindowOutcome = { saved: true } | { saved: false; overlaps: Overlap[] };

async function overlapsWith(termId: string, window: Window, now: Date): Promise<Overlap[]> {
  const others = await db.term.findMany({
    where: { id: { not: termId }, opensAt: { not: null } },
    orderBy: { opensAt: "asc" },
  });
  return others
    .filter((other) => windowsOverlap(window, other))
    .map((other) => ({ label: other.label, description: describeWindow(windowState(other, now)) }));
}

async function saveWindow(
  actorId: string,
  term: TermWithCourses,
  action: string,
  window: Window,
  confirmed: boolean,
  now: Date,
): Promise<Result<WindowOutcome>> {
  if (!confirmed) {
    const overlaps = await overlapsWith(term.id, window, now);
    if (overlaps.length > 0) return ok({ saved: false, overlaps });
  }
  await auditedChange({ staffUserId: actorId, action, entityType: "Term", entityId: term.id }, async (tx) => {
    await tx.term.update({ where: { id: term.id }, data: window });
    return {
      before: { opensAt: term.opensAt, closesAt: term.closesAt },
      after: window,
      result: undefined,
    };
  });
  return ok({ saved: true });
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
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const term = await findTerm(termId);
  if (!term) return fail("That term doesn't exist.");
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
  if (window.opensAt && term.termCourses.length === 0) return fail(NEEDS_COURSE);
  return saveWindow(actor.value.id, term, "term.schedule", window, confirmed, now);
}

export async function openTermNow(
  actorId: string,
  termId: string,
  confirmed: boolean,
  now = new Date(),
): Promise<Result<WindowOutcome>> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const term = await findTerm(termId);
  if (!term) return fail("That term doesn't exist.");
  if (windowState(term, now).state === "open") return fail("This term is already open.");
  if (term.termCourses.length === 0) return fail(NEEDS_COURSE);
  return saveWindow(actor.value.id, term, "term.open_now", openNowWindow(term, now), confirmed, now);
}

export async function closeTermNow(actorId: string, termId: string, now = new Date()): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const term = await findTerm(termId);
  if (!term) return fail("That term doesn't exist.");
  if (windowState(term, now).state !== "open") return fail("This term isn't open right now.");
  const result = await saveWindow(actor.value.id, term, "term.close_now", closeNowWindow(term, now), true, now);
  return result.ok ? ok(undefined) : result;
}
