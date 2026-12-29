# 05: End and undo
Status: todo
Blocked by: 04
Type: AFK

## What it delivers
An Admin ends a scholarship for later courses, or takes back one given by mistake.

## Acceptance
**End scholarship** (student page; Admin, Super Admin)
- [ ] Asks for a reason; without one nothing happens. The popup says: "Courses already
      covered stay covered. Later courses are not."
- [ ] The next registration with the tick is a normal claim; the box says that it
      ended, when and by whom.
- [ ] One that was waiting for a course they haven't registered for is ended too.
- [ ] No ready message for the student (owner, 29 Dec 2026).

**Undo** (on a covered course: student page and the application's page)
- [ ] At any time, also after the term has started or the course has a pass or fail
      (owner, 29 Dec 2026). The button is always there, not a message that disappears.
- [ ] Asks for a reason. The popup says what will happen, and when the student was
      already told.
- [ ] Puts back what was there before: the application is in "To review" again, the
      claim is open again, or the receipt is back in Payment review. The amount due is
      the full fee again.
- [ ] The student's status goes back to what it was, unless someone changed it since.
- [ ] A course the site covered by itself: only that course is taken back and the claim
      is raised. The scholarship itself keeps running until it is ended.
- [ ] A scholarship that already moved on to a later course can't be undone: the later
      course has to be undone first, and the message names it.

- [ ] History keeps the giving, the ending or undo, both names and the reason.
- [ ] A second click at the same moment changes nothing.
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- Uses `paymentStatusBefore` and `studentStatusBefore` from ticket 01. "Changed since"
  works as in Payments ticket 06; share that rule.
- After an undo a course with a pass or fail stands in "Not paid" as finished, as in
  Payments ticket 05, if it isn't paid another way.
- Ending locks the student row, so it can't cross a Submit (ticket 04).
- No migration expected.
