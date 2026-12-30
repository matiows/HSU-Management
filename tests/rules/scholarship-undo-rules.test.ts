import { describe, expect, it } from "vitest";
import { coverageFor, type CoverageGrant } from "@/lib/scholarship-cover-rules";
import { claimKnown, linkPopupText, scholarshipStanding, standingText, type GrantRow } from "@/lib/scholarship-give-rules";
import {
  alreadyEndedText,
  coveredAgainText,
  END_SCHOLARSHIP,
  endPopupText,
  UNDO_SCHOLARSHIP,
  undoChangedSince,
  undoRefusedText,
  whatUndoDoes,
  whatUndoTakesBack,
  type ChainGrant,
  type CoverUndoSeen,
  type UndoFacts,
} from "@/lib/scholarship-undo-rules";
import { formatStudentAuditAction, studentAuditDetail } from "@/lib/student-audit-rules";
import { alreadyToldText } from "@/lib/student-message-rules";
import { statusAfterUndoText, type StatusAfterUndo } from "@/lib/undo-rules";

/** Slice 8 ticket 05: ending a scholarship, and undoing one given by mistake. */

const day = (n: number) => new Date(Date.UTC(2027, 0, n, 9));

// ---------- What an undo takes back ----------

/** A course that the scholarship covers, or waits for (`on: null`). `from`: the row it was carried on from. */
const row = (id: string, n: number, from: string | null, over: Partial<ChainGrant> = {}): ChainGrant => ({
  id,
  status: "ACTIVE",
  createdAt: day(n),
  registrationId: `registration-${id}`,
  carriedFromId: from,
  undoneAt: null,
  ...over,
});
const waits = { registrationId: null } as const;
const ended = { status: "REVOKED" } as const;
const undone = { status: "REVOKED", registrationId: null, undoneAt: day(20) } as const;

describe("what an undo takes back", () => {
  it.each<[string, ChainGrant[], string, { rows: string[]; scholarship: string } | { later: string[] }]>([
    ["the first course: the scholarship never was", [row("a", 1, null)], "a", { rows: ["a"], scholarship: "goes" }],
    ["the first course of one that ended: the same", [row("a", 1, null, ended)], "a", { rows: ["a"], scholarship: "goes" }],
    ["a later course: only that one, the scholarship runs on", [row("a", 1, null), row("b", 2, "a")], "b", { rows: ["b"], scholarship: "stays" }],
    ["a later course of one that ended", [row("a", 1, null, ended), row("b", 2, "a", ended)], "b", { rows: ["b"], scholarship: "ended" }],
    ["a later course, though a new scholarship runs", [row("a", 1, null, ended), row("b", 2, "a", ended), row("n", 5, null)], "b", { rows: ["b"], scholarship: "ended" }],
    ["the one it was given for waits, the site covered it", [row("a", 1, null, waits), row("b", 2, "a")], "b", { rows: ["b"], scholarship: "stays" }],
    // What was carried on from it, and waits.
    ["the first, and the next one was cancelled: that goes too", [row("a", 1, null), row("b", 2, "a", waits)], "a", { rows: ["a", "b"], scholarship: "goes" }],
    ["the same at two steps", [row("a", 1, null), row("b", 2, "a", waits), row("c", 3, "b", waits)], "a", { rows: ["a", "b", "c"], scholarship: "goes" }],
    ["the same once it ended", [row("a", 1, null, ended), row("b", 2, "a", { ...ended, ...waits })], "a", { rows: ["a", "b"], scholarship: "goes" }],
    ["one in the middle: what waits after it stays", [row("a", 1, null), row("b", 2, "a"), row("c", 3, "b", waits)], "b", { rows: ["b"], scholarship: "stays" }],
    ["another scholarship is left alone", [row("a", 1, null, ended), row("n", 5, null), row("m", 6, "n")], "a", { rows: ["a"], scholarship: "goes" }],
    // It went on to a later course.
    ["the next course is covered", [row("a", 1, null), row("b", 2, "a")], "a", { later: ["b"] }],
    ["one further on is, the one between was cancelled", [row("a", 1, null), row("b", 2, "a", waits), row("c", 3, "b")], "a", { later: ["c"] }],
    ["the same, from the middle", [row("a", 1, null), row("b", 2, "a"), row("c", 3, "b", waits), row("d", 4, "c")], "b", { later: ["d"] }],
    ["two of them: the last one comes first", [row("a", 1, null), row("b", 2, "a"), row("c", 3, "b")], "a", { later: ["c", "b"] }],
    ["the same once it ended", [row("a", 1, null, ended), row("b", 2, "a", ended)], "a", { later: ["b"] }],
    ["the later course was undone already", [row("a", 1, null), row("b", 2, "a", undone)], "a", { rows: ["a"], scholarship: "goes" }],
    ["it went on after an undo", [row("a", 1, null), row("b", 2, "a", undone), row("c", 3, "a")], "a", { later: ["c"] }],
    ["the order they come in says nothing", [row("c", 3, "b"), row("b", 2, "a", waits), row("a", 1, null)], "a", { later: ["c"] }],
  ])("%s", (_what, grants, id, expected) => {
    const taken = whatUndoTakesBack(grants, id);
    expect("later" in taken ? { later: taken.later.map((grant) => grant.id) } : { ...taken, rows: taken.rows.map((grant) => grant.id) }).toEqual(expected);
  });

  it("rows that point at each other don't hang it", () => {
    expect(whatUndoTakesBack([row("a", 1, "b", waits), row("b", 2, "a")], "b")).toMatchObject({ scholarship: "stays" });
  });

  it("names the later course and its term, and the order when there are more", () => {
    const [science, apologetics] = [
      { courseNameEn: "Science and Religion", termLabel: "2026-2027: Winter 1 (1-2/2027)" },
      { courseNameEn: "Apologetics", termLabel: "2026-2027: Winter 2 (3-4/2027)" },
    ];
    expect(undoRefusedText([science])).toBe("The scholarship went on to Science and Religion · 2026-2027: Winter 1 (1-2/2027). Undo that course first.");
    expect(undoRefusedText([apologetics, science])).toBe(
      "The scholarship went on to later courses. Undo those first: Apologetics · 2026-2027: Winter 2 (3-4/2027), then Science and Religion · 2026-2027: Winter 1 (1-2/2027).",
    );
  });
});

