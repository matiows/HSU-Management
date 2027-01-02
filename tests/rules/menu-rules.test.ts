import { describe, expect, it } from "vitest";
import { menuNumber } from "@/lib/menu-rules";
import { SECTION_LINKS } from "@/lib/permissions";

/** Dashboard ticket 03: which entries of the menu have a number, and what it means for a screen reader. */

const ALL = { hsuEnrollment: 11, paymentReview: 3, scholarshipReview: 4 };

describe("a number in the menu", () => {
  it("says what it means", () => {
    expect(menuNumber(ALL, "paymentReview", "Payment review")).toEqual({ count: 3, says: "Payment review, 3 to review" });
    expect(menuNumber(ALL, "scholarshipReview", "Scholarship review")).toEqual({ count: 4, says: "Scholarship review, 4 to decide or tell" });
    expect(menuNumber(ALL, "hsuEnrollment", "HSU enrollment")).toEqual({ count: 11, says: "HSU enrollment, 11 still to enroll" });
  });

  it("isn't there when nothing waits, and not before it came or when it wasn't sent", () => {
    expect(menuNumber({ paymentReview: 0 }, "paymentReview", "Payment review")).toBeNull();
    expect(menuNumber({}, "paymentReview", "Payment review")).toBeNull();
  });

  it("only these three have one, whatever comes in", () => {
    const sent = Object.fromEntries([...SECTION_LINKS.map(({ section }) => section), "home"].map((key) => [key, 7]));
    const shown = ["home", ...SECTION_LINKS.map(({ section }) => section)].filter((key) => menuNumber(sent, key, key));
    expect(shown).toEqual(["hsuEnrollment", "paymentReview", "scholarshipReview"]);
  });
});
