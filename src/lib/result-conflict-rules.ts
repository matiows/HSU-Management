import type { CourseResult, RegistrationChoice } from "@prisma/client";
import { formatRegistrationChoice } from "@/lib/student-directory-rules";

export type LaterRegistrationForConflict = {
  id: string;
  choice: RegistrationChoice;
  courseNameEn: string;
  termLabel: string;
};

export type ResultConflict = {
  laterRegistrationId: string;
  courseNameEn: string;
  termLabel: string;
  choice: RegistrationChoice;
};

/** Choices that assume the prior course was passed. */
const ASSUMES_PASSED: ReadonlySet<RegistrationChoice> = new Set(["NEXT_COURSE"]);

/** Choices that assume the prior course was failed (or still open as a fail). */
const ASSUMES_FAILED: ReadonlySet<RegistrationChoice> = new Set(["RETAKE", "CONTINUE_AFTER_FAIL"]);

/** What a warning is about and what to do, for who may: on the student's page and above the list of all of them. */
export const CHECK_CONFLICT = "A saved result no longer fits a later course choice. Check it, then mark it as checked.";

const LATER_ID_PREFIX = "later:";

/**
 * Given a registration's new result and later registrations, return each later
 * row whose course choice now contradicts that result.
 */
export function findResultConflicts(
  result: CourseResult,
  laterRegistrations: LaterRegistrationForConflict[],
): ResultConflict[] {
  if (result === "UNSET") return [];

  return laterRegistrations.flatMap((reg) => {
    const contradicts =
      (result === "FAILED" && ASSUMES_PASSED.has(reg.choice)) ||
      (result === "PASSED" && ASSUMES_FAILED.has(reg.choice));
    if (!contradicts) return [];
    return [
      {
        laterRegistrationId: reg.id,
        courseNameEn: reg.courseNameEn,
        termLabel: reg.termLabel,
        choice: reg.choice,
      },
    ];
  });
}

/** How the note of every flag starts that names this later registration. */
export function conflictNoteStart(laterRegistrationId: string): string {
  return `${LATER_ID_PREFIX}${laterRegistrationId}\n`;
}

/** Machine + human note stored on a RESULT_CONFLICT flag. */
export function conflictNoteFor(conflict: ResultConflict): string {
  const human = `Conflicts with ${conflict.courseNameEn} · ${conflict.termLabel} — ${formatRegistrationChoice(conflict.choice)}`;
  return conflictNoteStart(conflict.laterRegistrationId) + human;
}

export function laterRegistrationIdFromNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const first = note.split("\n")[0] ?? "";
  if (!first.startsWith(LATER_ID_PREFIX)) return null;
  const id = first.slice(LATER_ID_PREFIX.length).trim();
  return id || null;
}

/** Staff-visible part of a conflict note (drops the machine later-id line). */
export function conflictNoteDisplay(note: string | null | undefined): string {
  if (!note) return "Result conflict";
  const lines = note.split("\n");
  if (lines[0]?.startsWith(LATER_ID_PREFIX)) {
    return lines.slice(1).join("\n").trim() || "Result conflict";
  }
  return note.trim() || "Result conflict";
}
