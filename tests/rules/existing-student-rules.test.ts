import { describe, expect, it } from "vitest";
import {
  EXISTING_SEARCH_LIMIT,
  FEEDBACK_COMMENT_MAX,
  capSearchResults,
  courseCardsForTerm,
  existingRegistrationBlock,
  feedbackCounterVisible,
  feedbackRegistration,
  matchesExistingSearch,
  parseExistingEdit,
  parseExistingPayment,
  parseFeedback,
  parseSearchQuery,
  selectedCardAfterTermChange,
  type CardRegistration,
  type ExistingTermRef,
} from "@/lib/existing-student-rules";
import { CLOSED } from "./window-helpers";

const now = new Date("2026-11-15T12:00:00.000Z");
const opened = new Date("2026-11-01T00:00:00.000Z");

const catalog = [
  { id: "c1", sequence: 1, active: true },
  { id: "c2", sequence: 2, active: true },
  { id: "c3", sequence: 3, active: true },
];
const allCourseIds = ["c1", "c2", "c3"];

let regSeq = 0;
function reg(
  courseId: string,
  result: CardRegistration["result"],
  startsOn: string,
  termId = `t-${startsOn}`,
): CardRegistration {
  regSeq += 1;
  return {
    id: `r${regSeq}`,
    courseId,
    result,
    termId,
    term: { startsOn: new Date(startsOn) },
  };
}

describe("parseSearchQuery", () => {
  it("treats a trimmed query under 3 characters as too short", () => {
    expect(parseSearchQuery("  ab ")).toEqual({ kind: "too_short" });
    expect(parseSearchQuery("")).toEqual({ kind: "too_short" });
  });

  it("treats digits and phone punctuation as a phone search needing 9 digits", () => {
    expect(parseSearchQuery("+251 911-223 344")).toEqual({ kind: "phone", digits: "251911223344" });
    expect(parseSearchQuery("(0911) 223344")).toEqual({ kind: "phone", digits: "0911223344" });
    expect(parseSearchQuery("0911 22")).toEqual({ kind: "too_short", phone: true });
  });

  it("treats everything else as a text search", () => {
    expect(parseSearchQuery("  Abe  ")).toEqual({ kind: "text", text: "abe" });
    expect(parseSearchQuery("abebe@example.com")).toEqual({ kind: "text", text: "abebe@example.com" });
    expect(parseSearchQuery("Abebe   Kebede")).toEqual({ kind: "text", text: "abebe kebede" });
    expect(parseSearchQuery("ab1")).toEqual({ kind: "text", text: "ab1" });
  });
});

describe("matchesExistingSearch", () => {
  const student = {
    firstName: "Abebe",
    middleName: "Kebede",
    lastName: "Tesfaye",
    email: "Abebe.K@Example.com",
    secondaryEmail: "work@church.org",
    phone: "+251 911 223 344",
    secondaryPhone: "0922 334 455",
  };

  it("matches phone on the last 9 digits of primary or secondary", () => {
    expect(matchesExistingSearch(student, parseSearchQuery("0911223344"))).toBe(true);
    expect(matchesExistingSearch(student, parseSearchQuery("+251911223344"))).toBe(true);
    expect(matchesExistingSearch(student, parseSearchQuery("+251 922 334 455"))).toBe(true);
    expect(matchesExistingSearch(student, parseSearchQuery("0911223345"))).toBe(false);
  });

  it("does not match a partial phone number", () => {
    expect(matchesExistingSearch(student, parseSearchQuery("911223344"))).toBe(true);
    expect(matchesExistingSearch(student, parseSearchQuery("0911 22"))).toBe(false);
  });

  it("matches text partially and case-insensitively on names and emails", () => {
    for (const q of ["abe", "KEBED", "tesf", "example.com", "WORK@", "abebe kebede", "Kebede Tesfaye"]) {
      expect(matchesExistingSearch(student, parseSearchQuery(q)), q).toBe(true);
    }
    expect(matchesExistingSearch(student, parseSearchQuery("almaz"))).toBe(false);
  });

  it("never matches text against phone digits", () => {
    expect(matchesExistingSearch(student, parseSearchQuery("911a"))).toBe(false);
  });

  it("never matches a too-short query", () => {
    expect(matchesExistingSearch(student, parseSearchQuery("ab"))).toBe(false);
  });

  it("handles missing optional fields", () => {
    const bare = { firstName: "Sara", middleName: null, lastName: "", email: null, secondaryEmail: null, phone: null, secondaryPhone: null };
    expect(matchesExistingSearch(bare, parseSearchQuery("sara"))).toBe(true);
    expect(matchesExistingSearch(bare, parseSearchQuery("0911223344"))).toBe(false);
  });
});

