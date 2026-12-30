import type { Prisma, StudentStatus } from "@prisma/client";
import { scholarshipsActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { parseCancelReason } from "@/lib/cancel-rules";
import { db, readAtOnce } from "@/lib/db";
import { REGISTRATION_CANCELLED } from "@/lib/payments";
import { lockRegistration, lockStudentStatus, lockStudentWhole } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { scholarshipStanding } from "@/lib/scholarship-give-rules";
import { onFile, STUDENT_NOT_FOUND, toldOfCover, waitsFor } from "@/lib/scholarship-giving";
import {
  alreadyEndedText,
  alreadyUndoneText,
  ANOTHER_SCHOLARSHIP,
  coveredAgainText,
  END_SCHOLARSHIP,
  UNDO_SCHOLARSHIP,
  undoChangedSince,
  undoRefusedText,
  wentOnSinceText,
  whatUndoDoes,
  whatUndoTakesBack,
  type CoverUndoSeen,
  type ScholarshipFate,
} from "@/lib/scholarship-undo-rules";
import { applicationWaitsAgain, grantSelect, standsWithoutCover, uncoverRegistration, type WithoutCover } from "@/lib/scholarships";
import { alreadyToldText, type Told } from "@/lib/student-message-rules";
import { toldMessageSelect } from "@/lib/student-messages";

// An Admin ends a scholarship for later courses, or undoes one that was given by mistake (Slice 8 ticket
// 05): what the popups say, and doing it. The rules are in `scholarship-undo-rules.ts`; what a registration
// goes back to is `standsWithoutCover` in `scholarships.ts`. The reason is kept in the history only.

type Tx = Prisma.TransactionClient;

// ---------- Undo ----------

/** Never the note, and nothing the student wrote. */
const undoSelect = {
  id: true,
  status: true,
  createdAt: true,
  registrationId: true,
  carriedFromId: true,
  undoneAt: true,
  grantedBy: { select: { name: true } },
  application: { select: { id: true, reviewedAt: true } },
  registration: {
    select: {
      termCourseId: true,
      paymentStatus: true,
      paymentToken: true,
      term: { select: { label: true } },
      termCourse: { select: { courseId: true, course: { select: { nameEn: true } } } },
      messages: { select: toldMessageSelect },
    },
  },
} satisfies Prisma.ScholarshipGrantSelect;

type Row = Prisma.ScholarshipGrantGetPayload<{ select: typeof undoSelect }>;
type CoveringRow = Row & { registrationId: string; registration: NonNullable<Row["registration"]> };

const covers = (row: Row): row is CoveringRow => row.registration?.paymentStatus === "COVERED_BY_SCHOLARSHIP";
const placeOf = ({ registration }: CoveringRow) => ({ courseNameEn: registration.termCourse.course.nameEn, termLabel: registration.term.label });

/** Everything an undo of this course would do now; `later`: the courses that have to be undone first. */
type Plan = { rows: Row[]; scholarship: ScholarshipFate; stands: WithoutCover; told: Told | null } | { later: ReturnType<typeof placeOf>[] };

async function planFor(tx: Tx, rows: readonly Row[], row: CoveringRow, student: { id: string; status: StudentStatus }): Promise<Plan> {
  const taken = whatUndoTakesBack(rows, row.id);
  if ("later" in taken) return { later: taken.later.filter(covers).map(placeOf) };
  return {
    ...taken,
    stands: await standsWithoutCover(tx, { registrationId: row.registrationId, studentId: student.id, now: student.status }),
    told: toldOfCover(row.registration.messages, row),
  };
}

/** What the popup of "Undo" is built from. `refused`: a later course has to be undone first. */
export type ScholarshipUndoOffer = { registrationId: string; courseNameEn: string; termLabel: string } & (
  | { refused: string; does: null; told: null; seen: null }
  | {
      refused: null;
      /** What will happen, one sentence each. */
      does: string[];
      /** When and by whom the student was told that it is covered; null when nobody did. */
      told: string | null;
      /** Goes back to the server with the undo: only what the Admin read is done. */
      seen: CoverUndoSeen;
    }
);

/** By registration id, for every course of the student that a scholarship covers. Empty for staff who may not undo one. */
export async function undoScholarshipOffers(actorId: string, studentId: string): Promise<Map<string, ScholarshipUndoOffer>> {
  if (!(await scholarshipsActor(actorId)).ok) return new Map();
  return readAtOnce(async (tx) => {
    const student = await tx.student.findUnique({ where: { id: studentId }, select: { id: true, status: true, grants: { select: undoSelect } } });
    const offers = new Map<string, ScholarshipUndoOffer>();
    for (const row of student?.grants.filter(covers) ?? []) {
      const { registrationId, registration, application } = row;
      const place = { registrationId, ...placeOf(row) };
      const plan = await planFor(tx, student!.grants, row, student!);
      if ("later" in plan) {
        offers.set(registrationId, { ...place, refused: undoRefusedText(plan.later), does: null, told: null, seen: null });
        continue;
      }
      const { scholarship, stands, told } = plan;
      const { paymentStatus, amountDue, status } = stands;
      offers.set(registrationId, {
        ...place,
        refused: null,
        does: whatUndoDoes({
          scholarship,
          application: application !== null,
          claim: stands.claimIds.length > 0,
          paymentStatus,
          askedToPay: registration.paymentToken !== null,
          amountDue,
          status,
        }),
        told: told && alreadyToldText(told, "scholarship"),
        seen: {
          grantId: row.id,
          termCourseId: registration.termCourseId,
          scholarship,
          paymentStatus,
          amountDue,
          from: status.from,
          to: status.to,
          toldAt: told?.at.toISOString() ?? null,
        },
      });
    }
    return offers;
  });
}

export type UndoScholarshipInput = {
  /** For staff only; it is in the student's change history. */
  reason: string;
  /** What the popup said. */
  seen: CoverUndoSeen;
};

/**
 * An Admin or Super Admin takes back a scholarship for one course, however much later: the registration
 * stands as it did before, its application or claim waits again, the full fee is due, and the student's
 * status goes back, unless something came after it. Taken back this way it reads as never given; the
 * scholarship itself stays when it only went on to this course (`whatUndoTakesBack`). All of it or nothing,
 * under the locks on the registration and then the student, and only what the popup said.
 */
export async function undoScholarship(
  actorId: string,
  registrationId: string,
  { reason: written, seen }: UndoScholarshipInput,
): Promise<Result<{ studentId: string; courseNameEn: string }>> {
  const actor = await scholarshipsActor(actorId);
  if (!actor.ok) return actor;
  const reason = parseCancelReason(written);
  if (!reason.ok) return reason;
  const owner = await db.registration.findUnique({ where: { id: registrationId }, select: { studentId: true } });
  if (!owner) return fail(REGISTRATION_CANCELLED);
  const { studentId } = owner;

  return db.$transaction(async (tx) => {
    const locked = await lockRegistration(tx, registrationId);
    if (!locked) return fail(REGISTRATION_CANCELLED);
    const studentStatus = await lockStudentStatus(tx, studentId);
    const rows = await tx.scholarshipGrant.findMany({ where: { studentId }, select: undoSelect });
    const row = rows.filter(covers).find((grant) => grant.registrationId === registrationId);
    if (!row) return fail(alreadyUndoneText(await lastUndone(tx, registrationId, seen.grantId)));
    if (row.id !== seen.grantId) return fail(coveredAgainText({ at: row.createdAt, by: row.grantedBy?.name ?? null }));
    const plan = await planFor(tx, rows, row, { id: studentId, status: studentStatus });
    if ("later" in plan) return fail(wentOnSinceText(plan.later));
    const { scholarship, stands, told } = plan;
    const place = placeOf(row);
    const changed = undoChangedSince(seen, {
      ...place,
      termCourseId: locked.termCourseId,
      scholarship,
      paymentStatus: stands.paymentStatus,
      amountDue: stands.amountDue,
      status: stands.status,
      toldAt: told?.at.toISOString() ?? null,
      toldBy: told?.by ?? null,
    });
    if (changed) return fail(changed);

    const change = { staffUserId: actor.value.id, action: UNDO_SCHOLARSHIP, entityType: "Registration", entityId: registrationId };
    return auditedChangeIn(tx, change, async () => {
      const { paymentStatus, amountDue, studentStatus: statusNow } = await uncoverRegistration(tx, { registrationId, studentId, now: studentStatus });
      const { application, registration } = row;
      const decision =
        application &&
        (await applicationWaitsAgain(tx, { applicationId: application.id, from: "APPROVED", courseId: registration.termCourse.courseId }));
      const grantIds = plan.rows.map(({ id }) => id);
      await takeBack(tx, grantIds, actor.value.id);
      return {
        before: {
          studentId,
          grantId: row.id,
          grantIds,
          paymentStatus: locked.paymentStatus,
          amountDue: locked.amountDue,
          studentStatus,
          ...(application && { applicationId: application.id, applicationStatus: "APPROVED", ...decision }),
        },
        after: {
          studentId,
          paymentStatus,
          amountDue,
          studentStatus: statusNow,
          ...(application && { applicationId: application.id, applicationStatus: "PENDING" }),
          ...(stands.claimIds.length > 0 && { openedClaims: stands.claimIds }),
          scholarship,
          course: place.courseNameEn,
          term: place.termLabel,
          reason: reason.value,
        },
        result: ok({ studentId, courseNameEn: place.courseNameEn }),
      };
    });
  });
}

/** Never given, from now on. Whoever ended one before stays on record. All at the same time: that is how `coverageFor` knows what only went along. */
async function takeBack(tx: Tx, grantIds: string[], staffUserId: string) {
  const undoneAt = new Date();
  await tx.scholarshipGrant.updateMany({
    where: { id: { in: grantIds }, status: "ACTIVE" },
    data: { status: "REVOKED", revokedById: staffUserId, revokedAt: undoneAt },
  });
  await tx.scholarshipGrant.updateMany({ where: { id: { in: grantIds } }, data: { undoneAt } });
}

/** Who undid this very scholarship; null when nobody did. */
async function lastUndone(tx: Tx, registrationId: string | undefined, grantId: string): Promise<{ by: string; at: Date } | null> {
  const last = await tx.auditEntry.findFirst({
    where: { action: UNDO_SCHOLARSHIP, entityType: "Registration", entityId: registrationId, before: { path: ["grantId"], equals: grantId } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, staffUser: { select: { name: true } } },
  });
  return last && { by: last.staffUser?.name ?? "a staff member", at: last.createdAt };
}

// ---------- End ----------

export type EndScholarshipInput = {
  /** For staff only; it is in the student's change history. */
  reason: string;
  /** Which scholarship the popup was about: the row it began with. */
  firstId: string;
};

/**
 * An Admin or Super Admin ends the scholarship a student has: later courses aren't covered any more, and
 * neither is the one it waits for. What it covers stays covered. Under the student's own lock, which a form
 * that is being submitted for them takes too: its course is covered before the end, or not at all.
 */
export async function endScholarship(
  actorId: string,
  studentId: string,
  { reason: written, firstId }: EndScholarshipInput,
): Promise<Result<{ studentId: string }>> {
  const actor = await scholarshipsActor(actorId);
  if (!actor.ok) return actor;
  const reason = parseCancelReason(written);
  if (!reason.ok) return reason;

  return db.$transaction(async (tx) => {
    if (!(await lockStudentWhole(tx, studentId))) return fail(STUDENT_NOT_FOUND);
    const grants = await tx.scholarshipGrant.findMany({ where: { studentId }, select: grantSelect });
    const standing = scholarshipStanding(grants);
    if (!standing.running) return fail(alreadyEndedText(await endedBy(tx, grants.find(({ id }) => id === firstId))));
    if (standing.running.firstId !== firstId) return fail(ANOTHER_SCHOLARSHIP);
    const waiting = waitsFor(standing, grants, await onFile(tx, studentId));

    const change = { staffUserId: actor.value.id, action: END_SCHOLARSHIP, entityType: "Student", entityId: studentId };
    return auditedChangeIn(tx, change, async () => {
      const grantIds = grants.filter(({ status }) => status === "ACTIVE").map(({ id }) => id);
      await tx.scholarshipGrant.updateMany({
        where: { id: { in: grantIds } },
        data: { status: "REVOKED", revokedById: actor.value.id, revokedAt: new Date() },
      });
      return {
        before: { studentId, grantIds },
        after: { studentId, waitedFor: waiting?.nameEn ?? null, reason: reason.value },
        result: ok({ studentId }),
      };
    });
  });
}

type Ended = Prisma.ScholarshipGrantGetPayload<{ select: typeof grantSelect }>;

/** Who ended the scholarship that began with this row, or undid it; null when it isn't on file. */
async function endedBy(tx: Tx, first: Ended | undefined): Promise<{ by: string; at: Date; undone: boolean } | null> {
  if (!first) return null;
  const undone = first.undoneAt && (await lastUndone(tx, undefined, first.id));
  if (undone) return { ...undone, undone: true };
  return first.revokedAt && { by: first.revokedBy?.name ?? "a staff member", at: first.revokedAt, undone: false };
}
