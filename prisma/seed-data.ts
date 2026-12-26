import type { Prisma, PrismaClient } from "@prisma/client";
import { addisToday, halfwayDay } from "../src/lib/date-rules";
import { DEFAULT_PAYMENT_NOTE_AM, DEFAULT_PAYMENT_NOTE_EN } from "../src/lib/payment-note-defaults";
import { TERM_CHOICES, academicYears, pickedTerm } from "../src/lib/term-rules";

export const SEED_COURSES = [
  { code: "HMA-ETHM-501", nameAm: "መጽሐፍ ቅዱስ ጥናት", nameEn: "Bible Study", sequence: 1 },
  { code: "HMA-ETHM-502", nameAm: "ሳይንስ እና ሃይማኖት", nameEn: "Science and Religion", sequence: 2 },
  { code: "HMA-ETHM-503", nameAm: "ዕቅበተ እምነት", nameEn: "Apologetics", sequence: 3 },
] as const;

const WEDNESDAY = 3;

/**
 * Learning dates for sample terms, from the months in the label: the first
 * Wednesday of the first month to the last Wednesday of the last month
 * (owner, 19 Dec 2026). The days until the next term are for grading and
 * registration. Sample data only: real dates come from an Admin.
 */
export function sampleTermDates(label: string): { startsOn: Date; endsOn: Date } {
  const months = /\((\d{1,2})-(\d{1,2})\/(\d{4})\)$/.exec(label);
  if (!months) throw new Error(`No months in the term label: ${label}`);
  const [first, last, year] = months.slice(1).map(Number);
  const startsOn = new Date(Date.UTC(year, first - 1, 1));
  startsOn.setUTCDate(1 + ((WEDNESDAY - startsOn.getUTCDay() + 7) % 7));
  const endsOn = new Date(Date.UTC(year, last, 0));
  endsOn.setUTCDate(endsOn.getUTCDate() - ((endsOn.getUTCDay() - WEDNESDAY + 7) % 7));
  return { startsOn, endsOn };
}

/**
 * The four terms of the optional student scenarios, oldest first. The last one is to be opened:
 * the first term whose halfway day is still ahead, since registration ends on that day. The others
 * are the term just before it and two from about a year earlier.
 */
export function sampleTerms(now: Date) {
  const terms = academicYears(now).flatMap((academicYear) =>
    TERM_CHOICES.map(({ value: term }) => {
      const { label, season, seasonNumber } = pickedTerm({ academicYear, term })!;
      return { label, academicYear, season, seasonNumber, ...sampleTermDates(label) };
    }),
  );
  const open = terms.findIndex((term) => halfwayDay(term.startsOn, term.endsOn) > addisToday(now));
  return [terms[open - 7], terms[open - 6], terms[open - 1], terms[open]];
}

/** Not opened by the seed, nor by itself, so its dates can stay fixed. */
export const SEED_TERM = {
  label: "2026-2027: Fall 3 (11-12/2026)",
  academicYear: "2026-2027",
  season: "Fall",
  seasonNumber: 3,
  fee: 1600,
  opensAutomatically: false,
} as const;

/** Local test data only. Safe to run repeatedly. */
export async function seed(db: PrismaClient | Prisma.TransactionClient) {
  const courses = [];
  for (const course of SEED_COURSES) {
    courses.push(
      await db.course.upsert({
        where: { code: course.code },
        update: { nameAm: course.nameAm, nameEn: course.nameEn, sequence: course.sequence },
        create: course,
      }),
    );
  }

  const dates = sampleTermDates(SEED_TERM.label);
  const term = await db.term.upsert({
    where: { label: SEED_TERM.label },
    update: dates,
    create: { ...SEED_TERM, ...dates },
  });

  for (const course of courses) {
    await db.termCourse.upsert({
      where: { termId_courseId: { termId: term.id, courseId: course.id } },
      update: {},
      create: { termId: term.id, courseId: course.id },
    });
  }

  await db.settings.upsert({
    where: { id: "global" },
    update: {},
    create: {
      id: "global",
      paymentNoteAm: DEFAULT_PAYMENT_NOTE_AM,
      paymentNoteEn: DEFAULT_PAYMENT_NOTE_EN,
    },
  });

  // Older local DBs may already have an empty settings row; fill defaults once
  // if both languages are still blank (never overwrite Admin edits).
  const settings = await db.settings.findUnique({ where: { id: "global" } });
  if (settings && settings.paymentNoteAm == null && settings.paymentNoteEn == null) {
    await db.settings.update({
      where: { id: "global" },
      data: {
        paymentNoteAm: DEFAULT_PAYMENT_NOTE_AM,
        paymentNoteEn: DEFAULT_PAYMENT_NOTE_EN,
      },
    });
  }
}
