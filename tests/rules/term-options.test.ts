import { describe, expect, it } from "vitest";
import { termNote, termOptions } from "@/app/(student)/register/shared/term-options";
import { getMessages, type Lang } from "@/i18n";

const current = { id: "a", label: "2026-2027: Fall 3 (11-12/2026)", startsOn: "2026-12-16", started: true };
const upcoming = { id: "b", label: "2026-2027: Spring 1 (1-2/2027)", startsOn: "2027-01-04", started: false };
const options = (lang: Lang, terms = [current, upcoming]) => termOptions(terms, getMessages(lang).newForm.courseStep);

describe("the open terms a student can choose from", () => {
  it("say whether each is current or upcoming, and when it started or starts (English)", () => {
    expect(options("en")).toEqual([
      { value: "a", label: current.label, note: "Current, started 16 Dec 2026" },
      { value: "b", label: upcoming.label, note: "Upcoming, starts 4 Jan 2027" },
    ]);
  });

  it("say it in Amharic with the date in English", () => {
    expect(options("am").map((option) => option.note)).toEqual([
      "በመካሄድ ላይ፣ በ16 Dec 2026 ተጀምሯል",
      "ቀጣይ፣ በ4 Jan 2027 ይጀምራል",
    ]);
  });

  it("say the same with one term", () => {
    expect(options("en", [upcoming])).toEqual([{ value: "b", label: upcoming.label, note: "Upcoming, starts 4 Jan 2027" }]);
    expect(options("am", [current])).toEqual([{ value: "a", label: current.label, note: "በመካሄድ ላይ፣ በ16 Dec 2026 ተጀምሯል" }]);
  });

  it("and so does a term shown as plain text", () => {
    const { courseStep } = getMessages("en").newForm;
    expect(termNote(upcoming, courseStep)).toBe("Upcoming, starts 4 Jan 2027");
    expect(termNote(current, courseStep)).toBe("Current, started 16 Dec 2026");
  });
});
