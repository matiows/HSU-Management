import { db } from "@/lib/db";
import {
  capSearchResults,
  courseCardsForTerm,
  existingRegistrationBlock,
  fullStudentName,
  latestRegistration,
  matchesExistingSearch,
  parseSearchQuery,
  type CardRegistration,
  type CourseCardKind,
  type ExistingChoice,
} from "@/lib/existing-student-rules";
import { takeSearch } from "@/lib/search-limit";

// ---------- Search ----------

export type ExistingSearchHit = { id: string; fullName: string; email: string | null };

export type ExistingSearchOutcome =
  | { kind: "too_short" }
  | { kind: "limited" }
  | { kind: "results"; results: ExistingSearchHit[]; more: boolean };

/** Find-yourself search. Counts against the network's limit; never returns a phone. */
export async function searchExistingStudents(
  rawQuery: string,
  address: string,
  now = new Date(),
): Promise<ExistingSearchOutcome> {
  const query = parseSearchQuery(rawQuery);
  if (query.kind === "too_short") return { kind: "too_short" };
  if (!(await takeSearch(address, now))) return { kind: "limited" };

  const students = await db.student.findMany({
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      email: true,
      secondaryEmail: true,
      phone: true,
      secondaryPhone: true,
    },
    orderBy: [{ firstName: "asc" }, { middleName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
  const matches = students.filter((student) => matchesExistingSearch(student, query));
  const { results, more } = capSearchResults(matches);
  return {
    kind: "results",
    more,
    results: results.map((s) => ({ id: s.id, fullName: fullStudentName(s), email: s.email })),
  };
}

// ---------- Picking a student ----------

export type CourseNames = { nameAm: string; nameEn: string };

export type ExistingCardOption = CourseNames & {
  courseId: string;
  termCourseId: string;
  code: string;
  kind: CourseCardKind;
  choice: ExistingChoice;
};

export type ExistingTermOption = { id: string; label: string; fee: number; cards: ExistingCardOption[] };

export type PickedStudent = { id: string; fullName: string; email: string | null };

export type ExistingPickState =
  | { kind: "missing" }
  | {
      kind: "blocked";
      student: PickedStudent;
      reason: "FINISHED" | "NO_OPEN_TERM" | "ALREADY_REGISTERED" | "NOTHING_RUNNING";
      /** The courses they're already registered for (ALREADY_REGISTERED only). */
      courses: CourseNames[];
    }
  | {
      kind: "ok";
      student: PickedStudent;
      /** Latest registration, which the optional feedback is about. */
      previous: (CourseNames & { registrationId: string }) | null;
      terms: ExistingTermOption[];
    };

/** Everything the course step needs about one student: history, open terms, cards. */
export async function loadExistingContext(studentId: string) {
  const student = await db.student.findUnique({
    where: { id: studentId },
    include: {
      registrations: { include: { term: true, termCourse: { include: { course: true } } } },
    },
  });
  if (!student) return null;

  const [catalog, terms] = await Promise.all([
    db.course.findMany({ orderBy: { sequence: "asc" } }),
    db.term.findMany({
      where: { opensAt: { not: null } },
      include: { termCourses: { include: { course: true } } },
      orderBy: [{ startsOn: "desc" }, { createdAt: "desc" }],
    }),
  ]);

  const history: CardRegistration[] = student.registrations.map((r) => ({
    id: r.id,
    courseId: r.termCourse.courseId,
    result: r.result,
    termId: r.termId,
    term: r.term,
  }));

  return { student, catalog, terms, history };
}

export type ExistingContext = NonNullable<Awaited<ReturnType<typeof loadExistingContext>>>;

/** Cards for one term with the names and term-course ids the form needs. */
export function cardOptionsFor(
  context: Pick<ExistingContext, "catalog" | "history">,
  term: ExistingContext["terms"][number],
): ExistingCardOption[] {
  const cards = courseCardsForTerm({
    catalog: context.catalog,
    registrations: context.history,
    termCourseIds: term.termCourses.map((tc) => tc.courseId),
  });
  return cards.map((card) => {
    const termCourse = term.termCourses.find((tc) => tc.courseId === card.courseId)!;
    return {
      ...card,
      termCourseId: termCourse.id,
      code: termCourse.course.code,
      nameAm: termCourse.course.nameAm,
      nameEn: termCourse.course.nameEn,
    };
  });
}

export async function getExistingPickState(studentId: string, now = new Date()): Promise<ExistingPickState> {
  const context = await loadExistingContext(studentId);
  if (!context) return { kind: "missing" };
  const { student, catalog, terms, history } = context;
  const picked: PickedStudent = { id: student.id, fullName: fullStudentName(student), email: student.email };

  const block = existingRegistrationBlock({
    catalog,
    registrations: history,
    terms: terms.map((t) => ({ ...t, courseIds: t.termCourses.map((tc) => tc.courseId) })),
    now,
  });

  if (block.state !== "OK") {
    const courses =
      block.state === "ALREADY_REGISTERED"
        ? block.registered.map(({ courseId }) => {
            const course = catalog.find((c) => c.id === courseId)!;
            return { nameAm: course.nameAm, nameEn: course.nameEn };
          })
        : [];
    return { kind: "blocked", student: picked, reason: block.state, courses };
  }

  const latest = latestRegistration(student.registrations);
  return {
    kind: "ok",
    student: picked,
    previous: latest
      ? {
          registrationId: latest.id,
          nameAm: latest.termCourse.course.nameAm,
          nameEn: latest.termCourse.course.nameEn,
        }
      : null,
    terms: block.termIds.map((id) => {
      const term = terms.find((t) => t.id === id)!;
      return { id: term.id, label: term.label, fee: term.fee, cards: cardOptionsFor(context, term) };
    }),
  };
}
