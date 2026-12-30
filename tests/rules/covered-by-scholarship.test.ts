import type { PaymentStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { alsoDeleted, changedSince as cancelChangedSince, whyNotCancelled, type CancelSeen, type CancelStanding } from "@/lib/cancel-rules";
import {
  amountAfterChange,
  amountText,
  changedSince as courseChangedSince,
  feesAfterChange,
  type ChangeSeen,
} from "@/lib/course-change-rules";
import { isEditTokenActive } from "@/lib/new-student-rules";
import {
  canBeUndone,
  canGoBackToReview,
  claimOpenForStudent,
  coveredReceiptText,
  historyPaymentState,
  PAYMENT_STATE_LABELS,
  paymentPageState,
  paymentState,
  receiptStatusLabel,
  statusForStudent,
  takesReceipt,
  thanksLines,
} from "@/lib/payment-rules";
import { studentAuditDetail } from "@/lib/student-audit-rules";
import { claimNeedsPaymentLink, claimPaymentLines } from "@/lib/student-page-rules";
import { statusAfterUndo, statusAfterUndoText } from "@/lib/undo-rules";

/**
 * Slice 8 ticket 01: "Covered by scholarship" is a payment state of its own. One test for every rule
 * that looks at the payment state, so none of them takes it for "Paid" or for "Not paid" by accident.
 */

const COVERED = "COVERED_BY_SCHOLARSHIP";

describe("for staff", () => {
  it("has its own words, not “Paid”", () => {
    expect(paymentState(COVERED)).toBe("COVERED");
    expect(PAYMENT_STATE_LABELS.COVERED).toBe("Covered by scholarship");
    expect(historyPaymentState({ choice: "NEXT_COURSE", paymentStatus: COVERED })).toBe("COVERED");
  });

  it("a claim on a covered course isn't on hold, needs no payment link, and nobody paid", () => {
    expect(claimNeedsPaymentLink("COVERED")).toBe(false);
    expect(claimPaymentLines("COVERED")).toEqual({
      receipt: "Covered by scholarship",
      hold: "Not on hold: a scholarship covers the course",
      onHold: false,
    });
  });
});

describe("a receipt of a covered course", () => {
  it("can't be taken back to review, and its approval can't be undone", () => {
    expect(canGoBackToReview({ status: "DECLINED", newest: true, paymentStatus: COVERED })).toBe(false);
    expect(canBeUndone({ status: "APPROVED", newest: true, paymentStatus: COVERED })).toBe(false);
  });

  it("doesn't wait for review any more; a reviewed one still says how it was reviewed", () => {
    expect(receiptStatusLabel({ status: "PENDING", paymentStatus: COVERED })).toBe("Covered by scholarship");
    expect(receiptStatusLabel({ status: "PENDING", paymentStatus: "PENDING_REVIEW" })).toBe("To review");
    expect(receiptStatusLabel({ status: "APPROVED", paymentStatus: COVERED })).toBe("Approved");
    expect(receiptStatusLabel({ status: "DECLINED", paymentStatus: COVERED })).toBe("Declined");
  });

  it("its page says that the money goes back; after a decline nobody knows whether any came in", () => {
    const giveBack = "Covered by a scholarship. Give the money back outside the site.";
    expect(coveredReceiptText("PENDING")).toBe(giveBack);
    expect(coveredReceiptText("APPROVED")).toBe(giveBack);
    expect(coveredReceiptText("DECLINED")).toBe("Covered by a scholarship. If money came in, give it back outside the site.");
  });
});

describe("what the student sees", () => {
  const thanks = (paymentStatus: PaymentStatus, link = false) =>
    thanksLines({
      paymentStatus,
      wantsScholarship: true,
      scholarshipApplications: [{ status: "APPROVED" }],
      claimsSponsorship: false,
      paymentToken: link ? "secret" : null,
      claimOpen: false,
    });

  it("never “Your payment is confirmed” for a scholarship, also when nobody knows how it stood before", () => {
    expect(thanks(COVERED)).toEqual(["scholarship"]);
    expect(thanks(COVERED, true)).toEqual(["scholarship"]);
  });

  it.each<PaymentStatus>(["AWAITING_SCHOLARSHIP", "PENDING_REVIEW", "APPROVED", "DECLINED", "NOT_SUBMITTED"])(
    "goes by how it stood before (%s): the same lines and the same payment page",
    (before) => {
      const status = statusForStudent({ paymentStatus: COVERED, grant: { paymentStatusBefore: before } });
      expect(status).toBe(before);
      expect(thanks(status, true)).toEqual(thanks(before, true));
      expect(paymentPageState(status)).toBe(paymentPageState(before));
    },
  );

  it("goes by the registration itself while nothing covers it, also when a scholarship did before", () => {
    expect(statusForStudent({ paymentStatus: "PENDING_REVIEW", grant: null })).toBe("PENDING_REVIEW");
    expect(statusForStudent({ paymentStatus: "APPROVED", grant: { paymentStatusBefore: "DECLINED" } })).toBe("APPROVED");
    expect(statusForStudent({ paymentStatus: COVERED, grant: null })).toBe(COVERED);
    expect(statusForStudent({ paymentStatus: COVERED, grant: { paymentStatusBefore: null } })).toBe(COVERED);
  });

  it("“We'll check your scholarship” stays when the scholarship answered the claim, and stays away when somebody did before", () => {
    const covered = new Date("2027-01-03T13:05:00.123Z");
    const claim = { type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: true, resolvedAt: covered } as const;
    const registration = { paymentStatus: COVERED, grant: { createdAt: covered } } as const;
    expect(claimOpenForStudent({ ...registration, flags: [claim] })).toBe(true);
    expect(claimOpenForStudent({ ...registration, flags: [{ ...claim, resolvedAt: new Date("2027-01-03T13:05:00.122Z") }] })).toBe(false);
    expect(claimOpenForStudent({ ...registration, flags: [{ ...claim, type: "RESULT_CONFLICT" }] })).toBe(false);
    expect(claimOpenForStudent({ ...registration, flags: [] })).toBe(false);
    // Without a scholarship it goes by the claim alone.
    const uncovered = { paymentStatus: "DECLINED", grant: null } as const;
    expect(claimOpenForStudent({ ...uncovered, flags: [claim] })).toBe(false);
    expect(claimOpenForStudent({ ...uncovered, flags: [{ ...claim, resolved: false, resolvedAt: null }] })).toBe(true);
  });

  it("no receipt is taken", () => {
    expect(takesReceipt(COVERED)).toBe(false);
  });

  it("the edit link has ended once an Admin covered it, as after an approved receipt", () => {
    const now = new Date("2026-11-15T12:00:00.000Z");
    const link = { editToken: "secret", editTokenExpiresAt: new Date("2026-11-17T12:00:00.000Z"), enrolledOnHsuAt: null, scholarshipApplications: [], grant: null };
    expect(isEditTokenActive({ ...link, paymentStatus: COVERED, grant: { grantedById: "admin" } }, now)).toBe(false);
    expect(isEditTokenActive({ ...link, paymentStatus: "AWAITING_SCHOLARSHIP" }, now)).toBe(true);
  });
});

describe("another course or term", () => {
  const covered = { termId: "running", paymentStatus: COVERED, feeAmount: 1700, amountDue: 0 } as const;
  const seen: ChangeSeen = { termCourseId: "bible@running", enrolled: false, paid: false, covered: true, amountDue: 0 };
  const place = { courseNameEn: "Bible Study", termLabel: "Term running" };

  it("nothing is due, whatever the new term costs; the full fee beside it is that term's", () => {
    for (const [term, feeAmount] of [[{ id: "running", fee: 1900 }, 1700], [{ id: "coming", fee: 2000 }, 2000]] as const) {
      expect(feesAfterChange(covered, term)).toEqual({ feeAmount, amountDue: 0 });
      expect(amountAfterChange({ termId: "running", seen }, term)).toBe(0);
    }
  });

  it("the popup says that it stays covered, not that it stays paid", () => {
    expect(amountText(seen, 0)).toBe("It stays covered by the scholarship. Nothing is due.");
  });

  it("covered while the popup was open: one sentence about it, and none about a payment", () => {
    const before = { ...seen, covered: false, amountDue: 1700 };
    expect(courseChangedSince(before, { ...seen, ...place })).toBe("This registration changed. A scholarship covers the course now.");
    expect(courseChangedSince({ ...before, paid: true }, { ...seen, ...place })).toBe("This registration changed. A scholarship covers the course now.");
    expect(courseChangedSince(seen, { ...before, ...place })).toBe(
      "This registration changed. The scholarship doesn't cover the course any more. The amount due is 1,700 birr now.",
    );
    expect(courseChangedSince(seen, { ...seen, ...place })).toBeNull();
  });
});

describe("cancelling a covered course (spec 9: allowed)", () => {
  const standing = (over: Partial<CancelStanding> = {}): CancelStanding => ({
    choice: "NEXT_COURSE",
    paymentStatus: COVERED,
    result: "UNSET",
    receipts: [],
    lateSubmissions: 0,
    ...over,
  });

  it("also with a receipt: nobody can approve or decline it any more, so it can't be in the way", () => {
    for (const receipts of [[], ["DECLINED"], ["PENDING"], ["APPROVED"], ["DECLINED", "PENDING"]] as const) {
      expect(whyNotCancelled(standing({ receipts }))).toBeNull();
    }
  });

  it("not with a result or late work", () => {
    expect(whyNotCancelled(standing({ result: "PASSED" }))).toBe("This course already has a result: Passed. Cancelling would erase it.");
    expect(whyNotCancelled(standing({ lateSubmissions: 1 }))).toContain("already sent late work");
  });

  const says = (over: Partial<CancelSeen> & { scholarshipEnded?: boolean } = {}) =>
    alsoDeleted({ declinedReceipts: 0, moneyReceipts: 0, hasApplication: true, covered: true, ...over });

  it("the popup says that the scholarship stays, and that money goes back first", () => {
    expect(says()).toEqual(["Their scholarship application is deleted too.", "The scholarship itself stays."]);
    expect(says({ moneyReceipts: 1, declinedReceipts: 1 })).toEqual([
      "Their receipt is deleted too. Give the money back outside the site first.",
      "Their declined receipt is deleted too.",
      "Their scholarship application is deleted too.",
      "The scholarship itself stays.",
    ]);
  });

  it("nor that it stays once it ended", () => {
    expect(says({ scholarshipEnded: true })).toEqual(["Their scholarship application is deleted too.", "The scholarship itself has ended already."]);
    expect(says({ covered: false, scholarshipEnded: true })).toEqual(["Their scholarship application is deleted too."]);
  });

  it("covered while the popup was open: nothing is cancelled before staff have read that", () => {
    const seen: CancelSeen = { termCourseId: "a", enrolled: false, declinedReceipts: 0, moneyReceipts: 0, hasApplication: true, covered: false };
    const now = { ...seen, courseNameEn: "Bible Study", termLabel: "Term running" };
    expect(cancelChangedSince(seen, now)).toBeNull();
    expect(cancelChangedSince(seen, { ...now, covered: true })).toBe("This registration changed. A scholarship covers the course now.");
    expect(cancelChangedSince({ ...seen, covered: true }, now)).toBe("This registration changed. The scholarship doesn't cover the course any more.");
    expect(cancelChangedSince({ ...seen, covered: true }, { ...now, covered: true, moneyReceipts: 1 })).toBe(
      "This registration changed. Their receipts were reviewed or sent meanwhile.",
    );
  });

  it("the change history says how it stood", () => {
    const before = { course: "Bible Study", term: "Spring 1", paymentStatus: COVERED, receipts: 1, enrolledOnHsuAt: null };
    expect(studentAuditDetail("registration.staffCancel", { reason: "Moved away." }, before)).toBe(
      "Bible Study · Spring 1\nReason: Moved away.\nCovered by scholarship · 1 receipt deleted",
    );
  });
});

describe("undoing the approval of another payment", () => {
  const facts = { now: "ACTIVE", before: "PROSPECTIVE", setSince: false, paidSince: false } as const;

  it("the student stays Active when a scholarship covered another course since", () => {
    const status = statusAfterUndo({ ...facts, coveredSince: true });
    expect(status).toEqual({ from: "ACTIVE", to: "ACTIVE", why: "COVERED_SINCE" });
    expect(statusAfterUndoText(status)).toBe(
      "The student's status stays Active, because a scholarship covered another course of theirs after the approval.",
    );
  });

  it("goes back without one", () => {
    expect(statusAfterUndo({ ...facts, coveredSince: false })).toEqual({ from: "ACTIVE", to: "PROSPECTIVE", why: null });
  });
});
