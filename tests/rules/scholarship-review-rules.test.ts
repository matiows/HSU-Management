import { describe, expect, it } from "vitest";
import {
  alreadyDecidedText,
  APPLICATION_STATUS_LABELS,
  applicationChangedSince,
  applicationMessageKind,
  applicationToldText,
  COVER,
  decidedText,
  receiptNote,
  type ApplicationSeen,
} from "@/lib/scholarship-review-rules";
import { answerRows } from "@/lib/application-answers";
import { isMessageKind, messageTexts } from "@/lib/staff-message-texts";
import { formatStudentAuditAction, studentAuditDetail } from "@/lib/student-audit-rules";

/** Slice 8 ticket 01: reading an application and approving it. */

const decidedAt = new Date("2027-01-03T13:05:00.000Z"); // 4:05 PM in Addis Ababa
const approved = { status: "APPROVED", reviewedBy: { name: "Sara Test" }, reviewedAt: decidedAt } as const;

describe("who decided", () => {
  it("says who and when, and nothing while it waits", () => {
    expect(decidedText(approved)).toBe("Approved by Sara Test, 3 Jan 2027, 4:05 PM");
    expect(decidedText({ status: "PENDING", reviewedBy: null, reviewedAt: null })).toBeNull();
    expect(APPLICATION_STATUS_LABELS.PENDING).toBe("To review");
    expect(decidedText({ ...approved, status: "DECLINED" })).toBe("Declined by Sara Test, 3 Jan 2027, 4:05 PM");
  });

  it("tells the second Admin that nothing changed", () => {
    expect(alreadyDecidedText(approved)).toBe("Already decided. Approved by Sara Test, 3 Jan 2027, 4:05 PM. Nothing was changed.");
  });
});

describe("the application changed since the page was opened", () => {
  const seen: ApplicationSeen = { termCourseId: "bible@spring", paymentStatus: "AWAITING_SCHOLARSHIP", amountDue: 1600, receiptId: null, hasScholarship: false };
  const now = { ...seen, courseNameEn: "Bible Study", termLabel: "2026-2027: Spring 1 (1-2/2027)" };
  const withReceipt = { receiptId: "r1", paymentStatus: "PENDING_REVIEW" } as const;

  it("null when it is what the Admin read", () => {
    expect(applicationChangedSince(seen, now)).toBeNull();
    expect(applicationChangedSince({ ...seen, ...withReceipt }, { ...now, ...withReceipt })).toBeNull();
  });

  it.each([
    ["another term", {}, { termCourseId: "bible@fall", termLabel: "2027-2028: Fall 1 (7-8/2027)" }, "It is for Bible Study, 2027-2028: Fall 1 (7-8/2027) now."],
    ["a receipt came in", {}, withReceipt, "The student sent a receipt meanwhile."],
    ["the receipt was approved", withReceipt, { receiptId: "r1", paymentStatus: "APPROVED" }, "Their receipt was approved meanwhile."],
    ["the receipt was declined", withReceipt, { receiptId: "r1", paymentStatus: "DECLINED" }, "Their receipt was declined meanwhile."],
    ["the approval was undone", { receiptId: "r1", paymentStatus: "APPROVED" }, withReceipt, "Their receipt waits for review again."],
    ["another receipt after a decline", { receiptId: "r1", paymentStatus: "DECLINED" }, { receiptId: "r2", paymentStatus: "PENDING_REVIEW" }, "The student sent another receipt meanwhile."],
    ["a scholarship was given", {}, { hasScholarship: true }, "The student has a scholarship by now."],
  ] as [string, Partial<ApplicationSeen>, Partial<typeof now>, string][])("%s", (_what, before, after, text) => {
    expect(applicationChangedSince({ ...seen, ...before }, { ...now, ...after })).toBe(`This changed since you opened it. ${text}`);
  });

  it("several things at once are all said", () => {
    expect(applicationChangedSince(seen, { ...now, ...withReceipt, termCourseId: "x", hasScholarship: true })).toBe(
      "This changed since you opened it. It is for Bible Study, 2026-2027: Spring 1 (1-2/2027) now. The student sent a receipt meanwhile. The student has a scholarship by now.",
    );
  });
});

describe("a student who also sent a receipt", () => {
  it("before a decision: what an approval means for the money", () => {
    const giveBack = "If you approve this application, give the money back outside the site.";
    expect(receiptNote("PENDING", "PENDING_REVIEW", "PENDING")).toBe(giveBack);
    expect(receiptNote("APPROVED", "APPROVED", "PENDING")).toBe(giveBack);
    expect(receiptNote("DECLINED", "DECLINED", "PENDING")).toBe("If you approve this application and money came in, give it back outside the site.");
  });

  it("afterwards: as on the receipt itself", () => {
    expect(receiptNote("PENDING", "COVERED_BY_SCHOLARSHIP", "APPROVED")).toBe("Covered by a scholarship. Give the money back outside the site.");
    expect(receiptNote("DECLINED", "COVERED_BY_SCHOLARSHIP", "APPROVED")).toBe("Covered by a scholarship. If money came in, give it back outside the site.");
  });
});

