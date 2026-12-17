import type { PrismaClient } from "@prisma/client";
import { DEFAULT_PAYMENT_NOTE_AM, DEFAULT_PAYMENT_NOTE_EN } from "../src/lib/payment-note-defaults";

export const SEED_COURSES = [
  { code: "HMA-ETHM-501", nameAm: "መጽሐፍ ቅዱስ ጥናት", nameEn: "Bible Study", sequence: 1 },
  { code: "HMA-ETHM-502", nameAm: "ሳይንስ እና ሃይማኖት", nameEn: "Science and Religion", sequence: 2 },
  { code: "HMA-ETHM-503", nameAm: "ዕቅበተ እምነት", nameEn: "Apologetics", sequence: 3 },
] as const;

export const SEED_TERM = {
  label: "2026-2027: Fall 3 (11-12/2026)",
  academicYear: "2026-2027",
  season: "Fall",
  seasonNumber: 3,
  fee: 1600,
} as const;

/** Local test data only. Safe to run repeatedly. */
export async function seed(db: PrismaClient) {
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

  const term = await db.term.upsert({
    where: { label: SEED_TERM.label },
    update: {},
    create: SEED_TERM,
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
