import { expect, test, type Page } from "@playwright/test";
import { chooseFilter, createTestStaff, dropdown, expectNoSidewaysScroll, openSidebar, pickOption, saveResults, signInAndWait, testTag } from "./helpers";
import { addWarning, ago, currentAndNextTerm, day, dayText, endedTerm, putAway, sentences, waitingLinks } from "./home-helpers";
import { createRegistration, paymentDb as db, removePaymentData, type TestTerm } from "./payment-helpers";

/**
 * Dashboard ticket 02, with nothing else in the lists: a term's last day, the results that are missing after it,
 * and warnings that go away one by one. Runs alone in the "global-state" project and sets 360px itself.
 */

const NOTHING = "Nothing is waiting right now.";
const LIST = "/students/late-results";
const SIZES = [["desktop", { width: 1280, height: 800 }], ["360px", { width: 360, height: 740 }]] as const;

let tag: string;
let putBack: () => Promise<void>;
let current: TestTerm;
let next: TestTerm;

test.beforeEach(async () => {
  tag = testTag();
  putBack = await putAway();
  ({ current, next } = await currentAndNextTerm(tag, { to: 0, next: 1 }));
});

test.afterEach(async () => {
  await removePaymentData(tag);
  await putBack();
});

const fromMenu = async (page: Page, name: string, path: string) => {
  await (await openSidebar(page)).getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(path);
};
const rows = (page: Page) => page.getByTestId("late-result-row");

for (const [size, viewport] of SIZES) {
  test(`a term's last day, the day after, and the last result (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const name of ["Ann", "Ben"]) {
      const { registration } = await createRegistration(tag, current, { name, paymentStatus: "APPROVED" });
      await db.registration.update({ where: { id: registration.id }, data: { enrolledOnHsuAt: new Date() } });
    }
    await createRegistration(tag, current, { name: "Passed", choice: "STAFF_SELECTED", result: "PASSED" });
    await signInAndWait(page, await createTestStaff("TEACHER"));
    await expect(page.getByTestId("home-waiting")).toContainText(NOTHING);

    await db.term.update({ where: { id: current.term.id }, data: { endsOn: day(-1) } });
    await fromMenu(page, "Home", "/home");
    await expect(waitingLinks(page)).toHaveCount(1);
    expect(await sentences(page)).toEqual([`2 results missing in Fall 3, ended ${dayText(day(-1))}`]);
    await waitingLinks(page).click();
    await expect(page).toHaveURL(`/students?termId=${current.term.id}&result=MISSING`);
    await expect(page.getByTestId("student-row")).toHaveCount(2);

    await chooseFilter(page, "courseId", current.course.id);
    const save = async (button: string) => {
      await page.getByTestId("batch-results").getByRole("button", { name: button }).click();
      await page.getByRole("dialog", { name: "Batch set results?" }).getByRole("button", { name: "Save results" }).click();
    };
    await page.getByTestId("batch-student-checkbox").first().check();
    await save("Set result for 1 selected");
    await expect(page.getByTestId("student-row")).toHaveCount(1);
    // With the Back button, over the address without the course.
    await page.goBack();
    await expect(page.getByTestId("student-row")).toHaveCount(1);
    await page.goBack();
    await expect(page).toHaveURL("/home");
    await expect(waitingLinks(page)).toHaveAccessibleName(`1 result missing in Fall 3, ended ${dayText(day(-1))}`);

    await waitingLinks(page).click();
    await expect(page.getByTestId("student-row")).toHaveCount(1);
    await chooseFilter(page, "courseId", current.course.id);
    await page.getByTestId("batch-select-all").check();
    await save("Set result for 1 selected");
    await expect(page.getByTestId("batch-results")).toContainText("No students match these filters.");
    await fromMenu(page, "Home", "/home");
    await expect(page.getByTestId("home-waiting")).toContainText(NOTHING);
  });

  test(`warnings go one by one: checked, another result, and nothing is left (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const ended = await endedTerm(tag, current.course);
    const failed = async (name: string) => (await createRegistration(tag, ended, { name, paymentStatus: "APPROVED", result: "FAILED" })).registration;
    const [twice, once, other] = [await failed("Twice"), await failed("Once"), await failed("Other")];
    await addWarning(twice, { courseNameEn: current.course.nameEn, termLabel: current.term.label }, ago(9));
    await addWarning(other, { courseNameEn: current.course.nameEn, termLabel: current.term.label }, ago(7));
    await addWarning(twice, { courseNameEn: current.course.nameEn, termLabel: next.term.label }, ago(5));
    await addWarning(once, { courseNameEn: current.course.nameEn, termLabel: next.term.label }, ago(3));
    await signInAndWait(page, await createTestStaff("ADMIN"));
    await expect(waitingLinks(page)).toHaveAccessibleName("4 warnings about late results, oldest waiting 9 days");
    await waitingLinks(page).click();
    await expect(page).toHaveURL(LIST);
    const names = async (expected: string[]) => {
      await expect(rows(page)).toHaveCount(expected.length);
      await expect(rows(page)).toContainText(expected.map((name) => `${name} ${tag}`));
    };
    await names(["Twice", "Other", "Twice", "Once"]);
    await expectNoSidewaysScroll(page);

    // The first is checked here, and a colleague checks another student's at the same time.
    await rows(page).first().getByRole("link").click();
    const flags = page.getByTestId("conflict-flag");
    await expect(flags).toHaveCount(2);
    await flags.first().getByRole("button", { name: "Mark as checked" }).click();
    await page.getByRole("dialog", { name: "Mark this result conflict as checked?" }).getByRole("button", { name: "Mark as checked" }).click();
    await expect(flags).toHaveCount(1);
    await db.staffFlag.updateMany({ where: { registrationId: other.id }, data: { resolved: true } });
    await page.goBack();
    await expect(page).toHaveURL(LIST);
    await names(["Twice", "Once"]);
    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Home" }).click();
    await expect(waitingLinks(page)).toHaveAccessibleName("2 warnings about late results, oldest waiting 5 days");

    // Another result is saved, and staff go back through the menu.
    await waitingLinks(page).click();
    await rows(page).first().getByRole("link").click();
    await pickOption(dropdown(page.getByTestId("history-row"), "result"), "PASSED");
    await saveResults(page);
    await expect(flags).toHaveCount(0);
    await fromMenu(page, "Home", "/home");
    await expect(waitingLinks(page)).toHaveAccessibleName("1 warning about late results, oldest waiting 3 days");

    // The last one goes while the list is on screen, and while it was left: read again with Back.
    await waitingLinks(page).click();
    await names(["Once"]);
    await rows(page).getByRole("link").click();
    await expect(flags).toHaveCount(1);
    await db.staffFlag.updateMany({ where: { registrationId: once.id }, data: { resolved: true } });
    await page.goBack();
    await expect(page.getByTestId("late-result-list")).toContainText("No warnings about late results.");
    await names([]);
    await page.goBack();
    await expect(page).toHaveURL("/home");
    await expect(page.getByTestId("home-waiting")).toContainText(NOTHING);
  });
}