// ---------- Never given ----------

const grant = (id: string, n: number, from: string | null, over: Partial<GrantRow> = {}): GrantRow => ({
  id,
  status: "ACTIVE",
  createdAt: day(n),
  carriedFromId: from,
  registrationId: `registration-${id}`,
  undoneAt: null,
  course: { id: id.toUpperCase(), nameEn: `Course ${id}` },
  grantedBy: { name: "Sara Test" },
  revokedAt: null,
  revokedBy: null,
  ...over,
});
const by = { name: "Dawit Test" };
const endedRow = { status: "REVOKED", revokedAt: day(10), revokedBy: by } as const;
const undoneRow = { status: "REVOKED", revokedAt: day(20), revokedBy: { name: "Hana Test" }, undoneAt: day(20), registrationId: null } as const;

describe("a scholarship that was undone reads as never given", () => {
  const unpaid = { choice: "NEXT_COURSE", paymentStatus: "AWAITING_SCHOLARSHIP" } as const;

  it("nothing on file, also in the claims box and in the popup of the payment link", () => {
    const standing = scholarshipStanding([grant("a", 1, null, undoneRow)]);
    expect(standing).toEqual({ running: null, ended: null });
    expect(standingText(standing)).toBe("No scholarship on file.");
    expect(claimKnown(standing, unpaid)).toEqual({ label: "Says they have a scholarship, but none is on file", detail: null });
    expect(linkPopupText(standing, "Course a")).toEqual(["No scholarship was found for Course a."]);
  });

  it("one that ended before says when that ended, not when the other was undone", () => {
    const standing = scholarshipStanding([grant("old", 1, null, endedRow), grant("a", 12, null, undoneRow)]);
    expect(standingText(standing)).toBe("No scholarship now. The last one ended 10 Jan 2027, by Dawit Test.");
    expect(claimKnown(standing, unpaid)).toEqual({ label: "Had a scholarship that ended", detail: "It ended 10 Jan 2027, by Dawit Test." });
  });

  it("a course that was taken back from one that runs: it stands where it was before", () => {
    const rows = [grant("b", 2, "a", undoneRow), grant("a", 1, null)];
    expect(scholarshipStanding(rows).running).toMatchObject({ id: "a", firstId: "a", waitsFor: null });
    // It waited for its course, and does so again.
    expect(scholarshipStanding([rows[0], grant("a", 1, null, waits)]).running).toMatchObject({ id: "a", waitsFor: { id: "A" } });
    // The rest of it was carried on from the course that was taken back.
    const after = scholarshipStanding([...rows, grant("c", 3, "b", { ...waits, grantedBy: null })]);
    expect(after.running).toMatchObject({ id: "c", firstId: "a", since: { at: day(1), by: "Sara Test" }, waitsFor: { id: "C" } });
  });
});

