# 13: Next course by course order
Status: in progress
Blocked by: none
Type: AFK
Findings: none (found while building ticket 11; owner, 19 Dec 2026)

## What it delivers
The Existing form offers the course after the furthest one a student has
taken, in catalog order. Before, it went by the student's latest term, so a
student could be offered nothing when a term had no start date, or after
retaking an earlier course.

## Acceptance
- [ ] Next = the course after the furthest course taken, whichever term it
      was in: passed 501 (Fall 3) and 502 (Spring 1), no start dates → 503.
- [ ] Failed 501, passed 502, then passed the 501 retake → 503.
- [ ] Furthest course Failed or Not set → next, or the same course again;
      also when an earlier course was taken after it.
- [ ] Passed courses are never offered; earlier fails never passed stay
      offered as a retake; the recorded `choice` goes by the furthest
      course's result (Passed if any attempt passed, else the last attempt).
- [ ] "Finished" shows when the last course is passed and nothing is left to
      retake, also when the last thing passed was an earlier course's retake.
- [ ] The feedback question still asks about the latest registration.
- [ ] Rule tests, database tests and the Existing-form browser tests pass.

## Notes
- `src/lib/existing-student-rules.ts` (`furthestCourse`, `candidateCards`,
  `isFinishedProgram`). No database change, no wording change.
- `docs/decisions.md` → Existing student form (Slice 6) → Course step.