describe("capSearchResults", () => {
  it("keeps at most 10 and flags more", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => i);
    expect(EXISTING_SEARCH_LIMIT).toBe(10);
    expect(capSearchResults(eleven)).toEqual({ results: eleven.slice(0, 10), more: true });
    expect(capSearchResults(eleven.slice(0, 10))).toEqual({ results: eleven.slice(0, 10), more: false });
  });
});

describe("feedbackRegistration", () => {
  const past = reg("c1", "PASSED", "2026-01-05");
  const current = reg("c2", "UNSET", "2026-11-04");
  const upcoming = reg("c3", "UNSET", "2027-01-06");

  it("is the newest term that has started, never one that hasn't begun", () => {
    expect(feedbackRegistration([past, upcoming, current], now)?.id).toBe(current.id);
    expect(feedbackRegistration([upcoming, past], now)?.id).toBe(past.id);
  });

  it("counts a term from its first day in Addis Ababa", () => {
    // 6 Jan 2027 starts at 21:00 UTC on 5 Jan.
    expect(feedbackRegistration([past, upcoming], new Date("2027-01-05T20:59:59Z"))?.id).toBe(past.id);
    expect(feedbackRegistration([past, upcoming], new Date("2027-01-05T21:00:00Z"))?.id).toBe(upcoming.id);
  });

  it("is null when no term has started, so there is no feedback step", () => {
    expect(feedbackRegistration([upcoming], now)).toBeNull();
    expect(feedbackRegistration([], now)).toBeNull();
  });
});

