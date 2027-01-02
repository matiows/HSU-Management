import type { CourseResult, Prisma, ScholarshipStatus } from "@prisma/client";
import { paymentsActor } from "@/lib/admin-actor";
import { readAtOnce } from "@/lib/db";
import type { Waiting } from "@/lib/home-rules";
import { PAST_COURSE, paymentState, type PaymentState } from "@/lib/payment-rules";
import { cancelOffer, cancelSelect, deletableWith, type CancelOffer } from "@/lib/registration-cancel";
import { DECLINE_APPLICATION } from "@/lib/scholarship-review-rules";
import { formatStudentName } from "@/lib/student-directory-rules";
import { ASKED_TO_PAY, lastTold, NOT_TOLD, receiptToldText, toldText, type ReadyMessage } from "@/lib/student-message-rules";
import { messageRegistrationSelect, readyMessage, receiptMessage, toldMessageSelect } from "@/lib/student-messages";

// The tab "Not paid" in Payment review (Slice 7): students who were asked to pay and still have to.
// Staff remind them, or cancel the registration (`registration-cancel.ts`).

export const NOT_PAID_PAGE_SIZE = 50;

/**
 * The receipt was declined, the payment link was sent, or the scholarship application was declined.
 * Decided by the registration alone, so a new receipt, an approval or a scholarship takes them off. A
 * finished course stays until it is paid.
 */
const NOT_PAID = {
  choice: { notIn: [...PAST_COURSE] },
  OR: [{ paymentStatus: "DECLINED" }, { paymentStatus: "NOT_SUBMITTED", paymentToken: { not: null } }],
} satisfies Prisma.RegistrationWhereInput;

/** History entries that ask a student without a receipt to pay. The last one says since when they have waited. */
const LINK_SENT: string[] = ["registration.sendPaymentLink", DECLINE_APPLICATION];

const NEWEST_FIRST = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.PaymentSubmissionOrderByWithRelationInput[];

/** Never the answers: they are private. */
const applicationsSelect = { id: true, status: true, reviewedAt: true } satisfies Prisma.ScholarshipApplicationSelect;

type AskedToPay = {
  payments: { reviewedAt: Date | null }[];
  scholarshipApplications: { status: ScholarshipStatus; reviewedAt: Date | null }[];
};

/**
 * When the scholarship application was declined, if that asked them to pay after the decline of their last
 * receipt; else null. What they were told before it doesn't count.
 */
function declinedSince({ payments: [last], scholarshipApplications }: AskedToPay): Date | null {
  const declined = scholarshipApplications.find(({ status }) => status === "DECLINED")?.reviewedAt;
  return declined && !(last?.reviewedAt && last.reviewedAt > declined) ? declined : null;
}

const rowSelect = {
  ...cancelSelect,
  scholarshipApplications: { select: applicationsSelect },
  student: { select: { title: true, firstName: true, middleName: true, lastName: true } },
  messages: { select: toldMessageSelect },
} satisfies Prisma.RegistrationSelect;

export type NotPaidRow = {
  registrationId: string;
  studentId: string;
  studentName: string;
  courseNameEn: string;
  termLabel: string;
  paymentState: PaymentState;
  waitingSince: Date;
  enrolled: boolean;
  /** Once there is one, the course is finished and the registration can't be cancelled. */
  result: CourseResult;
  /** "Not told yet" or "Message: 3 Jan by …". */
  told: string;
  cancel: CancelOffer | null;
};

/**
 * Since when each of them has waited: the decline of the last receipt or of the scholarship application,
 * whichever came last, or when the payment link was sent. None is on the registration, so this reads the
 * receipt, the application and the history entry of the link.
 */
async function waitingSince(tx: Prisma.TransactionClient): Promise<{ id: string; since: Date }[]> {
  const registrations = await tx.registration.findMany({
    where: NOT_PAID,
    select: {
      id: true,
      createdAt: true,
      paymentStatus: true,
      payments: { select: { reviewedAt: true }, orderBy: NEWEST_FIRST, take: 1 },
      scholarshipApplications: { select: applicationsSelect },
    },
  });
  const linked = registrations.filter(({ paymentStatus }) => paymentStatus === "NOT_SUBMITTED").map(({ id }) => id);
  const sent = await tx.auditEntry.groupBy({
    by: ["entityId"],
    where: { entityType: "Registration", action: { in: LINK_SENT }, entityId: { in: linked } },
    _max: { createdAt: true },
  });
  const sentAt = new Map(sent.map(({ entityId, _max }) => [entityId, _max.createdAt]));
  return registrations
    .map(({ id, createdAt, ...asked }) => ({
      id,
      since: sentAt.get(id) ?? declinedSince(asked) ?? asked.payments[0]?.reviewedAt ?? createdAt,
    }))
    .sort((a, b) => a.since.getTime() - b.since.getTime() || (a.id < b.id ? -1 : 1));
}

