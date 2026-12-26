# 08: Change course or term
Status: todo
Blocked by: 04, 05
Type: AFK

## What it delivers
A student who picked the wrong course or term is moved to the right one, without
cancelling, paying or uploading again.

## Acceptance (owner, 26 Dec 2026)
- [ ] On the student page, all staff (Teacher, Assistant, Admin, Super Admin) can change
      the course or term of a registration.
- [ ] They can pick any active course of a term that is running or coming up, also when
      its registration has closed. Not a course the student already passed, and not a
      term they already have a course in.
- [ ] The receipt and payment stay with it.
- [ ] Refused once the course has a pass or fail.
- [ ] Ticked as enrolled on HSU: the tick is removed, so they are in "Not enrolled" again.
      The popup says so, and to take them out of the old course on HSU.
- [ ] No message for the student.
- [ ] The student's change history shows who changed what, from what to what, and when.
- [ ] Refused, with nothing changed, when the student or another staff member changed or
      cancelled the registration at the same moment.
- [ ] Rule, database and browser tests (desktop and 360px).

## Proposed, for the owner to confirm before it starts
- Another fee in the new term: someone who hasn't paid owes the new fee; an approved
  payment stays approved.
- No reason has to be written.

## Notes
- The recorded choice (next course, retake, ...) follows the new course, or the result
  flags go wrong. A scholarship application moves to the new course too.
