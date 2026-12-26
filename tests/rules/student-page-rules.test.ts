import { describe, expect, it } from "vitest";
import {
  MARK_CHECKED_HINT,
  SEND_LINK_HINT,
  SCHOLARSHIP_CLAIM_LABEL,
  claimNeedsPaymentLink,
  claimPaymentLines,
  feedbackByAboutRegistration,
  formatFeedbackRating,
  noteAfterResolve,
  readStoredFeedback,
} from "@/lib/student-page-rules";

describe("readStoredFeedback (Registration.feedbackAnswers)", () => {
  it("reads rating + comment about a registration", () => {
    expect(readStoredFeedback({ aboutRegistrationId: "r1", rating: 4, comment: "Good" })).toEqual({
      aboutRegistrationId: "r1",
      rating: 4,
      comment: "Good",
    });
  });

  it("keeps a rating-only or comment-only answer", () => {
    expect(readStoredFeedback({ aboutRegistrationId: "r1", rating: 5, comment: null })).toEqual({
      aboutRegistrationId: "r1",
      rating: 5,
      comment: null,
    });
    expect(readStoredFeedback({ aboutRegistrationId: "r1", rating: null, comment: "Slower please" })).toEqual({
      aboutRegistrationId: "r1",
      rating: null,
      comment: "Slower please",
    });
  });

  it("ignores empty, malformed or out-of-range values", () => {
    expect(readStoredFeedback(null)).toBeNull();
    expect(readStoredFeedback(undefined)).toBeNull();
    expect(readStoredFeedback("text")).toBeNull();
    expect(readStoredFeedback([])).toBeNull();
    expect(readStoredFeedback({ rating: 4, comment: "x" })).toBeNull();
    expect(readStoredFeedback({ aboutRegistrationId: "r1", rating: null, comment: null })).toBeNull();
    expect(readStoredFeedback({ aboutRegistrationId: "r1", rating: 9, comment: "  " })).toBeNull();
    expect(readStoredFeedback({ aboutRegistrationId: "r1", rating: 9, comment: "ok" })).toEqual({
      aboutRegistrationId: "r1",
      rating: null,
      comment: "ok",
    });
  });
});

describe("formatFeedbackRating", () => {
  it("shows x/5, or that no rating was given", () => {
    expect(formatFeedbackRating(1)).toBe("1/5");
    expect(formatFeedbackRating(5)).toBe("5/5");
    expect(formatFeedbackRating(null)).toBe("No rating");
  });
});

describe("feedbackByAboutRegistration", () => {
  it("groups feedback under the history row it is about, with the registration it came with", () => {
    const grouped = feedbackByAboutRegistration([
      { id: "a", termLabel: "T1", courseNameEn: "Bible Study", feedbackAnswers: null },
      {
        id: "b",
        termLabel: "T2",
        courseNameEn: "Science and Religion",
        feedbackAnswers: { aboutRegistrationId: "a", rating: 4, comment: "Good" },
      },
      {
        id: "c",
        termLabel: "T3",
        courseNameEn: "Apologetics",
        feedbackAnswers: { aboutRegistrationId: "b", rating: null, comment: "More examples" },
      },
      { id: "d", termLabel: "T4", courseNameEn: "Bible Study", feedbackAnswers: { bogus: true } },
    ]);
    expect(grouped.get("a")).toEqual([
      { fromRegistrationId: "b", fromTermLabel: "T2", fromCourseNameEn: "Science and Religion", rating: 4, ratingLabel: "4/5", comment: "Good" },
    ]);
    expect(grouped.get("b")).toEqual([
      { fromRegistrationId: "c", fromTermLabel: "T3", fromCourseNameEn: "Apologetics", rating: null, ratingLabel: "No rating", comment: "More examples" },
    ]);
    expect(grouped.get("c")).toBeUndefined();
    expect(grouped.get("d")).toBeUndefined();
  });
});

describe("scholarship claim flag", () => {
  it("has the staff label from the ticket", () => {
    expect(SCHOLARSHIP_CLAIM_LABEL).toBe("Says they have a scholarship, but none is on file");
  });

  it("appends an optional resolve note", () => {
    expect(noteAfterResolve(null, "")).toBeNull();
    expect(noteAfterResolve(null, "  Grant checked  ")).toBe("Resolved: Grant checked");
    expect(noteAfterResolve("Old", "Done")).toBe("Old\nResolved: Done");
    expect(noteAfterResolve("Old", "   ")).toBe("Old");
  });
});

describe("what an Admin does with a scholarship claim (Slice 7)", () => {
  it("without a receipt: send the payment link; with one: mark as checked", () => {
    const states = ["WAITING_FOR_SCHOLARSHIP", "NOT_PAID", "TO_REVIEW", "PAID", "DECLINED"] as const;
    expect(states.filter(claimNeedsPaymentLink)).toEqual(["WAITING_FOR_SCHOLARSHIP", "NOT_PAID"]);
  });

  it("says what sending does", () => {
    expect(SEND_LINK_HINT).toBe(
      "The registration then waits for payment. You get a message with the link to send to the student.",
    );
  });
});

describe("flag boxes (UI fixes 09)", () => {
  it("says what Mark as checked does", () => {
    expect(MARK_CHECKED_HINT).toBe(
      "This only removes the reminder. It doesn't change the registration or message the student.",
    );
  });

  it.each(["WAITING_FOR_SCHOLARSHIP", "NOT_PAID"] as const)(
    "a claim with no receipt (%s) is on hold until they pay or a scholarship is found",
    (state) => {
      expect(claimPaymentLines(state)).toEqual({
        receipt: "No receipt uploaded",
        hold: "On hold until they pay or a scholarship is found",
        onHold: true,
      });
    },
  );

  it("a claim with a receipt is not on hold", () => {
    expect(claimPaymentLines("TO_REVIEW")).toEqual({
      receipt: "Receipt uploaded, waiting for review",
      hold: "Not on hold: they paid",
      onHold: false,
    });
  });

  it("once the receipt is approved it no longer waits for review (Slice 7)", () => {
    expect(claimPaymentLines("PAID")).toEqual({
      receipt: "Receipt approved",
      hold: "Not on hold: they paid",
      onHold: false,
    });
  });

  it("a declined receipt doesn't count as paid", () => {
    expect(claimPaymentLines("DECLINED")).toEqual({
      receipt: "Receipt declined",
      hold: "On hold until they pay or a scholarship is found",
      onHold: true,
    });
  });
});
