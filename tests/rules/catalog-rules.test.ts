import { describe, expect, it } from "vitest";
import {
  addisInputs,
  cleanCourse,
  closeNowWindow,
  closingChange,
  defaultClock,
  describeRegistration,
  formatAddis,
  formatDay,
  halfwayClosing,
  halfwayProblem,
  minuteChoices,
  openNowProblem,
  openNowWindow,
  openingAfterClosing,
  parseAddisTime,
  parseDate,
  parseFee,
  windowProblem,
  overlappingForms,
  windowState as windowStateFor,
  type TermWindow,
  type Window,
  type WindowState,
} from "@/lib/catalog-rules";
import { CLOSED } from "./window-helpers";

// One opening time for both forms here; a time per form and automatic opening are in opening-times.test.ts.

const at = (iso: string) => new Date(iso);

/** With one opening time, both forms are always in the same state. */
function windowState(window: TermWindow, now: Date): WindowState {
  const state = windowStateFor(window, "new", now);
  expect(windowStateFor(window, "existing", now)).toEqual(state);
  return state;
}
const windowsOverlap = (a: TermWindow, b: TermWindow) => {
  const forms = overlappingForms(a, b);
  expect([0, 2]).toContain(forms.length);
  return forms.length === 2;
};
/** What an Admin has set, without dates. */
const set = (opensAt: Date | null, closesAt: Date | null): Window => ({ ...CLOSED, opensAt, closesAt });

/** A term with its learning dates; never opened unless a window is given. */
const term = (startsOn: string, endsOn: string, opens: string | null = null, closes: string | null = null): TermWindow => ({
  ...CLOSED,
  startsOn: at(startsOn),
  endsOn: at(endsOn),
  opensAt: opens ? at(opens) : null,
  closesAt: closes ? at(closes) : null,
});

describe("course details", () => {
  it("keeps codes of capital letters, digits and hyphens, and tidies names", () => {
    expect(cleanCourse({ code: " HMA-ETHM-504 ", nameAm: " ሥነ  ምግባር ", nameEn: "Ethics " })).toEqual({
      ok: true,
      value: { code: "HMA-ETHM-504", nameAm: "ሥነ ምግባር", nameEn: "Ethics" },
    });
  });

  it("writes a lowercase code in capitals", () => {
    expect(cleanCourse({ code: "hma-ethm-504", nameAm: "ሀ", nameEn: "A" })).toMatchObject({ ok: true, value: { code: "HMA-ETHM-504" } });
  });

  it("refuses other characters in the code, and empty names", () => {
    for (const code of ["HMA ETHM 504", "HMA_504", "-HMA", "HMA--504", "ሀ-504"]) {
      expect(cleanCourse({ code, nameAm: "ሀ", nameEn: "A" })).toMatchObject({ ok: false, error: expect.stringMatching(/capital letters, digits and hyphens/) });
    }
    expect(cleanCourse({ code: "", nameAm: "ሀ", nameEn: "A" })).toEqual({ ok: false, error: "Enter the course code." });
    expect(cleanCourse({ code: "X-1", nameAm: " ", nameEn: "A" })).toEqual({ ok: false, error: "Enter the Amharic name." });
    expect(cleanCourse({ code: "X-1", nameAm: "ሀ", nameEn: "" })).toEqual({ ok: false, error: "Enter the English name." });
  });
});

describe("fee", () => {
  it("takes whole birr above 0", () => {
    expect(parseFee(" 1600 ")).toEqual({ ok: true, value: 1600 });
    expect(parseFee("1")).toEqual({ ok: true, value: 1 });
  });

  it("refuses 0, decimals, negatives and text", () => {
    expect(parseFee("0")).toMatchObject({ ok: false, error: expect.stringMatching(/above 0/) });
    for (const bad of ["1600.50", "-5", "", "abc", "1,600"]) {
      expect(parseFee(bad)).toMatchObject({ ok: false, error: expect.stringMatching(/whole birr/) });
    }
  });
});

