import { describe, expect, it } from "vitest";
import {
  basicInfoErrors,
  emailForStore,
  feeSnapshot,
  findStarterCourse,
  isDuplicatePrimaryContact,
  isEditTokenActive,
  isValidEmailShape,
  isValidNewStudentPhone,
  listEligibleTerms,
  normalizePhoneDigits,
  parseNewStudentBasicInfo,
} from "@/lib/new-student-rules";
import { windowState } from "@/lib/catalog-rules";
import { CLOSED } from "./window-helpers";

const now = new Date("2026-11-15T12:00:00.000Z");

describe("findStarterCourse", () => {
  it("picks the first active catalog course by Admin position", () => {
    const starter = findStarterCourse([
      { id: "c2", sequence: 2, active: true },
      { id: "c1", sequence: 1, active: true },
      { id: "c3", sequence: 3, active: true },
    ]);
    expect(starter?.id).toBe("c1");
  });

  it("skips retired courses", () => {
    const starter = findStarterCourse([
      { id: "retired", sequence: 1, active: false },
      { id: "bible", sequence: 2, active: true },
      { id: "science", sequence: 3, active: true },
    ]);
    expect(starter?.id).toBe("bible");
  });

  it("returns null when every course is retired", () => {
    expect(findStarterCourse([{ id: "x", sequence: 1, active: false }])).toBeNull();
  });
});

describe("listEligibleTerms", () => {
  const starterId = "bible";
  /** 4 Jan – 28 Feb 2027: its halfway day (1 Feb) is far after `now`. */
  const dates = { ...CLOSED, startsOn: new Date("2027-01-04"), endsOn: new Date("2027-02-28") };

  it("keeps currently open terms that include the starter course", () => {
    const eligible = listEligibleTerms(
      [
        {
          id: "t-open-with",
          ...dates,
          opensAt: new Date("2026-11-01T00:00:00.000Z"),
          closesAt: new Date("2026-12-01T00:00:00.000Z"),
          courseIds: [starterId, "science"],
        },
        {
          id: "t-open-without",
          ...dates,
          opensAt: new Date("2026-11-01T00:00:00.000Z"),
          closesAt: null,
          courseIds: ["science"],
        },
        {
          id: "t-closed",
          ...dates,
          opensAt: new Date("2026-10-01T00:00:00.000Z"),
          closesAt: new Date("2026-11-01T00:00:00.000Z"),
          courseIds: [starterId],
        },
        {
          id: "t-scheduled",
          ...dates,
          opensAt: new Date("2026-12-01T00:00:00.000Z"),
          closesAt: null,
          courseIds: [starterId],
        },
      ],
      starterId,
      now,
    );
    expect(eligible.map((t) => t.id)).toEqual(["t-open-with"]);
  });

  it("returns several open terms that all have the starter", () => {
    const eligible = listEligibleTerms(
      [
        {
          id: "fall",
          ...dates,
          opensAt: new Date("2026-11-01T00:00:00.000Z"),
          closesAt: null,
          courseIds: [starterId],
        },
        {
          id: "spring",
          ...dates,
          opensAt: new Date("2026-11-01T00:00:00.000Z"),
          closesAt: new Date("2027-01-01T00:00:00.000Z"),
          courseIds: [starterId, "apologetics"],
        },
      ],
      starterId,
      now,
    );
    expect(eligible.map((t) => t.id).sort()).toEqual(["fall", "spring"]);
  });

  it("drops a term past its halfway day, even with no closing time or a later one", () => {
    const fall = { ...CLOSED, startsOn: new Date("2026-11-01"), endsOn: new Date("2026-12-31"), opensAt: new Date("2026-10-20T06:00:00Z") };
    const terms = [
      { id: "no-closing", ...fall, closesAt: null, courseIds: [starterId] },
      { id: "late-closing", ...fall, closesAt: new Date("2026-12-20T15:00:00Z"), courseIds: [starterId] },
      { id: "next", ...dates, opensAt: fall.opensAt, closesAt: null, courseIds: [starterId] },
    ];
    const on = (moment: string) => listEligibleTerms(terms, starterId, new Date(moment)).map((t) => t.id);
    expect(on("2026-12-01T20:59:59Z")).toEqual(["no-closing", "late-closing", "next"]);
    expect(on("2026-12-01T21:00:00Z")).toEqual(["next"]);
  });

  it("returns an empty list when no open term has the starter (registration unavailable)", () => {
    const eligible = listEligibleTerms(
      [
        {
          id: "open-other",
          ...dates,
          opensAt: new Date("2026-11-01T00:00:00.000Z"),
          closesAt: null,
          courseIds: ["science"],
        },
      ],
      starterId,
      now,
    );
    expect(eligible).toEqual([]);
  });

  it("goes by the new students' own opening time, set or automatic", () => {
    const spring3 = {
      ...CLOSED,
      startsOn: new Date("2027-03-01"),
      endsOn: new Date("2027-04-25"),
      previous: { startsOn: dates.startsOn, endsOn: dates.endsOn },
      courseIds: [starterId],
    };
    const terms = [
      { ...spring3, id: "automatic", opensAutomatically: true },
      { ...spring3, id: "new-only", newOpensAt: new Date("2027-01-20T06:00:00Z") },
      { ...spring3, id: "existing-only", existingOpensAt: new Date("2027-01-20T06:00:00Z") },
    ];
    const on = (moment: string) => listEligibleTerms(terms, starterId, new Date(moment)).map((t) => t.id);
    expect(on("2027-01-25T09:00:00Z")).toEqual(["new-only"]);
    expect(on("2027-02-01T20:59:59Z")).toEqual(["new-only"]);
    expect(on("2027-02-01T21:00:00Z")).toEqual(["automatic", "new-only"]);
  });

  it("agrees with windowState for open vs closed", () => {
    const open = { ...dates, opensAt: new Date("2026-11-01T00:00:00.000Z"), closesAt: null as Date | null };
    const closed = { ...dates, opensAt: new Date("2026-10-01T00:00:00.000Z"), closesAt: new Date("2026-11-01T00:00:00.000Z") };
    expect(windowState(open, "new", now).state).toBe("open");
    expect(windowState(closed, "new", now).state).toBe("closed");
  });
});