describe("the answers, with their questions in English", () => {
  const stored = { situation: "self_employed", canPay: "hardship", needReason: "ገቢዬ አነስተኛ ነው።\nWe are five.", courseHelp: "To teach.", other: "None." };

  it("in the order of the form, the two choices in words", () => {
    expect(answerRows(stored)).toEqual([
      { question: "What is your situation?", answer: "Self-employed" },
      { question: "Can you pay the course fee without help?", answer: "Yes, but it would be a serious hardship" },
      { question: "Briefly explain why you need a scholarship for this course.", answer: "ገቢዬ አነስተኛ ነው።\nWe are five." },
      { question: "What inspired you to take this course, or what is your reason for wanting to study it?", answer: "To teach." },
      { question: "Is there additional information you would like to share with us?", answer: "None." },
    ]);
  });

  it("something that can't be read never breaks the page", () => {
    for (const odd of [null, "text", [], {}, { situation: 5, canPay: "toString", needReason: "  " }]) {
      expect(answerRows(odd).map(({ answer }) => answer)).toEqual(["No answer", "No answer", "No answer", "No answer", "No answer"]);
    }
  });
});

describe("message 1: the application was approved (approved by the owner, 26 Dec 2026)", () => {
  const facts = {
    name: "Mulu Bekele Ayele",
    courseNameAm: "ሳይንስ እና ሃይማኖት",
    courseNameEn: "Science and Religion",
    termLabel: "2026-2027: Spring 1 (1-2/2027)",
    amountDue: 0,
    link: "",
    reason: null,
  };

  it("word for word, in both languages; about the course, without a link or an amount", () => {
    const { am, en } = messageTexts("scholarshipApproved", facts);
    expect(am).toEqual({
      subject: "ሳይንስ እና ሃይማኖት · St. Philip College",
      body:
        "ሰላም Mulu Bekele Ayele፣ ለሳይንስ እና ሃይማኖት (2026-2027: Spring 1 (1-2/2027)) ያቀረቡት የስኮላርሺፕ ማመልከቻ ተቀባይነት አግኝቷል። " +
        "ለዚህ ኮርስ ምንም መክፈል አይጠበቅብዎትም። እንኳን ደስ አለዎት።",
    });
    expect(en).toEqual({
      subject: "Science and Religion · St. Philip College",
      body:
        "Hello Mulu Bekele Ayele, your scholarship application for Science and Religion (2026-2027: Spring 1 (1-2/2027)) was approved. " +
        "You don't have to pay anything for this course. Congratulations.",
    });
    expect(isMessageKind("scholarshipApproved")).toBe(true);
  });

  it("is offered while the course is covered by it", () => {
    expect(applicationMessageKind({ status: "APPROVED", paymentStatus: "COVERED_BY_SCHOLARSHIP" })).toBe("scholarshipApproved");
    expect(applicationMessageKind({ status: "PENDING", paymentStatus: "AWAITING_SCHOLARSHIP" })).toBeNull();
    expect(applicationMessageKind({ status: "APPROVED", paymentStatus: "NOT_SUBMITTED" })).toBeNull();
  });

  it("“Reviewed” says whether the student was told, since this decision", () => {
    const row = { status: "APPROVED", paymentStatus: "COVERED_BY_SCHOLARSHIP", reviewedAt: decidedAt } as const;
    const sent = (kind: string, createdAt: Date) => ({ kind, createdAt, staffUser: { name: "Sara Test" } });
    const later = new Date("2027-01-04T08:00:00.000Z");
    expect(applicationToldText(row, [])).toBe("Not told yet");
    expect(applicationToldText(row, [sent("paymentApproved", later)])).toBe("Not told yet");
    expect(applicationToldText(row, [sent("scholarshipApproved", later)])).toBe("Message: 4 Jan by Sara Test");
    expect(applicationToldText(row, [sent("scholarshipApproved", new Date("2027-01-02T08:00:00.000Z"))])).toBe("Not told yet");
    expect(applicationToldText({ ...row, status: "PENDING", paymentStatus: "AWAITING_SCHOLARSHIP", reviewedAt: null }, [])).toBeNull();
  });
});

describe("the change history of a covered course", () => {
  it("says what was done, why, and for which course, and never what the student wrote", () => {
    expect(formatStudentAuditAction(COVER)).toBe("Covered a course with a scholarship");
    const after = { why: "application", course: "Bible Study", term: "2026-2027: Spring 1 (1-2/2027)", answers: "private" };
    expect(studentAuditDetail(COVER, after)).toBe("Scholarship application approved\nBible Study · 2026-2027: Spring 1 (1-2/2027)");
    for (const odd of [null, "text", {}, { why: "toString" }]) expect(studentAuditDetail(COVER, odd)).toBeNull();
  });
});
