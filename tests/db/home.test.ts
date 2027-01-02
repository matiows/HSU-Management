import { randomUUID } from "node:crypto";
import { PrismaClient, type Prisma, type StaffRole } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { assertLocalDatabase } from "@/lib/local-only";

/**
 * Dashboard: every number on Home (tickets 01 and 02) and in the menu (ticket 03) is the list it opens, and nobody's
 * numbers are even read for somebody else. The site's client is replaced by one that keeps its queries, so this file
 * imports it afterwards.
 */

assertLocalDatabase(process.env);

const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
const queries: string[] = [];
client.$on("query", (event) => queries.push(event.query));
(globalThis as unknown as { prisma?: PrismaClient }).prisma = client as unknown as PrismaClient;

/** Who asks for the menu's numbers. The real sign-in is in e2e/menu-numbers.spec.ts. */
const session = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/staff-session", () => ({ getSession: session.get }));

const { createStaff: createNewStaff, db, resetDatabase } = await import("./helpers");
const { createCatalog } = await import("./existing-helpers");
const { enrollmentHref } = await import("@/lib/enrollment-rules");
const { countWaiting, listWaiting, markEnrolled } = await import("@/lib/enrollment");
const { homeNumbers } = await import("@/lib/home");
const { listLateResults } = await import("@/lib/late-results");
const { menuNumbers } = await import("@/lib/menu-numbers");
const { GET: askForNumbers } = await import("@/app/api/menu-numbers/route");
const { listNotPaid } = await import("@/lib/not-paid");
const { waitedText } = await import("@/lib/payment-rules");
const { approveReceipt, countReceiptsToReview, listReceiptsToReview } = await import("@/lib/payments");
const { ROLES } = await import("@/lib/permissions");
const { countCoveredToTell, countToReview, listCoveredBySite, listToReview } = await import("@/lib/scholarships");
const { directoryHref, parseDirectoryParams } = await import("@/lib/student-directory-rules");
const { listDirectory } = await import("@/lib/students");
const { pickedTerm } = await import("@/lib/term-rules");

// An open term left behind would change what the browser tests see.
afterAll(async () => {
  await resetDatabase();
  await client.$disconnect();
});

const now = new Date("2027-01-02T09:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

/** Somebody who has chosen their own password. */
const createStaff = async (role: StaffRole) =>
  db.staffUser.update({ where: { id: (await createNewStaff(role)).id }, data: { mustChangePassword: false } });

let courseId: string;

beforeEach(async () => {
  await resetDatabase();
  courseId = (await createCatalog()).bible.id;
});

async function term(name: string, startsOn: string, endsOn: string, academicYear = "2026-2027") {
  const { label, season, seasonNumber } = pickedTerm({ academicYear, term: name })!;
  return db.term.create({
    data: {
      label,
      academicYear,
      season,
      seasonNumber,
      startsOn: new Date(startsOn),
      endsOn: new Date(endsOn),
      fee: 1600,
      opensAutomatically: false,
      termCourses: { create: { courseId } },
    },
    include: { termCourses: true },
  });
}
type Term = Awaited<ReturnType<typeof term>>;

/** As on 2 January 2027: Fall 3 ends tomorrow, Spring 1 starts on Monday. */
async function terms() {
  return {
    past: await term("Fall 1", "2026-09-07", "2026-10-31"),
    fall3: await term("Fall 3", "2026-11-09", "2027-01-03"),
    spring1: await term("Spring 1", "2027-01-04", "2027-02-28"),
    spring3: await term("Spring 3", "2027-03-08", "2027-05-02"),
  };
}

/** Paid, enrolled on HSU and without a result: waits for nothing unless asked for. */
async function register(place: Term, data: Partial<Prisma.RegistrationUncheckedCreateInput> = {}) {
  const student = await db.student.create({ data: { firstName: `Mulu${randomUUID().slice(0, 6)}`, lastName: "Ayele", source: "NEW_FORM" } });
  return db.registration.create({
    data: {
      studentId: student.id,
      termId: place.id,
      termCourseId: place.termCourses[0].id,
      choice: "NEXT_COURSE",
      feeAmount: 1600,
      amountDue: 1600,
      paymentStatus: "APPROVED",
      enrolledOnHsuAt: ago(1),
      ...data,
    },
  });
}
type Registered = Awaited<ReturnType<typeof register>>;

async function receipt({ id, studentId }: Registered, data: Partial<Prisma.PaymentSubmissionUncheckedCreateInput> = {}) {
  const name = randomUUID();
  const file = await db.storedFile.create({
    data: { kind: "PAYMENT_RECEIPT", bucket: "hsu-files", path: `HSU/test/${name}.jpg`, fileName: name, originalName: "slip.jpg", mimeType: "image/jpeg", sizeBytes: 1, studentId },
  });
  return db.paymentSubmission.create({ data: { registrationId: id, receiptFileId: file.id, amountExpected: 1600, ...data } });
}

const claim = ({ id }: Registered, createdAt: Date, data: Partial<Prisma.StaffFlagUncheckedCreateInput> = {}) =>
  db.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: id, createdAt, ...data } });
