# 13: Next course by course order
Status: done (c7b02cb)
Blocked by: none
Type: AFK
Findings: none (found while building ticket 11; owner, 19 Dec 2026)

## What it delivers
The Existing form offers the course after the furthest one a student has
taken, in catalog order. Before, it went by the student's latest term, so a
student could be offered nothing when a term had no start date, or after
retaking an earlier course.

## Acceptance
- [x] Next = the course after the furthest course taken, whichever term it
      was in: passed 501 (Fall 3) and 502 (Spring 1), no start dates → 503.
- [x] Failed 501, passed 502, then passed the 501 retake → 503.
- [x] Furthest course Failed or Not set → next, or the same course again;
      also when an earlier course was taken after it.
- [x] Passed courses are never offered; earlier fails never passed stay
      offered as a retake; the recorded `choice` goes by the furthest
      course's result (Passed if any attempt passed, else the last attempt).
- [x] "Finished" shows when the last course is passed and nothing is left to
      retake, also when the last thing passed was an earlier course's retake.
- [x] The feedback question still asks about the latest registration.
- [x] Rule tests, database tests and the Existing-form browser tests pass,
      except one that already failed before this ticket (see Notes).

## Notes
- `src/lib/existing-student-rules.ts` (`furthestCourse`, `candidateCards`,
  `isFinishedProgram`). No database change, no wording change.
- `docs/decisions.md` → Existing student form (Slice 6) → Course step.
- Already failing before this ticket (10 of 10 runs on the previous commit,
  production build): `existing-form-wizard.spec.ts` "Submit says what is
  missing" (am, desktop). After Submit the first course card is 99.2% in
  view and the test wants 100%. Fixed when closing the pass: the page
  scrolled only until the card touched the top edge, hiding "pick a course"
  and the focus outline. Fields with an error now keep 3rem of room
  (`scroll-margin-block` in `globals.css`), and the test also checks the label.
