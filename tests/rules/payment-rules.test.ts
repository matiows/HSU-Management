import type { PaymentStatus, RegistrationChoice } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  alreadyReviewedText,
  bankText,
  canGoBackToReview,
  countsAsReceipt,
  historyPaymentState,
  PAYMENT_STATE_LABELS,
  paymentPageState,
  paymentState,
  reviewedText,
  reviewWait,
  takesReceipt,
  thanksLines,
  tookCourse,
  waitedText,
} from "@/lib/payment-rules";

/** Slice 7 ticket 01: where a payment stands, and the words for it. */

describe("payment state of a registration", () => {
  it.each<[PaymentStatus, string]>([
    ["APPROVED", "Paid"],
    ["PENDING_REVIEW", "Receipt to review"],
    ["DECLINED", "Receipt declined"],
    ["NOT_SUBMITTED", "Not paid"],
    ["AWAITING_SCHOLARSHIP", "Waiting for scholarship"],
    ["COVERED_BY_SCHOLARSHIP", "Covered by scholarship"],
  ])("%s reads %s", (status, label) => {
    expect(PAYMENT_STATE_LABELS[paymentState(status)]).toBe(label);
  });

  it.each<RegistrationChoice>(["STAFF_SELECTED", "IMPORTED_HISTORY"])(
    "a past course (%s) shows none, whatever its payment status",
    (choice) => {
      expect(historyPaymentState({ choice, paymentStatus: "NOT_SUBMITTED" })).toBeNull();
      expect(historyPaymentState({ choice, paymentStatus: "APPROVED" })).toBeNull();
    },
  );

  it.each<RegistrationChoice>(["NEW_STUDENT", "NEXT_COURSE", "RETAKE", "CONTINUE_AFTER_FAIL"])(
    "a registration made on a student form (%s) shows its state",
    (choice) => {
      expect(historyPaymentState({ choice, paymentStatus: "NOT_SUBMITTED" })).toBe("NOT_PAID");
      expect(historyPaymentState({ choice, paymentStatus: "APPROVED" })).toBe("PAID");
    },
  );
});

/** Dashboard ticket 02: for whom HSU has a result (owner, 2 Jan 2027). */
describe("took the course", () => {
  const ticked = new Date("2026-11-20T09:00:00Z");

  it.each<[PaymentStatus, { ticked: boolean; notTicked: boolean }]>([
    ["APPROVED", { ticked: true, notTicked: true }],
    ["COVERED_BY_SCHOLARSHIP", { ticked: true, notTicked: true }],
    ["PENDING_REVIEW", { ticked: true, notTicked: false }],
    ["DECLINED", { ticked: true, notTicked: false }],
    ["NOT_SUBMITTED", { ticked: true, notTicked: false }],
    ["AWAITING_SCHOLARSHIP", { ticked: true, notTicked: false }],
  ])("%s on a student form, with and without the tick “enrolled on HSU”", (paymentStatus, expected) => {
    for (const choice of ["NEW_STUDENT", "NEXT_COURSE", "RETAKE", "CONTINUE_AFTER_FAIL"] as const) {
      expect(tookCourse({ choice, paymentStatus, enrolledOnHsuAt: ticked }), choice).toBe(expected.ticked);
      expect(tookCourse({ choice, paymentStatus, enrolledOnHsuAt: null }), choice).toBe(expected.notTicked);
    }
    // Added by staff or imported: they were in the course, whatever stands in the other columns.
    for (const choice of ["STAFF_SELECTED", "IMPORTED_HISTORY"] as const) {
      for (const enrolledOnHsuAt of [ticked, null]) expect(tookCourse({ choice, paymentStatus, enrolledOnHsuAt }), choice).toBe(true);
    }
  });
});