/** How many `listNotPaid` lists, and since when the one who waits longest was asked to pay. */
export async function studentsNotPaid(tx: Prisma.TransactionClient): Promise<Waiting> {
  const everyone = await waitingSince(tx);
  return { count: everyone.length, oldest: everyone[0]?.since ?? null };
}

export async function countNotPaid(): Promise<number> {
  return (await readAtOnce(studentsNotPaid)).count;
}

/** Who still has to pay, the longest wait first. `withDelete`: also says whose student could be deleted, for Admins. */
export async function listNotPaid(page = 1, { withDelete = false } = {}) {
  return readAtOnce(async (tx) => {
    const everyone = await waitingSince(tx);
    const total = everyone.length;
    const pageCount = Math.max(1, Math.ceil(total / NOT_PAID_PAGE_SIZE));
    const safePage = Math.min(Math.max(1, page), pageCount);
    const shown = everyone.slice((safePage - 1) * NOT_PAID_PAGE_SIZE, safePage * NOT_PAID_PAGE_SIZE);
    const registrations = await tx.registration.findMany({
      where: { id: { in: shown.map(({ id }) => id) } },
      select: {
        ...rowSelect,
        payments: {
          select: { id: true, status: true, reviewedAt: true, messages: { select: toldMessageSelect } },
          orderBy: NEWEST_FIRST,
        },
      },
    });
    const byId = new Map(registrations.map((registration) => [registration.id, registration]));
    const deletable = withDelete ? await deletableWith(tx, registrations) : new Set<string>();
    const rows = shown.map(({ id, since }): NotPaidRow => {
      const registration = byId.get(id)!;
      const { paymentStatus, payments, messages } = registration;
      const [last] = payments;
      const declined = declinedSince(registration);
      return {
        registrationId: id,
        studentId: registration.studentId,
        studentName: formatStudentName(registration.student),
        courseNameEn: registration.termCourse.course.nameEn,
        termLabel: registration.term.label,
        paymentState: paymentState(paymentStatus),
        waitingSince: since,
        enrolled: registration.enrolledOnHsuAt !== null,
        result: registration.result,
        // After a declined receipt as in "Reviewed": about that receipt, since it was declined.
        told:
          (paymentStatus === "DECLINED" && !declined
            ? last && receiptToldText({ ...last, newest: true, paymentStatus }, last.messages)
            : toldText(lastTold(messages, ASKED_TO_PAY, declined))) ?? NOT_TOLD,
        cancel: cancelOffer(registration, deletable),
      };
    });
    return { rows, total, page: safePage, pageSize: NOT_PAID_PAGE_SIZE, pageCount };
  });
}

/**
 * "Send payment link": message 2 for the receipt that was declined, or message 3 for somebody who was
 * sent the link; null for anyone who isn't in the list, and for staff who don't review payments.
 */
export async function notPaidMessage(actorId: string, registrationId: string, address: string): Promise<ReadyMessage | null> {
  if (!(await paymentsActor(actorId)).ok) return null;
  const registration = await readAtOnce((tx) =>
    tx.registration.findFirst({
      where: { id: registrationId, ...NOT_PAID },
      select: {
        ...messageRegistrationSelect,
        messages: { select: toldMessageSelect },
        payments: { select: { id: true, reviewedAt: true }, orderBy: NEWEST_FIRST, take: 1 },
        scholarshipApplications: { select: applicationsSelect },
      },
    }),
  );
  if (!registration) return null;
  const declined = declinedSince(registration);
  const told = lastTold(registration.messages, ASKED_TO_PAY, declined);
  if (registration.paymentStatus === "DECLINED") {
    const [last] = registration.payments;
    const message = last ? await receiptMessage(actorId, last.id, address) : null;
    return message && declined ? { ...message, told } : message;
  }
  return readyMessage({
    about: { registrationId, receiptId: null, kind: "notPaidYet" },
    registration,
    address,
    told,
  });
}