describe("phone", () => {
  it("normalises by stripping spaces, dashes and a leading + to digits only", () => {
    expect(normalizePhoneDigits("+251 911-234-567")).toBe("251911234567");
    expect(normalizePhoneDigits("09 11 22 33 44")).toBe("0911223344");
  });

  it("requires at least 9 digits after normalisation", () => {
    expect(isValidNewStudentPhone("+251 911-234-567")).toBe(true);
    expect(isValidNewStudentPhone("091122334")).toBe(true);
    expect(isValidNewStudentPhone("0911-2233")).toBe(false);
    expect(isValidNewStudentPhone("")).toBe(false);
    expect(isValidNewStudentPhone("++--  ")).toBe(false);
  });
});

describe("email", () => {
  it("checks a basic email shape", () => {
    expect(isValidEmailShape("mulu@example.com")).toBe(true);
    expect(isValidEmailShape("  Abel@Example.COM  ")).toBe(true);
    expect(isValidEmailShape("nope")).toBe(false);
    expect(isValidEmailShape("a@b")).toBe(false);
    expect(isValidEmailShape("")).toBe(false);
  });

  it("stores email lowercased and trimmed", () => {
    expect(emailForStore("  Abel@Example.COM  ")).toBe("abel@example.com");
  });
});

describe("isDuplicatePrimaryContact", () => {
  const others = [
    {
      id: "s1",
      phone: "+251 911-234-567",
      email: "Abel@Example.com",
      secondaryPhone: "0999888777",
      secondaryEmail: "other@example.com",
    },
    {
      id: "s2",
      phone: null,
      email: null,
      secondaryPhone: "0911223344",
      secondaryEmail: "sara@example.com",
    },
  ];

  it("matches primary phone however it is written, with 0 or with the country code", () => {
    for (const phone of ["0911234567", "0911 23 45 67", "911234567"]) {
      expect(isDuplicatePrimaryContact({ phone, email: "fresh@example.com" }, others)).toBe(true);
    }
    expect(isDuplicatePrimaryContact({ phone: "251911234567", email: "fresh@example.com" }, others)).toBe(true);
    expect(isDuplicatePrimaryContact({ phone: "+251-911-234-567", email: "fresh@example.com" }, others)).toBe(true);
  });

  it("matches primary email case-insensitively", () => {
    expect(isDuplicatePrimaryContact({ phone: "0911000000", email: "abel@example.COM" }, others)).toBe(true);
  });

  it("ignores secondary contacts on other students", () => {
    expect(isDuplicatePrimaryContact({ phone: "0999888777", email: "fresh@example.com" }, others)).toBe(false);
    expect(isDuplicatePrimaryContact({ phone: "0911000000", email: "other@example.com" }, others)).toBe(false);
    expect(isDuplicatePrimaryContact({ phone: "0911223344", email: "sara@example.com" }, others)).toBe(false);
  });

  it("returns false when nothing matches", () => {
    expect(isDuplicatePrimaryContact({ phone: "0911000000", email: "fresh@example.com" }, others)).toBe(false);
  });
});