// ---------- The site doesn't cover it again ----------

const covers = (id: string, courseId: string, n: number, from: string | null, over: Partial<CoverageGrant> = {}): CoverageGrant => ({
  ...row(id, n, from),
  courseId,
  grantedById: null,
  ...over,
});
const admin = { grantedById: "admin" } as const;

describe("a course that an Admin took back", () => {
  const start = covers("start", "BIBLE", 1, null, admin);
  const taken = covers("taken", "SCIENCE", 2, "start", undone);
  const ask = { ticked: true, hasReceipt: false, kind: "next", courseId: "SCIENCE", grants: [start, taken] } as const;
  const whole = covers("whole", "SCIENCE", 1, null, { ...admin, ...undone });
  const fresh = covers("fresh", "BIBLE", 25, null, admin);

  it.each<[string, Parameters<typeof coverageFor>[0], string | null]>([
    ["isn't covered by the site again", ask, null],
    ["another next course is, as before", { ...ask, courseId: "APOLOGETICS" }, "start"],
    ["nor when it is exactly what the scholarship was given for", { ...ask, grants: [{ ...start, courseId: "SCIENCE", registrationId: null }, taken] }, null],
    ["nor when an Admin had covered it before the undo", { ...ask, grants: [covers("before", "SCIENCE", 3, "start", { ...admin, ...waits }), start, taken] }, null],
    ["it is once an Admin covered it again since", { ...ask, grants: [start, taken, covers("again", "SCIENCE", 21, "start", { ...admin, ...waits })] }, "again"],
    ["not when that was taken back too", { ...ask, grants: [start, taken, covers("again", "SCIENCE", 21, "start", { ...admin, ...undone, undoneAt: day(22) })] }, null],
    ["nor after a new scholarship for another course", { ...ask, grants: [whole, fresh] }, null],
    [
      "a course that only waited when its scholarship was taken back was never looked at",
      { ...ask, courseId: "APOLOGETICS", grants: [whole, covers("along", "APOLOGETICS", 2, "whole", undone), fresh] },
      "fresh",
    ],
  ])("%s", (_what, input, goesOnFrom) => {
    expect(coverageFor(input)).toBe(goesOnFrom);
  });
});

// ---------- What the popup says ----------

const goesBack: StatusAfterUndo = { from: "ACTIVE", to: "PROSPECTIVE", why: null };
const facts = (over: Partial<UndoFacts> = {}): UndoFacts => ({
  scholarship: "goes",
  application: false,
  claim: false,
  paymentStatus: "AWAITING_SCHOLARSHIP",
  askedToPay: false,
  amountDue: 1600,
  status: goesBack,
  ...over,
});
const GOES = "The scholarship goes too, as if it was never given.";
const DUE = "The amount due is 1,600 birr again.";
const STATUS = "The student's status goes back from Active to Prospective.";
const NOT_PAID = "The student is in “Not paid” in Payment review again.";

