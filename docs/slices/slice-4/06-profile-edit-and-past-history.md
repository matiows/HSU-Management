# 06: Profile edit and past history
Status: todo
Blocked by: 02
Type: AFK

## What it delivers

Super Admin edits profile fields (with duplicate phone/email warning).
Teacher+ add a past course history row (and delete a staff-added one),
including auto-adding a catalog course onto a **closed** term when needed.

## Acceptance

- [ ] Super Admin can edit shown profile fields except source and application
      id; Telegram fields stay absent. Teacher/Assistant/Admin cannot edit
      profile (UI + server).
- [ ] Saving a phone or email another student already has: warn naming the
      other student; save still succeeds if they confirm/continue.
- [ ] Teacher+ add history: pick existing term + catalog course + result;
      choice = `STAFF_SELECTED` (or agreed staff-history value); fee =
      term fee; `amountDue` = fee; payment = not submitted; one course per
      student per term enforced.
- [ ] If the course is missing from the term and the term is not open: add
      `TermCourse` (audited) then create the registration.
- [ ] If the term is open and the course is missing: block with a clear
      message (no auto-add).
- [ ] Teacher+ delete a staff-added history row with confirm; cannot delete a
      non-staff-added registration.
- [ ] Db + browser tests for edit, warn-on-duplicate, add history, auto-add on
      closed term, block on open term, delete staff-added only.

## Notes

- "Term is open" uses the same opening-window rules as Slice 2
  (`catalog-rules` / terms helpers).
- Auto-add of `TermCourse` must not untick/remove other courses; only add the
  missing one.
- First name and last name remain required on save.
