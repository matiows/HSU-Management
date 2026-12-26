import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_PAYMENT_NOTE_AM, DEFAULT_PAYMENT_NOTE_EN } from "@/lib/payment-note-defaults";
import { SEED_COURSES, SEED_TERM, seed } from "../../prisma/seed-data";
import { db, resetDatabase } from "./helpers";

describe("seed script (local test data)", () => {
  beforeAll(async () => {
    await resetDatabase();
    await seed(db);
    await seed(db);
  });

  it("loads the 3 courses with the confirmed codes and names, once", async () => {
    const courses = await db.course.findMany({ orderBy: { sequence: "asc" } });
    expect(courses.map(({ code, nameAm, nameEn, sequence }) => ({ code, nameAm, nameEn, sequence }))).toEqual([
      { code: "HMA-ETHM-501", nameAm: "መጽሐፍ ቅዱስ ጥናት", nameEn: "Bible Study", sequence: 1 },
      { code: "HMA-ETHM-502", nameAm: "ሳይንስ እና ሃይማኖት", nameEn: "Science and Religion", sequence: 2 },
      { code: "HMA-ETHM-503", nameAm: "ዕቅበተ እምነት", nameEn: "Apologetics", sequence: 3 },
    ]);
    expect(courses).toHaveLength(SEED_COURSES.length);
  });

  it("loads one sample term containing all 3 courses, with the fee at 1600", async () => {
    const terms = await db.term.findMany({ include: { termCourses: true } });
    expect(terms).toHaveLength(1);
    expect(terms[0]).toMatchObject({
      label: SEED_TERM.label,
      fee: 1600,
      opensAutomatically: false,
      startsOn: new Date("2026-11-04"),
      endsOn: new Date("2026-12-30"),
    });
    expect(terms[0].termCourses).toHaveLength(3);
  });

  it("creates the settings row with working why-we-charge notes", async () => {
    const settings = await db.settings.findMany();
    expect(settings).toHaveLength(1);
    expect(settings[0]).toMatchObject({
      id: "global",
      paymentNoteEn: DEFAULT_PAYMENT_NOTE_EN,
      paymentNoteAm: DEFAULT_PAYMENT_NOTE_AM,
    });
  });
});