describe("courseCardsForTerm", () => {
  const cards = (registrations: CardRegistration[], termCourseIds = allCourseIds, cat = catalog) =>
    courseCardsForTerm({ catalog: cat, registrations, termCourseIds }).map((c) => [c.courseId, c.kind, c.choice]);

  it("lets a student with no history choose any course, in catalog order", () => {
    const any = [["c1", "starter", "NEW_STUDENT"], ["c2", "choose", "NEXT_COURSE"], ["c3", "choose", "NEXT_COURSE"]];
    expect(cards([])).toEqual(any);
    expect(cards([], allCourseIds, [...catalog].reverse())).toEqual(any);
  });

  it("leaves out a retired course, also when it was the first", () => {
    const retired = (id: string) => catalog.map((c) => (c.id === id ? { ...c, active: false } : c));
    expect(cards([], allCourseIds, retired("c1"))).toEqual([["c2", "starter", "NEW_STUDENT"], ["c3", "choose", "NEXT_COURSE"]]);
    expect(cards([], allCourseIds, retired("c3"))).toEqual([["c1", "starter", "NEW_STUDENT"], ["c2", "choose", "NEXT_COURSE"]]);
  });

  it("offers a student with no history only what runs in the term", () => {
    expect(cards([], ["c2", "c3"])).toEqual([["c2", "choose", "NEXT_COURSE"], ["c3", "choose", "NEXT_COURSE"]]);
    expect(cards([], ["c1"])).toEqual([["c1", "starter", "NEW_STUDENT"]]);
    expect(cards([], [])).toEqual([]);
  });

  it("no longer offers every course once one is on file", () => {
    expect(cards([reg("c1", "UNSET", "2026-11-04")]).map(([id]) => id)).toEqual(["c2", "c1"]);
  });

  it("offers only the next course after a pass", () => {
    expect(cards([reg("c1", "PASSED", "2026-01-01")])).toEqual([["c2", "next", "NEXT_COURSE"]]);
  });

  it("offers next (NEXT_COURSE) and same again (RETAKE) when the result is not set", () => {
    expect(cards([reg("c1", "UNSET", "2026-01-01")])).toEqual([
      ["c2", "next", "NEXT_COURSE"],
      ["c1", "again", "RETAKE"],
    ]);
  });

  it("offers next (CONTINUE_AFTER_FAIL) and same again (RETAKE) after a fail", () => {
    expect(cards([reg("c2", "FAILED", "2026-01-01"), reg("c1", "PASSED", "2025-06-01")])).toEqual([
      ["c3", "next", "CONTINUE_AFTER_FAIL"],
      ["c2", "again", "RETAKE"],
    ]);
  });

  it("has no next card when the latest is the last course", () => {
    expect(cards([reg("c3", "FAILED", "2026-01-01")])).toEqual([["c3", "again", "RETAKE"]]);
    expect(cards([reg("c3", "PASSED", "2026-01-01")])).toEqual([]);
  });

  it("offers earlier fails never passed as RETAKE", () => {
    const history = [
      reg("c1", "FAILED", "2025-01-01"),
      reg("c2", "PASSED", "2026-01-01"),
    ];
    expect(cards(history)).toEqual([
      ["c3", "next", "NEXT_COURSE"],
      ["c1", "again", "RETAKE"],
    ]);
  });

  it("drops an earlier fail that was passed later", () => {
    const history = [
      reg("c1", "FAILED", "2025-01-01"),
      reg("c1", "PASSED", "2025-06-01"),
      reg("c2", "PASSED", "2026-01-01"),
    ];
    expect(cards(history)).toEqual([["c3", "next", "NEXT_COURSE"]]);
  });

  it("never offers a passed course and never duplicates", () => {
    const history = [
      reg("c2", "FAILED", "2024-01-01"),
      reg("c2", "PASSED", "2024-06-01"),
      reg("c1", "FAILED", "2025-01-01"),
      reg("c1", "FAILED", "2025-06-01"),
    ];
    // The furthest course is c2 (passed): c3 is next, c1 again once.
    expect(cards(history)).toEqual([
      ["c3", "next", "NEXT_COURSE"],
      ["c1", "again", "RETAKE"],
    ]);
  });

  it("goes on from the furthest course after an earlier one is retaken and passed", () => {
    const history = [
      reg("c1", "FAILED", "2025-01-01"),
      reg("c2", "PASSED", "2025-06-01"),
      reg("c1", "PASSED", "2026-01-01"),
    ];
    expect(cards(history)).toEqual([["c3", "next", "NEXT_COURSE"]]);
  });

  it("goes on from the furthest course whichever term came first", () => {
    const later = reg("c1", "PASSED", "2026-11-04");
    const earlier = reg("c2", "PASSED", "2026-01-07");
    expect(cards([later, earlier])).toEqual([["c3", "next", "NEXT_COURSE"]]);
    expect(cards([earlier, later])).toEqual([["c3", "next", "NEXT_COURSE"]]);
  });

  it("a failed furthest course can be continued past or retaken, also when an earlier course came later", () => {
    const history = [reg("c2", "FAILED", "2025-01-01"), reg("c1", "PASSED", "2026-01-01")];
    expect(cards(history)).toEqual([
      ["c3", "next", "CONTINUE_AFTER_FAIL"],
      ["c2", "again", "RETAKE"],
    ]);
  });

  it("goes by the last attempt when the furthest course was taken more than once", () => {
    const failed = reg("c1", "FAILED", "2025-01-01");
    expect(cards([failed, reg("c1", "UNSET", "2026-01-01")])[0]).toEqual(["c2", "next", "NEXT_COURSE"]);
    expect(cards([reg("c1", "UNSET", "2024-01-01"), failed])[0]).toEqual(["c2", "next", "CONTINUE_AFTER_FAIL"]);
    expect(cards([failed, reg("c1", "PASSED", "2024-01-01")])).toEqual([["c2", "next", "NEXT_COURSE"]]);
  });

  it("drops retired or not-in-term courses", () => {
    const cat = [catalog[0], { id: "c2", sequence: 2, active: false }, catalog[2]];
    expect(cards([reg("c1", "UNSET", "2026-01-01")], allCourseIds, cat)).toEqual([["c1", "again", "RETAKE"]]);
    expect(cards([reg("c1", "UNSET", "2026-01-01")], ["c2"])).toEqual([["c2", "next", "NEXT_COURSE"]]);
  });
});

