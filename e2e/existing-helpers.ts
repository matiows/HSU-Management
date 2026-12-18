import { PrismaClient, type CourseResult } from "@prisma/client";
import { expect, type Page } from "@playwright/test";
import { createTestTerm, testTermLabel } from "./helpers";

/** Helpers for the Existing-form browser tests (Slice 6). */

const db = new PrismaClient();

/**
 * Gives this page its own network address, so the search limit (30 per
 * 10 minutes per network) never trips across parallel tests on 127.0.0.1.
 */
export async function useOwnNetwork(page: Page, tag: string) {
  const n = [...tag].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.18.${n % 250}.${Math.floor(Math.random() * 250) + 1}` });
}

/** Support contacts exist (other tests may overwrite them; only visibility is asserted). */
export async function ensureSupportContacts() {
  const settings = await db.settings.findUnique({ where: { id: "global" } });
  if (settings?.supportEmail || settings?.supportPhone || settings?.supportTelegram) return;
  await db.settings.upsert({
    where: { id: "global" },
    update: { supportEmail: "help@example.com" },
    create: { id: "global", supportEmail: "help@example.com" },
  });
}

export async function createExistingStudent(tag: string, extra: { email?: string } = {}) {
  return db.student.create({
    data: {
      firstName: `Existing${tag}`,
      middleName: "E2E",
      lastName: "Student",
      email: extra.email ?? `existing-${tag.toLowerCase()}@example.com`,
      phone: null,
      source: "CSV_IMPORT",
      status: "ACTIVE",
    },
  });
}

/** A closed past term (cleaned up by `removeTestData(tag)`) with one registration and its result. */
export async function addPastRegistration(
  tag: string,
  studentId: string,
  courseId: string,
  result: CourseResult,
  startsOn = new Date("2020-01-01"),
) {
  const term = await createTestTerm(testTermLabel(tag), [courseId]);
  await db.term.update({ where: { id: term.id }, data: { startsOn } });
  const termCourse = await db.termCourse.findUniqueOrThrow({ where: { termId_courseId: { termId: term.id, courseId } } });
  return db.registration.create({
    data: {
      studentId,
      termId: term.id,
      termCourseId: termCourse.id,
      choice: "IMPORTED_HISTORY",
      result,
      feeAmount: 1600,
      amountDue: 1600,
    },
  });
}

export async function lastCatalogCourse() {
  return db.course.findFirstOrThrow({ orderBy: { sequence: "desc" } });
}

/** Searches on the find-yourself step and clicks the only result. */
export async function findAndPick(page: Page, query: string) {
  await page.getByTestId("existing-search-input").fill(query);
  await page.getByTestId("existing-search-button").click();
  const results = page.getByTestId("search-result");
  await expect(results).toHaveCount(1);
  await results.first().click();
  await expect(page.getByTestId("registering-as")).toBeVisible();
}

export { db as existingDb };
