import { describe, expect, it } from "vitest";
import {
  isReceiptTempPath,
  addisFileTimestamp,
  personNameForFile,
  receiptFileName,
  receiptFinalPath,
  receiptTempPath,
  sanitizeFileNamePart,
  termSlugFromLabel,
} from "@/lib/file-rules";

describe("termSlugFromLabel", () => {
  it("turns a Populi label into the folder / TermShort slug", () => {
    expect(termSlugFromLabel("2026-2027: Fall 3 (11-12/2026)")).toBe("2026-2027_Fall_3");
    expect(termSlugFromLabel("2025-2026: Spring 1 (3-4/2026)")).toBe("2025-2026_Spring_1");
  });

  it("refuses a label that is not Populi-shaped", () => {
    expect(() => termSlugFromLabel("Fall 2026")).toThrow(/Populi/i);
  });
});

describe("sanitizeFileNamePart", () => {
  it("keeps Latin and Ethiopic letters, digits and underscores; spaces become underscores", () => {
    expect(sanitizeFileNamePart("Abebe Kebede")).toBe("Abebe_Kebede");
    expect(sanitizeFileNamePart("አበበ ኃይለ")).toBe("አበበ_ኃይለ");
    expect(sanitizeFileNamePart("O'Brien")).toBe("OBrien");
    expect(sanitizeFileNamePart("  Mary-Jane  ")).toBe("MaryJane");
  });

  it("falls back when nothing usable remains", () => {
    expect(sanitizeFileNamePart("!!!")).toBe("Student");
    expect(sanitizeFileNamePart("")).toBe("Student");
  });
});

describe("personNameForFile", () => {
  it("uses first + last when last is present", () => {
    expect(personNameForFile({ firstName: "Abebe", middleName: "Tesfaye", lastName: "Kebede" })).toBe("Abebe_Kebede");
  });

  it("uses first + middle when last is empty", () => {
    expect(personNameForFile({ firstName: "Abebe", middleName: "Tesfaye", lastName: "" })).toBe("Abebe_Tesfaye");
    expect(personNameForFile({ firstName: "Abebe", middleName: "Tesfaye", lastName: null })).toBe("Abebe_Tesfaye");
  });

  it("uses first alone when middle and last are empty", () => {
    expect(personNameForFile({ firstName: "Abebe", middleName: "", lastName: "" })).toBe("Abebe");
  });
});

describe("addisFileTimestamp", () => {
  it("formats in Africa/Addis_Ababa as YYYYMMDD-HHMMSS", () => {
    // 2026-12-18 09:05:07 UTC → 12:05:07 Addis (UTC+3)
    expect(addisFileTimestamp(new Date("2026-12-18T09:05:07.000Z"))).toBe("20261218-120507");
  });
});

describe("receipt paths and names", () => {
  it("builds the final folder path and file name", () => {
    const when = new Date("2026-12-18T09:05:07.000Z");
    const name = receiptFileName({
      firstName: "Abebe",
      middleName: null,
      lastName: "Kebede",
      termLabel: "2026-2027: Fall 3 (11-12/2026)",
      courseCode: "HMA-ETHM-501",
      ext: "jpg",
      at: when,
    });
    expect(name).toBe("Abebe_Kebede_2026-2027_Fall_3_HMA-ETHM-501_receipt_20261218-120507.jpg");
    expect(
      receiptFinalPath({
        termLabel: "2026-2027: Fall 3 (11-12/2026)",
        courseCode: "HMA-ETHM-501",
        fileName: name,
      }),
    ).toBe(`HSU/2026-2027_Fall_3/HMA-ETHM-501/receipt/${name}`);
  });

  it("puts temps under tmp/", () => {
    expect(receiptTempPath("upload-id-1", "heic")).toBe("tmp/upload-id-1.heic");
    expect(receiptTempPath("upload-id-2", ".PDF")).toBe("tmp/upload-id-2.pdf");
  });

  it("accepts back only a path it can have made, never one that leads out of tmp/ (Slice 7)", () => {
    expect(isReceiptTempPath(receiptTempPath("1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed", "jpg"))).toBe(true);
    for (const path of [
      "tmp/../HSU/2026-2027_Fall_3/HMA-ETHM-501/receipt/other.jpg",
      "tmp/a/../../HSU/other.jpg",
      "tmp/%2e%2e/HSU/other.jpg",
      "tmp/..",
      "tmp/",
      "HSU/other.jpg",
      "/tmp/a.jpg",
      "tmp/a.jpg?x=1",
      "tmp/a.jpg\n",
      "",
    ]) {
      expect(isReceiptTempPath(path), path).toBe(false);
    }
  });
});