describe("term dates", () => {
  it("reads calendar dates and requires them", () => {
    expect(parseDate("2026-11-02", "start date")).toEqual({ ok: true, value: at("2026-11-02T00:00:00Z") });
    expect(parseDate(" ", "start date")).toEqual({ ok: false, error: "Enter the start date." });
    expect(parseDate("2026-02-30", "start date")).toEqual({ ok: false, error: "Enter a valid start date." });
    expect(parseDate("2026--30", "end date")).toEqual({ ok: false, error: "Enter a valid end date." });
  });
});

describe("opening and closing times (Addis Ababa, 12-hour clock)", () => {
  const time = (date: string, hour = "", minute = "", period = "") => ({ date, hour, minute, period });

  it("turns an Addis Ababa date and 12-hour time into the right moment", () => {
    expect(parseAddisTime(time("2026-12-15", "9", "00", "AM"), "opening")).toEqual({ ok: true, value: at("2026-12-15T06:00:00Z") });
    expect(parseAddisTime(time("2026-12-15", "6", "30", "PM"), "opening")).toEqual({ ok: true, value: at("2026-12-15T15:30:00Z") });
    expect(parseAddisTime(time("2026-12-15", "12", "15", "AM"), "opening")).toEqual({ ok: true, value: at("2026-12-14T21:15:00Z") });
    expect(parseAddisTime(time("2026-12-15", "12", "00", "PM"), "opening")).toEqual({ ok: true, value: at("2026-12-15T09:00:00Z") });
    expect(parseAddisTime(time(""), "closing")).toEqual({ ok: true, value: null });
  });

  it("a date without a time means the start of the day to open, the end of the day to close", () => {
    expect(parseAddisTime(time("2026-12-15"), "opening")).toEqual({ ok: true, value: at("2026-12-14T21:00:00Z") });
    expect(parseAddisTime(time("2026-12-15"), "closing")).toEqual({ ok: true, value: at("2026-12-15T20:59:59.999Z") });
    expect(defaultClock("opening")).toEqual({ hour: "12", minute: "00", period: "AM" });
    expect(defaultClock("closing")).toEqual({ hour: "11", minute: "59", period: "PM" });
  });

  it("closing at 11:59 PM keeps the last minute of the day; any other time is that exact moment", () => {
    expect(parseAddisTime(time("2026-12-15", "11", "59", "PM"), "closing")).toEqual({ ok: true, value: at("2026-12-15T20:59:59.999Z") });
    expect(formatAddis(at("2026-12-15T20:59:59.999Z"))).toBe("15 Dec 2026, 11:59 PM");
    expect(parseAddisTime(time("2026-12-15", "11", "45", "PM"), "closing")).toEqual({ ok: true, value: at("2026-12-15T20:45:00Z") });
    expect(parseAddisTime(time("2026-12-15", "11", "59", "AM"), "closing")).toEqual({ ok: true, value: at("2026-12-15T08:59:00Z") });
    expect(parseAddisTime(time("2026-12-15", "11", "59", "PM"), "opening")).toEqual({ ok: true, value: at("2026-12-15T20:59:00Z") });
  });

  it("needs a real date, and all three time parts once any is chosen", () => {
    expect(parseAddisTime(time("", "9", "00", "AM"), "opening")).toEqual({ ok: false, error: "Choose a date for the opening time." });
    expect(parseAddisTime(time("2026-13-01", "9", "00", "AM"), "opening")).toEqual({ ok: false, error: "Enter a valid opening date." });
    for (const bad of [time("2026-12-15", "9"), time("2026-12-15", "13", "00", "AM"), time("2026-12-15", "0", "00", "AM"), time("2026-12-15", "9", "60", "PM"), time("2026-12-15", "9", "00", "XM")]) {
      expect(parseAddisTime(bad, "closing")).toEqual({ ok: false, error: "Choose the hour, minutes and AM or PM for the closing time." });
    }
  });

  it("offers minutes in 15-minute steps, plus a saved minute that isn't one of them", () => {
    expect(minuteChoices("")).toEqual(["00", "15", "30", "45"]);
    expect(minuteChoices("30")).toEqual(["00", "15", "30", "45"]);
    expect(minuteChoices("37")).toEqual(["00", "15", "30", "37", "45"]);
    expect(minuteChoices("59")).toEqual(["00", "15", "30", "45", "59"]);
  });

  it("shows moments back in Addis Ababa time on the 12-hour clock", () => {
    expect(formatAddis(at("2026-12-15T15:30:00Z"))).toBe("15 Dec 2026, 6:30 PM");
    expect(formatAddis(at("2026-12-14T21:05:00Z"))).toBe("15 Dec 2026, 12:05 AM");
    expect(formatAddis(at("2026-12-15T09:00:00Z"))).toBe("15 Dec 2026, 12:00 PM");
    expect(addisInputs(at("2026-12-14T21:30:00Z"))).toEqual({ date: "2026-12-15", hour: "12", minute: "30", period: "AM" });
    expect(addisInputs(at("2026-12-15T15:37:42Z"))).toEqual({ date: "2026-12-15", hour: "6", minute: "37", period: "PM" });
    expect(addisInputs(null)).toEqual({ date: "", hour: "", minute: "", period: "" });
    expect(formatDay(at("2026-11-02T00:00:00Z"))).toBe("2 Nov 2026");
  });

  it("refuses a closing time without an opening time, or before it", () => {
    const problem = (opens: string | null, closes: string | null) =>
      windowProblem(term("2027-01-04", "2027-02-28", opens, closes), term("2027-01-04", "2027-02-28"));
    expect(problem(null, "2026-12-20T00:00:00Z")).toMatch(/opening time before/);
    expect(problem("2026-12-20T00:00:00Z", "2026-12-20T00:00:00Z")).toBe("The closing time must be after the opening time.");
    expect(problem("2026-12-20T00:00:00Z", null)).toBeNull();
    expect(problem(null, null)).toBeNull();
  });
});

