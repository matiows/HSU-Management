# 08: Change course or term
Status: done (branch `slice-7-payments`, commits 37e650d to 226da56, and one correction in review; reviewed; no migration)
Blocked by: 04, 05
Type: AFK

## What it delivers
A student who picked the wrong course or term is moved to the right one, without
cancelling, paying or uploading again.

## Acceptance (owner, 26 Dec 2026)
- [x] On the student page, all staff (Teacher, Assistant, Admin, Super Admin) can change
      the course or term of a registration.
- [x] They can pick any active course of a term that is running or coming up, also when
      its registration has closed. Not a course the student already passed, and not a
      term they already have a course in.
- [x] The receipt and payment stay with it.
- [x] Refused once the course has a pass or fail.
- [x] Ticked as enrolled on HSU: the tick is removed, so they are in "Not enrolled" again.
      The popup says so, and to take them out of the old course on HSU.
- [x] No message for the student.
- [x] The student's change history shows who changed what, from what to what, and when.
- [x] Refused, with nothing changed, when the student or another staff member changed or
      cancelled the registration at the same moment.
- [x] Rule, database and browser tests (desktop and 360px).

## Proposed, for the owner to confirm (built like this)
- Another fee in the new term: someone who hasn't paid owes the new fee; an approved
  payment stays approved.
- No reason has to be written.

## Notes
- The recorded choice (next course, retake, ...) follows the new course, or the result
  flags go wrong. A scholarship application moves to the new course too.
