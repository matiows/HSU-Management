import type { StaffRole } from "@prisma/client";
import { expect, test, type Page, type Route } from "@playwright/test";
import {
  CHECK_WIDTHS,
  createTestStaff,
  db,
  expectNoSidewaysScroll,
  expectNothingCut,
  expectTapArea,
  openAccountMenu,
  openSidebar,
  signIn,
  signInAndWait,
  signOut,
  testTag,
} from "./helpers";
import { expectMenu, menuNumber, stayOnThisPage } from "./home-helpers";
import { addReceipt, createRegistration, createTermAndCourse, removePaymentData } from "./payment-helpers";
import { applyFor } from "./scholarship-helpers";

/**
 * Dashboard ticket 03: the numbers in the menu. Other tests make receipts and applications at the same moment, so
 * the real numbers, and that they are right at every moment, are in menu-numbers.global.spec.ts and
 * tests/db/home.test.ts. Here: who gets which, and the menu with answers this test gives itself.
 */

const ADDRESS = "/api/menu-numbers";
const ENTRIES = ["home", "studentDirectory", "hsuEnrollment", "termsCourses", "paymentReview", "scholarshipReview", "staffAccounts"];

let tag: string;

test.beforeEach(() => {
  tag = testTag();
});

test.afterEach(async () => {
  await removePaymentData(tag);
});

/** The site answers the menu with this from now on. */
const answer = (page: Page, numbers: Record<string, number>) => page.route(`**${ADDRESS}`, (route) => route.fulfill({ json: numbers }));

/** Keeps each of the menu's questions until the test answers it. */
async function holdAnswers(page: Page) {
  const questions: Route[] = [];
  await page.route(`**${ADDRESS}`, (route) => void questions.push(route));
  return questions;
}

const closeMenu = async (page: Page) => {
  const close = page.getByRole("button", { name: "Close menu" });
  if (await close.isVisible()) await close.click();
};
const open = async (page: Page, name: string, address: string) => {
  await (await openSidebar(page)).getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page).toHaveURL(address);
};

test.describe("who gets which", () => {
  const SENT: Record<StaffRole, string[]> = {
    TEACHER: ["hsuEnrollment"],
    ASSISTANT: ["paymentReview"],
    ADMIN: ["hsuEnrollment", "paymentReview", "scholarshipReview"],
    SUPER_ADMIN: ["hsuEnrollment", "paymentReview", "scholarshipReview"],
  };

  for (const role of Object.keys(SENT) as StaffRole[]) {
    test(`${role}: only their own numbers, in the menu and in what the browser gets`, async ({ page }) => {
      const place = await createTermAndCourse(tag);
      await addReceipt(tag, (await createRegistration(tag, place)).registration);
      await applyFor(tag, place);
      const asked = page.waitForResponse((response) => response.url().endsWith(ADDRESS));
      await signInAndWait(page, await createTestStaff(role));
      const response = await asked;
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toBe("private, no-store");
      const sent = (await response.json()) as Record<string, number>;
      expect(Object.keys(sent).sort()).toEqual(SENT[role]);
      for (const count of Object.values(sent)) expect(Number.isInteger(count)).toBe(true);

      const nav = await openSidebar(page);
      for (const entry of ENTRIES) {
        const number = menuNumber(nav, entry);
        // Whether somebody is still to enroll depends on the terms of other tests.
        if (sent[entry]) await expect(number, entry).toHaveText(/^[1-9]\d*$/);
        else await expect(number, entry).toHaveCount(0);
      }
      if (SENT[role].includes("paymentReview")) await expect(menuNumber(nav, "paymentReview")).toBeVisible();
      if (SENT[role].includes("scholarshipReview")) await expect(menuNumber(nav, "scholarshipReview")).toBeVisible();
      // The same in the page the server sends: no number of anybody's in there.
      expect(await (await page.request.get("/account/password")).text()).not.toMatch(/still to enroll|to decide or tell|\d+ to review/);
    });
  }

  test("signed out, deactivated, or with a temporary password: an empty 401, never another page", async ({ page, request }) => {
    const refused = async (from: typeof request) => {
      for (const address of [ADDRESS, `${ADDRESS}?role=SUPER_ADMIN`]) {
        const response = await from.get(address, { maxRedirects: 0 });
        expect(response.status()).toBe(401);
        expect(await response.text()).toBe("");
        expect(response.headers()["cache-control"]).toBe("private, no-store");
      }
    };
    await refused(request);

    await signInAndWait(page, await createTestStaff("SUPER_ADMIN", { temporary: true }), "/set-password");
    await refused(page.request);

    await page.context().clearCookies();
    const staff = await createTestStaff("ADMIN");
    await signInAndWait(page, staff);
    expect((await page.request.get(ADDRESS)).status()).toBe(200);
    await db.staffUser.update({ where: { id: staff.id }, data: { active: false } });
    await refused(page.request);
  });

  test("only to read: nothing can be sent there, and nobody asks for another role", async ({ page }) => {
    await signInAndWait(page, await createTestStaff("TEACHER"));
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect((await page.request.fetch(ADDRESS, { method })).status()).toBe(405);
    const sent = await (await page.request.get(`${ADDRESS}?role=SUPER_ADMIN`, { headers: { "x-role": "SUPER_ADMIN" } })).json();
    expect(Object.keys(sent)).toEqual(["hsuEnrollment"]);
  });
});

