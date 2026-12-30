import type { StudentStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { canBeUndone, statusOncePaid } from "@/lib/payment-rules";
import { notAsConfirmed, statusAfterUndo, statusAfterUndoText, type StatusFacts } from "@/lib/undo-rules";

/** Slice 7 ticket 06: undoing an approval, and what happens to the student's status. */

const STATUSES = ["ACTIVE", "GRADUATED", "NOT_ACTIVE", "WITHDRAWAL_SUBMITTED", "PROSPECTIVE", "DEFERRED"] as const;

/** Approved as Prospective, nothing happened since. */
const facts = (over: Partial<StatusFacts> = {}): StatusFacts => ({
  now: "ACTIVE",
  before: "PROSPECTIVE",
  setSince: false,
  paidSince: false,
  coveredSince: false,
  ...over,
});
const says = (over: Partial<StatusFacts> = {}) => statusAfterUndoText(statusAfterUndo(facts(over)));

describe("which approval can be undone", () => {
  const paid = { status: "APPROVED", newest: true, paymentStatus: "APPROVED" } as const;

  it("an approved receipt of a registration that is paid with it", () => {
    expect(canBeUndone(paid)).toBe(true);
  });

  it.each([
    ["it waits for review", { status: "PENDING", paymentStatus: "PENDING_REVIEW" }],
    ["it was declined", { status: "DECLINED", paymentStatus: "DECLINED" }],
    ["a newer receipt came in, which would make two that wait", { newest: false }],
    ["a scholarship covers the course by now (Slice 8)", { paymentStatus: "COVERED_BY_SCHOLARSHIP" }],
    ["the registration waits for something else", { paymentStatus: "PENDING_REVIEW" }],
  ] as const)("not when %s", (_why, over) => {
    expect(canBeUndone({ ...paid, ...over })).toBe(false);
  });
});

describe("the student's status after an undo", () => {
  it("an approval makes everybody Active, except Graduated", () => {
    for (const status of STATUSES) expect(statusOncePaid(status)).toBe(status === "GRADUATED" ? "GRADUATED" : "ACTIVE");
  });

  it.each(["NOT_ACTIVE", "WITHDRAWAL_SUBMITTED", "PROSPECTIVE", "DEFERRED"] as const)("goes back to %s", (before) => {
    expect(statusAfterUndo(facts({ before }))).toEqual({ from: "ACTIVE", to: before, why: null });
  });

  it("was Active or Graduated before too: it stays", () => {
    expect(statusAfterUndo(facts({ before: "ACTIVE" }))).toEqual({ from: "ACTIVE", to: "ACTIVE", why: "SAME" });
    expect(statusAfterUndo(facts({ before: "GRADUATED", now: "GRADUATED" }))).toEqual({ from: "GRADUATED", to: "GRADUATED", why: "SAME" });
  });

  it("isn't what the approval set: it stays, whether or not the history says who changed it", () => {
    for (const now of STATUSES.filter((status) => status !== "ACTIVE")) {
      for (const setSince of [true, false]) {
        expect(statusAfterUndo(facts({ now, setSince }))).toEqual({ from: now, to: now, why: "SET_SINCE" });
      }
    }
    // Active is what an approval sets for everybody but a graduate.
    expect(statusAfterUndo(facts({ before: "GRADUATED", now: "ACTIVE" }))).toEqual({ from: "ACTIVE", to: "ACTIVE", why: "SET_SINCE" });
  });

  it("was changed and changed back: a person decided on it, so it stays", () => {
    expect(statusAfterUndo(facts({ setSince: true }))).toEqual({ from: "ACTIVE", to: "ACTIVE", why: "SET_SINCE" });
  });

  it("another payment was approved since: it stays", () => {
    expect(statusAfterUndo(facts({ paidSince: true }))).toEqual({ from: "ACTIVE", to: "ACTIVE", why: "PAID_SINCE" });
  });

  it("isn't known from before the approval: it stays, whatever else happened", () => {
    for (const over of [{}, { setSince: true }, { paidSince: true }, { now: "DEFERRED" }] as Partial<StatusFacts>[]) {
      const { now } = facts(over);
      expect(statusAfterUndo(facts({ ...over, before: null }))).toEqual({ from: now, to: now, why: "UNKNOWN" });
    }
  });
});

describe("what the popup says about it, with the names staff know", () => {
  it("goes back", () => {
    expect(says()).toBe("The student's status goes back from Active to Prospective.");
    expect(says({ before: "WITHDRAWAL_SUBMITTED" })).toBe("The student's status goes back from Active to Withdrawal submitted.");
  });

  it("stays, and why", () => {
    expect(says({ now: "NOT_ACTIVE" })).toBe("The student's status stays Not active, because someone changed it after the approval.");
    expect(says({ setSince: true })).toBe("The student's status stays Active, because someone changed it after the approval.");
    expect(says({ paidSince: true })).toBe("The student's status stays Active, because another payment of theirs was approved after this one.");
    expect(says({ before: "ACTIVE" })).toBe("The student's status stays Active, as it was before the approval.");
    expect(says({ before: null })).toBe("The student's status stays Active, because the site doesn't know what it was before the approval.");
  });
});

describe("what was confirmed is what happens", () => {
  const seen = (from: StudentStatus, to: StudentStatus) => ({ from, to });

  it("null when it is still so, also when the reason why is another one", () => {
    expect(notAsConfirmed(seen("ACTIVE", "PROSPECTIVE"), statusAfterUndo(facts()))).toBeNull();
    for (const over of [{ setSince: true }, { paidSince: true }, { before: "ACTIVE" as const }]) {
      expect(notAsConfirmed(seen("ACTIVE", "ACTIVE"), statusAfterUndo(facts(over)))).toBeNull();
    }
  });

  it("says how it is now", () => {
    expect(notAsConfirmed(seen("ACTIVE", "PROSPECTIVE"), statusAfterUndo(facts({ now: "DEFERRED", setSince: true })))).toBe(
      "This changed since you opened it. The student's status stays Deferred, because someone changed it after the approval. Nothing was undone. Check it again.",
    );
    // Active, Not active, Active again: the same name, but it wouldn't go back any more.
    expect(notAsConfirmed(seen("ACTIVE", "PROSPECTIVE"), statusAfterUndo(facts({ setSince: true })))).toContain("stays Active, because someone changed it");
    // The other payment was undone meanwhile.
    expect(notAsConfirmed(seen("ACTIVE", "ACTIVE"), statusAfterUndo(facts()))).toBe(
      "This changed since you opened it. The student's status goes back from Active to Prospective. Nothing was undone. Check it again.",
    );
    expect(notAsConfirmed(seen("NOT_ACTIVE", "NOT_ACTIVE"), statusAfterUndo(facts({ now: "DEFERRED" })))).toContain("stays Deferred");
  });
});