const application = ({ id, studentId }: Registered, createdAt: Date, data: Partial<Prisma.ScholarshipApplicationUncheckedCreateInput> = {}) =>
  db.scholarshipApplication.create({ data: { registrationId: id, studentId, answers: {}, createdAt, ...data } });
const grant = ({ id, studentId }: Registered, createdAt: Date, data: Partial<Prisma.ScholarshipGrantUncheckedCreateInput> = {}) =>
  db.scholarshipGrant.create({ data: { registrationId: id, studentId, courseId, percent: 100, createdAt, ...data } });
const linkSent = ({ id }: Registered, staffUserId: string, createdAt: Date) =>
  db.auditEntry.create({ data: { action: "registration.sendPaymentLink", entityType: "Registration", entityId: id, staffUserId, createdAt } });

/** Something waits in every list, and next to it everything that looks alike and doesn't wait. */
async function everythingWaits() {
  const place = await terms();
  const admin = await createStaff("ADMIN");

  // Receipts: 3, the oldest since 9 days. Not one that was reviewed, nor one of a covered registration.
  for (const days of [2, 9, 4]) await receipt(await register(place.fall3, { paymentStatus: "PENDING_REVIEW", createdAt: ago(40) }), { createdAt: ago(days) });
  await receipt(await register(place.fall3), { createdAt: ago(30), status: "APPROVED", reviewedAt: ago(29) });

  // Scholarships to decide: 2 applications and a claim, the claim since 12 days.
  for (const days of [3, 11]) await application(await register(place.fall3, { paymentStatus: "AWAITING_SCHOLARSHIP" }), ago(days));
  const waiting = await register(place.fall3, { paymentStatus: "AWAITING_SCHOLARSHIP" });
  await claim(waiting, ago(12));
  await claim(waiting, ago(50), { resolved: true });
  await claim(waiting, ago(51), { type: "RESULT_CONFLICT" });
  await application(waiting, ago(52), { status: "DECLINED", reviewedAt: ago(51) });
  await application(waiting, ago(53), { registrationId: null });

  // Covered by the site: 2 not told since 5 and 7 days; one was told, one was given by an Admin.
  const covered = () => register(place.fall3, { paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 });
  const receiptToo = await covered();
  await grant(receiptToo, ago(7));
  await receipt(receiptToo, { createdAt: ago(35) });
  await grant(await covered(), ago(5));
  const told = await covered();
  await grant(told, ago(20));
  await db.studentMessage.create({ data: { registrationId: told.id, staffUserId: admin.id, kind: "scholarshipCovers", createdAt: ago(19) } });
  await grant(await covered(), ago(21), { grantedById: admin.id });

  // Still to enroll: 2 in Fall 3 and 1 in Spring 1. Finished, past and older ones aren't waiting.
  for (const days of [6, 15]) await register(place.fall3, { enrolledOnHsuAt: null, createdAt: ago(days) });
  await register(place.spring1, { enrolledOnHsuAt: null, createdAt: ago(1) });
  await register(place.fall3, { enrolledOnHsuAt: null, createdAt: ago(60), result: "PASSED" });
  await register(place.fall3, { enrolledOnHsuAt: null, createdAt: ago(61), choice: "STAFF_SELECTED", paymentStatus: "NOT_SUBMITTED", paymentToken: "past" });
  for (const old of [place.past, place.spring3]) await register(old, { enrolledOnHsuAt: null, createdAt: ago(62) });

  // Not paid: asked to pay since 8 and 10 days, registered long before. One was never asked.
  const declined = await register(place.fall3, { paymentStatus: "DECLINED", createdAt: ago(45), paymentToken: "declined" });
  await receipt(declined, { createdAt: ago(44), status: "DECLINED", reviewedAt: ago(8) });
  const link = await register(place.past, { paymentStatus: "NOT_SUBMITTED", createdAt: ago(46), paymentToken: "link" });
  await linkSent(link, admin.id, ago(25));
  await linkSent(link, admin.id, ago(10));
  await register(place.fall3, { paymentStatus: "NOT_SUBMITTED", createdAt: ago(47) });

  // Temporary passwords: 2 that count, one that was deactivated.
  for (const active of [true, true, false]) {
    await db.staffUser.create({ data: { name: "Waits", email: `${randomUUID()}@test.local`, role: "TEACHER", active, mustChangePassword: true } });
  }
  return place;
}