describe("the popup of Undo", () => {
  it.each<[string, Partial<UndoFacts>, string[]]>([
    ["an application", { application: true }, [GOES, "The application is in “To review” again.", DUE, STATUS]],
    ["a claim", { claim: true }, [GOES, "“I already have a scholarship” waits for an answer again.", DUE, STATUS]],
    [
      "an application with a receipt that waits",
      { application: true, paymentStatus: "PENDING_REVIEW" },
      [GOES, "The application is in “To review” again.", "The receipt waits for review again, in Payment review. If the money was given back already, decline it there.", DUE, STATUS],
    ],
    [
      "a claim with a receipt that waits",
      { claim: true, paymentStatus: "PENDING_REVIEW" },
      [GOES, "“I already have a scholarship” waits for an answer again.", "The receipt waits for review again, in Payment review. If the money was given back already, decline it there.", DUE, STATUS],
    ],
    ["a receipt that waits", { paymentStatus: "PENDING_REVIEW" }, [GOES, "The receipt waits for review again, in Payment review. If the money was given back already, decline it there.", DUE, STATUS]],
    ["an approved receipt", { application: true, paymentStatus: "APPROVED" }, [GOES, "The application is in “To review” again.", "The course is paid again: the receipt was approved. If the money was given back already, undo that approval too.", STATUS]],
    ["a declined receipt", { paymentStatus: "DECLINED", askedToPay: true }, [GOES, NOT_PAID, DUE, STATUS]],
    ["a payment link", { paymentStatus: "NOT_SUBMITTED", askedToPay: true }, [GOES, NOT_PAID, DUE, STATUS]],
    ["nobody had asked them to pay yet", { paymentStatus: "NOT_SUBMITTED" }, [GOES, "The course isn't paid.", DUE, STATUS]],
  ])("%s", (_what, over, sentences) => {
    expect(whatUndoDoes(facts(over))).toEqual(sentences);
  });

  it("says that the scholarship itself stays, or ended already", () => {
    expect(whatUndoDoes(facts({ scholarship: "stays", claim: true }))[0]).toBe(
      "Only this course is taken back. The scholarship itself stays until an Admin ends it, but the site doesn't cover this course by itself any more.",
    );
    expect(whatUndoDoes(facts({ scholarship: "ended", claim: true }))[0]).toBe("Only this course is taken back. The scholarship itself has ended already.");
  });

  it("says when the student was already told", () => {
    expect(alreadyToldText({ at: day(3), by: "Sara Test" }, "scholarship")).toBe(
      "The student was already told on 3 Jan, by Sara Test, that a scholarship covers this course.",
    );
  });
});

describe("the student's status, in the words of “Undo approval”", () => {
  it("why it stays, after a scholarship", () => {
    const stays = (why: StatusAfterUndo["why"]) => statusAfterUndoText({ from: "ACTIVE", to: "ACTIVE", why }, "cover");
    expect(statusAfterUndoText(goesBack, "cover")).toBe(STATUS);
    expect(stays("SET_SINCE")).toBe("The student's status stays Active, because someone changed it after this course was covered.");
    expect(stays("PAID_SINCE")).toBe("The student's status stays Active, because a payment of theirs was approved after this course was covered.");
    expect(stays("COVERED_SINCE")).toBe("The student's status stays Active, because a scholarship covered another course of theirs after this one.");
    expect(stays("SAME")).toBe("The student's status stays Active, as it was before this course was covered.");
    expect(stays("UNKNOWN")).toBe("The student's status stays Active, because the site doesn't know what it was before this course was covered.");
  });
});

// ---------- What the popup said is what happens ----------