describe("feeSnapshot", () => {
  it("sets feeAmount and amountDue to the term fee (no scholarship % in Track A)", () => {
    expect(feeSnapshot(1600)).toEqual({ feeAmount: 1600, amountDue: 1600 });
    expect(feeSnapshot(2000)).toEqual({ feeAmount: 2000, amountDue: 2000 });
  });
});

describe("isEditTokenActive", () => {
  const token = "secret";
  const future = new Date("2026-11-17T12:00:00.000Z");

  it("is active before expiry when payment is not approved", () => {
    expect(
      isEditTokenActive(
        { editToken: token, editTokenExpiresAt: future, paymentStatus: "NOT_SUBMITTED", enrolledOnHsuAt: null, scholarshipApplications: [], grant: null },
        now,
      ),
    ).toBe(true);
  });

  it("is inactive when expired, missing, or payment approved", () => {
    expect(
      isEditTokenActive(
        { editToken: token, editTokenExpiresAt: new Date("2026-11-14T12:00:00.000Z"), paymentStatus: "NOT_SUBMITTED", enrolledOnHsuAt: null, scholarshipApplications: [], grant: null },
        now,
      ),
    ).toBe(false);
    expect(
      isEditTokenActive({ editToken: null, editTokenExpiresAt: future, paymentStatus: "NOT_SUBMITTED", enrolledOnHsuAt: null, scholarshipApplications: [], grant: null }, now),
    ).toBe(false);
    expect(
      isEditTokenActive({ editToken: token, editTokenExpiresAt: future, paymentStatus: "APPROVED", enrolledOnHsuAt: null, scholarshipApplications: [], grant: null }, now),
    ).toBe(false);
  });
});

describe("the edit link of a student who is enrolled on HSU (Slice 7 ticket 04)", () => {
  const link = { editToken: "secret", editTokenExpiresAt: new Date("2026-11-17T12:00:00.000Z") };

  it("has ended, paid or not; without the mark it works again until the 48 hours are over", () => {
    for (const paymentStatus of ["NOT_SUBMITTED", "PENDING_REVIEW", "DECLINED", "AWAITING_SCHOLARSHIP"]) {
      expect(isEditTokenActive({ ...link, paymentStatus, enrolledOnHsuAt: now, scholarshipApplications: [], grant: null }, now)).toBe(false);
      expect(isEditTokenActive({ ...link, paymentStatus, enrolledOnHsuAt: null, scholarshipApplications: [], grant: null }, now)).toBe(true);
      expect(isEditTokenActive({ ...link, paymentStatus, enrolledOnHsuAt: null, scholarshipApplications: [], grant: null }, new Date("2026-11-17T12:00:00.000Z"))).toBe(false);
    }
  });
});

describe("basicInfoErrors", () => {
  const empty = { firstName: "", middleName: "", lastName: "", phone: "", email: "" };
  const valid = { firstName: "Sara", middleName: "", lastName: "Hailu", phone: "0911 222 333", email: "sara@example.com" };

  it("lists every field with a problem, in form order", () => {
    expect(basicInfoErrors(empty)).toEqual(["firstName", "middleOrLast", "phone", "email"]);
    expect(basicInfoErrors({ ...valid, firstName: "  ", email: "sara@" })).toEqual(["firstName", "email"]);
    expect(basicInfoErrors({ ...valid, phone: "12345" })).toEqual(["phone"]);
  });

  it("is empty exactly when the server accepts the same input", () => {
    for (const input of [
      valid,
      { ...valid, lastName: "", middleName: "Bekele" },
      { ...valid, lastName: "" },
      { ...valid, phone: "1" },
      { ...valid, email: "x" },
      empty,
    ]) {
      expect(basicInfoErrors(input).length === 0).toBe(parseNewStudentBasicInfo(input).ok);
    }
  });
});