describe("status lines on the thank-you pages", () => {
  const lines = (
    paymentStatus: PaymentStatus,
    { wants = false, claims = false, link = false, claimOpen = claims }: { wants?: boolean; claims?: boolean; link?: boolean; claimOpen?: boolean } = {},
  ) =>
    thanksLines({
      paymentStatus,
      wantsScholarship: wants,
      scholarshipApplications: wants ? [{ status: "PENDING" }] : [],
      claimsSponsorship: claims,
      paymentToken: link ? "secret" : null,
      claimOpen,
    });

  it("a receipt waits for review, then the payment is confirmed", () => {
    expect(lines("PENDING_REVIEW")).toEqual(["receipt"]);
    expect(lines("APPROVED")).toEqual(["confirmed"]);
  });

  it("with a scholarship application", () => {
    expect(lines("AWAITING_SCHOLARSHIP", { wants: true })).toEqual(["scholarship"]);
    expect(lines("PENDING_REVIEW", { wants: true })).toEqual(["both"]);
    expect(lines("APPROVED", { wants: true })).toEqual(["confirmed", "scholarship"]);
  });

  it("with “I already have a scholarship”", () => {
    expect(lines("AWAITING_SCHOLARSHIP", { claims: true })).toEqual(["claim"]);
    // Owner, 18 Dec 2026: the tick with a receipt shows both lines.
    expect(lines("PENDING_REVIEW", { claims: true })).toEqual(["receipt", "claim"]);
    expect(lines("APPROVED", { claims: true })).toEqual(["confirmed", "claim"]);
  });

  it("after an Admin sent the payment link: the payment is missing, and the claim is no longer being checked", () => {
    const answered = { claims: true, link: true, claimOpen: false };
    expect(lines("NOT_SUBMITTED", answered)).toEqual(["unpaid"]);
    expect(lines("PENDING_REVIEW", answered)).toEqual(["receipt"]);
    expect(lines("APPROVED", answered)).toEqual(["confirmed"]);
  });

  it("a claim marked as checked keeps its line, as before", () => {
    expect(lines("PENDING_REVIEW", { claims: true, claimOpen: false })).toEqual(["receipt", "claim"]);
    // Ticked again after the link was sent: a new claim, which staff do check.
    expect(lines("PENDING_REVIEW", { claims: true, link: true, claimOpen: true })).toEqual(["receipt", "claim"]);
  });

  it("never says a receipt is waiting when none is", () => {
    expect(lines("NOT_SUBMITTED")).toEqual([]);
    expect(lines("NOT_SUBMITTED", { wants: true })).toEqual(["scholarship"]);
  });

  it("after a decline: the receipt wasn't accepted, and an application or an open claim keeps its line", () => {
    expect(lines("DECLINED", { link: true })).toEqual(["declined"]);
    expect(lines("DECLINED", { link: true, wants: true })).toEqual(["declined", "scholarship"]);
    expect(lines("DECLINED", { link: true, claims: true })).toEqual(["declined", "claim"]);
    expect(lines("DECLINED", { link: true, claims: true, claimOpen: false })).toEqual(["declined"]);
  });
});

describe("the student's payment page", () => {
  it.each<[PaymentStatus, string]>([
    ["NOT_SUBMITTED", "upload"],
    ["PENDING_REVIEW", "review"],
    ["APPROVED", "paid"],
    // Never "paid": a student page must not give away that a scholarship exists (owner).
    ["COVERED_BY_SCHOLARSHIP", "received"],
    ["AWAITING_SCHOLARSHIP", "received"],
    ["DECLINED", "declined"],
  ])("%s shows %s", (status, state) => {
    expect(paymentPageState(status)).toBe(state);
  });

  it("takes a receipt while none was sent, and again after a decline", () => {
    const all: PaymentStatus[] = ["NOT_SUBMITTED", "PENDING_REVIEW", "APPROVED", "DECLINED", "COVERED_BY_SCHOLARSHIP", "AWAITING_SCHOLARSHIP"];
    expect(all.filter(takesReceipt)).toEqual(["NOT_SUBMITTED", "DECLINED"]);
  });
});

describe("a declined receipt", () => {
  it("doesn't count as a receipt any more", () => {
    expect((["PENDING", "APPROVED", "DECLINED"] as const).filter(countsAsReceipt)).toEqual(["PENDING", "APPROVED"]);
  });

  const declined = { status: "DECLINED", newest: true, paymentStatus: "DECLINED" } as const;

  it("can go back to review until the student sends a new one", () => {
    expect(canGoBackToReview(declined)).toBe(true);
    expect(canGoBackToReview({ ...declined, newest: false })).toBe(false);
    expect(canGoBackToReview({ ...declined, status: "PENDING" })).toBe(false);
    expect(canGoBackToReview({ ...declined, status: "APPROVED" })).toBe(false);
  });

  it.each<[PaymentStatus, boolean]>([
    // The student ticked “I already have a scholarship” since, and an Admin may have answered that with a link.
    ["AWAITING_SCHOLARSHIP", true],
    ["NOT_SUBMITTED", true],
    // Settled another way: a receipt must not come back into the list.
    ["PENDING_REVIEW", false],
    ["APPROVED", false],
    ["COVERED_BY_SCHOLARSHIP", false],
  ])("while the registration is %s: %s", (paymentStatus, can) => {
    expect(canGoBackToReview({ ...declined, paymentStatus })).toBe(can);
  });
});

