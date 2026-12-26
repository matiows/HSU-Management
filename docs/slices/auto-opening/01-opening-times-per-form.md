# 01: Opening times per form
Status: todo
Blocked by: none
Type: AFK

## What it delivers
Each term opens by itself, at its own time for each student form, and an
Admin can see and change both times.

## Acceptance
- [ ] Rule tests: new students from 12:00 AM (Addis Ababa) the day after the
      previous term's halfway day; existing students from 12:00 AM seven days
      before the term starts (Spring 3 2027: 2 Feb and 22 Feb).
- [ ] "Previous term" is the one just before it by start date. Closing that
      term early doesn't move the date. With no previous term, nothing opens
      by itself.
- [ ] Changing, adding or deleting a term moves the automatic times that
      depend on it. A time set by an Admin stays as it is.
- [ ] A term with no courses never opens by itself.
- [ ] Each form uses its own time everywhere: choosing a term, submit on the
      server, edit links.
- [ ] The term page shows both opening times, and whether each is automatic or
      set by an Admin. An Admin can change either one, return it to automatic,
      or turn automatic opening off for the term.
- [ ] "Open now" opens the term for both forms. "Close now" closes both, and
      the term doesn't open again by itself.
- [ ] The Terms tab shows when a term is open for new students only, and when
      existing students can start.
- [ ] Warnings about two terms open at once compare the same form's times.
- [ ] New terms open automatically by default. Spring 1 2027 and every earlier
      term have automatic opening off, so nothing opens when this is deployed.
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- `windowState` in `catalog-rules.ts` stays the one place "open" is decided;
  it needs to know which form is asking.
- Work the automatic times out when reading, like the halfway closing; don't
  store them, or they go stale when another term's dates change.
- `new-student.ts` and `existing-student.ts` only load terms with a saved
  `opensAt`; automatic terms won't have one.
- `students.ts` (staff adding a registration) and the Terms tab order count a
  term as open when it is open for either form.
- The migration is additive. It sets automatic opening off for terms starting
  on or before 4 Jan 2027.
