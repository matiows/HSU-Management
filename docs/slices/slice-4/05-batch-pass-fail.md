# 05: Batch pass/fail
Status: done (https://github.com/matiows/HSU-Management/pull/9)
Blocked by: 04
Type: AFK

## What it delivers

On the directory list, when **both** course and term filters are set, Teacher+
select students on the current page and set Not set / Passed / Failed in one
confirmed action. Each update is audited; conflict rules from ticket 04 apply
per registration.

## Acceptance

- [x] Checkboxes and batch controls appear only when course and term filters
      are both set; hidden otherwise.
- [x] Select all selects every row on the **current page** only (not other
      pages).
- [x] Confirm shows how many students will be updated and the chosen result.
- [x] Each selected student’s registration for that term + course is updated;
      missing match is skipped with a clear summary of updated vs skipped.
- [x] Assistant sees no batch controls; server rejects batch actions.
- [x] Db + browser tests: filter, select two on page, batch set Passed, confirm
      counts.

## Notes

- Reuse the single-result server path (or shared helper) so conflict flags
  behave the same as ticket 04.
- Keep status out of batch.
