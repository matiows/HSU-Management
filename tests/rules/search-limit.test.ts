import { describe, expect, it } from "vitest";
import { clientAddressFrom, searchLimitKey } from "@/lib/search-limit";

const headers = (values: Record<string, string>) => new Headers(values);

describe("clientAddressFrom", () => {
  it("uses the first x-forwarded-for value", () => {
    expect(clientAddressFrom(headers({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" }))).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip, then a fixed value", () => {
    expect(clientAddressFrom(headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientAddressFrom(headers({}))).toBe("unknown");
  });
});

describe("searchLimitKey", () => {
  it("hashes the address with the secret and never contains it", () => {
    const key = searchLimitKey("203.0.113.7", "secret-a");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain("203");
    expect(searchLimitKey("203.0.113.7", "secret-a")).toBe(key);
    expect(searchLimitKey("203.0.113.7", "secret-b")).not.toBe(key);
    expect(searchLimitKey("203.0.113.8", "secret-a")).not.toBe(key);
  });

  it("refuses to run without a secret", () => {
    expect(() => searchLimitKey("203.0.113.7", "")).toThrow(/SEARCH_LIMIT_SECRET/);
  });
});