const sentence = ({ count, text, note }: { count: number; text: string; note: string | null }) => [`${count} ${text}`, note].filter(Boolean).join(", ");
const linesOf = async (role: StaffRole, at = now) => (await homeNumbers(role, at)).waiting.map(sentence);
const termsOf = async (at: string | Date) => (await homeNumbers("TEACHER", new Date(at))).terms.map(({ name, day, count }) => `${name} · ${day} · ${count}`);

describe("the two terms", () => {
  it("count everybody in the term, paid or not, as the directory finds them", async () => {
    const { fall3, spring1, past } = await terms();
    for (const data of [
      {},
      { paymentStatus: "NOT_SUBMITTED" },
      { paymentStatus: "DECLINED", paymentToken: "asked" },
      { paymentStatus: "COVERED_BY_SCHOLARSHIP" },
      { choice: "STAFF_SELECTED", paymentStatus: "NOT_SUBMITTED", enrolledOnHsuAt: null },
      { choice: "IMPORTED_HISTORY", paymentStatus: "NOT_SUBMITTED", result: "PASSED" },
      { result: "FAILED" },
    ] as const) {
      await register(fall3, data);
    }
    await register(spring1);
    await register(past);
    // Somebody in both terms counts in both.
    const { studentId } = await register(fall3);
    await db.registration.create({
      data: { studentId, termId: spring1.id, termCourseId: spring1.termCourses[0].id, choice: "NEXT_COURSE", feeAmount: 1600, amountDue: 1600 },
    });

    expect(await termsOf(now)).toEqual(["Fall 3 · Ends 3 Jan · 8", "Spring 1 · Starts 4 Jan · 2"]);
    for (const { count, href } of (await homeNumbers("ASSISTANT", now)).terms) {
      const { searchParams } = new URL(href, "http://site");
      const params = parseDirectoryParams(Object.fromEntries(searchParams));
      expect((await listDirectory(params)).total).toBe(count);
      expect(href).toBe(directoryHref({ q: "", page: 1, termId: params.termId }));
    }
  });

  it("move on at midnight in Addis Ababa; between two terms the one that ended stays; 0 is shown", async () => {
    await terms();
    expect(await termsOf("2027-01-03T20:59:59.999Z")).toEqual(["Fall 3 · Ends 3 Jan · 0", "Spring 1 · Starts 4 Jan · 0"]);
    expect(await termsOf("2027-01-03T21:00:00Z")).toEqual(["Spring 1 · Ends 28 Feb · 0", "Spring 3 · Starts 8 Mar · 0"]);
    expect(await termsOf("2027-02-28T21:00:00Z")).toEqual(["Spring 1 · Ended 28 Feb · 0", "Spring 3 · Starts 8 Mar · 0"]);
    expect(await termsOf("2027-03-07T21:00:00Z")).toEqual(["Spring 3 · Ends 2 May · 0"]);
    expect(await termsOf("2026-09-06T20:59:59.999Z")).toEqual(["Fall 1 · Starts 7 Sept · 0"]);
  });

  it("without any term there are none, and nothing waits", async () => {
    for (const role of ROLES) expect(await homeNumbers(role, now)).toEqual({ terms: [], waiting: [] });
  });
});

