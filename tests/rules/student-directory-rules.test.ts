import { describe, expect, it } from "vitest";
import {
  COURSE_RESULT_OPTIONS,
  DIRECTORY_PAGE_SIZE,
  digitsOnly,
  isResultMissing,
  phoneKey,
  contactOrNotOnFile,
  formatDateOfBirth,
  directoryHref,
  formatLatestCourseCell,
  formatRegistrationChoice,
  formatStudentName,
  formatStudentSource,
  formatStudentStatus,
  matchesDirectoryFilters,
  matchesDirectorySearch,
  parseDirectoryParams,
  RESULT_FILTER_OPTIONS,
  studentActivityAt,
} from "@/lib/student-directory-rules";

describe("phone digit normalisation", () => {
  it("keeps digits only, dropping spaces, dashes and a leading +", () => {
    expect(digitsOnly("+251 911-234-567")).toBe("251911234567");
    expect(digitsOnly(" 0911 234 567 ")).toBe("0911234567");
    expect(digitsOnly("")).toBe("");
    expect(digitsOnly("no-digits")).toBe("");
  });

  it("the same phone however it is written: the last 9 digits", () => {
    for (const written of ["0911234567", "+251 911-234-567", "251911234567", "911 234 567", "00251911234567"]) {
      expect(phoneKey(written)).toBe("911234567");
    }
    expect(phoneKey("0911234568")).not.toBe(phoneKey("0911234567"));
  });

  it("a number that is too short is compared whole", () => {
    expect(phoneKey("11-22-33")).toBe("112233");
    expect(phoneKey("")).toBe("");
    expect(phoneKey(null)).toBe("");
  });
});

describe("directory search", () => {
  const student = {
    firstName: "Mulu",
    middleName: "Kassa",
    lastName: "Ayele",
    email: "mulu@example.com",
    secondaryEmail: "mulu.work@hsu.test",
    phone: "+251 911-234-567",
    secondaryPhone: "09-88-77-66-55",
  };

  it("matches a partial first, middle or last name (case insensitive)", () => {
    expect(matchesDirectorySearch(student, "mul")).toBe(true);
    expect(matchesDirectorySearch(student, "KAS")).toBe(true);
    expect(matchesDirectorySearch(student, "yele")).toBe(true);
    expect(matchesDirectorySearch(student, "nobody")).toBe(false);
  });

  it("matches primary and secondary email partially", () => {
    expect(matchesDirectorySearch(student, "mulu@ex")).toBe(true);
    expect(matchesDirectorySearch(student, "work@hsu")).toBe(true);
  });

  it("matches primary and secondary phone by digits only when the query looks like a phone", () => {
    expect(matchesDirectorySearch(student, "911-234")).toBe(true);
    expect(matchesDirectorySearch(student, "+251911")).toBe(true);
    expect(matchesDirectorySearch(student, "098877")).toBe(true);
    expect(matchesDirectorySearch(student, "000")).toBe(false);
    expect(matchesDirectorySearch(student, "Ayele911")).toBe(false);
  });

  it("trims the query; blank search matches everyone", () => {
    expect(matchesDirectorySearch(student, "  ")).toBe(true);
    expect(matchesDirectorySearch(student, "")).toBe(true);
  });
});