describe("existingRegistrationBlock", () => {
  /** 1 Nov – 31 Dec 2026: registration ends on 1 Dec at the latest. */
  const dates = { ...CLOSED, startsOn: new Date("2026-11-01"), endsOn: new Date("2026-12-31") };
  const openTerm = (id: string, courseIds = allCourseIds): ExistingTermRef => ({ id, ...dates, opensAt: opened, closesAt: null, courseIds });
  const closedTerm = (id: string): ExistingTermRef => ({ ...openTerm(id), closesAt: new Date("2026-11-10T00:00:00.000Z") });
  const block = (registrations: CardRegistration[], terms: ExistingTermRef[], cat = catalog, at = now) =>
    existingRegistrationBlock({ catalog: cat, registrations, terms, now: at });

  it("goes by the existing students' own opening time, set or automatic", () => {
    const spring3 = {
      ...CLOSED,
      startsOn: new Date("2027-03-01"),
      endsOn: new Date("2027-04-25"),
      previous: { startsOn: new Date("2027-01-04"), endsOn: new Date("2027-02-28") },
      courseIds: allCourseIds,
    };
    const terms: ExistingTermRef[] = [
      { ...spring3, id: "automatic", opensAutomatically: true },
      { ...spring3, id: "existing-only", existingOpensAt: new Date("2027-02-10T06:00:00Z") },
      { ...spring3, id: "new-only", newOpensAt: new Date("2027-02-10T06:00:00Z") },
    ];
    const on = (moment: string) => block([], terms, catalog, new Date(moment));
    expect(on("2027-02-05T09:00:00Z")).toEqual({ state: "NO_OPEN_TERM" }); // new students only
    expect(on("2027-02-21T20:59:59Z")).toEqual({ state: "OK", termIds: ["existing-only"] });
    expect(on("2027-02-21T21:00:00Z")).toEqual({ state: "OK", termIds: ["automatic", "existing-only"] });
  });

  it("is FINISHED when the last course is passed and nothing is left to retake", () => {
    expect(block([reg("c3", "PASSED", "2026-01-01")], [openTerm("open")])).toEqual({ state: "FINISHED" });
    expect(block([reg("c3", "PASSED", "2026-01-01")], [])).toEqual({ state: "FINISHED" });
  });

  it("is FINISHED when the last thing passed was a retake of an earlier course", () => {
    const history = [
      reg("c1", "FAILED", "2025-01-01"),
      reg("c2", "PASSED", "2025-03-01"),
      reg("c3", "PASSED", "2025-06-01"),
      reg("c1", "PASSED", "2026-01-01"),
    ];
    expect(block(history, [openTerm("open")])).toEqual({ state: "FINISHED" });
  });

  it("is not finished when an earlier fail is still open", () => {
    const history = [reg("c1", "FAILED", "2025-01-01"), reg("c3", "PASSED", "2026-01-01")];
    expect(block(history, [openTerm("open")])).toEqual({ state: "OK", termIds: ["open"] });
  });

  it("is NO_OPEN_TERM when no term is open", () => {
    expect(block([reg("c1", "PASSED", "2026-01-01")], [closedTerm("closed")])).toEqual({ state: "NO_OPEN_TERM" });
    expect(block([], [openTerm("empty", [])])).toEqual({ state: "NO_OPEN_TERM" });
  });

  it("is NO_OPEN_TERM once the only term is past its halfway day, even with no closing time or a later one", () => {
    const terms = [openTerm("a"), { ...openTerm("b"), closesAt: new Date("2026-12-20T00:00:00Z") }];
    const on = (moment: string) => block([reg("c1", "PASSED", "2026-01-01")], terms, catalog, new Date(moment));
    expect(on("2026-12-01T20:59:59Z")).toEqual({ state: "OK", termIds: ["a", "b"] });
    expect(on("2026-12-01T21:00:00Z")).toEqual({ state: "NO_OPEN_TERM" });
  });

  it("is ALREADY_REGISTERED when every open term already has a registration", () => {
    const history = [reg("c1", "PASSED", "2026-01-01"), reg("c2", "UNSET", "2026-11-01", "open")];
    expect(block(history, [openTerm("open")])).toEqual({
      state: "ALREADY_REGISTERED",
      registered: [{ termId: "open", courseId: "c2" }],
    });
  });

  it("names the term they are registered in that is going to open for existing students", () => {
    const at = (iso: string) => new Date(iso);
    const automatic = (id: string, startsOn: string, endsOn: string, previous: { startsOn: Date; endsOn: Date } | null): ExistingTermRef => ({
      ...CLOSED,
      id,
      startsOn: at(startsOn),
      endsOn: at(endsOn),
      previous,
      opensAutomatically: true,
      courseIds: allCourseIds,
    });
    const spring1 = { ...automatic("spring1", "2027-01-04", "2027-02-28", null), opensAutomatically: false };
    const spring3 = automatic("spring3", "2027-03-01", "2027-04-25", spring1); // new 2 Feb, existing 22 Feb
    const summer1 = automatic("summer1", "2027-05-03", "2027-06-27", spring3); // existing 26 Apr
    const terms = [spring1, spring3, summer1];
    const inSpring3 = reg("c1", "UNSET", "2027-03-01", "spring3");
    const on = (day: string, history: CardRegistration[], list = terms) => block(history, list, catalog, at(`${day}T09:00:00Z`));

    expect(on("2027-02-10", [inSpring3])).toEqual({ state: "REGISTERED_AHEAD", termId: "spring3", courseId: "c1" });
    // From 22 Feb their term is open: the usual message. Once it closes, the next one is news to them.
    expect(on("2027-02-22", [inSpring3])).toMatchObject({ state: "ALREADY_REGISTERED" });
    expect(on("2027-03-30", [inSpring3])).toEqual({ state: "NO_OPEN_TERM" });
    // Only a term that is running or over, or no term at all.
    expect(on("2027-02-10", [reg("c1", "UNSET", "2027-01-04", "spring1")])).toEqual({ state: "NO_OPEN_TERM" });
    expect(on("2027-02-10", [])).toEqual({ state: "NO_OPEN_TERM" });
    // Registered in a term that isn't going to open for them.
    for (const change of [{ opensAutomatically: false }, { closesAt: at("2027-02-09T09:00:00Z") }]) {
      expect(on("2027-02-10", [inSpring3], [spring1, { ...spring3, ...change }, summer1])).toEqual({ state: "NO_OPEN_TERM" });
    }
    // Another term is open for them: they can register there.
    const open = { ...automatic("other", "2027-02-08", "2027-04-30", null), opensAt: at("2027-02-01T09:00:00Z") };
    expect(on("2027-02-10", [inSpring3], [...terms, open])).toEqual({ state: "OK", termIds: ["other"] });
    // In two of them: the one that opens first.
    const inSummer1 = reg("c2", "UNSET", "2027-05-03", "summer1");
    expect(on("2027-02-10", [inSummer1, inSpring3])).toMatchObject({ termId: "spring3" });
    expect(on("2027-02-10", [inSummer1])).toEqual({ state: "REGISTERED_AHEAD", termId: "summer1", courseId: "c2" });
  });

  it("hides only the terms already registered when several are open", () => {
    const history = [reg("c1", "PASSED", "2026-01-01"), reg("c2", "UNSET", "2026-11-01", "a")];
    expect(block(history, [openTerm("a"), openTerm("b")])).toEqual({ state: "OK", termIds: ["b"] });
  });

  it("is NOTHING_RUNNING when no remaining open term has a card", () => {
    expect(block([reg("c1", "PASSED", "2026-01-01")], [openTerm("open", ["c1", "c3"])])).toEqual({
      state: "NOTHING_RUNNING",
    });
  });

  it("lists only open terms that have a card", () => {
    expect(
      block([reg("c1", "PASSED", "2026-01-01")], [openTerm("x", ["c1"]), openTerm("y", ["c2"]), closedTerm("z")]),
    ).toEqual({ state: "OK", termIds: ["y"] });
  });

  it("gives a student with no history every open term with courses", () => {
    expect(block([], [openTerm("x", ["c2"]), openTerm("y", ["c1"]), openTerm("z", [])])).toEqual({ state: "OK", termIds: ["x", "y"] });
  });
});

