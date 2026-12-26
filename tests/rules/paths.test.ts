import { describe, expect, it } from "vitest";
import { paymentPagePath, safeNextPath, siteAddressFrom } from "@/lib/paths";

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

describe("the site's address in a message to a student (Slice 7)", () => {
  const LIVE = "https://st-philip-college.vercel.app";

  it("on Vercel it is the address Vercel gives, whatever the request says", () => {
    const productionHost = "college.example";
    for (const requestHost of ["evil.example", "localhost:3000", null]) {
      expect(siteAddressFrom({ productionHost, requestHost })).toBe("https://college.example");
    }
  });

  it.each(["localhost:3000", "127.0.0.1:3210", "localhost"])("on this computer (%s) links open the local site", (requestHost) => {
    expect(siteAddressFrom({ productionHost: undefined, requestHost })).toBe(`http://${requestHost}`);
  });

  it.each([
    "evil.example",
    "localhost.evil.example",
    "127.0.0.1.evil.example",
    "localhost:3000@evil.example",
    "evil.example/localhost",
    "localhost:3000\nevil.example",
    "",
    null,
  ])("a forged Host (%s) never ends up in a message", (requestHost) => {
    expect(siteAddressFrom({ productionHost: "", requestHost })).toBe(LIVE);
  });

  it("the payment page's path", () => {
    expect(paymentPagePath("aB3_-x")).toBe("/register/payment/aB3_-x");
  });
});
