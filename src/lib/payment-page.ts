import { auditedLabeledChangeIn } from "@/lib/audit";
import { db, readAtOnce } from "@/lib/db";
import { fullStudentName } from "@/lib/existing-student-rules";
import { paymentPageState, statusForStudent, takesReceipt, type PaymentPageState } from "@/lib/payment-rules";
import {
  activeBankExists,
  createReceiptRows,
  lockRegistration,
  receiptUploadError,
  removeStoredObjects,
  supportContacts,
  type ReceiptUploadInput,
  type SupportContacts,
} from "@/lib/registration-submit";
import { promoteTempReceipt } from "@/lib/storage";
import { registeredTermStart, type TermStartInfo } from "@/lib/term-rules";

// The student's payment page (Slice 7): `/register/payment/{Registration.paymentToken}`, without
// signing in. Whoever has the address sees the name, term, course and amount, so nothing more is shown.

/** Actor in the change history. */
const PAYMENT_PAGE_ACTOR_LABEL = "Payment page";

async function loadByToken(token: string) {
  if (!token) return null;
  return readAtOnce((tx) =>
    tx.registration.findUnique({
      where: { paymentToken: token },
      select: {
        id: true,
        studentId: true,
        paymentStatus: true,
        amountDue: true,
        feeAmount: true,
        grant: { select: { paymentStatusBefore: true } },
        student: { select: { firstName: true, middleName: true, lastName: true } },
        term: { select: { label: true, startsOn: true, endsOn: true } },
        termCourse: { select: { course: { select: { code: true, nameAm: true, nameEn: true } } } },
      },
    }),
  );
}

export type PaymentPageView =
  | {
      status: PaymentPageState;
      summary: { fullName: string; termLabel: string; courseNameAm: string; courseNameEn: string };
      /** When the term starts or started; null once it is over. */
      termStart: TermStartInfo | null;
      amountDue: number;
      contacts: SupportContacts;
    }
  | { status: "missing"; contacts: SupportContacts };

export async function getPaymentPage(token: string, now = new Date()): Promise<PaymentPageView> {
  const [contacts, registration] = await Promise.all([supportContacts(), loadByToken(token)]);
  if (!registration) return { status: "missing", contacts };
  const { course } = registration.termCourse;
  const status = statusForStudent(registration);
  return {
    status: paymentPageState(status),
    summary: {
      fullName: fullStudentName(registration.student),
      termLabel: registration.term.label,
      courseNameAm: course.nameAm,
      courseNameEn: course.nameEn,
    },
    termStart: registeredTermStart(registration.term, now),
    // A page that reads as before the scholarship also names the amount from before it.
    amountDue: status === registration.paymentStatus ? registration.amountDue : registration.feeAmount,
    contacts,
  };
}

export type PaymentReceiptInput = ReceiptUploadInput & { bankAccountId?: string | null };

/** `CLOSED`: no receipt is taken (any more); the page itself says how it stands. */
export type PaymentReceiptResult = { ok: true } | { ok: false; code: "CLOSED" | "VALIDATION" };

/**
 * The student sends a receipt. It is stored only while the registration still waits for payment,
 * checked again under the registration's lock, so of two sends one counts. A refused one leaves no
 * file behind.
 */
export async function submitPaymentReceipt(
  token: string,
  input: PaymentReceiptInput,
  now = new Date(),
): Promise<PaymentReceiptResult> {
  const invalid = { ok: false, code: "VALIDATION" } satisfies PaymentReceiptResult;
  const closed = { ok: false, code: "CLOSED" } satisfies PaymentReceiptResult;

  const tempPath = input.tempReceiptPath?.trim();
  if (!tempPath || receiptUploadError(input)) return invalid;

  const registration = await loadByToken(token);
  if (!registration || !takesReceipt(registration.paymentStatus)) {
    await removeStoredObjects([tempPath]);
    return closed;
  }
  const bankAccountId = input.bankAccountId || null;
  if (bankAccountId && !(await activeBankExists(bankAccountId))) return invalid;

  const { id: registrationId, studentId, student, term, termCourse } = registration;
  const promoted = await promoteTempReceipt({
    tempPath,
    originalName: input.originalReceiptName!.trim(),
    mimeType: input.receiptMimeType!.trim(),
    studentId,
    ...student,
    termLabel: term.label,
    courseCode: termCourse.course.code,
    at: now,
  });
  if (!promoted.ok) {
    // The same upload sent twice at once: the other one has it.
    const current = await loadByToken(token);
    if (current && takesReceipt(current.paymentStatus)) return invalid;
    await removeStoredObjects([tempPath]);
    return closed;
  }
  const file = promoted.value;

  let stored: boolean;
  try {
    stored = await db.$transaction(async (tx) => {
      const locked = await lockRegistration(tx, registrationId);
      if (!locked || !takesReceipt(locked.paymentStatus)) return false;
      await auditedLabeledChangeIn(
        tx,
        {
          actorLabel: PAYMENT_PAGE_ACTOR_LABEL,
          action: "registration.paymentPage.receipt",
          entityType: "Registration",
          entityId: registrationId,
        },
        async () => {
          const payment = await createReceiptRows(tx, {
            file,
            studentId,
            registrationId,
            bankAccountId,
            amountExpected: locked.amountDue,
          });
          await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: "PENDING_REVIEW" } });
          return {
            before: { studentId, paymentStatus: locked.paymentStatus },
            after: { studentId, paymentId: payment.id, paymentStatus: "PENDING_REVIEW" },
            result: undefined,
          };
        },
      );
      return true;
    });
  } catch (error) {
    // A connection lost at the last moment can hide that the receipt was saved: then keep its file.
    const saved = await db.storedFile.count({ where: { path: file.path } }).catch(() => 1);
    if (saved === 0) await removeStoredObjects([file.path]);
    throw error;
  }
  if (!stored) {
    await removeStoredObjects([file.path]);
    return closed;
  }
  return { ok: true };
}
