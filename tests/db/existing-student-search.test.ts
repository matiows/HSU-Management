import { beforeEach, describe, expect, it } from "vitest";
import { getExistingPickState, searchExistingStudents } from "@/lib/existing-student";
import { SEARCH_LIMIT_MAX, SEARCH_LIMIT_WINDOW_MS, searchLimitKey } from "@/lib/search-limit";
import { db, resetDatabase } from "./helpers";
import { NOW, addHistory, createCatalog, createStudent, createTermWith, registerIn, type Courses } from "./existing-helpers";

let courses: Courses;
let ipSeq = 0;
/** A fresh network per call so the rate limit doesn't leak between tests. */
const ip = () => `10.0.0.${++ipSeq}`;

beforeEach(async () => {
  await resetDatabase();
  courses = await createCatalog();
});

async function search(query: string, address = ip(), now = NOW) {
  return searchExistingStudents(query, address, now);
}

describe("searchExistingStudents", () => {
  beforeEach(async () => {
    await createStudent({
      firstName: "Abebe",
      middleName: "Kebede",
      lastName: "Tesfaye",
      email: "abebe.k@example.com",
      secondaryEmail: "abebe.work@church.org",
      phone: "+251 911 223 344",
      secondaryPhone: "0922-334-455",
    });
    await createStudent({ firstName: "Almaz", lastName: "Haile", email: "almaz@example.com", phone: "0933445566" });
  });

  it("finds by partial name, case-insensitive, and by joined full name", async () => {
    for (const q of ["abe", "KEBED", "Tesfaye", "abebe kebede"]) {
      const r = await search(q);
      expect(r.kind, q).toBe("results");
      if (r.kind === "results") expect(r.results.map((s) => s.fullName), q).toEqual(["Abebe Kebede Tesfaye"]);
    }
  });

  it("finds by primary or secondary email", async () => {
    for (const q of ["abebe.k@", "church.org"]) {
      const r = await search(q);
      expect(r.kind === "results" && r.results.length, q).toBe(1);
    }
  });

  it("finds by full phone in either format, primary or secondary", async () => {
    for (const q of ["0911223344", "+251911223344", "+251 922 334 455", "0922334455"]) {
      const r = await search(q);
      expect(r.kind === "results" && r.results.map((s) => s.fullName), q).toEqual(["Abebe Kebede Tesfaye"]);
    }
  });

  it("returns id, full name and full primary email only (never phone)", async () => {
    const r = await search("abebe");
    expect(r.kind).toBe("results");
    if (r.kind !== "results") return;
    expect(Object.keys(r.results[0]).sort()).toEqual(["email", "fullName", "id"]);
    expect(r.results[0].email).toBe("abebe.k@example.com");
    expect(JSON.stringify(r)).not.toContain("911");
  });

  it("does not match a partial phone number", async () => {
    const r = await search("0911 22");
    expect(r).toEqual({ kind: "too_short" });
  });

  it("returns no results when nothing matches", async () => {
    expect(await search("nobody-here")).toEqual({ kind: "results", results: [], more: false });
  });

  it("caps results at 10 and flags more", async () => {
    for (let i = 0; i < 11; i++) await createStudent({ firstName: `Selam${i}`, lastName: "Same", email: `s${i}@x.org` });
    const r = await search("same");
    expect(r.kind === "results" && r.results.length).toBe(10);
    expect(r.kind === "results" && r.more).toBe(true);
  });

  it("does not search or count a too-short query", async () => {
    const address = ip();
    expect(await search("ab", address)).toEqual({ kind: "too_short" });
    expect(await db.searchLimit.count()).toBe(0);
  });
});