describe("directory filters", () => {
  const paid = { choice: "NEXT_COURSE", paymentStatus: "APPROVED", enrolledOnHsuAt: null } as const;
  const neverPaid = { ...paid, paymentStatus: "DECLINED" } as const;
  const regs = [
    { courseId: "c1", termId: "t1", result: "PASSED" as const, ...paid },
    { courseId: "c2", termId: "t2", result: "UNSET" as const, ...neverPaid },
  ];

  it("status filters the student; blank status matches", () => {
    expect(matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, { status: "ACTIVE" })).toBe(true);
    expect(matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, { status: "GRADUATED" })).toBe(false);
    expect(matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, {})).toBe(true);
  });

  it("course, term and result use AND and match any registration", () => {
    expect(matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, { courseId: "c1" })).toBe(true);
    expect(matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, { courseId: "c9" })).toBe(false);
    expect(
      matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, { courseId: "c1", termId: "t1", result: "PASSED" }),
    ).toBe(true);
    expect(
      matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, { courseId: "c1", termId: "t2" }),
    ).toBe(false);
    expect(matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, { result: "FAILED" })).toBe(false);
    expect(matchesDirectoryFilters({ status: "ACTIVE", registrations: regs }, { result: "UNSET" })).toBe(true);
  });

  /** Dashboard ticket 02. */
  it("a result is missing when it isn't set and the student took the course", () => {
    for (const result of ["PASSED", "FAILED"] as const) expect(isResultMissing({ result, ...paid })).toBe(false);
    expect(isResultMissing({ result: "UNSET", ...paid })).toBe(true);
    expect(isResultMissing({ result: "UNSET", ...neverPaid })).toBe(false);
  });

  it("“Not set (took the course)” leaves out who never took it; “Not set” doesn't", () => {
    const matches = (registrations: typeof regs, filters: Parameters<typeof matchesDirectoryFilters>[1]) =>
      matchesDirectoryFilters({ status: "ACTIVE", registrations }, filters);
    expect(matches(regs, { result: "MISSING" })).toBe(false);
    const missing = [regs[0], { ...regs[1], ...paid }] as typeof regs;
    expect(matches(missing, { result: "MISSING" })).toBe(true);
    expect(matches(missing, { result: "UNSET" })).toBe(true);
    // About the same registration as the course and the term, and together with the status.
    expect(matches(missing, { termId: "t2", courseId: "c2", result: "MISSING" })).toBe(true);
    expect(matches(missing, { termId: "t1", result: "MISSING" })).toBe(false);
    expect(matches(missing, { courseId: "c1", result: "MISSING" })).toBe(false);
    expect(matchesDirectoryFilters({ status: "GRADUATED", registrations: missing }, { status: "ACTIVE", result: "MISSING" })).toBe(false);
  });

  it("the filter offers it right after “Not set”; what can be saved as a result stays the three", () => {
    expect(RESULT_FILTER_OPTIONS).toEqual([
      { value: "UNSET", label: "Not set" },
      { value: "MISSING", label: "Not set (took the course)" },
      { value: "PASSED", label: "Passed" },
      { value: "FAILED", label: "Failed" },
    ]);
    expect(COURSE_RESULT_OPTIONS).toEqual([
      { value: "UNSET", label: "Not set" },
      { value: "PASSED", label: "Passed" },
      { value: "FAILED", label: "Failed" },
    ]);
  });
});