const RECEIPTS = "3 receipts to review, oldest waiting 9 days";
const MISSING = "2 results missing in Fall 1, ended 31 Oct 2026";
const LATE = "1 warning about late results, oldest waiting 51 days";
const TO_DECIDE = "3 scholarships to decide, oldest waiting 12 days";
const NOT_TOLD = "2 students not told yet about their scholarship, oldest waiting 7 days";
const ENROLL = ["2 students still to enroll on HSU in Fall 3, oldest waiting 15 days", "1 student still to enroll on HSU in Spring 1, oldest waiting 1 day"];
const NOT_PAID = "2 students haven't paid yet, oldest waiting 10 days";
const PASSWORDS = "2 staff members still have a temporary password";

describe("what waits", () => {
  it("each role has its own lines, work for staff first", async () => {
    await everythingWaits();
    expect(await linesOf("TEACHER")).toEqual([...ENROLL, MISSING, LATE]);
    expect(await linesOf("ASSISTANT")).toEqual([RECEIPTS, NOT_PAID]);
    expect(await linesOf("ADMIN")).toEqual([RECEIPTS, TO_DECIDE, NOT_TOLD, ...ENROLL, MISSING, LATE, NOT_PAID]);
    expect(await linesOf("SUPER_ADMIN")).toEqual([RECEIPTS, TO_DECIDE, NOT_TOLD, ...ENROLL, MISSING, LATE, NOT_PAID, PASSWORDS]);
  });

  it("each number and its oldest is the list that the line opens", async () => {
    const { past, fall3, spring1 } = await everythingWaits();
    const receipts = await listReceiptsToReview();
    const toDecide = await listToReview(1);
    const notTold = (await listCoveredBySite(1)).rows.filter(({ told }) => told === "Not told yet");
    const notPaid = await listNotPaid();
    const missing = await listDirectory({ termId: past.id, result: "MISSING" });
    const late = await listLateResults();
    const enroll = async (term: Term) => {
      const { total, rows } = await listWaiting(term.id);
      const { createdAt } = await db.registration.findUniqueOrThrow({ where: { id: rows[0].registrationId } });
      return [total, createdAt, enrollmentHref("waiting", { term: term.id })] as const;
    };
    const lists: (readonly [number, Date | string | null, string])[] = [
      [receipts.length, receipts[0].receivedAt, "/payments"],
      [toDecide.total, toDecide.rows[0].cameIn, "/scholarships"],
      [notTold.length, new Date(Math.min(...notTold.map(({ coveredAt }) => coveredAt.getTime()))), "/scholarships/covered"],
      await enroll(fall3),
      await enroll(spring1),
      [missing.total, "ended 31 Oct 2026", `/students?termId=${past.id}&result=MISSING`],
      [late.total, late.rows[0].since, "/students/late-results"],
      [notPaid.total, notPaid.rows[0].waitingSince, "/payments/not-paid"],
      [await db.staffUser.count({ where: { active: true, mustChangePassword: true } }), null, "/staff-accounts"],
    ];
    const { waiting } = await homeNumbers("SUPER_ADMIN", now);
    expect(waiting.map(({ count, note, href }) => [count, note, href])).toEqual(
      lists.map(([count, since, href]) => [count, since instanceof Date ? `oldest waiting ${waitedText(since, now)}` : since, href]),
    );
  });

  it("a line goes with the last one: an approved receipt, a student ticked off", async () => {
    const { fall3 } = await terms();
    const assistant = await createStaff("ASSISTANT");
    const teacher = await createStaff("TEACHER");
    const made = await register(fall3, { paymentStatus: "PENDING_REVIEW", enrolledOnHsuAt: null, createdAt: ago(3) });
    const { id } = await receipt(made, { createdAt: ago(2) });
    expect(await linesOf("ASSISTANT")).toEqual(["1 receipt to review, oldest waiting 2 days"]);
    expect((await approveReceipt(assistant.id, id, 1600)).ok).toBe(true);
    expect(await linesOf("ASSISTANT")).toEqual([]);
    expect(await linesOf("TEACHER")).toEqual(["1 student still to enroll on HSU in Fall 3, oldest waiting 3 days"]);
    expect((await markEnrolled(teacher.id, [{ registrationId: made.id, termCourseId: made.termCourseId, name: "Mulu" }])).ok).toBe(true);
    for (const role of ROLES) expect(await linesOf(role)).toEqual([]);
  });

  it("still to enroll follows the two terms: after the last day the next one's line comes in, the old one's goes", async () => {
    await everythingWaits();
    expect(await linesOf("TEACHER", new Date("2027-01-04T09:00:00Z"))).toEqual([
      "1 student still to enroll on HSU in Spring 1, oldest waiting 3 days",
      "1 student still to enroll on HSU in Spring 3, oldest waiting 64 days",
      MISSING,
      "16 results missing in Fall 3, ended 3 Jan 2027", // also the one who was still to enroll there
      "1 warning about late results, oldest waiting 53 days",
    ]);
  });
});