describe("parseExistingPayment", () => {
  it("rejects both scholarship ticks together", () => {
    const r = parseExistingPayment({ considerMe: true, hasScholarship: true, hasReceipt: true });
    expect(r).toEqual({ ok: false, error: "BOTH_TICKED" });
  });

  it("requires a receipt unless a scholarship tick is on", () => {
    expect(parseExistingPayment({ considerMe: false, hasScholarship: false, hasReceipt: false })).toEqual({
      ok: false,
      error: "RECEIPT_REQUIRED",
    });
  });

  it.each([
    ["pay only", { considerMe: false, hasScholarship: false, hasReceipt: true }, "PENDING_REVIEW", false, false],
    ["consider me", { considerMe: true, hasScholarship: false, hasReceipt: false }, "AWAITING_SCHOLARSHIP", true, false],
    ["consider me + receipt", { considerMe: true, hasScholarship: false, hasReceipt: true }, "PENDING_REVIEW", true, false],
    ["already have one", { considerMe: false, hasScholarship: true, hasReceipt: false }, "AWAITING_SCHOLARSHIP", false, true],
    ["already have one + receipt", { considerMe: false, hasScholarship: true, hasReceipt: true }, "PENDING_REVIEW", false, true],
  ])("%s", (_name, input, paymentStatus, wantsScholarship, claimsSponsorship) => {
    expect(parseExistingPayment(input)).toEqual({
      ok: true,
      value: { paymentStatus, wantsScholarship, claimsSponsorship, raisesSponsorshipFlag: claimsSponsorship },
    });
  });
});

