import { describe, expect, it } from "vitest";
import { am, amStaffMessages } from "@/i18n/am";
import { en, enStaffMessages } from "@/i18n/en";
import { DEFAULT_LANG, fillText, getMessages, otherLang, parseLang } from "@/i18n";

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
    const broken = flatten({ ...en, pages: { ...en.pages, registerExisting: {} } });
    expect(Object.keys(amFlat).filter((k) => !(k in broken))).toEqual(["pages.registerExisting.title"]);
  });

  it("the page for late submissions has none until V2", () => {
    for (const flat of [amFlat, enFlat]) expect(Object.keys(flat).filter((k) => /lateSubmission|notOpenYet/.test(k))).toEqual([]);
  });
});

describe("messages staff send to students", () => {
  it("exist in both languages, and none is empty", () => {
    const [amFlat, enFlat] = [flatten(amStaffMessages), flatten(enStaffMessages)];
    expect(Object.keys(amFlat).sort()).toEqual(Object.keys(enFlat).sort());
    for (const text of [...Object.values(amFlat), ...Object.values(enFlat)]) expect(String(text).trim()).not.toBe("");
  });

  it("aren't part of the student text: student pages carry all of that in their page data", () => {
    for (const [t, staff] of [[am, amStaffMessages], [en, enStaffMessages]] as const) {
      const student = JSON.stringify(t);
      for (const text of Object.values(flatten(staff.declineReasons))) expect(student).not.toContain(String(text));
      expect(student).not.toContain(staff.reasonSentence);
    }
  });

  it("the message with a reason has the sentence that is left out without one", () => {
    for (const staff of [amStaffMessages, enStaffMessages]) expect(staff.texts.paymentDeclined).toContain(` ${staff.reasonSentence}`);
  });

  it("the one about HSU has the sentences that are left out or replaced", () => {
    for (const { texts, startSentence, signInSentence } of [amStaffMessages, enStaffMessages]) {
      expect(texts.enrolledOnHsu).toContain(` ${startSentence} ${signInSentence} `);
    }
  });
});

describe("a receipt that wasn't accepted (Slice 7 ticket 03, approved 26 Dec 2026)", () => {
  it("reads word for word as approved", () => {
    expect(am.newForm.thanks.statusDeclined).toBe("የላኩት ደረሰኝ ተቀባይነት አላገኘም።");
    expect(en.newForm.thanks.statusDeclined).toBe("The receipt you sent wasn't accepted.");
  });
});

describe("already registered for a term that isn't open yet (auto-opening ticket 03)", () => {
  it("names the term and the course", () => {
    const values = { term: "2026-2027: Spring 3 (3-4/2027)", course: "Bible Study" };
    expect(fillText(en.existingForm.blocks.registeredAhead, values)).toBe(
      "You're already registered for 2026-2027: Spring 3 (3-4/2027) (Bible Study).",
    );
    expect(fillText(am.existingForm.blocks.registeredAhead, { ...values, course: "መጽሐፍ ቅዱስ ጥናት" })).toBe(
      "ለ2026-2027: Spring 3 (3-4/2027) አስቀድመው ተመዝግበዋል (መጽሐፍ ቅዱስ ጥናት)።",
    );
  });
});

describe("payment page and message texts (Slice 7 ticket 02, approved 26 Dec 2026)", () => {
  it.each([
    [am, "የኮርስ ክፍያ", "ደረሰኙን ይላኩ", "ክፍያዎ ገና አልደረሰንም።", "ደረሰኝ ይጫኑ"],
    [en, "Course payment", "Send receipt", "We haven't received your payment yet.", "Upload a receipt"],
  ])("are word for word as approved", (t, title, send, unpaid, upload) => {
    expect(t.paymentPage).toEqual({ title, send });
    expect(t.newForm.thanks).toMatchObject({ statusUnpaid: unpaid, uploadReceipt: upload });
  });
});

describe("Amharic wording (UI pass D9–D11, D16, D17)", () => {
  it('uses "ተርም" for term, never "የትምህርት ጊዜ"', () => {
    const old = Object.entries(flatten(am)).filter(([, v]) => String(v).includes("የትምህርት ጊዜ"));
    expect(old).toEqual([]);
    expect(am.newForm.courseStep.termLabel).toBe("ተርም");
    expect(am.newForm.courseStep.termConfirm).toBe("ለዚህ ክፍት ተርም ይመዘገባሉ።");
    expect(am.newForm.courseStep.pickTerm).toBe("የትኛውን ተርም መመዝገብ ይፈልጋሉ?");
    expect(am.newForm.errors.term).toBe("ተርም ይምረጡ።");
    expect(am.newForm.thanks.summary.term).toBe("ተርም");
    expect(am.newForm.thanks.termClosedHint).toBe("የመረጡት ተርም አሁን ክፍት አይደለም። መረጃ ማስተካከል ወይም መሰረዝ ይችላሉ።");
  });

  it("scholarship question 4", () => {
    expect(am.newForm.scholarshipStep.courseHelp).toBe("ይህን ኮርስ ለመማር ያነሳሳዎት ወይም የፈለጉበት ምክንያት ምንድን ነው?");
  });

  it("thank-you edit form and cancel popup", () => {
    expect(am.newForm.thanks).toMatchObject({ editHeading: "ምዝገባዎን ያስተካክሉ", close: "ዝጋ", cancelAbort: "አይ፣ ይቆይ" });
    expect(en.newForm.thanks).toMatchObject({ editHeading: "Edit your registration", close: "Close", cancelAbort: "Keep it" });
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