describe("what changed since the popup of Undo was opened", () => {
  const seen: CoverUndoSeen = {
    grantId: "g",
    termCourseId: "tc",
    scholarship: "stays",
    amountDue: 1600,
    from: "ACTIVE",
    to: "PROSPECTIVE",
    toldAt: null,
  };
  const now = { ...seen, status: goesBack, courseNameEn: "Bible Study", termLabel: "2026-2027: Fall 3 (11-12/2026)", toldBy: null as string | null };
  const says = (over: Partial<typeof now>) => undoChangedSince(seen, { ...now, ...over });
  const changed = (what: string) => `This changed since you opened it. ${what} Nothing was undone. Check it again.`;

  it("nothing", () => {
    expect(says({})).toBeNull();
  });

  it.each<[string, Partial<typeof now>, string]>([
    ["another course", { termCourseId: "other", courseNameEn: "Apologetics", amountDue: 1600 }, "It is for Apologetics, 2026-2027: Fall 3 (11-12/2026) now."],
    ["another term with another fee: that says it", { termCourseId: "other", amountDue: 2000 }, "It is for Bible Study, 2026-2027: Fall 3 (11-12/2026) now. The amount due would be 2,000 birr now."],
    ["the status", { status: { from: "DEFERRED", to: "DEFERRED", why: "SET_SINCE" } }, "The student's status stays Deferred, because someone changed it after this course was covered."],
    ["the student was told", { toldAt: day(3).toISOString(), toldBy: "Sara Test" }, "The student was told meanwhile, by Sara Test, that a scholarship covers this course."],
    ["the scholarship ended", { scholarship: "ended" }, "The scholarship itself ended meanwhile."],
  ])("%s", (_what, over, what) => {
    expect(says(over)).toBe(changed(what));
  });

  it("the course was covered again since", () => {
    expect(coveredAgainText({ at: new Date("2027-01-03T13:05:00.000Z"), by: "Sara Test" })).toBe(
      "The course was covered again since you opened this: given by Sara Test, 3 Jan 2027, 4:05 PM. Nothing was undone. Check it again.",
    );
    expect(coveredAgainText({ at: new Date("2027-01-03T13:05:00.000Z"), by: null })).toContain("given by the site");
  });
});

describe("ending a scholarship", () => {
  it("the popup says it exactly, and what it was waiting for", () => {
    expect(endPopupText(null)).toEqual(["Courses already covered stay covered. Later courses are not."]);
    expect(endPopupText("Apologetics")).toEqual([
      "Courses already covered stay covered. Later courses are not.",
      "It waits for Apologetics now. That course won't be covered.",
    ]);
  });

  it("a second click", () => {
    expect(alreadyEndedText({ by: "Sara Test", at: new Date("2027-01-03T13:05:00.000Z"), undone: false })).toBe(
      "This scholarship was already ended by Sara Test, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    );
    expect(alreadyEndedText({ by: "Sara Test", at: new Date("2027-01-03T13:05:00.000Z"), undone: true })).toBe(
      "This scholarship was undone by Sara Test, 3 Jan 2027, 4:05 PM. Nothing was changed.",
    );
    expect(alreadyEndedText(null)).toBe("The student has no scholarship any more. Nothing was changed.");
  });
});

// ---------- The change history ----------

describe("what every member of staff reads in the change history", () => {
  const place = { course: "Bible Study", term: "2026-2027: Fall 3 (11-12/2026)" };

  it("an undo: the course, what became of the scholarship, the status and the reason", () => {
    expect(formatStudentAuditAction(UNDO_SCHOLARSHIP)).toBe("Undid the scholarship for a course");
    const before = { studentStatus: "ACTIVE" };
    const after = { ...place, studentStatus: "PROSPECTIVE", scholarship: "goes", reason: "Wrong student." };
    expect(studentAuditDetail(UNDO_SCHOLARSHIP, after, before)).toBe(
      "Bible Study · 2026-2027: Fall 3 (11-12/2026)\nThe scholarship itself was taken back too\nStudent's status: from Active to Prospective\nReason: Wrong student.",
    );
    expect(studentAuditDetail(UNDO_SCHOLARSHIP, { ...after, studentStatus: "ACTIVE", scholarship: "stays" }, before)).toBe(
      "Bible Study · 2026-2027: Fall 3 (11-12/2026)\nOnly this course; the scholarship itself stayed\nReason: Wrong student.",
    );
    expect(studentAuditDetail(UNDO_SCHOLARSHIP, { ...after, scholarship: "ended" }, before)).toContain("Only this course; the scholarship itself had ended");
  });

  it("an ending: what it was waiting for, and the reason", () => {
    expect(formatStudentAuditAction(END_SCHOLARSHIP)).toBe("Ended a scholarship");
    expect(studentAuditDetail(END_SCHOLARSHIP, { waitedFor: "Apologetics", reason: "Left the college." })).toBe("It was waiting for Apologetics\nReason: Left the college.");
    expect(studentAuditDetail(END_SCHOLARSHIP, { waitedFor: null, reason: "Left the college." })).toBe("Reason: Left the college.");
  });
});
