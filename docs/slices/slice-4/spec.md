# Slice 4: Student directory

## Goal

Staff can find any student, open their record, see course history, and
(Teacher+) set student status and pass/fail — including batch grading after a
term and loading past courses for the 117 already on file. Assistants can look
up students without changing anything. Super Admin can fix profile details.

## Decisions

All owner decisions for this slice are in `docs/decisions.md` under **Student
directory (Slice 4)** and the updated role bullets under **Staff site and
roles**. Conflict-flag behaviour also updates the late pass/fail note under
**Student forms**.

## Done when

- Every signed-in role sees **Student directory** in the sidebar and can open
  the list and any student page.
- The list loads everyone (50 per page), sorted by recent activity; search and
  filters (status, course, term, result) narrow it; rows show name, phone,
  email, status, and latest course + term + result.
- Teacher+ can set status (all six values, with confirm) and set pass/fail on a
  history row (Not set / Passed / Failed, with confirm).
- With course **and** term filters set, Teacher+ can select students on the
  current page and batch-set pass/fail (with confirm).
- Saving a contradictory late result raises a visible conflict flag; Teacher+
  can resolve it on the student page.
- Teacher+ can add a past course record (and delete a staff-added one); missing
  courses auto-add onto closed terms only.
- Super Admin can edit profile fields (Telegram hidden; source and application
  id read-only); duplicate phone/email warns but allows save.
- Assistants cannot change status, results, profile, or flags.
- Every change is audited; the student page shows the last 20 changes with
  "show more".
- Rule, database, and browser tests cover the flows above (English staff UI).

## Out of scope

- Creating new students (Slice 5 New form)
- Payment review / scholarship UI (Slices 7–8)
- CSV import (parked), Telegram (Slice 10)
- Global flags inbox; select-all across pages; paste-many search
- Late submissions list access (Slice 9)

## Tickets

| #  | Ticket                         | Blocked by | Type |
|----|--------------------------------|------------|------|
| 01 | Directory access and list      | none       | AFK  |
| 02 | Student page (view)            | 01         | AFK  |
| 03 | Status and pass/fail (single)  | 02         | AFK  |
| 04 | Conflict flags                 | 03         | AFK  |
| 05 | Batch pass/fail                | 04         | AFK  |
| 06 | Profile edit and past history  | 02         | AFK  |
| 07 | Student change history panel   | 03, 06     | AFK  |
