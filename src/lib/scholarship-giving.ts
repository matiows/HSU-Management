import type { Prisma } from "@prisma/client";
import { scholarshipsActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { db, readAtOnce } from "@/lib/db";
import { courseCardsForTerm } from "@/lib/existing-student-rules";
import { isPastCourse } from "@/lib/payment-rules";
import { REGISTRATION_CANCELLED } from "@/lib/payments";
import { lockRegistration, lockStudentStatus, lockStudentWhole } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import {
  alreadyCoveredText,
  canBeCovered,
  claimAnsweredText,
  coveredText,
  coursesToGive,
  GIVE_SCHOLARSHIP,
  giveReceiptNote,
  nextChangedSince,
  nextCourse,
  nothingToGiveText,
  parseGiveNote,
  scholarshipStanding,
  standingText,
  waitingText,
  type Standing,
} from "@/lib/scholarship-give-rules";
import { coverageFor } from "@/lib/scholarship-cover-rules";
import { applicationChangedSince, type ApplicationSeen } from "@/lib/scholarship-review-rules";
import { coverRegistration, grantSelect, runningScholarship, seenNow, standingSelect } from "@/lib/scholarships";
import { lastTold, toldText, type ReadyMessage, type Told } from "@/lib/student-message-rules";
import { messageRegistrationSelect, readyMessage, toldMessageSelect } from "@/lib/student-messages";
import { newestTermFirst } from "@/lib/term-rules";

// The scholarship of one student (Slice 8 ticket 03): what all staff read about it, giving one without an
// application, and the message to the student. The rules are in `scholarship-give-rules.ts`; covering a
// course is `coverRegistration` in `scholarships.ts`.

export const STUDENT_NOT_FOUND = "That student is not in the directory.";
const COURSE_NOT_FOUND = "That course is not in the catalog.";
const HAS_ONE_ALREADY = "They have a scholarship already, so a second one can't be given.";
const APPLICATION_WAITS = "An application for this course waits for review. Decide it there. Nothing was given.";
const PAID = "This course is paid, so a scholarship can't cover it. Nothing was given.";
const CHECK_AGAIN = "Nothing was given. Check it again.";

type Tx = Prisma.TransactionClient;

// ---------- What is on file ----------

const onFileSelect = {
  ...standingSelect,
  id: true,
  choice: true,
  result: true,
  termId: true,
  term: { select: { label: true, startsOn: true } },
  scholarshipApplications: { where: { status: "PENDING" }, select: { id: true } },
} satisfies Prisma.RegistrationSelect;

/** Everything that decides which courses a scholarship can be given for, and which one it waits for. */
export async function onFile(tx: Tx, studentId: string) {
  const catalog = await tx.course.findMany({ select: { id: true, nameEn: true, sequence: true, active: true } });
  const registrations = (await tx.registration.findMany({ where: { studentId }, select: onFileSelect })).map((registration) => ({
    ...registration,
    courseId: registration.termCourse.courseId,
  }));
  return { catalog, registrations };
}
type OnFile = Awaited<ReturnType<typeof onFile>>;

/** The application that waits for this course, in whichever term: that is where an Admin decides. */
const waitingApplication = ({ registrations }: OnFile, courseId: string): string | null =>
  registrations.find((registration) => registration.courseId === courseId && registration.scholarshipApplications.length > 0)
    ?.scholarshipApplications[0].id ?? null;

/** One course in the popup. */
export type GiveOption = {
  /** Of the registration, or of the course they would take next. */
  id: string;
  courseNameEn: string;
  /** null for the next course, which waits until they register. `seen` goes back to the server. */
  registered: { termLabel: string; amountDue: number; seen: ApplicationSeen } | null;
  /** About the receipt they sent for it; the popup says it first. */
  receiptNote: string | null;
  /** The application for this course that waits: it is decided there, nothing is given here. */
  applicationId: string | null;
};

function giveOptions(file: OnFile, hasScholarship: boolean): GiveOption[] {
  const { registered, next } = coursesToGive({ ...file, hasScholarship });
  return [
    ...registered.map((registration) => ({
      id: registration.id,
      courseNameEn: registration.termCourse.course.nameEn,
      registered: {
        termLabel: registration.term.label,
        amountDue: registration.amountDue,
        seen: seenNow(registration, hasScholarship),
      },
      receiptNote: giveReceiptNote(registration.payments[0]?.status ?? null, hasScholarship),
      applicationId: waitingApplication(file, registration.courseId),
    })),
    ...(next
      ? [{ id: next.id, courseNameEn: next.nameEn, registered: null, receiptNote: null, applicationId: waitingApplication(file, next.id) }]
      : []),
  ];
}

export type CoveredCourse = {
  registrationId: string;
  courseNameEn: string;
  termLabel: string;
  /** Since when and by whom. */
  given: string;
  /** "Not told yet" or "Message: 3 Jan by …". */
  told: string;
  /** Only for Admins. */
  note: string | null;
  /** Came with an approved application, which has its own message. */
  applicationId: string | null;
};

export type StudentScholarship = {
  hasScholarship: boolean;
  text: string;
  /** The course it is for, when that one isn't covered (yet); null also when registering for it wouldn't be enough. */
  waiting: { text: string; note: string | null } | null;
  /** Written when it was given, if no course below shows it. Only for Admins. */
  note: string | null;
  /** The newest term first. */
  covered: CoveredCourse[];
  /** For whoever may give one, else null. `nothing`: why there is nothing to pick. */
  give: { options: GiveOption[]; nothing: string | null } | null;
  /** For whoever may end the one that runs, else null. `firstId` goes back to the server; `waitsFor`: the course it waits for. */
  end: { firstId: string; waitsFor: string | null } | null;
};

/**
 * The section "Scholarship" on a student's page, for all staff. The notes and what can be given are only
 * for Admins and Super Admins: for everybody else the notes aren't even read from the database.
 */
export async function studentScholarship(actorId: string, studentId: string): Promise<StudentScholarship | null> {
  const mayGive = (await scholarshipsActor(actorId)).ok;
  const read = await readAtOnce(async (tx) => {
    const student = await tx.student.findUnique({
      where: { id: studentId },
      select: {
        grants: {
          select: {
            ...grantSelect,
            application: { select: { id: true, reviewedAt: true } },
            registration: {
              select: {
                paymentStatus: true,
                term: { select: { label: true, startsOn: true } },
                termCourse: { select: { course: { select: { nameEn: true } } } },
                messages: { select: toldMessageSelect },
              },
            },
          },
        },
      },
    });
    if (!student) return null;
    const notes = mayGive ? await tx.scholarshipGrant.findMany({ where: { studentId }, select: { id: true, note: true } }) : [];
    return { grants: student.grants, notes, file: await onFile(tx, studentId) };
  });
  if (!read) return null;

  const { grants, file } = read;
  const noteOf = new Map(read.notes.map(({ id, note }) => [id, note]));
  const standing = scholarshipStanding(grants);
  const { running } = standing;
  const coveredNow = grants.flatMap(({ registration, ...grant }) =>
    registration?.paymentStatus === "COVERED_BY_SCHOLARSHIP" ? [{ ...grant, registration, term: registration.term }] : [],
  );
  const waiting = waitsFor(standing, grants, file);
  const shown = [...coveredNow.map(({ id }) => id), ...(running && waiting ? [running.id] : [])];
  const noted = running ? [running.id, running.firstId].filter((id) => !shown.includes(id)) : [];
  const options = mayGive ? giveOptions(file, running !== null) : [];
  return {
    hasScholarship: running !== null,
    text: standingText(standing),
    waiting: running && waiting ? { text: waitingText(waiting.nameEn, waiting.registered), note: noteOf.get(running.id) ?? null } : null,
    note: noted.map((id) => noteOf.get(id)).find(Boolean) ?? null,
    covered: newestTermFirst(coveredNow).map(({ id, registrationId, registration, application, createdAt, grantedBy }) => ({
      registrationId: registrationId!,
      courseNameEn: registration.termCourse.course.nameEn,
      termLabel: registration.term.label,
      given: coveredText({ at: createdAt, by: grantedBy?.name ?? null }),
      told: toldText(toldOfCover(registration.messages, { application, createdAt })),
      note: noteOf.get(id) ?? null,
      applicationId: application?.id ?? null,
    })),
    give: mayGive ? { options, nothing: options.length > 0 ? null : running ? HAS_ONE_ALREADY : nothingToGiveText(file) } : null,
    end: mayGive && running ? { firstId: running.firstId, waitsFor: waiting?.nameEn ?? null } : null,
  };
}

/**
 * The course the scholarship waits for, when it covers nothing now. `registered`: they are in it already.
 * null when that course isn't one it would cover: they passed it since, an Admin took it back, or it is a
 * repeat that only an Admin can cover.
 */
export function waitsFor(
  { running }: Standing,
  grants: readonly Prisma.ScholarshipGrantGetPayload<{ select: typeof grantSelect }>[],
  { catalog, registrations }: OnFile,
): { nameEn: string; registered: boolean } | null {
  if (!running?.waitsFor) return null;
  const { id: courseId, nameEn } = running.waitsFor;
  if (isWaitedFor(registrations, courseId)) return { nameEn, registered: true };
  const [card] = courseCardsForTerm({ catalog, registrations, termCourseIds: [courseId] });
  const covers = coverageFor({
    ticked: true,
    hasReceipt: false,
    kind: card?.kind ?? null,
    courseId,
    grants: grants.map((grant) => ({ ...grant, courseId: grant.course.id })),
  });
  return covers ? { nameEn, registered: false } : null;
}

/** They are in this course now, and nothing covers it: then it isn't waiting for them to register. */
const isWaitedFor = (registrations: OnFile["registrations"], courseId: string): boolean =>
  registrations.some(
    (registration) =>
      registration.courseId === courseId &&
      !isPastCourse(registration.choice) &&
      registration.result === "UNSET" &&
      registration.paymentStatus !== "COVERED_BY_SCHOLARSHIP",
  );

// ---------- Giving ----------

export type GiveInput = {
  studentId: string;
  /** Only for Admins, on the scholarship itself. */
  note: string;
  course:
    | {
        /** Covered at once. */
        registrationId: string;
        /** What the popup said. */
        seen: ApplicationSeen;
        /** The claim it answers, from the claims box. */
        claimId: string | null;
      }
    /** The one they would take next: waits until they register. */
    | { courseId: string };
};

/** `registrationId`: null while it waits, and there is nothing to tell the student. */
export type GiveResult = Result<{ studentId: string; registrationId: string | null; courseNameEn: string }>;

/**
 * An Admin or Super Admin gives a scholarship without an application, or lets the one a student has cover
 * a course they are registered for. Only what the popup said is done, all of it or nothing: which courses
 * can be given is worked out again under the locks, so of everything that happens at the same moment one
 * thing counts, and a student never has two.
 */
export async function giveScholarship(actorId: string, { studentId, note: written, course }: GiveInput): Promise<GiveResult> {
  const actor = await scholarshipsActor(actorId);
  if (!actor.ok) return actor;
  const note = parseGiveNote(written);
  if (!note.ok) return note;
  const by = { staffUserId: actor.value.id, studentId, note: note.value };
  return "registrationId" in course ? coverNow({ ...by, ...course }) : waitForCourse({ ...by, courseId: course.courseId });
}

type By = { staffUserId: string; studentId: string; note: string };

async function coverNow({
  staffUserId,
  studentId,
  note,
  registrationId,
  seen,
  claimId,
}: By & Extract<GiveInput["course"], { registrationId: string }>): Promise<GiveResult> {
  const owner = await db.registration.findUnique({ where: { id: registrationId }, select: { studentId: true } });
  if (owner?.studentId !== studentId) return fail(REGISTRATION_CANCELLED);

  return db.$transaction(async (tx) => {
    if (!(await lockRegistration(tx, registrationId))) return fail(REGISTRATION_CANCELLED);
    await lockStudentStatus(tx, studentId);
    const file = await onFile(tx, studentId);
    const registration = file.registrations.find(({ id }) => id === registrationId)!;
    const courseNameEn = registration.termCourse.course.nameEn;
    if (registration.paymentStatus === "COVERED_BY_SCHOLARSHIP") return fail(await coveredBy(tx, registrationId));
    if (waitingApplication(file, registration.courseId)) return fail(APPLICATION_WAITS);

    const running = await runningScholarship(tx, studentId);
    const changed = [
      claimId && (await claimAnswered(tx, registrationId, claimId)),
      applicationChangedSince(seen, { ...seenNow(registration, running !== null), courseNameEn, termLabel: registration.term.label }),
    ].filter(Boolean);
    if (changed.length > 0) return fail([...changed, CHECK_AGAIN].join(" "));
    if (!canBeCovered(registration)) return fail(PAID);

    const covered = await coverRegistration(tx, {
      registrationId,
      actor: { staffUserId },
      why: claimId ? "claim" : "direct",
      carriedFromId: running?.id,
      note,
    });
    return covered.ok ? ok({ studentId, registrationId, courseNameEn }) : covered;
  });
}

async function coveredBy(tx: Tx, registrationId: string): Promise<string> {
  const { createdAt, grantedBy } = await tx.scholarshipGrant.findUniqueOrThrow({
    where: { registrationId },
    select: { createdAt: true, grantedBy: { select: { name: true } } },
  });
  return alreadyCoveredText({ at: createdAt, by: grantedBy?.name ?? null });
}

/** Why the claim in the box isn't open any more, or null while it is. */
async function claimAnswered(tx: Tx, registrationId: string, claimId: string): Promise<string | null> {
  const claim = await tx.staffFlag.findFirst({
    where: { id: claimId, registrationId, type: "SPONSORSHIP_CLAIM_MISMATCH" },
    select: { resolved: true, resolvedAt: true, resolvedBy: { select: { name: true } } },
  });
  if (claim && !claim.resolved) return null;
  return claimAnsweredText(claim?.resolvedBy && claim.resolvedAt ? { by: claim.resolvedBy.name, at: claim.resolvedAt } : null);
}

/** Nothing is covered yet. The student's own lock keeps a form that is being submitted for them out. */
async function waitForCourse({ staffUserId, studentId, note, courseId }: By & { courseId: string }): Promise<GiveResult> {
  return db.$transaction(async (tx) => {
    if (!(await lockStudentWhole(tx, studentId))) return fail(STUDENT_NOT_FOUND);
    const file = await onFile(tx, studentId);
    const course = file.catalog.find(({ id }) => id === courseId);
    if (!course) return fail(COURSE_NOT_FOUND);
    if (await runningScholarship(tx, studentId)) {
      return fail(`This changed since you opened it. The student has a scholarship by now. ${CHECK_AGAIN}`);
    }
    const registeredIn = file.registrations.find((registration) => registration.courseId === courseId && !isPastCourse(registration.choice));
    const changed = nextChangedSince(course, { next: nextCourse(file), registeredIn: registeredIn?.term.label ?? null });
    if (changed) return fail(`${changed} ${CHECK_AGAIN}`);

    return auditedChangeIn(tx, { staffUserId, action: GIVE_SCHOLARSHIP, entityType: "Student", entityId: studentId }, async () => {
      const grant = await tx.scholarshipGrant.create({
        data: { studentId, courseId, percent: 100, grantedById: staffUserId, note },
        select: { id: true },
      });
      return {
        before: { studentId },
        after: { studentId, grantId: grant.id, course: course.nameEn },
        result: ok({ studentId, registrationId: null, courseNameEn: course.nameEn }),
      };
    });
  });
}

// ---------- Telling the student ----------

/** The last time they were told that this scholarship covers the course: with the message about their application, or with message 4. */
export const toldOfCover = (
  messages: Parameters<typeof lastTold>[0],
  { application, createdAt }: { application: { reviewedAt: Date | null } | null; createdAt: Date },
): Told | null =>
  application ? lastTold(messages, "scholarshipApproved", application.reviewedAt) : lastTold(messages, "scholarshipCovers", createdAt);

/**
 * Message 4 for a course that a scholarship covers, for whoever may give one. null for a course covered by
 * an approved application, which has its own message (`applicationMessage`), and for any other.
 */
export async function coveredMessage(
  actorId: string,
  registrationId: string,
): Promise<(ReadyMessage & { courseNameEn: string; termLabel: string }) | null> {
  if (!(await scholarshipsActor(actorId)).ok) return null;
  const grant = await readAtOnce((tx) =>
    tx.scholarshipGrant.findUnique({
      where: { registrationId },
      select: {
        applicationId: true,
        createdAt: true,
        registration: { select: { ...messageRegistrationSelect, messages: { select: toldMessageSelect } } },
      },
    }),
  );
  if (!grant?.registration || grant.applicationId) return null;
  const { registration, createdAt } = grant;
  if (registration.paymentStatus !== "COVERED_BY_SCHOLARSHIP") return null;
  return {
    ...readyMessage({
      about: { registrationId, receiptId: null, kind: "scholarshipCovers" },
      registration,
      address: null, // it has no link
      told: lastTold(registration.messages, "scholarshipCovers", createdAt),
    }),
    courseNameEn: registration.termCourse.course.nameEn,
    termLabel: registration.term.label,
  };
}
