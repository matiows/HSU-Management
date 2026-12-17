# 03: Status and pass/fail (single)
Status: done (https://github.com/matiows/HSU-Management/pull/9)
Blocked by: 02
Type: AFK

## What it delivers

Teacher+ set student status and a single registration’s pass/fail, each with a
confirm. Assistants cannot. All changes go through `auditedChange`.

## Acceptance

- [x] Teacher, Admin, Super Admin can change status to any of the six values;
      confirm before save; success updates the page.
- [x] Assistant attempting the status action (UI hidden and server rejects)
      gets no change.
- [x] Teacher+ set a registration result to Not set / Passed / Failed with
      confirm; audited; UI updates on that history row.
- [x] Assistant cannot set results (UI + server).
- [x] Rule/db tests for permissions and persistence; browser tests for Teacher
      happy path and Assistant blocked.

## Notes

- Confirm popup: reuse `form-parts` confirm/dialog patterns from Slice 2.
- Do not raise conflict flags here yet (ticket 04). Setting a result that will
  later conflict is fine; flag logic lands next.
- Status is on `Student`; result is on `Registration`.
