import type { CourseResult, Prisma } from "@prisma/client";
import { paymentsActor } from "@/lib/admin-actor";
import { db, readAtOnce } from "@/lib/db";
import { PAST_COURSE, paymentState, type PaymentState } from "@/lib/payment-rules";
import { cancelOffer, cancelSelect, deletableWith, type CancelOffer } from "@/lib/registration-cancel";
import { formatStudentName } from "@/lib/student-directory-rules";
import { ASKED_TO_PAY, lastTold, NOT_TOLD, receiptToldText, toldText, type ReadyMessage } from "@/lib/student-message-rules";
import { messageRegistrationSelect, readyMessage, receiptMessage, toldMessageSelect } from "@/lib/student-messages";

// The tab "Not paid" in Payment review (Slice 7): students who were asked to pay and still have to.
// Staff remind them, or cancel the registration (`registration-cancel.ts`).

export const NOT_PAID_PAGE_SIZE = 50;

/**
 * The receipt was declined, or the payment link was sent. Decided by the registration alone, so a new
 * receipt, an approval or a scholarship takes them off. A finished course stays until it is paid.
 */
const NOT_PAID = {
  choice: { notIn: [...PAST_COURSE] },
  OR: [{ paymentStatus: "DECLINED" }, { paymentStatus: "NOT_SUBMITTED", paymentToken: { not: null } }],
} satisfies Prisma.RegistrationWhereInput;

/** History entries that ask a student to pay. The last one says since when they have waited. */
const LINK_SENT: string[] = ["registration.sendPaymentLink"];

const NEWEST_FIRST = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.PaymentSubmissionOrderByWithRelationInput[];

const rowSelect = {
  ...cancelSelect,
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

export async function countNotPaid(): Promise<number> {
  return db.registration.count({ where: NOT_PAID });
}

/**
 * Since when each of them has waited: the decline of the last receipt, or when the payment link was
 * sent. Neither is on the registration, so this reads the receipt and the history entry of the link.
 */
async function waitingSince(tx: Prisma.TransactionClient): Promise<{ id: string; since: Date }[]> {
  const registrations = await tx.registration.findMany({
    where: NOT_PAID,
    select: {
      id: true,
      createdAt: true,
      paymentStatus: true,
      payments: { select: { reviewedAt: true }, orderBy: NEWEST_FIRST, take: 1 },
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
    .map(({ id, createdAt, payments }) => ({ id, since: sentAt.get(id) ?? payments[0]?.reviewedAt ?? createdAt }))
    .sort((a, b) => a.since.getTime() - b.since.getTime() || (a.id < b.id ? -1 : 1));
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
        // After a decline as in "Reviewed": about that receipt, since it was declined.
        told:
          (paymentStatus === "DECLINED"
            ? last && receiptToldText({ ...last, newest: true, paymentStatus }, last.messages)
            : toldText(lastTold(messages, ASKED_TO_PAY))) ?? NOT_TOLD,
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
        payments: { select: { id: true }, orderBy: NEWEST_FIRST, take: 1 },
      },
    }),
  );
  if (!registration) return null;
  if (registration.paymentStatus === "DECLINED") {
    const [last] = registration.payments;
    return last ? receiptMessage(actorId, last.id, address) : null;
  }
  return readyMessage({
    about: { registrationId, receiptId: null, kind: "notPaidYet" },
    registration,
    address,
    told: lastTold(registration.messages, ASKED_TO_PAY),
  });
}