describe("whether a term is open", () => {
  const now = at("2026-12-11T10:00:00Z");
  /** 4 Jan – 28 Feb 2027: registration ends on 1 Feb 2027 at the latest. */
  const spring = (opens: string | null, closes: string | null = null) => term("2027-01-04", "2027-02-28", opens, closes);
  const HALFWAY = at("2027-02-01T20:59:59.999Z");

  it("is open while now is inside the window, and with no closing time until the halfway day", () => {
    expect(windowState(spring("2026-12-01T00:00:00Z", "2026-12-20T00:00:00Z"), now)).toEqual({
      state: "open",
      closesAt: at("2026-12-20T00:00:00Z"),
    });
    expect(windowState(spring("2026-12-11T10:00:00Z"), now)).toEqual({ state: "open", closesAt: HALFWAY });
  });

  it("is scheduled before the opening time and closed after the closing time", () => {
    expect(windowState(spring("2026-12-12T00:00:00Z"), now)).toEqual({
      state: "scheduled",
      opensAt: at("2026-12-12T00:00:00Z"),
      closesAt: HALFWAY,
    });
    expect(windowState(spring("2026-12-01T00:00:00Z", "2026-12-11T10:00:00Z"), now)).toEqual({ state: "closed" });
    expect(windowState(spring(null), now)).toEqual({ state: "closed" });
  });

  it("describes the state for staff, always with the real closing date", () => {
    const text = (window: TermWindow) => describeRegistration(window, now);
    expect(text(spring("2026-12-01T00:00:00Z", "2026-12-20T15:00:00Z"))).toBe("Open until 20 Dec 2026, 6:00 PM");
    expect(text(spring("2026-12-01T00:00:00Z"))).toBe("Open until 1 Feb 2027, 11:59 PM");
    expect(text(spring("2026-12-15T06:00:00Z"))).toBe("Opens on 15 Dec 2026, 9:00 AM, closes 1 Feb 2027, 11:59 PM");
    expect(text(spring(null))).toBe("Closed");
  });

  it("Open now opens at this moment and keeps a closing time that's still ahead", () => {
    expect(openNowWindow(set(null, null), now)).toMatchObject({ opensAt: now, closesAt: null });
    const later = at("2026-12-20T00:00:00Z");
    expect(openNowWindow(set(at("2026-12-15T00:00:00Z"), later), now)).toMatchObject({ opensAt: now, closesAt: later });
    expect(openNowWindow(set(at("2026-12-01T00:00:00Z"), at("2026-12-05T00:00:00Z")), now)).toMatchObject({
      opensAt: now,
      closesAt: null,
    });
  });

  it("Close now sets the closing time to this moment", () => {
    const opened = at("2026-12-01T00:00:00Z");
    expect(closeNowWindow(set(opened, null), now)).toMatchObject({ opensAt: opened, closesAt: now });
  });
});