describe("what is read", () => {
  const TABLES = {
    receipts: /"PaymentSubmission"/,
    scholarships: /"ScholarshipApplication"|"ScholarshipGrant"|"StudentMessage"/,
    flags: /"StaffFlag"/,
    enrollment: /"enrolledOnHsuAt"/,
    results: /"result"/,
    notPaid: /"paymentToken"|"AuditEntry"/,
    staff: /"StaffUser"/,
    answers: /"answers"|"note"/,
  };
  const readFor = async (role: StaffRole) => {
    queries.length = 0;
    await homeNumbers(role, now);
    expect(queries.length).toBeGreaterThan(3); // the client that is being watched is the one in use
    return Object.entries(TABLES).flatMap(([what, pattern]) => (queries.some((query) => pattern.test(query)) ? [what] : []));
  };

  it("only what the role may see", async () => {
    await terms();
    expect(await readFor("TEACHER")).toEqual(["flags", "enrollment", "results"]);
    // With somebody in "Not paid" it also reads when their application was declined, as that list does.
    expect(await readFor("ASSISTANT")).toEqual(["receipts", "notPaid"]);
    expect(await readFor("ADMIN")).toEqual(["receipts", "scholarships", "flags", "enrollment", "results", "notPaid"]);
    expect(await readFor("SUPER_ADMIN")).toEqual(["receipts", "scholarships", "flags", "enrollment", "results", "notPaid", "staff"]);
  });

  it("an Assistant's Home reads and says nothing about results, also when everything waits", async () => {
    const { past } = await everythingWaits();
    queries.length = 0;
    const sent = JSON.stringify(await homeNumbers("ASSISTANT", now));
    expect(queries.filter((query) => /"StaffFlag"|"result" *(=|,|IN)/.test(query.split("FROM").slice(1).join("FROM")))).toEqual([]);
    expect(sent).not.toMatch(/result|warning|late/i);
    expect(sent).not.toContain(past.id);
  });

  it("warnings are only the ones about results: a Teacher never gets the number of scholarship claims", async () => {
    const { fall3 } = await terms();
    const made = await register(fall3);
    await claim(made, ago(4));
    expect(await linesOf("TEACHER")).toEqual([]);
    await claim(made, ago(3), { type: "RESULT_CONFLICT" });
    await claim(made, ago(9), { type: "RESULT_CONFLICT", resolved: true });
    expect(await linesOf("TEACHER")).toEqual(["1 warning about late results, oldest waiting 3 days"]);
  });

  it("all from one moment: somebody who registers while Home is being read is in none of the numbers", async () => {
    const { fall3, past } = await everythingWaits();
    const before = await homeNumbers("SUPER_ADMIN", now);
    const transaction = db.$transaction.bind(db) as (read: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: object) => Promise<unknown>;
    const atOnce = vi.spyOn(db, "$transaction").mockImplementation(((read: (tx: Prisma.TransactionClient) => Promise<unknown>, options: object) =>
      transaction(async (tx) => {
        await tx.term.count(); // the moment
        const late = await register(fall3, { paymentStatus: "PENDING_REVIEW", enrolledOnHsuAt: null, createdAt: ago(90) });
        await receipt(late, { createdAt: ago(90) });
        await claim(late, ago(90));
        await claim(await register(past, { createdAt: ago(90) }), ago(90), { type: "RESULT_CONFLICT" });
        await createNewStaff("TEACHER");
        return read(tx);
      }, options)) as never);
    const meanwhile = await homeNumbers("SUPER_ADMIN", now);
    atOnce.mockRestore();
    expect(meanwhile).toEqual(before);
    const after = await homeNumbers("SUPER_ADMIN", now);
    expect(after.waiting[0].note).toBe("oldest waiting 90 days");
    expect(after.terms[0].count).toBe(before.terms[0].count + 1);
    expect(after.waiting.map(sentence)).toEqual(
      expect.arrayContaining(["3 results missing in Fall 1, ended 31 Oct 2026", "2 warnings about late results, oldest waiting 90 days"]),
    );
  });

  it("when the database doesn't answer there are no numbers, and never a 0", async () => {
    await everythingWaits();
    const broken = vi.spyOn(db, "$transaction").mockRejectedValue(new Error("Can't reach the database"));
    await expect(homeNumbers("SUPER_ADMIN", now)).rejects.toThrow("Can't reach the database");
    broken.mockRestore();
  });
});

