# 01: Create terms by picking
Status: todo
Blocked by: UI pass 12 (date dropdowns, same form)
Type: AFK

## What it delivers
An Admin adds one or several terms on one page by picking the academic year
and term and entering the dates. The site writes the Populi label.

## Acceptance
- [ ] Rule tests: the label for each of the six terms matches Populi exactly
      (e.g. 2026-2027 + Spring 1 → `2026-2027: Spring 1 (1-2/2027)`); the next
      missing term after the newest one, also across academic years.
- [ ] New term opens with the next missing term chosen. "Add another term"
      adds the following one; an extra row can be removed. Terms that already
      exist can't be picked.
- [ ] Start and end date are required for each term. Refused with a message on
      the right row: missing date, end before start, overlap with a saved term
      or another row (the message names that term), dates that include none of
      the label's months. Two terms sharing a day overlap.
- [ ] Save stores all rows or none. One audit entry per term.
- [ ] Each row has its fee (pre-filled as today) and courses (every active
      course ticked).
- [ ] Term page: year and term can change until the first student registers,
      then are locked. Dates stay editable with the same checks. An old term
      without dates must get them before anything on that form saves.
- [ ] The server enforces all of this. Teacher and Assistant are refused.
- [ ] Rule, database and browser tests (`terms-courses.spec.ts`), 1280px and
      360px.

## Notes
- `catalog-rules.ts` (`parseTermLabel`, `termDatesProblem`), `terms.ts`
  (`createTerm`, `updateTerm`), `terms-courses/term-forms.tsx`, `actions.ts`,
  `terms/new`, `terms/[id]`.
- Browser test terms use invented labels (`testTermLabel`) written straight to
  the database. Tests that create a term through the page must now pick one of
  the six; use a far-future academic year so parallel tests don't collide.
- No database change in this ticket.