describe("registration closes by halfway", () => {
  /** 1 Nov – 31 Dec 2026: the last day to register is 1 Dec. */
  const fall = (opens: string | null = "2026-10-20T06:00:00Z", closes: string | null = null) =>
    term("2026-11-01", "2026-12-31", opens, closes);

  it("ends at 11:59 PM Addis Ababa time on start + half the days, counting the first and the last day", () => {
    const lastMoment = (startsOn: string, endsOn: string) => formatAddis(halfwayClosing(term(startsOn, endsOn)));
    expect(lastMoment("2026-11-01", "2026-12-31")).toBe("1 Dec 2026, 11:59 PM");
    expect(lastMoment("2027-01-04", "2027-02-28")).toBe("1 Feb 2027, 11:59 PM");
    // An odd number of days rounds down.
    expect(lastMoment("2027-01-04", "2027-01-08")).toBe("6 Jan 2027, 11:59 PM");
    expect(lastMoment("2027-01-04", "2027-01-04")).toBe("4 Jan 2027, 11:59 PM");
  });

  it("is still open during the last minute, and closed from midnight in Addis Ababa", () => {
    expect(windowState(fall(), at("2026-12-01T20:59:59Z"))).toMatchObject({ state: "open" });
    expect(windowState(fall(), at("2026-12-01T21:00:00Z"))).toEqual({ state: "closed" });
  });

  it("the earlier of the halfway day and the Admin's closing time wins", () => {
    const now = at("2026-11-10T09:00:00Z");
    const closes = (closesAt: string | null) => describeRegistration(fall(undefined, closesAt), now);
    expect(closes("2026-11-20T15:00:00Z")).toBe("Open until 20 Nov 2026, 6:00 PM");
    expect(closes("2026-12-20T15:00:00Z")).toBe("Open until 1 Dec 2026, 11:59 PM");
    expect(closes(null)).toBe("Open until 1 Dec 2026, 11:59 PM");
    // 11:59 PM picked by an Admin on the halfway day is the same moment.
    const picked = parseAddisTime({ date: "2026-12-01", hour: "11", minute: "59", period: "PM" }, "closing");
    expect(picked).toEqual({ ok: true, value: halfwayClosing(fall()) });
  });

  it("never says a term opens when it closes before that", () => {
    expect(windowState(fall("2026-12-05T06:00:00Z"), at("2026-11-10T09:00:00Z"))).toEqual({ state: "closed" });
  });

  it("refuses Open now after the last day and names it", () => {
    expect(openNowProblem(fall(null), at("2026-12-01T20:59:59Z"))).toBeNull();
    expect(openNowProblem(fall(null), at("2026-12-01T21:00:00Z"))).toBe(
      "This term can't open any more: the last day to register was 1 Dec 2026, halfway through the term.",
    );
  });

  it("refuses an opening or a closing time after the last day and names it", () => {
    expect(halfwayProblem(fall("2026-12-01T20:45:00Z"))).toBeNull();
    expect(halfwayProblem(fall("2026-12-01T21:00:00Z"))).toBe(
      "The opening time is too late: the last day to register is 1 Dec 2026, halfway through the term.",
    );
    expect(halfwayProblem(fall(undefined, "2026-12-01T20:59:59.999Z"))).toBeNull();
    expect(halfwayProblem(fall(undefined, "2026-12-01T21:00:00Z"))).toBe(
      "The closing time is too late: the last day to register is 1 Dec 2026, halfway through the term.",
    );
    expect(halfwayProblem(fall(null))).toBeNull();
  });
});