describe("the numbers in the menu", () => {
  it("each role gets only its own: receipts, scholarships to decide or tell, still to enroll in both terms", async () => {
    await everythingWaits();
    expect(await menuNumbers("TEACHER", now)).toEqual({ hsuEnrollment: 3 });
    expect(await menuNumbers("ASSISTANT", now)).toEqual({ paymentReview: 3 });
    expect(await menuNumbers("ADMIN", now)).toEqual({ paymentReview: 3, scholarshipReview: 5, hsuEnrollment: 3 });
    expect(await menuNumbers("SUPER_ADMIN", now)).toEqual({ paymentReview: 3, scholarshipReview: 5, hsuEnrollment: 3 });
  });

  it("the same as the tabs of the page and the lines on Home", async () => {
    const { fall3, spring1 } = await everythingWaits();
    const menu = await menuNumbers("ADMIN", now);
    expect(menu).toEqual({
      paymentReview: await countReceiptsToReview(),
      scholarshipReview: (await countToReview()) + (await countCoveredToTell()),
      hsuEnrollment: (await countWaiting(fall3.id)) + (await countWaiting(spring1.id)),
    });
    const { waiting } = await homeNumbers("ADMIN", now);
    const onHome = (address: RegExp) => waiting.filter(({ href }) => address.test(href)).reduce((sum, { count }) => sum + count, 0);
    expect(menu).toEqual({ paymentReview: onHome(/^\/payments$/), scholarshipReview: onHome(/^\/scholarships/), hsuEnrollment: onHome(/^\/enrollment/) });
  });

  it("nothing waits, and without any term: 0, for those the role may have", async () => {
    for (const fill of [async () => {}, terms]) {
      await fill();
      expect(await menuNumbers("TEACHER", now)).toEqual({ hsuEnrollment: 0 });
      expect(await menuNumbers("ASSISTANT", now)).toEqual({ paymentReview: 0 });
      expect(await menuNumbers("ADMIN", now)).toEqual({ paymentReview: 0, scholarshipReview: 0, hsuEnrollment: 0 });
    }
  });

  it("still to enroll moves on with the two terms, at midnight in Addis Ababa", async () => {
    await everythingWaits(); // 2 in Fall 3, 1 in Spring 1, 1 in Spring 3
    expect(await menuNumbers("TEACHER", new Date("2027-01-03T20:59:59.999Z"))).toEqual({ hsuEnrollment: 3 });
    expect(await menuNumbers("TEACHER", new Date("2027-01-03T21:00:00Z"))).toEqual({ hsuEnrollment: 2 });
  });

  it("goes down with each one that is done: a receipt approved, a student ticked off, a student told", async () => {
    const { fall3 } = await terms();
    const admin = await createStaff("ADMIN");
    const made = await register(fall3, { paymentStatus: "PENDING_REVIEW", enrolledOnHsuAt: null });
    const { id } = await receipt(made);
    const covered = await register(fall3, { paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0 });
    await grant(covered, ago(2));
    expect(await menuNumbers("ADMIN", now)).toEqual({ paymentReview: 1, scholarshipReview: 1, hsuEnrollment: 1 });
    expect((await approveReceipt(admin.id, id, 1600)).ok).toBe(true);
    expect(await menuNumbers("ADMIN", now)).toEqual({ paymentReview: 0, scholarshipReview: 1, hsuEnrollment: 1 });
    expect((await markEnrolled(admin.id, [{ registrationId: made.id, termCourseId: made.termCourseId, name: "Mulu" }])).ok).toBe(true);
    expect(await menuNumbers("ADMIN", now)).toEqual({ paymentReview: 0, scholarshipReview: 1, hsuEnrollment: 0 });
    await db.studentMessage.create({ data: { registrationId: covered.id, staffUserId: admin.id, kind: "scholarshipCovers" } });
    expect(await menuNumbers("ADMIN", now)).toEqual({ paymentReview: 0, scholarshipReview: 0, hsuEnrollment: 0 });
  });

  it("nobody's numbers are read for somebody else, and never what only Home needs", async () => {
    await everythingWaits();
    const TABLES = {
      receipts: /"PaymentSubmission"/,
      scholarships: /"ScholarshipApplication"|"ScholarshipGrant"|"StudentMessage"|"StaffFlag"/,
      enrollment: /"enrolledOnHsuAt"/,
      onlyHome: /"AuditEntry"|"answers"|"note"|"paymentToken"|"season"/,
    };
    const readFor = async (role: StaffRole) => {
      queries.length = 0;
      await menuNumbers(role, now);
      expect(queries.length).toBeGreaterThan(2); // the client that is being watched is the one in use
      return Object.entries(TABLES).flatMap(([what, pattern]) => (queries.some((query) => pattern.test(query)) ? [what] : []));
    };
    expect(await readFor("TEACHER")).toEqual(["enrollment"]);
    expect(await readFor("ASSISTANT")).toEqual(["receipts"]);
    expect(await readFor("ADMIN")).toEqual(["receipts", "scholarships", "enrollment"]);
    expect(await readFor("SUPER_ADMIN")).toEqual(["receipts", "scholarships", "enrollment"]);
  });

  it("all from one moment", async () => {
    const atOnce = vi.spyOn(db, "$transaction");
    await menuNumbers("ADMIN", now);
    expect(atOnce.mock.calls.map(([, options]) => options)).toEqual([{ isolationLevel: "RepeatableRead" }]);
    atOnce.mockRestore();
  });
});

