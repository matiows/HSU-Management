# 04: Enrolled on HSU
Status: todo
Blocked by: 01
Type: AFK

## What it delivers
Teachers see who still has to be enrolled on HSU for a term, paid or not, and
tick them off.

## Acceptance
- [ ] The Student directory has a filter "HSU": Not enrolled / Enrolled. It needs
      a term; without one it says "Pick a term first."
- [ ] With a term and "Not enrolled": every registration made through a student
      form that isn't ticked yet, with its course and payment state. Past courses
      added by staff or imported aren't in it.
- [ ] Teacher, Admin and Super Admin tick several students and press "Mark as
      enrolled"; those leave the list. "Enrolled" offers "Mark as not enrolled".
      All or none are saved.
- [ ] The student page shows the tick on each course, with who set it and when,
      and the same people can change it there.
- [ ] Assistants see all of this but can't change it.
- [ ] Payment makes no difference: an unpaid student can be ticked.
- [ ] Once ticked, the student's edit link is read-only (can't change or cancel),
      with the support contacts. Unticking within the 48 hours opens it again.
- [ ] Every change is in the student's change history.
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- Migration: `Registration.enrolledOnHsuAt`, `enrolledOnHsuById`.
- Role check like results (`resultsStatusActor`); the edit link rule is
  `isEditTokenActive`, used by both forms.
- Copy the batch list (`batch-results.tsx`), which needs course + term; this one
  needs only the term.
