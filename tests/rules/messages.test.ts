import { describe, expect, it } from "vitest";
import { am } from "@/i18n/am";
import { en } from "@/i18n/en";
import { DEFAULT_LANG, getMessages, otherLang, parseLang } from "@/i18n";

function flatten(obj: object, prefix = ""): Record<string, unknown> {
  return Object.entries(obj).reduce<Record<string, unknown>>((acc, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") Object.assign(acc, flatten(value, path));
    else acc[path] = value;
    return acc;
  }, {});
}

describe("student-facing text", () => {
  const amFlat = flatten(am);
  const enFlat = flatten(en);

  it("every Amharic text has an English version", () => {
    const missing = Object.keys(amFlat).filter((k) => !(k in enFlat));
    expect(missing).toEqual([]);
  });

  it("every English text has an Amharic version", () => {
    const missing = Object.keys(enFlat).filter((k) => !(k in amFlat));
    expect(missing).toEqual([]);
  });

  it("no text is empty in either language", () => {
    const empty = [
      ...Object.entries(amFlat).map(([k, v]) => ["am", k, v] as const),
      ...Object.entries(enFlat).map(([k, v]) => ["en", k, v] as const),
    ].filter(([, , v]) => typeof v !== "string" || v.trim() === "");
    expect(empty).toEqual([]);
  });

  it("the comparison catches a missing translation", () => {
    const broken = flatten({ ...en, pages: { ...en.pages, scholarship: {} } });
    expect(Object.keys(amFlat).filter((k) => !(k in broken))).toEqual(["pages.scholarship.title"]);
  });
});

describe("language choice", () => {
  it("defaults to Amharic", () => {
    expect(DEFAULT_LANG).toBe("am");
  });

  it("accepts only am and en", () => {
    expect(parseLang("am")).toBe("am");
    expect(parseLang("en")).toBe("en");
    expect(parseLang("fr")).toBeNull();
    expect(parseLang("EN")).toBeNull();
    expect(parseLang(undefined)).toBeNull();
  });

  it("switches to the other language", () => {
    expect(otherLang("am")).toBe("en");
    expect(otherLang("en")).toBe("am");
  });

  it("returns the right text set", () => {
    expect(getMessages("am")).toBe(am);
    expect(getMessages("en")).toBe(en);
  });
});
