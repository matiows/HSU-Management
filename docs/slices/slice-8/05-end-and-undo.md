# 05: End and undo
Status: done (branch `slice-8-scholarships`, commits bb3946a to a191dc2, 123da96 and de53318; reviewed 30 Dec 2026; one migration, `20261230003433_scholarship_undone`, on the local database only until its review)
Blocked by: 04
Type: AFK

## What it delivers
An Admin ends a scholarship for later courses, or takes back one given by mistake.

## Acceptance
**End scholarship** (student page; Admin, Super Admin)
- [x] Asks for a reason; without one nothing happens. The popup says: "Courses already
      covered stay covered. Later courses are not."
- [x] The next registration with the tick is a normal claim; the box says that it
      ended, when and by whom.
- [x] One that was waiting for a course they haven't registered for is ended too.
- [x] No ready message for the student (owner, 29 Dec 2026).

**Undo** (on a covered course: student page and the application's page)
- [x] At any time, also after the term has started or the course has a pass or fail
      (owner, 29 Dec 2026). The button is always there, not a message that disappears.
- [x] Asks for a reason. The popup says what will happen, and when the student was
      already told.
- [x] Puts back what was there before: the application is in "To review" again, the
      claim is open again, or the receipt is back in Payment review. The amount due is
      the full fee again.
- [x] The student's status goes back to what it was, unless someone changed it since.
- [x] A course the site covered by itself: only that course is taken back and the claim
      is raised. The scholarship itself keeps running until it is ended.
- [x] A scholarship that already moved on to a later course can't be undone: the later
      course has to be undone first, and the message names it.

- [x] History keeps the giving, the ending or undo, both names and the reason.
- [x] A second click at the same moment changes nothing.
- [x] Rule, database and browser tests (desktop and 360px).

## Notes
- Uses `paymentStatusBefore` and `studentStatusBefore` from ticket 01. "Changed since"
  works as in Payments ticket 06; share that rule.
- After an undo a course with a pass or fail stands in "Not paid" as finished, as in
  Payments ticket 05, if it isn't paid another way.
- Ending locks the student row, so it can't cross a Submit (ticket 04).
- One small migration after all: `ScholarshipGrant.undoneAt`, so that a scholarship that was taken back reads
  as never given, and one that ended as ended. Choices to confirm: `docs/decisions.md`.