describe("changing the dates of a term that has an opening time", () => {
  const now = at("2026-11-10T09:00:00Z");
  const OPENED = "2026-10-20T06:00:00Z";
  const change = (before: TermWindow, startsOn: string, endsOn: string, when = now) =>
    closingChange(before, { ...before, startsOn: at(startsOn), endsOn: at(endsOn) }, when);
  const fall = (opens: string | null, closes: string | null = null) => term("2026-11-01", "2026-12-31", opens, closes);
  const DEC_1 = at("2026-12-01T20:59:59.999Z");

  it("says from when to when the closing date moves", () => {
    expect(change(fall(OPENED), "2026-11-05", "2026-12-31")).toEqual({
      effect: "moves",
      from: DEC_1,
      to: at("2026-12-03T20:59:59.999Z"),
    });
    expect(change(fall("2026-11-20T06:00:00Z"), "2026-11-01", "2026-12-20")).toEqual({
      effect: "moves",
      from: DEC_1,
      to: at("2026-11-26T20:59:59.999Z"),
    });
  });

  it("is nothing when the real closing date stays the same", () => {
    // Half of 61 days, rounded down, is half of 60.
    expect(change(fall(OPENED), "2026-11-01", "2026-12-30")).toBeNull();
    // The Admin's closing time is earlier than both halfway days.
    expect(change(fall(OPENED, "2026-11-15T15:00:00Z"), "2026-11-05", "2026-12-20")).toBeNull();
  });

  it("is nothing for a term that was never opened or scheduled", () => {
    expect(change(fall(null), "2026-11-05", "2026-12-20")).toBeNull();
  });

  it("says when registration closes right away, opens again or stays closed", () => {
    const later = at("2026-12-04T09:00:00Z");
    expect(change(fall(OPENED), "2026-10-20", "2026-11-20")).toMatchObject({ effect: "closes", to: at("2026-11-05T20:59:59.999Z") });
    expect(change(fall(OPENED), "2026-11-20", "2026-12-31", later)).toMatchObject({ effect: "opens", from: DEC_1 });
    expect(change(fall(OPENED), "2026-11-03", "2026-12-31", later)).toMatchObject({ effect: "stays_closed", from: DEC_1 });
  });

  it("refuses a scheduled opening after the new closing date, not one that has passed", () => {
    const moved = (opens: string) => openingAfterClosing(fall(opens), now);
    expect(moved("2026-12-05T06:00:00Z")).toBe(
      "With these dates, registration closes on 1 Dec 2026, 11:59 PM, before its scheduled opening on 5 Dec 2026, 9:00 AM. Move the opening time first, then change the dates.",
    );
    expect(moved("2026-11-20T06:00:00Z")).toBeNull();
    expect(openingAfterClosing(fall("2026-12-05T06:00:00Z"), at("2026-12-06T09:00:00Z"))).toBeNull();
    expect(openingAfterClosing(fall(null), now)).toBeNull();
  });
});

describe("overlapping windows (warning only)", () => {
  /** Terms whose halfway day is far away, unless the dates say otherwise. */
  const w = (opens: string | null, closes: string | null = null) => term("2027-09-01", "2027-10-30", opens, closes);

  it("finds windows that share any moment, including ones without a closing time", () => {
    expect(windowsOverlap(w("2026-12-01", "2026-12-10"), w("2026-12-09", "2026-12-20"))).toBe(true);
    expect(windowsOverlap(w("2026-12-01"), w("2027-02-01", "2027-02-10"))).toBe(true);
  });

  it("ignores windows that only touch, or terms with no window", () => {
    expect(windowsOverlap(w("2026-12-01", "2026-12-10"), w("2026-12-10", "2026-12-20"))).toBe(false);
    expect(windowsOverlap(w(null), w("2026-12-01"))).toBe(false);
  });

  it("counts a window only up to the halfway day of its term", () => {
    const fall = term("2026-11-01", "2026-12-31", "2026-10-20T06:00:00Z"); // closes 1 Dec
    expect(windowsOverlap(fall, w("2026-12-01T09:00:00Z"))).toBe(true);
    expect(windowsOverlap(fall, w("2026-12-01T21:00:00Z"))).toBe(false);
    // Opens after its own halfway day: there is no window at all.
    expect(windowsOverlap(term("2026-11-01", "2026-12-31", "2026-12-20"), w("2026-11-20"))).toBe(false);
  });
});