describe("list labels and latest course", () => {
  it("formats the name with title when set, skipping a blank middle", () => {
    expect(formatStudentName({ title: "Dn.", firstName: "Mulu", middleName: "Kassa", lastName: "Ayele" })).toBe(
      "Dn. Mulu Kassa Ayele",
    );
    expect(formatStudentName({ title: null, firstName: "Sara", middleName: null, lastName: "Bekele" })).toBe(
      "Sara Bekele",
    );
    expect(formatStudentName({ title: "  ", firstName: "Sara", middleName: "  ", lastName: "Bekele" })).toBe(
      "Sara Bekele",
    );
  });

  it("formats student status in plain English", () => {
    expect(formatStudentStatus("ACTIVE")).toBe("Active");
    expect(formatStudentStatus("NOT_ACTIVE")).toBe("Not active");
    expect(formatStudentStatus("WITHDRAWAL_SUBMITTED")).toBe("Withdrawal submitted");
  });

  it("formats registration choice, source and date of birth in plain English", () => {
    expect(formatRegistrationChoice("NEW_STUDENT")).toBe("New student");
    expect(formatRegistrationChoice("NEXT_COURSE")).toBe("Next course");
    expect(formatRegistrationChoice("RETAKE")).toBe("Retake");
    expect(formatRegistrationChoice("CONTINUE_AFTER_FAIL")).toBe("Continue after fail");
    expect(formatRegistrationChoice("STAFF_SELECTED")).toBe("Staff-added history");
    expect(formatRegistrationChoice("IMPORTED_HISTORY")).toBe("Imported history");
    expect(formatStudentSource("NEW_FORM")).toBe("New form");
    expect(formatStudentSource("CSV_IMPORT")).toBe("CSV import");
    expect(formatStudentSource("STAFF")).toBe("Staff");
    expect(formatDateOfBirth(new Date("1998-01-03T00:00:00.000Z"))).toBe("3 Jan 1998");
    expect(formatDateOfBirth(null)).toBeNull();
  });

  it("shows a phone or email, or says it is not on file", () => {
    expect(contactOrNotOnFile(" 0911234567 ")).toBe("0911234567");
    for (const empty of [null, undefined, "", "  "]) expect(contactOrNotOnFile(empty)).toBe("Not on file");
  });

  it("formats the latest-course cell, including the empty state", () => {
    expect(formatLatestCourseCell(null)).toBe("No course yet");
    expect(
      formatLatestCourseCell({
        courseNameEn: "Bible Study",
        termLabel: "2026-2027: Fall 3 (11-12/2026)",
        result: "PASSED",
      }),
    ).toBe("Bible Study · 2026-2027: Fall 3 (11-12/2026) · Passed");
    expect(
      formatLatestCourseCell({
        courseNameEn: "Bible Study",
        termLabel: "Term A",
        result: "UNSET",
      }),
    ).toBe("Bible Study · Term A · Not set");
  });

  it("builds the list address from the filters, leaving out empty ones and page 1", () => {
    expect(directoryHref(parseDirectoryParams({}))).toBe("/students");
    const params = { q: "Abebe K", status: "ACTIVE", courseId: "c1", termId: "t1", result: "UNSET", page: "3" };
    const href = directoryHref(parseDirectoryParams(params));
    expect(Object.fromEntries(new URL(href, "http://x").searchParams)).toEqual(params);
    expect(directoryHref(parseDirectoryParams({ status: "ACTIVE", page: "1" }))).toBe("/students?status=ACTIVE");
    const missing = { termId: "t1", result: "MISSING", page: "2" };
    expect(Object.fromEntries(new URL(directoryHref(parseDirectoryParams(missing)), "http://x").searchParams)).toEqual(missing);
  });

  it("activity is the newest of the student's update and every registration's createdAt / updatedAt", () => {
    const studentUpdated = new Date("2026-03-01");
    const regUpdated = new Date("2026-04-01");
    expect(studentActivityAt(studentUpdated, [])).toEqual(studentUpdated);
    expect(
      studentActivityAt(studentUpdated, [{ createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-02-01") }]),
    ).toEqual(studentUpdated);
    expect(
      studentActivityAt(studentUpdated, [
        { createdAt: new Date("2026-05-01"), updatedAt: new Date("2026-01-15") },
        { createdAt: new Date("2026-01-01"), updatedAt: regUpdated },
      ]),
    ).toEqual(new Date("2026-05-01"));
    expect(
      studentActivityAt(studentUpdated, [
        { createdAt: new Date("2026-01-01"), updatedAt: regUpdated },
      ]),
    ).toEqual(regUpdated);
  });
});

describe("directory URL params", () => {
  it("parses search, filters and a 1-based page; page size is 50", () => {
    expect(DIRECTORY_PAGE_SIZE).toBe(50);
    expect(
      parseDirectoryParams({
        q: " mulu ",
        status: "ACTIVE",
        courseId: "c1",
        termId: "t1",
        result: "PASSED",
        page: "2",
      }),
    ).toEqual({
      q: "mulu",
      status: "ACTIVE",
      courseId: "c1",
      termId: "t1",
      result: "PASSED",
      page: 2,
    });
    expect(parseDirectoryParams({ page: "0", status: "nope", result: "maybe" })).toEqual({
      q: "",
      status: undefined,
      courseId: undefined,
      termId: undefined,
      result: undefined,
      page: 1,
    });
    // Words that JavaScript objects know, other cases and its label aren't the choice.
    for (const result of ["missing", "toString", "Not set (took the course)", "", "MISSING "]) {
      expect(parseDirectoryParams({ result }).result, result).toBeUndefined();
    }
    expect(parseDirectoryParams({ result: ["MISSING", "PASSED"] }).result).toBe("MISSING");
  });
});