describe("search rate limit", () => {
  it("allows 30 searches in 10 minutes and refuses the 31st", async () => {
    const address = ip();
    for (let i = 0; i < SEARCH_LIMIT_MAX; i++) {
      expect((await search("almaz", address)).kind, `search ${i + 1}`).toBe("results");
    }
    expect(await search("almaz", address)).toEqual({ kind: "limited" });
  });

  it("starts a new window after 10 minutes", async () => {
    const address = ip();
    for (let i = 0; i <= SEARCH_LIMIT_MAX; i++) await search("almaz", address);
    const later = new Date(NOW.getTime() + SEARCH_LIMIT_WINDOW_MS + 1000);
    expect((await search("almaz", address, later)).kind).toBe("results");
  });

  it("counts each network separately and never stores the raw address", async () => {
    const address = "203.0.113.7";
    for (let i = 0; i <= SEARCH_LIMIT_MAX; i++) await search("almaz", address);
    expect((await search("almaz", ip())).kind).toBe("results");
    const rows = await db.searchLimit.findMany();
    expect(rows.some((r) => r.keyHash.includes("203.0.113.7"))).toBe(false);
    expect(rows.some((r) => r.keyHash === searchLimitKey(address))).toBe(true);
  });
});

describe("getExistingPickState", () => {
  it("is missing for an unknown student", async () => {
    expect(await getExistingPickState("nope", NOW)).toEqual({ kind: "missing" });
  });

  it("shows who is registering", async () => {
    const student = await createStudent({ firstName: "Abebe", middleName: "K", lastName: "T", email: "a@x.org" });
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind !== "missing" && state.student).toEqual({ id: student.id, fullName: "Abebe K T", email: "a@x.org" });
  });

  it("is FINISHED after passing the last course", async () => {
    const student = await createStudent();
    await addHistory(student.id, courses.bible.id, "PASSED", "2025-01-01");
    await addHistory(student.id, courses.science.id, "PASSED", "2025-06-01");
    await addHistory(student.id, courses.apologetics.id, "PASSED", "2026-01-01");
    await createTermWith([courses.bible.id, courses.science.id, courses.apologetics.id], { open: true });
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind === "blocked" && state.reason).toBe("FINISHED");
  });

  it("is NO_OPEN_TERM when no term is open", async () => {
    const student = await createStudent();
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind === "blocked" && state.reason).toBe("NO_OPEN_TERM");
  });

  it("is ALREADY_REGISTERED with the course when every open term has a registration", async () => {
    const student = await createStudent();
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    const open = await createTermWith([courses.science.id], { open: true });
    await registerIn(student.id, open, courses.science.id);
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind).toBe("blocked");
    if (state.kind !== "blocked") return;
    expect(state.reason).toBe("ALREADY_REGISTERED");
    expect(state.courses).toEqual([{ nameEn: "Science and Religion", nameAm: "ሳይንስ እና ሃይማኖት" }]);
  });

  it("is NOTHING_RUNNING when no open term has one of their courses", async () => {
    const student = await createStudent();
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    await createTermWith([courses.bible.id, courses.apologetics.id], { open: true });
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind === "blocked" && state.reason).toBe("NOTHING_RUNNING");
  });

  it("is ok with the eligible terms, their cards and the previous course", async () => {
    const student = await createStudent();
    const last = await addHistory(student.id, courses.bible.id, "FAILED", "2026-01-01");
    const term = await createTermWith([courses.bible.id, courses.science.id], { open: true, fee: 1800 });
    await createTermWith([courses.apologetics.id], { open: true });
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind).toBe("ok");
    if (state.kind !== "ok") return;
    expect(state.previous).toEqual({ registrationId: last.id, nameEn: "Bible Study", nameAm: "መጽሐፍ ቅዱስ ጥናት" });
    expect(state.terms.map((t) => [t.id, t.fee])).toEqual([[term.id, 1800]]);
    expect(state.terms[0].cards.map((c) => [c.courseId, c.kind, c.choice])).toEqual([
      [courses.science.id, "next", "CONTINUE_AFTER_FAIL"],
      [courses.bible.id, "again", "RETAKE"],
    ]);
    const tc = term.termCourses.find((x) => x.courseId === courses.science.id)!;
    expect(state.terms[0].cards[0].termCourseId).toBe(tc.id);
  });

  it("offers the course after the furthest one when an earlier course was retaken last", async () => {
    const student = await createStudent();
    await addHistory(student.id, courses.bible.id, "FAILED", "2025-01-01");
    await addHistory(student.id, courses.science.id, "PASSED", "2025-06-01");
    const retake = await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    await createTermWith([courses.bible.id, courses.science.id, courses.apologetics.id], { open: true });
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind).toBe("ok");
    if (state.kind !== "ok") return;
    // Feedback still asks about the course they took last.
    expect(state.previous?.registrationId).toBe(retake.id);
    expect(state.terms[0].cards.map((c) => [c.courseId, c.kind, c.choice])).toEqual([
      [courses.apologetics.id, "next", "NEXT_COURSE"],
    ]);
  });

  it("asks for feedback about the newest term that has started, never one that hasn't begun", async () => {
    const student = await createStudent();
    const bible = await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    const next = await createTermWith([courses.science.id], { open: true, startsOn: "2027-01-06" });
    const later = await createTermWith([courses.science.id, courses.apologetics.id], { open: true, startsOn: "2027-03-03" });
    const science = await registerIn(student.id, next, courses.science.id);

    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind === "ok" && state.previous?.registrationId).toBe(bible.id);
    // The upcoming registration still counts for the next course.
    expect(state.kind === "ok" && state.terms.map((t) => [t.id, t.cards[0].courseId, t.cards[0].kind])).toEqual([
      [later.id, courses.apologetics.id, "next"],
    ]);
    // Once that term has started (6 Jan in Addis Ababa), the question is about it.
    const onFirstDay = await getExistingPickState(student.id, new Date("2027-01-05T21:00:00Z"));
    expect(onFirstDay.kind === "ok" && onFirstDay.previous?.registrationId).toBe(science.id);
  });

  it("has no feedback question when the only registration is for a term that hasn't started", async () => {
    const student = await createStudent();
    const next = await createTermWith([courses.bible.id], { open: true, startsOn: "2027-01-06" });
    await createTermWith([courses.science.id], { open: true, startsOn: "2027-03-03" });
    await registerIn(student.id, next, courses.bible.id);
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind).toBe("ok");
    expect(state.kind === "ok" && state.previous).toBeNull();
  });

  it("lists the open terms by start date, soonest first", async () => {
    const student = await createStudent();
    const [march, november, january] = [
      await createTermWith([courses.bible.id], { open: true, startsOn: "2027-03-03" }),
      await createTermWith([courses.bible.id], { open: true, startsOn: "2026-11-04" }),
      await createTermWith([courses.bible.id], { open: true, startsOn: "2027-01-06" }),
    ];
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind === "ok" && state.terms.map((t) => t.id)).toEqual([november.id, january.id, march.id]);
  });

  it("hides an open term they're already registered in and offers the other", async () => {
    const student = await createStudent();
    await addHistory(student.id, courses.bible.id, "PASSED", "2026-01-01");
    const registered = await createTermWith([courses.science.id], { open: true });
    const other = await createTermWith([courses.science.id], { open: true });
    await registerIn(student.id, registered, courses.science.id);
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind === "ok" && state.terms.map((t) => t.id)).toEqual([other.id]);
  });

  it("gives a student with no history every course of the term and no previous course", async () => {
    const student = await createStudent();
    await createTermWith([courses.apologetics.id, courses.bible.id, courses.science.id], { open: true });
    const state = await getExistingPickState(student.id, NOW);
    expect(state.kind === "ok" && state.previous).toBeNull();
    expect(state.kind === "ok" && state.terms[0].cards.map((c) => [c.courseId, c.choice])).toEqual([
      [courses.bible.id, "NEW_STUDENT"],
      [courses.science.id, "NEXT_COURSE"],
      [courses.apologetics.id, "NEXT_COURSE"],
    ]);
  });
});