describe("parseFeedback", () => {
  it("accepts a rating of 1–5 and an optional comment", () => {
    expect(parseFeedback({ rating: "4", comment: "  Good  " })).toEqual({
      ok: true,
      value: { rating: 4, comment: "Good" },
    });
    expect(parseFeedback({ rating: 1, comment: "" })).toEqual({ ok: true, value: { rating: 1, comment: null } });
    expect(parseFeedback({ rating: "", comment: "Only words" })).toEqual({
      ok: true,
      value: { rating: null, comment: "Only words" },
    });
  });

  it("treats both empty as no feedback", () => {
    expect(parseFeedback({ rating: "", comment: "   " })).toEqual({ ok: true, value: null });
    expect(parseFeedback({ rating: null, comment: null })).toEqual({ ok: true, value: null });
  });

  it("rejects ratings outside 1–5", () => {
    for (const rating of ["0", "6", "3.5", "x", 7]) {
      expect(parseFeedback({ rating, comment: "" }), String(rating)).toEqual({ ok: false, error: "RATING" });
    }
  });

  it("rejects a comment over 1000 characters", () => {
    expect(FEEDBACK_COMMENT_MAX).toBe(1000);
    expect(parseFeedback({ rating: "", comment: "a".repeat(1000) }).ok).toBe(true);
    expect(parseFeedback({ rating: "", comment: "a".repeat(1001) })).toEqual({ ok: false, error: "COMMENT_LONG" });
  });
});

describe("selectedCardAfterTermChange", () => {
  const a = { courseId: "a" };
  const b = { courseId: "b" };

  it("preselects a single card", () => {
    expect(selectedCardAfterTermChange([b], null)).toBe("b");
    expect(selectedCardAfterTermChange([b], "a")).toBe("b");
  });

  it("keeps the course the student tapped when the new term still offers it", () => {
    expect(selectedCardAfterTermChange([a, b], "b")).toBe("b");
  });

  it("selects nothing among several cards when the tapped course isn't offered", () => {
    expect(selectedCardAfterTermChange([a, b], null)).toBeNull();
    expect(selectedCardAfterTermChange([a, b], "c")).toBeNull();
  });

  it("selects nothing without cards", () => {
    expect(selectedCardAfterTermChange([], "a")).toBeNull();
  });
});

describe("feedback comment counter", () => {
  it("shows only near the 1000-character limit", () => {
    expect(feedbackCounterVisible(899)).toBe(false);
    expect(feedbackCounterVisible(900)).toBe(true);
    expect(feedbackCounterVisible(1000)).toBe(true);
  });
});

