import type { Course, Prisma } from "@prisma/client";
import { type Direction, isUniqueViolation, termsCoursesActor } from "@/lib/admin-actor";
import { auditedChange, auditedChangeIn } from "@/lib/audit";
import { cleanCourse, type CourseInput } from "@/lib/catalog-rules";
import { db } from "@/lib/db";
import { fail, ok, type Result } from "@/lib/result";

const DUPLICATE_CODE = "A course with this code already exists.";
export const CODE_LOCKED = "The code can't change: students have registered for this course.";

function snapshot(course: Course) {
  return {
    code: course.code,
    nameAm: course.nameAm,
    nameEn: course.nameEn,
    sequence: course.sequence,
    active: course.active,
  };
}

/** Courses in order, each marked `used` once anyone has registered for it. */
export async function listCourses() {
  const [courses, used] = await Promise.all([
    db.course.findMany({ orderBy: { sequence: "asc" } }),
    db.termCourse.findMany({
      where: { registrations: { some: {} } },
      select: { courseId: true },
      distinct: ["courseId"],
    }),
  ]);
  const usedIds = new Set(used.map((row) => row.courseId));
  return courses.map((course) => ({ ...course, used: usedIds.has(course.id) }));
}

/** Lets one change to course positions run at a time, until its transaction ends. */
function lockPositions(tx: Prisma.TransactionClient) {
  return tx.$executeRaw`select pg_advisory_xact_lock(hashtext('course_positions'))`;
}

async function isUsed(courseId: string) {
  return (await db.registration.count({ where: { termCourse: { courseId } } })) > 0;
}

export async function createCourse(actorId: string, input: CourseInput): Promise<Result<{ courseId: string }>> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const clean = cleanCourse(input);
  if (!clean.ok) return clean;
  if (await db.course.findUnique({ where: { code: clean.value.code } })) return fail(DUPLICATE_CODE);

  try {
    const course = await auditedChange(
      { staffUserId: actor.value.id, action: "course.create", entityType: "Course" },
      async (tx) => {
        await lockPositions(tx);
        const last = await tx.course.aggregate({ _max: { sequence: true } });
        const created = await tx.course.create({
          data: { ...clean.value, sequence: (last._max.sequence ?? 0) + 1 },
        });
        return { before: null, after: snapshot(created), result: created, entityId: created.id };
      },
    );
    return ok({ courseId: course.id });
  } catch (error) {
    if (isUniqueViolation(error)) return fail(DUPLICATE_CODE);
    throw error;
  }
}

export async function updateCourse(actorId: string, courseId: string, input: CourseInput): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) return fail("That course doesn't exist.");
  const clean = cleanCourse(input);
  if (!clean.ok) return clean;
  const { code, nameAm, nameEn } = clean.value;

  if (code !== course.code) {
    if (await isUsed(course.id)) return fail(CODE_LOCKED);
    if (await db.course.findUnique({ where: { code } })) return fail(DUPLICATE_CODE);
  }
  if (code === course.code && nameAm === course.nameAm && nameEn === course.nameEn) return ok(undefined);

  try {
    await auditedChange(
      { staffUserId: actor.value.id, action: "course.update", entityType: "Course", entityId: course.id },
      async (tx) => {
        const updated = await tx.course.update({ where: { id: course.id }, data: { code, nameAm, nameEn } });
        return { before: snapshot(course), after: snapshot(updated), result: undefined };
      },
    );
  } catch (error) {
    if (isUniqueViolation(error)) return fail(DUPLICATE_CODE);
    throw error;
  }
  return ok(undefined);
}

/** Swaps a course with its neighbour in the order. */
export async function moveCourse(actorId: string, courseId: string, direction: Direction): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  if (!(await db.course.findUnique({ where: { id: courseId } }))) return fail("That course doesn't exist.");
  const findNeighbour = (client: Prisma.TransactionClient, sequence: number) =>
    client.course.findFirst({
      where: { sequence: direction === "up" ? { lt: sequence } : { gt: sequence } },
      orderBy: { sequence: direction === "up" ? "desc" : "asc" },
    });

  await db.$transaction(async (tx) => {
    await lockPositions(tx);
    const course = await tx.course.findUniqueOrThrow({ where: { id: courseId } });
    const neighbour = await findNeighbour(tx, course.sequence);
    if (!neighbour) return;
    await auditedChangeIn(
      tx,
      { staffUserId: actor.value.id, action: "course.move", entityType: "Course", entityId: course.id },
      async () => {
        // Positions are unique, so park this course on a free (negative) position during the swap.
        await tx.course.update({ where: { id: course.id }, data: { sequence: -course.sequence } });
        await tx.course.update({ where: { id: neighbour.id }, data: { sequence: course.sequence } });
        await tx.course.update({ where: { id: course.id }, data: { sequence: neighbour.sequence } });
        return {
          before: { sequence: course.sequence },
          after: { sequence: neighbour.sequence, swappedWith: neighbour.code },
          result: undefined,
        };
      },
    );
  });
  return ok(undefined);
}

/** Retire (active = false) or bring back a course. */
export async function setCourseActive(actorId: string, courseId: string, active: boolean): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const course = await db.course.findUnique({ where: { id: courseId } });
  if (!course) return fail("That course doesn't exist.");
  if (course.active === active) return ok(undefined);

  await auditedChange(
    {
      staffUserId: actor.value.id,
      action: active ? "course.restore" : "course.retire",
      entityType: "Course",
      entityId: course.id,
    },
    async (tx) => {
      const updated = await tx.course.update({ where: { id: course.id }, data: { active } });
      return { before: snapshot(course), after: snapshot(updated), result: undefined };
    },
  );
  return ok(undefined);
}
