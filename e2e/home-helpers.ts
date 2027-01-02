import type { Page } from "@playwright/test";
import { addisToday } from "../src/lib/date-rules";
import { createTestCourse, createTestTerm, db, testTermLabel } from "./helpers";
import type { TestTerm } from "./payment-helpers";

/** Dashboard: what waits for staff, alone in the lists, so that its numbers can be checked exactly. */

const DAY_MS = 86_400_000;
/** A calendar date, counted from today in Addis Ababa. */
export const day = (offset: number) => new Date(addisToday(new Date()).getTime() + offset * DAY_MS);
export const ago = (days: number) => new Date(Date.now() - days * DAY_MS - 60_000);

const ids = (rows: { id: string }[]) => ({ id: { in: rows.map(({ id }) => id) } });

/**
 * Takes everything that waits out of every list, and moves the terms that are there to the 1990s. Only for
 * `*.global.spec.ts`. Give what it returns to `afterEach`: it puts everything back.
 */
export async function putAway(): Promise<() => Promise<void>> {
  const select = { id: true } as const;
  const terms = await db.term.findMany({ select: { id: true, startsOn: true, endsOn: true } });
  const receipts = ids(await db.paymentSubmission.findMany({ where: { status: "PENDING" }, select }));
  const applications = ids(await db.scholarshipApplication.findMany({ where: { status: "PENDING" }, select }));
  const flags = ids(await db.staffFlag.findMany({ where: { resolved: false }, select }));
  const staff = ids(await db.staffUser.findMany({ where: { mustChangePassword: true }, select }));
  const unpaid = await Promise.all(
    (["DECLINED", "NOT_SUBMITTED", "COVERED_BY_SCHOLARSHIP"] as const).map(async (paymentStatus) => ({
      paymentStatus,
      where: ids(await db.registration.findMany({ where: { paymentStatus }, select })),
    })),
  );

  await db.term.updateMany({ data: { startsOn: new Date("1990-01-01"), endsOn: new Date("1990-01-02") } });
  await db.paymentSubmission.updateMany({ where: receipts, data: { status: "DECLINED" } });
  await db.scholarshipApplication.updateMany({ where: applications, data: { status: "ARCHIVED" } });
  await db.staffFlag.updateMany({ where: flags, data: { resolved: true } });
  await db.staffUser.updateMany({ where: staff, data: { mustChangePassword: false } });
  for (const { where } of unpaid) await db.registration.updateMany({ where, data: { paymentStatus: "AWAITING_SCHOLARSHIP" } });

  return async () => {
    for (const { id, startsOn, endsOn } of terms) await db.term.update({ where: { id }, data: { startsOn, endsOn } });
    await db.paymentSubmission.updateMany({ where: receipts, data: { status: "PENDING" } });
    await db.scholarshipApplication.updateMany({ where: applications, data: { status: "PENDING" } });
    await db.staffFlag.updateMany({ where: flags, data: { resolved: false } });
    await db.staffUser.updateMany({ where: staff, data: { mustChangePassword: true } });
    for (const { where, paymentStatus } of unpaid) await db.registration.updateMany({ where, data: { paymentStatus } });
  };
}

/** The term that runs and the one after it, with the same course. `from` and `to`: days from today. */
export async function currentAndNextTerm(tag: string, { from = -50, to = 3, next = 5 } = {}): Promise<{ current: TestTerm; next: TestTerm }> {
  const course = await createTestCourse(tag);
  const place = async (season: string, number: number, startsOn: Date, endsOn: Date) => {
    const term = await createTestTerm(testTermLabel(tag, season, number), [course.id], { startsOn, endsOn });
    return { course, term, termCourse: await db.termCourse.findFirstOrThrow({ where: { termId: term.id } }) };
  };
  return { current: await place("Fall", 3, day(from), day(to)), next: await place("Spring", 1, day(next), day(next + 50)) };
}

/** The lines on Home, each by the sentence a screen reader says. */
export const registeredLinks = (page: Page) => page.getByTestId("home-registered").getByRole("link");
export const waitingLinks = (page: Page) => page.getByTestId("home-waiting").getByRole("link");
export const sentences = (page: Page) => waitingLinks(page).evaluateAll((links) => links.map((link) => link.getAttribute("aria-label")));