describe("parseExistingEdit (the scholarship tick on the edit link)", () => {
  const current = { wantsScholarship: false, claimsSponsorship: false, hasReceipt: true };

  it("leaves payment alone when the tick doesn't change", () => {
    expect(parseExistingEdit({ current, hasScholarship: false, newReceipt: false })).toEqual({
      ok: true,
      value: { claimsSponsorship: false, paymentStatus: null, flag: "none" },
    });
  });

  it("ticking raises the flag; status follows the receipt", () => {
    expect(parseExistingEdit({ current, hasScholarship: true, newReceipt: false })).toEqual({
      ok: true,
      value: { claimsSponsorship: true, paymentStatus: "PENDING_REVIEW", flag: "raise" },
    });
    const noReceipt = { ...current, hasReceipt: false, wantsScholarship: false };
    // (A pay-only registration always has a receipt; this is the tick → untick → tick case.)
    expect(parseExistingEdit({ current: { ...noReceipt, claimsSponsorship: false }, hasScholarship: true, newReceipt: false }))
      .toEqual({ ok: true, value: { claimsSponsorship: true, paymentStatus: "AWAITING_SCHOLARSHIP", flag: "raise" } });
  });

  it("unticking with no receipt needs a new receipt, then resolves the flag", () => {
    const ticked = { wantsScholarship: false, claimsSponsorship: true, hasReceipt: false };
    expect(parseExistingEdit({ current: ticked, hasScholarship: false, newReceipt: false })).toEqual({
      ok: false,
      error: "RECEIPT_REQUIRED",
    });
    expect(parseExistingEdit({ current: ticked, hasScholarship: false, newReceipt: true })).toEqual({
      ok: true,
      value: { claimsSponsorship: false, paymentStatus: "PENDING_REVIEW", flag: "resolve" },
    });
  });

  it("unticking with a receipt on file just resolves the flag", () => {
    const ticked = { wantsScholarship: false, claimsSponsorship: true, hasReceipt: true };
    expect(parseExistingEdit({ current: ticked, hasScholarship: false, newReceipt: false })).toEqual({
      ok: true,
      value: { claimsSponsorship: false, paymentStatus: "PENDING_REVIEW", flag: "resolve" },
    });
  });

  describe("after a decline (a declined receipt doesn't count)", () => {
    const declined = { wantsScholarship: false, claimsSponsorship: false, hasReceipt: false };

    it("changing only the term or course leaves the payment alone, and needs no receipt there", () => {
      expect(parseExistingEdit({ current: declined, hasScholarship: false, newReceipt: false })).toEqual({
        ok: true,
        value: { claimsSponsorship: false, paymentStatus: null, flag: "none" },
      });
      const applied = { ...declined, wantsScholarship: true };
      expect(parseExistingEdit({ current: applied, hasScholarship: false, newReceipt: false })).toMatchObject({
        ok: true,
        value: { paymentStatus: null },
      });
    });

    it("a new receipt goes through the payment page, not this form", () => {
      expect(parseExistingEdit({ current: declined, hasScholarship: false, newReceipt: true })).toEqual({
        ok: false,
        error: "RECEIPT_NOT_ALLOWED",
      });
    });

    it("ticking “I already have a scholarship” waits for an Admin; unticking then needs a new receipt", () => {
      expect(parseExistingEdit({ current: declined, hasScholarship: true, newReceipt: false })).toEqual({
        ok: true,
        value: { claimsSponsorship: true, paymentStatus: "AWAITING_SCHOLARSHIP", flag: "raise" },
      });
      const ticked = { ...declined, claimsSponsorship: true };
      expect(parseExistingEdit({ current: ticked, hasScholarship: false, newReceipt: false })).toEqual({
        ok: false,
        error: "RECEIPT_REQUIRED",
      });
    });
  });

  it("once the payment link was sent, no edit makes it wait for a scholarship again", () => {
    // As the link leaves it: ticked, no receipt.
    const linkSent = { wantsScholarship: false, claimsSponsorship: true, hasReceipt: false };
    const outcomes = [true, false].flatMap((hasScholarship) =>
      [true, false].map((newReceipt) => parseExistingEdit({ current: linkSent, hasScholarship, newReceipt })),
    );
    expect(outcomes.flatMap((o) => (o.ok ? [o.value.paymentStatus] : []))).toEqual([null, "PENDING_REVIEW"]);
  });

  it("is exclusive with a scholarship application", () => {
    const applied = { wantsScholarship: true, claimsSponsorship: false, hasReceipt: false };
    expect(parseExistingEdit({ current: applied, hasScholarship: true, newReceipt: false })).toEqual({
      ok: false,
      error: "BOTH_TICKED",
    });
    expect(parseExistingEdit({ current: applied, hasScholarship: false, newReceipt: false }).ok).toBe(true);
  });

  it("never replaces or adds a receipt except to untick", () => {
    expect(parseExistingEdit({ current, hasScholarship: false, newReceipt: true })).toEqual({
      ok: false,
      error: "RECEIPT_NOT_ALLOWED",
    });
    const ticked = { wantsScholarship: false, claimsSponsorship: true, hasReceipt: false };
    expect(parseExistingEdit({ current: ticked, hasScholarship: true, newReceipt: true })).toEqual({
      ok: false,
      error: "RECEIPT_NOT_ALLOWED",
    });
  });
});
