import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/paths";

describe("after-sign-in redirect", () => {
  it("keeps same-site paths", () => {
    expect(safeNextPath("/staff-accounts")).toBe("/staff-accounts");
    expect(safeNextPath("/staff-accounts/abc?x=1")).toBe("/staff-accounts/abc?x=1");
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "staff", "", null, undefined])(
    "ignores %s",
    (value) => {
      expect(safeNextPath(value)).toBeNull();
    },
  );
});