test.describe("what is shown", () => {
  test("the number at the end of the line, what it means for a screen reader, and nothing at 0", async ({ page }) => {
    await answer(page, { hsuEnrollment: 11, paymentReview: 3, scholarshipReview: 4, termsCourses: 8, home: 9 });
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    let nav = await openSidebar(page);
    await expect(nav.getByRole("link", { name: "Payment review, 3 to review", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Scholarship review, 4 to decide or tell", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "HSU enrollment, 11 still to enroll", exact: true })).toBeVisible();
    for (const name of ["Home", "Student directory", "Terms and courses", "Staff accounts"]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    // Visible is only the number; a change is never read out by itself.
    await expect(nav.getByRole("link", { name: /^Payment review/ })).toHaveText("Payment review3");
    await expect(nav.locator("[aria-live], [role=status], [role=alert]")).toHaveCount(0);
    await closeMenu(page);

    await page.unroute(`**${ADDRESS}`);
    await answer(page, { hsuEnrollment: 0, paymentReview: 1, scholarshipReview: 0 });
    await open(page, "Student directory", "/students");
    nav = await openSidebar(page);
    await expect(nav.getByRole("link", { name: "Payment review, 1 to review", exact: true })).toBeVisible();
    for (const name of ["Scholarship review", "HSU enrollment"]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    await expect(nav.getByTestId("menu-number")).toHaveCount(1);
  });

  test("3 digits fit at every width, also on the page that is open; the button on phones stays as it is", async ({ page }) => {
    await answer(page, { hsuEnrollment: 457, paymentReview: 118, scholarshipReview: 888 });
    await signInAndWait(page, await createTestStaff("SUPER_ADMIN"));
    await page.goto("/scholarships");
    for (const width of CHECK_WIDTHS) {
      await page.setViewportSize({ width, height: 740 });
      const button = page.getByRole("button", { name: "Open menu", exact: true });
      if (width < 768) {
        await expect(button).toHaveText("");
        await expect(button.locator("> *")).toHaveCount(1); // the three lines, and no dot
      } else await expect(button).toBeHidden();
      const nav = await openSidebar(page);
      await expect(nav.getByTestId("menu-number")).toHaveText(["457", "118", "888"]);
      await expectNothingCut(nav);
      const current = nav.locator('[aria-current="page"]');
      await expect(current).toHaveAccessibleName("Scholarship review, 888 to decide or tell");
      const ends: number[] = [];
      for (const entry of ["hsuEnrollment", "paymentReview", "scholarshipReview"]) {
        const link = nav.getByTestId(`nav-${entry}`).getByRole("link");
        const [line, name, number] = await Promise.all([link, link.getByTestId("menu-name"), menuNumber(nav, entry)].map(async (part) => (await part.boundingBox())!));
        expect(number.x).toBeGreaterThanOrEqual(name.x + name.width + 4);
        expect(Math.abs(number.y + number.height / 2 - (line.y + line.height / 2))).toBeLessThanOrEqual(1);
        ends.push(line.x + line.width - number.x - number.width);
      }
      expect(Math.max(...ends)).toBeLessThanOrEqual(8);
      expect(new Set(ends.map(Math.round)).size).toBe(1);
      await expectTapArea(nav.getByRole("link"));
      await closeMenu(page);
      await expectNoSidewaysScroll(page);
    }
  });
});

test.describe("asking", () => {
  test("once for each page that is opened, and never while one stays open", async ({ page }) => {
    let asked = 0;
    await page.route(`**${ADDRESS}`, (route) => {
      asked += 1;
      return route.fulfill({ json: { hsuEnrollment: asked } });
    });
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await expectMenu(page, { hsuEnrollment: 1 });
    await open(page, "Student directory", "/students");
    await expectMenu(page, { hsuEnrollment: 2 });
    await open(page, "HSU enrollment", "/enrollment");
    await expectMenu(page, { hsuEnrollment: 3 });
    await open(page, "HSU enrollment", "/enrollment"); // open already: the list is read again, so the number is too
    await expectMenu(page, { hsuEnrollment: 4 });
    await page.goBack();
    await expect(page).toHaveURL("/students");
    await expectMenu(page, { hsuEnrollment: 5 });
    const menu = await openAccountMenu(page);
    await menu.getByRole("menuitem", { name: "Change password" }).click();
    await expect(page).toHaveURL("/account/password");
    await expectMenu(page, { hsuEnrollment: 6 });
    await page.waitForTimeout(1500);
    expect(asked).toBe(6);
  });

  test("slow: the page and the menu are there, the old number stays until the new one comes, and the last question counts", async ({ page }) => {
    const questions = await holdAnswers(page);
    const asked = (count: number) => expect.poll(() => questions.length).toBe(count);
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    const same = await stayOnThisPage(page);
    await asked(1);
    await expect(page.getByTestId("home-registered")).toBeVisible();
    await expectMenu(page, { paymentReview: null });

    // Not answered yet, and staff go on.
    await open(page, "Student directory", "/students");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Student directory");
    await page.getByRole("searchbox").or(page.getByRole("textbox", { name: /Search/ })).first().fill("Typed meanwhile");
    await asked(2);
    await questions[1].fulfill({ json: { paymentReview: 5 } });
    await expectMenu(page, { paymentReview: 5 });
    // The first answer comes last: it isn't true any more.
    await questions[0].fulfill({ json: { paymentReview: 7 } }).catch(() => {}); // the browser may have given up on it
    await page.waitForTimeout(300);
    await expectMenu(page, { paymentReview: 5 });

    // Two quick clicks: both answers late, in the wrong order.
    await open(page, "Payment review", "/payments");
    await asked(3);
    await expectMenu(page, { paymentReview: 5 });
    await open(page, "HSU enrollment", "/enrollment");
    await asked(4);
    await expectMenu(page, { paymentReview: 5 });
    await questions[3].fulfill({ json: { paymentReview: 2 } });
    await expectMenu(page, { paymentReview: 2 });
    await questions[2].fulfill({ json: { paymentReview: 4 } }).catch(() => {});
    await page.waitForTimeout(300);
    await expectMenu(page, { paymentReview: 2 });
    expect(await same()).toBe(true);
  });

  test("fails: no number rather than an old one, no message, and the page works; the next one has it again", async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    const failures: ((route: Route) => Promise<void>)[] = [
      (route) => route.fulfill({ status: 503, body: "" }),
      (route) => route.fulfill({ status: 401, body: "" }),
      (route) => route.abort(),
      (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>Something else</p>" }),
    ];
    let fail: (typeof failures)[number] | null = null;
    await page.route(`**${ADDRESS}`, (route) => (fail ? fail(route) : route.fulfill({ json: { paymentReview: 3 } })));
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    for (const how of failures) {
      await expectMenu(page, { paymentReview: 3 });
      fail = how;
      await open(page, "Student directory", "/students");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Student directory");
      await expectMenu(page, { paymentReview: null });
      await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
      fail = null;
      await open(page, "Payment review", "/payments");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Payment review");
    }
    await expectMenu(page, { paymentReview: 3 });
    expect(problems).toEqual([]);
  });

  test("an answer that never comes counts as failed after a while", async ({ page }) => {
    await page.clock.install();
    await answer(page, { paymentReview: 3 });
    await signInAndWait(page, await createTestStaff("ASSISTANT"));
    await expectMenu(page, { paymentReview: 3 });
    await page.unroute(`**${ADDRESS}`);
    const questions = await holdAnswers(page);
    await open(page, "Student directory", "/students");
    await expect.poll(() => questions.length).toBe(1);
    await page.clock.runFor(5_000);
    await expectMenu(page, { paymentReview: 3 });
    await page.clock.runFor(20_000);
    await expectMenu(page, { paymentReview: null });
  });

  test("somebody else signs in on the same computer: never the numbers of the one before", async ({ page }) => {
    await answer(page, { hsuEnrollment: 7, paymentReview: 7, scholarshipReview: 7 });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await expectMenu(page, { hsuEnrollment: 7, paymentReview: 7, scholarshipReview: 7 });
    await page.unroute(`**${ADDRESS}`);
    const questions = await holdAnswers(page);
    await signOut(page);
    expect(questions).toHaveLength(0); // the sign-in page doesn't ask

    const next = await createTestStaff("SUPER_ADMIN");
    await signIn(page, next.email, next.password); // opens the address anew
    await expect(page).toHaveURL("/home");
    await expect.poll(() => questions.length).toBe(1);
    await expectMenu(page, { hsuEnrollment: null, paymentReview: null, scholarshipReview: null });
    await questions[0].fulfill({ json: { paymentReview: 2 } });
    await expectMenu(page, { hsuEnrollment: null, paymentReview: 2, scholarshipReview: null });
  });

  test("the same without loading anything anew: signed out and in again from the page that came", async ({ page }) => {
    await answer(page, { hsuEnrollment: 7, paymentReview: 7 });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await expectMenu(page, { hsuEnrollment: 7, paymentReview: 7 });
    const same = await stayOnThisPage(page);
    await page.unroute(`**${ADDRESS}`);
    const questions = await holdAnswers(page);
    await signOut(page);
    const next = await createTestStaff("ASSISTANT");
    await page.getByLabel("Email").fill(next.email);
    await page.getByLabel("Password", { exact: true }).fill(next.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/home");
    expect(await same()).toBe(true);
    await expect.poll(() => questions.length).toBe(1);
    await expectMenu(page, { hsuEnrollment: null, paymentReview: null });
    await questions[0].fulfill({ json: { paymentReview: 2 } });
    await expectMenu(page, { hsuEnrollment: null, paymentReview: 2 });
  });

  test("somebody else signed in from another tab: once this one shows who it is, no number of the one before", async ({ page, context }) => {
    await answer(page, { hsuEnrollment: 7, paymentReview: 7 });
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await open(page, "Student directory", "/students");
    await expectMenu(page, { hsuEnrollment: 7, paymentReview: 7 });
    const same = await stayOnThisPage(page);

    const other = await context.newPage();
    await other.goto("/home");
    await signOut(other);
    await signInAndWait(other, await createTestStaff("ASSISTANT"));
    await page.unroute(`**${ADDRESS}`);
    await holdAnswers(page);
    await page.goBack(); // Home reads itself again, and with it who is signed in
    await expect(page.getByRole("main")).toContainText("You're signed in as Assistant.");
    await expectMenu(page, { hsuEnrollment: null, paymentReview: null });
    expect(await same()).toBe(true);
  });
});
