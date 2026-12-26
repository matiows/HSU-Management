import { expect, test, type Page } from "@playwright/test";
import { addisToday, halfwayDay } from "../src/lib/date-rules";
import { createTestCourse, createTestStaff, createTestTerm, dropdown, expectNoSidewaysScroll, expectPicked, openSidebar, removeTestData, signInAndWait, testTag, testTermLabel } from "./helpers";
import { createRegistration, paymentDb as db } from "./payment-helpers";

// Which term "HSU enrollment" opens on depends on today and on every term, so this runs alone in the
// "global-state" project, sets 360px itself, and moves the terms that are there to the 1990s meanwhile.

const DAY_MS = 86_400_000;
const today = addisToday(new Date()).getTime();
const day = (offset: number) => new Date(today + offset * DAY_MS);

let tag: string;
let course: Awaited<ReturnType<typeof createTestCourse>>;
let there: { id: string; startsOn: Date; endsOn: Date }[];

test.beforeEach(async () => {
  tag = testTag();
  course = await createTestCourse(tag);
  there = await db.term.findMany({ select: { id: true, startsOn: true, endsOn: true } });
  await db.term.updateMany({ data: { startsOn: new Date("1990-01-01"), endsOn: new Date("1990-01-02") } });
});

test.afterEach(async () => {
  await removeTestData(tag);
  for (const { id, startsOn, endsOn } of there) await db.term.update({ where: { id }, data: { startsOn, endsOn } });
});

async function term(season: string, number: number, from: number, to: number, options: { opensAt?: Date } = {}) {
  const made = await createTestTerm(testTermLabel(tag, season, number), [course.id], { startsOn: day(from), endsOn: day(to), ...options });
  const termCourse = await db.termCourse.findFirstOrThrow({ where: { termId: made.id } });
  const register = (name: string) => createRegistration(tag, { course, term: made, termCourse }, { name });
  return { ...made, register };
}

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await signInAndWait(page, await createTestStaff("TEACHER"));
  await (await openSidebar(page)).getByRole("link", { name: "HSU enrollment" }).click();
  await expect(page).toHaveURL("/enrollment");
}

const picker = (page: Page) => dropdown(page, "term");
const line = (page: Page) => page.getByTestId("waiting-before");
const names = (page: Page) => page.getByTestId("enrollment-name");

for (const width of [1280, 360]) {
  test(`through the halfway day the running term, with who still waits in the one before (${width}px)`, async ({ page }) => {
    // Today is the halfway day exactly, and only the next term is open for registration.
    expect(halfwayDay(day(-10), day(9)).getTime()).toBe(today);
    const older = await term("Fall", 1, -200, -150);
    const before = await term("Fall", 3, -70, -12);
    const running = await term("Spring", 1, -10, 9);
    await term("Spring", 3, 20, 80, { opensAt: day(-1) });
    await older.register("Oldest");
    await running.register("Now");
    for (const name of ["Left", "Behind"]) await before.register(name);

    await open(page, width);
    await expectPicked(picker(page), running.id);
    await expect(names(page)).toHaveText([`Now ${tag}`]);
    await expect(line(page)).toHaveText("2 students are still waiting in Fall 3");
    await expectNoSidewaysScroll(page);
    await line(page).getByRole("link").click();
    await expect(page).toHaveURL(`/enrollment?term=${before.id}`);
    await expect(names(page)).toHaveText([`Left ${tag}`, `Behind ${tag}`]);
    await expect(line(page)).toHaveCount(0);
    // Whatever else is on screen, it is about the term right before the one the page opens on.
    await page.goto(`/enrollment?term=${older.id}`);
    await expect(names(page)).toHaveText([`Oldest ${tag}`]);
    await expect(line(page)).toHaveText("2 students are still waiting in Fall 3");
  });
}

test("from the day after it the next term, and the line is then about the running one", async ({ page }) => {
  const before = await term("Fall", 3, -70, -12);
  const running = await term("Spring", 1, -11, 8); // halfway day: yesterday
  const next = await term("Spring", 3, 20, 80);
  await before.register("Oldest");
  await next.register("Next");
  await open(page, 1280);
  await expectPicked(picker(page), next.id);
  await expect(names(page)).toHaveText([`Next ${tag}`]);
  // Nobody waits in the running term, and the older one is never mentioned.
  await expect(line(page)).toHaveCount(0);
  await running.register("Now");
  await page.reload();
  await expect(line(page)).toHaveText("1 student is still waiting in Spring 1");
});

test("between two terms the next one; without a next one the last", async ({ page }) => {
  const over = await term("Fall", 3, -70, -3);
  const next = await term("Spring", 1, 4, 60);
  await open(page, 1280);
  await expectPicked(picker(page), next.id);
  await db.termCourse.deleteMany({ where: { termId: next.id } });
  await db.term.delete({ where: { id: next.id } });
  await page.reload();
  await expectPicked(picker(page), over.id);
});