describe("the address the menu asks", () => {
  const ask = async () => {
    const answer = await askForNumbers();
    expect(answer.headers.get("Cache-Control")).toBe("private, no-store");
    return { status: answer.status, body: await answer.text() };
  };
  const signedIn = (staff: object) => session.get.mockResolvedValue({ status: "signed-in", staff });

  it("sends only the numbers of who is signed in", async () => {
    await everythingWaits();
    for (const role of ROLES) {
      signedIn(await createStaff(role));
      const { status, body } = await ask();
      expect(status).toBe(200);
      expect(Object.keys(JSON.parse(body))).toEqual(Object.keys(await menuNumbers(role)));
    }
  });

  it("nobody signed in, deactivated, or still the temporary password: an empty 401, and nothing is counted", async () => {
    const counting = vi.spyOn(db, "$transaction");
    session.get.mockResolvedValue({ status: "signed-out" });
    expect(await ask()).toEqual({ status: 401, body: "" });
    session.get.mockResolvedValue({ status: "deactivated" });
    expect(await ask()).toEqual({ status: 401, body: "" });
    signedIn(await createNewStaff("SUPER_ADMIN"));
    expect(await ask()).toEqual({ status: 401, body: "" });
    expect(counting).not.toHaveBeenCalled();
    counting.mockRestore();
  });

  it("counting or the sign-in check fails: an empty 503 and never a 0; the log says it without anybody's data", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const staff = await createStaff("ADMIN");
    signedIn(staff);
    const failure = Object.assign(new Error(`Can't reach the database for ${staff.email}`), { code: "P1001" });
    const broken = vi.spyOn(db, "$transaction").mockRejectedValue(failure);
    expect(await ask()).toEqual({ status: 503, body: "" });
    broken.mockRestore();
    session.get.mockRejectedValue(failure);
    expect(await ask()).toEqual({ status: 503, body: "" });
    expect(log.mock.calls).toEqual(Array(2).fill(["Menu: the numbers couldn't be counted.", "Error", "P1001"]));
    log.mockRestore();
  });
});
