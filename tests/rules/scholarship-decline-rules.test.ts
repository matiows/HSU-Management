import type { PaymentStatus, ScholarshipStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { isEditTokenActive } from "@/lib/new-student-rules";
import { thanksLines } from "@/lib/payment-rules";
import {
  afterDecline,
  afterDeclineText,
  APPLICATION_BACK,
  applicationCanGoBack,
  applicationChangedSince,
  applicationMessageKind,
  applicationToldText,
  DECLINE_APPLICATION,
  declinePopupText,
  receiptNote,
  toTell,
  type ApplicationSeen,
} from "@/lib/scholarship-review-rules";
import { isMessageKind, messageTexts } from "@/lib/staff-message-texts";
import { formatStudentAuditAction, studentAuditDetail } from "@/lib/student-audit-rules";
import { alreadyToldText, ASKED_TO_PAY, toldOfDeclinedApplication } from "@/lib/student-message-rules";

/** Slice 8 ticket 02: declining an application, and taking that back. */

const day = (date: number, hour = 8) => new Date(Date.UTC(2027, 0, date, hour));
const sent = (kind: string, createdAt: Date, name = "Sara Test") => ({ kind, createdAt, staffUser: { name } });
const PAY = "scholarshipDeclined";
const SENT_ONE = "scholarshipDeclinedWithReceipt";

describe("what follows a decline, by how the payment stands", () => {
  it.each<[string, PaymentStatus, ReturnType<typeof afterDecline>]>([
    ["no receipt", "AWAITING_SCHOLARSHIP", "pay"],
    ["the last receipt was declined", "DECLINED", "pay"],
    ["asked to pay already", "NOT_SUBMITTED", "pay"],
    ["a receipt waits", "PENDING_REVIEW", "review"],
    ["the receipt was approved", "APPROVED", "paid"],
    ["a scholarship covers it: nothing to decline", "COVERED_BY_SCHOLARSHIP", null],
  ])("%s (%s): %s", (_what, status, outcome) => {
    expect(afterDecline(status)).toBe(outcome);
  });

  it("the popup says it before", () => {
    const popup = (paymentStatus: PaymentStatus) => declinePopupText({ paymentStatus, amountDue: 1700 });
    expect(popup("AWAITING_SCHOLARSHIP")).toBe("The student is asked to pay 1,700 birr. Until they send a receipt, they are in “Not paid” in Payment review.");
    expect(popup("DECLINED")).toBe("Their receipt was declined, so the student is asked to pay 1,700 birr. They stay in “Not paid” in Payment review.");
    expect(popup("PENDING_REVIEW")).toBe("The receipt they sent is reviewed as the payment. The student isn't asked to pay again.");
    expect(popup("APPROVED")).toBe("Already paid: nothing to ask for.");
    expect(popup("COVERED_BY_SCHOLARSHIP")).toBeNull();
  });

  it("and the page afterwards, as things stand by then", () => {
    const page = (paymentStatus: PaymentStatus, status: ScholarshipStatus = "DECLINED") => afterDeclineText({ status, paymentStatus, amountDue: 1700 });
    for (const status of ["NOT_SUBMITTED", "DECLINED"] as const) {
      expect(page(status)).toBe("The student still has to pay 1,700 birr. They are in “Not paid” in Payment review.");
    }
    expect(page("PENDING_REVIEW")).toBe("Their receipt is reviewed as the payment.");
    expect(page("APPROVED")).toBe("Already paid: nothing to ask for.");
    expect(page("COVERED_BY_SCHOLARSHIP")).toBeNull();
    // Only about an application that was declined.
    for (const status of ["PENDING", "APPROVED"] as const) expect(page("APPROVED", status)).toBeNull();
  });

  it("the note on their receipt speaks about an approval only while one is possible", () => {
    expect(receiptNote("PENDING", "PENDING_REVIEW", "PENDING")).toBe("If you approve this application, give the money back outside the site.");
    for (const [receipt, payment] of [["PENDING", "PENDING_REVIEW"], ["APPROVED", "APPROVED"], ["DECLINED", "DECLINED"]] as const) {
      expect(receiptNote(receipt, payment, "DECLINED")).toBeNull();
    }
    expect(receiptNote("PENDING", "COVERED_BY_SCHOLARSHIP", "DECLINED")).toBe("Covered by a scholarship. Give the money back outside the site.");
  });
});

describe("“Back to review”", () => {
  it("while it is declined, and not once a scholarship covers the course", () => {
    for (const paymentStatus of ["NOT_SUBMITTED", "PENDING_REVIEW", "APPROVED", "DECLINED"] as const) {
      expect(applicationCanGoBack({ status: "DECLINED", paymentStatus })).toBe(true);
      expect(applicationCanGoBack({ status: "PENDING", paymentStatus })).toBe(false);
    }
    expect(applicationCanGoBack({ status: "DECLINED", paymentStatus: "COVERED_BY_SCHOLARSHIP" })).toBe(false);
    expect(applicationCanGoBack({ status: "APPROVED", paymentStatus: "COVERED_BY_SCHOLARSHIP" })).toBe(false);
  });

  it("says when and by whom the student was told, until they were told that it was approved", () => {
    const first = sent(PAY, day(3));
    expect(toldOfDeclinedApplication([])).toBeNull();
    expect(toldOfDeclinedApplication([sent("paymentDeclined", day(3)), sent("notPaidYet", day(3))])).toBeNull();
    expect(toldOfDeclinedApplication([first])).toEqual({ at: day(3), by: "Sara Test" });
    expect(toldOfDeclinedApplication([sent(SENT_ONE, day(5), "Abel Test"), first])).toEqual({ at: day(5), by: "Abel Test" });
    expect(toldOfDeclinedApplication([first, sent("scholarshipApproved", day(4))])).toBeNull();
    expect(toldOfDeclinedApplication([sent("scholarshipApproved", day(2)), first])).toEqual({ at: day(3), by: "Sara Test" });
    expect(alreadyToldText({ at: day(3), by: "Sara Test" }, "application")).toBe(
      "The student was already told on 3 Jan, by Sara Test, that this application wasn't approved.",
    );
    // On a receipt as before.
    expect(alreadyToldText({ at: day(3), by: "Sara Test" })).toBe("The student was already told on 3 Jan, by Sara Test, that this receipt wasn't accepted.");
  });
});

describe("what the page said, for a decision about money", () => {
  const seen: ApplicationSeen = { termCourseId: "bible@spring", paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1700, receiptId: null, hasScholarship: false };
  const now = { ...seen, courseNameEn: "Bible Study", termLabel: "2026-2027: Spring 1 (1-2/2027)" };

  it("another amount for the same course is said; another term says it all", () => {
    expect(applicationChangedSince(seen, { ...now, amountDue: 1800 })).toBe("This changed since you opened it. The amount due is 1,800 birr now.");
    expect(applicationChangedSince(seen, { ...now, amountDue: 2000, termCourseId: "x" })).toBe(
      "This changed since you opened it. It is for Bible Study, 2026-2027: Spring 1 (1-2/2027) now.",
    );
    expect(applicationChangedSince(seen, { ...now, amountDue: 0, paymentStatus: "COVERED_BY_SCHOLARSHIP" })).toBe(
      "This changed since you opened it. The payment now says: Covered by scholarship.",
    );
  });
});

describe("messages 2 and 3 (approved by the owner, 26 Dec 2026)", () => {
  const facts = {
    name: "Mulu Bekele Ayele",
    courseNameAm: "ሳይንስ እና ሃይማኖት",
    courseNameEn: "Science and Religion",
    termLabel: "2026-2027: Spring 1 (1-2/2027)",
    amountDue: 1600,
    link: "https://college.example/register/payment/s3cret_-x",
    reason: null,
  };

  it("message 2, word for word, with the amount and the link", () => {
    expect(messageTexts(PAY, facts)).toEqual({
      am: {
        subject: "ሳይንስ እና ሃይማኖት · St. Philip College",
        body:
          "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) ያቀረቡት የስኮላርሺፕ ማመልከቻ በዚህ ጊዜ ተቀባይነት አላገኘም። " +
          "ምዝገባዎ እንዲቀጥል 1,600 ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ https://college.example/register/payment/s3cret_-x",
      },
      en: {
        subject: "Science and Religion · St. Philip College",
        body:
          "Hello Mulu Bekele Ayele, your scholarship application for Science and Religion (2026-2027: Spring 1 (1-2/2027)) wasn't approved this time. " +
          "To keep your registration, pay 1,600 birr and upload the receipt screenshot with this link: https://college.example/register/payment/s3cret_-x",
      },
    });
  });

  it("message 3, word for word, without an amount or a link", () => {
    expect(messageTexts(SENT_ONE, facts)).toEqual({
      am: {
        subject: "ሳይንስ እና ሃይማኖት · St. Philip College",
        body:
          "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) ያቀረቡት የስኮላርሺፕ ማመልከቻ በዚህ ጊዜ ተቀባይነት አላገኘም። " +
          "አስቀድመው የላኩት ደረሰኝ እንደ ክፍያዎ ይገመገማል፣ እንደገና መክፈል አያስፈልግዎትም።",
      },
      en: {
        subject: "Science and Religion · St. Philip College",
        body:
          "Hello Mulu Bekele Ayele, your scholarship application for Science and Religion (2026-2027: Spring 1 (1-2/2027)) wasn't approved this time. " +
          "The receipt you already sent will be reviewed as your payment, so you don't need to pay again.",
      },
    });
    expect([PAY, SENT_ONE].every(isMessageKind)).toBe(true);
  });

  it("message 2 asks to pay; message 3 doesn't", () => {
    expect(ASKED_TO_PAY).toContain(PAY);
    expect(ASKED_TO_PAY).not.toContain(SENT_ONE);
  });
});

describe("which message is ready, by how things stand now", () => {
  const reviewedAt = day(3);
  const declined = (paymentStatus: PaymentStatus) => ({ status: "DECLINED", paymentStatus, reviewedAt }) as const;

  it.each<[PaymentStatus, string | null]>([
    ["NOT_SUBMITTED", PAY],
    ["DECLINED", PAY],
    ["PENDING_REVIEW", SENT_ONE],
    ["APPROVED", SENT_ONE],
    ["COVERED_BY_SCHOLARSHIP", null],
  ])("nobody told them yet, %s: %s", (paymentStatus, kind) => {
    expect(applicationMessageKind(declined(paymentStatus))).toBe(kind);
    expect(toTell(declined(paymentStatus), [])).toEqual(kind && { kind, told: null });
    expect(applicationToldText(declined(paymentStatus), [])).toBe(kind && "Not told yet");
  });

  it("told with this message: it stays, to send it again", () => {
    const told = { at: day(4), by: "Sara Test" };
    expect(toTell(declined("NOT_SUBMITTED"), [sent(PAY, day(4))])).toEqual({ kind: PAY, told });
    expect(toTell(declined("PENDING_REVIEW"), [sent(SENT_ONE, day(4))])).toEqual({ kind: SENT_ONE, told });
    expect(applicationToldText(declined("NOT_SUBMITTED"), [sent(PAY, day(4))])).toBe("Message: 4 Jan by Sara Test");
  });

  it("told, and then the payment went on: nothing new to tell, and it still says that they were told", () => {
    // Asked to pay, and then the student sent a receipt; or their receipt was declined later, which has its own message.
    for (const [kind, now] of [[PAY, "PENDING_REVIEW"], [PAY, "APPROVED"], [SENT_ONE, "DECLINED"]] as const) {
      expect(toTell(declined(now), [sent(kind, day(4))])).toBeNull();
      expect(applicationToldText(declined(now), [sent(kind, day(4))])).toBe("Message: 4 Jan by Sara Test");
    }
    // Covered by a scholarship since: they were told of the decline all the same.
    expect(applicationToldText(declined("COVERED_BY_SCHOLARSHIP"), [sent(PAY, day(4))])).toBe("Message: 4 Jan by Sara Test");
  });

  it("a new decision starts over: a message about an earlier one doesn't count", () => {
    const before = [sent(PAY, day(2)), sent(SENT_ONE, day(2))];
    expect(toTell(declined("NOT_SUBMITTED"), before)).toEqual({ kind: PAY, told: null });
    expect(applicationToldText(declined("NOT_SUBMITTED"), before)).toBe("Not told yet");
    const waits = { status: "PENDING", paymentStatus: "AWAITING_SCHOLARSHIP", reviewedAt: null } as const;
    expect(toTell(waits, before)).toBeNull();
    expect(applicationToldText(waits, before)).toBeNull();
    const approved = { status: "APPROVED", paymentStatus: "COVERED_BY_SCHOLARSHIP", reviewedAt } as const;
    expect(toTell(approved, [sent(PAY, day(4))])).toEqual({ kind: "scholarshipApproved", told: null });
    expect(applicationToldText(approved, [sent(PAY, day(4))])).toBe("Not told yet");
  });
});

describe("the student's edit link", () => {
  const now = new Date("2026-11-15T12:00:00.000Z");
  const link = { editToken: "secret", editTokenExpiresAt: new Date("2026-11-17T12:00:00.000Z"), enrolledOnHsuAt: null };
  const active = (paymentStatus: PaymentStatus, ...statuses: ScholarshipStatus[]) =>
    isEditTokenActive({ ...link, paymentStatus, scholarshipApplications: statuses.map((status) => ({ status })), grant: null }, now);

  it("ends with a decision, whatever the payment says, and works again once the application waits again", () => {
    for (const paymentStatus of ["NOT_SUBMITTED", "PENDING_REVIEW", "DECLINED", "AWAITING_SCHOLARSHIP"] as const) {
      expect(active(paymentStatus, "DECLINED")).toBe(false);
      expect(active(paymentStatus, "APPROVED")).toBe(false);
      expect(active(paymentStatus, "PENDING")).toBe(true);
      expect(active(paymentStatus)).toBe(true);
    }
  });
});

describe("the thank-you page", () => {
  const lines = (paymentStatus: PaymentStatus, status: ScholarshipStatus, link = false) =>
    thanksLines({
      paymentStatus,
      wantsScholarship: true,
      claimsSponsorship: false,
      paymentToken: link ? "secret" : null,
      claimOpen: false,
      scholarshipApplications: [{ status }],
    });

  it("after a decline it speaks about the payment only", () => {
    expect(lines("NOT_SUBMITTED", "DECLINED", true)).toEqual(["unpaid"]);
    expect(lines("PENDING_REVIEW", "DECLINED")).toEqual(["receipt"]);
    expect(lines("DECLINED", "DECLINED", true)).toEqual(["declined"]);
    expect(lines("APPROVED", "DECLINED")).toEqual(["confirmed"]);
  });

  it.each<ScholarshipStatus>(["PENDING", "APPROVED"])("an application that is %s: as before", (status) => {
    expect(lines("AWAITING_SCHOLARSHIP", status)).toEqual(["scholarship"]);
    // Back to review after a decline: the link was made, and nothing of it shows.
    expect(lines("AWAITING_SCHOLARSHIP", status, true)).toEqual(["scholarship"]);
    expect(lines("PENDING_REVIEW", status)).toEqual(["both"]);
    expect(lines("DECLINED", status, true)).toEqual(["declined", "scholarship"]);
    expect(lines("APPROVED", status)).toEqual(["confirmed", "scholarship"]);
  });
});

describe("the change history", () => {
  it("says what was done and for which course, and never what the student wrote", () => {
    expect(formatStudentAuditAction(DECLINE_APPLICATION)).toBe("Declined a scholarship application");
    expect(formatStudentAuditAction(APPLICATION_BACK)).toBe("Put a scholarship application back to review");
    for (const action of [DECLINE_APPLICATION, APPLICATION_BACK]) {
      expect(studentAuditDetail(action, { course: "Bible Study", term: "Spring 1", answers: "private" })).toBe("Bible Study · Spring 1");
      for (const odd of [null, "text", {}]) expect(studentAuditDetail(action, odd)).toBeNull();
    }
  });

  it("the names in the history are fixed", () => {
    expect([DECLINE_APPLICATION, APPLICATION_BACK]).toEqual(["registration.declineApplication", "registration.applicationBackToReview"]);
  });
});
