import { describe, expect, it } from "vitest";
import {
  conflictNoteFor,
  findResultConflicts,
  laterRegistrationIdFromNote,
  type LaterRegistrationForConflict,
} from "@/lib/result-conflict-rules";

function later(
  partial: Partial<LaterRegistrationForConflict> & Pick<LaterRegistrationForConflict, "id" | "choice">,
): LaterRegistrationForConflict {
  return {
    courseNameEn: "Science and Religion",
    termLabel: "2026-2027: Fall 3",
    ...partial,
  };
}

describe("findResultConflicts", () => {
  it("flags next-course after a new Failed", () => {
    const conflicts = findResultConflicts("FAILED", [later({ id: "r2", choice: "NEXT_COURSE" })]);
    expect(conflicts).toEqual([
      {
        laterRegistrationId: "r2",
        courseNameEn: "Science and Religion",
        termLabel: "2026-2027: Fall 3",
        choice: "NEXT_COURSE",
      },
    ]);
  });

  it("flags retake and continue-after-fail after a new Passed", () => {
    const conflicts = findResultConflicts("PASSED", [
      later({ id: "r2", choice: "RETAKE", courseNameEn: "Bible Study", termLabel: "Term B" }),
      later({ id: "r3", choice: "CONTINUE_AFTER_FAIL", courseNameEn: "Apologetics", termLabel: "Term C" }),
    ]);
    expect(conflicts.map((c) => c.laterRegistrationId)).toEqual(["r2", "r3"]);
  });

  it("returns no conflict when the later choice still fits", () => {
    expect(findResultConflicts("PASSED", [later({ id: "r2", choice: "NEXT_COURSE" })])).toEqual([]);
    expect(findResultConflicts("FAILED", [later({ id: "r2", choice: "RETAKE" })])).toEqual([]);
    expect(findResultConflicts("FAILED", [later({ id: "r2", choice: "CONTINUE_AFTER_FAIL" })])).toEqual([]);
  });

  it("returns no conflict for Not set, unrelated choices, or no later registrations", () => {
    expect(findResultConflicts("UNSET", [later({ id: "r2", choice: "NEXT_COURSE" })])).toEqual([]);
    expect(findResultConflicts("FAILED", [later({ id: "r2", choice: "STAFF_SELECTED" })])).toEqual([]);
    expect(findResultConflicts("PASSED", [later({ id: "r2", choice: "NEW_STUDENT" })])).toEqual([]);
    expect(findResultConflicts("FAILED", [])).toEqual([]);
  });
});

describe("conflict notes", () => {
  it("builds a plain-English note and can read the later registration id back", () => {
    const note = conflictNoteFor({
      laterRegistrationId: "reg_later",
      courseNameEn: "Science and Religion",
      termLabel: "2026-2027: Fall 3",
      choice: "NEXT_COURSE",
    });
    expect(note).toContain("Conflicts with Science and Religion · 2026-2027: Fall 3 — Next course");
    expect(laterRegistrationIdFromNote(note)).toBe("reg_later");
  });
});