describe("how long a receipt has waited", () => {
  const now = new Date("2027-01-10T12:00:00.000Z");
  const MINUTE = 60_000;
  it.each<[number, string]>([
    [-5 * MINUTE, "less than 1 minute"],
    [0, "less than 1 minute"],
    [MINUTE - 1, "less than 1 minute"],
    [MINUTE, "1 minute"],
    [59 * MINUTE, "59 minutes"],
    [60 * MINUTE, "1 hour"],
    [23 * 60 * MINUTE + 59 * MINUTE, "23 hours"],
    [24 * 60 * MINUTE, "1 day"],
    [47 * 60 * MINUTE, "1 day"],
    [48 * 60 * MINUTE, "2 days"],
    [40 * 24 * 60 * MINUTE, "40 days"],
  ])("%d ms ago reads “Waiting %s”", (ago, text) => {
    expect(waitedText(new Date(now.getTime() - ago), now)).toBe(text);
  });
});

describe("staff words on a receipt", () => {
  const reviewedAt = new Date("2027-01-03T13:05:00.000Z"); // 4:05 PM in Addis Ababa

  it("says who reviewed it and when", () => {
    expect(reviewedText({ status: "APPROVED", reviewedBy: { name: "Sara Test" }, reviewedAt })).toBe(
      "Approved by Sara Test, 3 Jan 2027, 4:05 PM",
    );
    expect(reviewedText({ status: "DECLINED", reviewedBy: { name: "Sara Test" }, reviewedAt })).toBe(
      "Declined by Sara Test, 3 Jan 2027, 4:05 PM",
    );
    expect(reviewedText({ status: "PENDING", reviewedBy: null, reviewedAt: null })).toBeNull();
  });

  it("tells the second reviewer that nothing changed", () => {
    expect(alreadyReviewedText({ status: "APPROVED", reviewedBy: { name: "Sara Test" }, reviewedAt })).toBe(
      "Already reviewed. Approved by Sara Test, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    );
  });

  it("names the bank, or that none was picked", () => {
    expect(bankText({ bankName: "Test Bank", accountNumber: "1000 22" })).toBe("Test Bank · 1000 22");
    expect(bankText(null)).toBe("Not picked");
  });
});

describe("seeing the receipt before reviewing it", () => {
  const SECOND = 1000;
  const start = 1_000_000;
  const picture = { isPdf: false, shownAt: start, loaded: false, failed: false, openedAt: null };
  const pdf = { ...picture, isPdf: true };
  const loading = "Waiting for the receipt to load…";

  it("a picture: works as soon as it has loaded or was opened in a new tab", () => {
    expect(reviewWait({ ...picture, loaded: true, now: start })).toEqual({ ready: true, countdown: null, hint: null });
    expect(reviewWait({ ...picture, openedAt: start + 1, now: start + 1 }).ready).toBe(true);
  });

  it.each([
    [0, false, null],
    [SECOND - 1, false, null], // no text that only flashes by
    [SECOND, false, loading],
    [10 * SECOND - 1, false, loading],
    [10 * SECOND, true, null],
  ])("a picture that hasn't loaded after %d ms: works %s", (waited, ready, hint) => {
    expect(reviewWait({ ...picture, now: start + waited })).toEqual({ ready, countdown: null, hint });
  });

  it("a picture that failed waits for the time or a new tab, without saying it is loading", () => {
    const failed = { ...picture, failed: true };
    expect(reviewWait({ ...failed, now: start + 5 * SECOND })).toEqual({ ready: false, countdown: null, hint: null });
    expect(reviewWait({ ...failed, now: start + 10 * SECOND }).ready).toBe(true);
    expect(reviewWait({ ...failed, openedAt: start, now: start }).ready).toBe(true);
  });

  it("before the page is ready nothing works yet", () => {
    expect(reviewWait({ ...picture, shownAt: null, now: 0 }).ready).toBe(false);
    expect(reviewWait({ ...pdf, shownAt: null, now: 0 })).toEqual({ ready: false, countdown: null, hint: "Open the PDF first." });
  });

  it("a PDF never works by waiting: it has to be opened", () => {
    expect(reviewWait({ ...pdf, now: start + 3600 * SECOND })).toEqual({ ready: false, countdown: null, hint: "Open the PDF first." });
  });

  it.each([
    [0, 5],
    [999, 5],
    [1000, 4],
    [4000, 1],
    [4999, 1],
  ])("a PDF opened %d ms ago counts %d", (ago, countdown) => {
    expect(reviewWait({ ...pdf, openedAt: start, now: start + ago })).toEqual({ ready: false, countdown, hint: null });
  });

  it("a PDF opened 5 seconds ago works", () => {
    expect(reviewWait({ ...pdf, openedAt: start, now: start + 5 * SECOND })).toEqual({ ready: true, countdown: null, hint: null });
  });
});
