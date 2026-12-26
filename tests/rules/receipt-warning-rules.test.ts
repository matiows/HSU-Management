import type { RegistrationChoice, StudentSource } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { madeWithExistingForm } from "@/lib/receipt-warning-rules";

/** Slice 7 ticket 07: which of the two student forms the only registration of a student came through. */

const REGISTERED = new Date("2027-01-10T08:00:00.000Z");
const BEFORE = new Date("2027-01-09T08:00:00.000Z");
const AFTER = new Date("2027-01-12T08:00:00.000Z");

const made = (source: StudentSource, choice: RegistrationChoice, goneSince: Date[] = []) =>
  madeWithExistingForm({ source, choice, registeredAt: REGISTERED, goneEntries: goneSince });

describe("madeWithExistingForm", () => {
  it.each<[StudentSource, RegistrationChoice]>([
    ["CSV_IMPORT", "NEW_STUDENT"],
    ["CSV_IMPORT", "NEXT_COURSE"],
    ["STAFF", "NEW_STUDENT"],
    ["STAFF", "NEXT_COURSE"],
  ])("a student who isn't from the New form (%s) can only have used the Existing form: %s", (source, choice) => {
    expect(made(source, choice)).toBe(true);
  });

  it("a student from the New form with one registration ever: that is the one from the New form", () => {
    expect(made("NEW_FORM", "NEW_STUDENT")).toBe(false);
    // Also when staff moved it to another course since (ticket 08), whatever its choice says then.
    expect(made("NEW_FORM", "NEXT_COURSE")).toBe(false);
  });

  it("a student from the New form whose first registration was gone before this one was made", () => {
    expect(made("NEW_FORM", "NEW_STUDENT", [BEFORE])).toBe(true);
    expect(made("NEW_FORM", "NEXT_COURSE", [BEFORE])).toBe(true);
    expect(made("NEW_FORM", "NEW_STUDENT", [AFTER, BEFORE])).toBe(true);
  });

  it("both forms at once, and one of the two was cancelled later: what this one says decides", () => {
    expect(made("NEW_FORM", "NEW_STUDENT", [AFTER])).toBe(false);
    for (const choice of ["NEXT_COURSE", "RETAKE", "CONTINUE_AFTER_FAIL"] as const) {
      expect(made("NEW_FORM", choice, [AFTER]), choice).toBe(true);
    }
  });

  it("a past course added by staff or imported came through no form", () => {
    for (const choice of ["STAFF_SELECTED", "IMPORTED_HISTORY"] as const) {
      expect(made("CSV_IMPORT", choice), choice).toBe(false);
      expect(made("NEW_FORM", choice, [BEFORE]), choice).toBe(false);
    }
  });
});
