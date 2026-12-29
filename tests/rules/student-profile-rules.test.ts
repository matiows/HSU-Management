import { describe, expect, it } from "vitest";
import {
  changedProfileFields,
  dateToInputValue,
  findDuplicateContacts,
  parseProfileInput,
  type ProfileInput,
} from "@/lib/student-profile-rules";

function input(overrides: Partial<ProfileInput> = {}): ProfileInput {
  return {
    title: "",
    firstName: "Mulu",
    middleName: "",
    lastName: "Ayele",
    phone: "",
    secondaryPhone: "",
    email: "",
    secondaryEmail: "",
    gender: "",
    dateOfBirth: "",
    address: "",
    education: "",
    churchServiceRole: "",
    churchParish: "",
    program: "",
    applicationTerm: "",
    ...overrides,
  };
}

describe("parseProfileInput", () => {
  it("requires first and last name", () => {
    expect(parseProfileInput(input({ firstName: "  " })).ok).toBe(false);
    expect(parseProfileInput(input({ lastName: "" })).ok).toBe(false);
  });

  it("trims text and turns empty optional fields into null", () => {
    const result = parseProfileInput(input({ firstName: " Mulu ", phone: " 0911 ", address: "  " }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.firstName).toBe("Mulu");
    expect(result.value.phone).toBe("0911");
    expect(result.value.address).toBeNull();
    expect(result.value.dateOfBirth).toBeNull();
  });

  it("reads a date input as a calendar date and rejects impossible dates", () => {
    const ok = parseProfileInput(input({ dateOfBirth: "1998-01-03" }));
    expect(ok.ok && ok.value.dateOfBirth?.toISOString()).toBe("1998-01-03T00:00:00.000Z");
    expect(parseProfileInput(input({ dateOfBirth: "1998-02-31" })).ok).toBe(false);
    expect(parseProfileInput(input({ dateOfBirth: "not a date" })).ok).toBe(false);
  });

  it("rejects an email without an @ address shape", () => {
    expect(parseProfileInput(input({ email: "nope" })).ok).toBe(false);
    expect(parseProfileInput(input({ secondaryEmail: "a@b" })).ok).toBe(false);
    expect(parseProfileInput(input({ email: "mulu@example.com" })).ok).toBe(true);
  });
});

describe("dateToInputValue", () => {
  it("formats a stored date for a date input", () => {
    expect(dateToInputValue(new Date("1998-01-03T00:00:00.000Z"))).toBe("1998-01-03");
    expect(dateToInputValue(null)).toBe("");
  });
});

describe("changedProfileFields", () => {
  it("lists only the fields whose value changed", () => {
    const before = {
      ...Object.fromEntries(Object.keys(input()).map((key) => [key, null])),
      firstName: "Mulu",
      lastName: "Ayele",
      phone: "0911",
    } as never;
    const parsed = parseProfileInput(input({ phone: "0922", address: "Addis" }));
    if (!parsed.ok) throw new Error("expected ok");
    expect(changedProfileFields(before, parsed.value).sort()).toEqual(["address", "phone"]);
  });
});

describe("findDuplicateContacts", () => {
  const others = [
    { id: "s1", name: "Abel Tesfaye", phone: "+251 911-234-567", secondaryPhone: null, email: "Abel@Example.com", secondaryEmail: null },
    { id: "s2", name: "Sara Bekele", phone: null, secondaryPhone: "0922334455", email: null, secondaryEmail: "sara@example.com" },
  ];

  it("matches phones by digits only, on primary or secondary phone", () => {
    const hits = findDuplicateContacts({ phone: "251911234567", secondaryPhone: "09-22-33-44-55" }, others);
    expect(hits).toEqual([
      { field: "phone", value: "251911234567", studentId: "s1", studentName: "Abel Tesfaye" },
      { field: "secondaryPhone", value: "09-22-33-44-55", studentId: "s2", studentName: "Sara Bekele" },
    ]);
  });

  it("matches a phone written with 0 and one written with the country code, both ways", () => {
    const hits = findDuplicateContacts({ phone: "0911234567", secondaryPhone: "+251 922 334 455" }, others);
    expect(hits.map((hit) => [hit.field, hit.studentId])).toEqual([
      ["phone", "s1"],
      ["secondaryPhone", "s2"],
    ]);
  });

  it("matches emails ignoring case, on primary or secondary email", () => {
    const hits = findDuplicateContacts({ email: "abel@example.COM", secondaryEmail: "SARA@example.com" }, others);
    expect(hits.map((hit) => [hit.field, hit.studentId])).toEqual([
      ["email", "s1"],
      ["secondaryEmail", "s2"],
    ]);
  });

  it("ignores empty values and finds nothing when nobody else has it", () => {
    expect(findDuplicateContacts({ phone: null, email: "" }, others)).toEqual([]);
    expect(findDuplicateContacts({ phone: "0900000000" }, others)).toEqual([]);
  });
});
