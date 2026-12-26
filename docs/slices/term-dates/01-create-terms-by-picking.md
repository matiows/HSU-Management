# 01: Create terms by picking
Status: done (3e81f93, browser tests 22d2dba)
Blocked by: UI pass 12 (date dropdowns, same form)
Type: AFK

## What it delivers
An Admin adds one or several terms on one page by picking the academic year
and term and entering the dates. The site writes the Populi label, and the
database refuses a term without dates.

## Acceptance
- [x] Migration, first: `startsOn` and `endsOn` NOT NULL, plus a check that
      the end isn't before the start. It fails and changes nothing if a term
      has no date; it never fills in a guess. Database test.
- [x] "No date" handling is gone from the code, and the seed data, test
      helpers and scripts always give dates. `scripts/seed-terms.ts` is
      deleted: it would load whole-month dates again.
- [x] Rule tests: the label for each of the six terms matches Populi exactly
      (e.g. 2026-2027 + Spring 1 → `2026-2027: Spring 1 (1-2/2027)`); the next
      missing term after the newest one, also across academic years.
- [x] New term opens with the next missing term chosen. "Add another term"
      adds the following one; an extra row can be removed. Terms that already
      exist can't be picked.
- [x] With no terms at all, New term opens with the term whose label months
      include today, or the one after it when today is past the halfway day of
      those months. Rule test: 26 Dec 2026 → Spring 1 (1-2/2027).
- [x] Academic years offered: 2024-2025 to the one starting next year
      (2027-2028 in 2026). Rule test, also in January.
- [x] Start and end date are required for each term. Refused with a message on
      the right row: missing date, end before start, overlap with a saved term
      or another row (the message names that term), dates that include none of
      the label's months. Two terms sharing a day overlap.
- [x] Save stores all rows or none. One audit entry per term.
- [x] Each row has its fee (pre-filled as today) and courses (every active
      course ticked).
- [x] Term page: year and term can change until the first student registers,
      then are locked. Dates stay editable with the same checks.
- [x] The server enforces all of this. Teacher and Assistant are refused.
- [x] Rule, database and browser tests, 1280px and 360px.

## Notes
- `catalog-rules.ts` (`parseTermLabel`, `termDatesProblem`), `terms.ts`
  (`createTerm`, `updateTerm`), `terms-courses/term-forms.tsx`, `actions.ts`,
  `terms/new`, `terms/[id]`.
- Browser test terms use invented labels (`testTermLabel`) written straight to
  the database. Tests that create a term through the page must now pick a real
  term from the years offered, so in parallel they would collide on the label
  and the overlap check. Put them in a `*.global.spec.ts` file (runs alone,
  desktop size only: set 360px in the test) and delete the terms they create;
  `removeTestData` won't find them, since their labels have no test tag. Today
  they are in `terms-courses.spec.ts` and `staff-messages.spec.ts`.
- Production: the owner asked for required dates and had the live terms
  deleted for it (19 Dec 2026), so this migration may go to production once
  the ticket passes. First check that no live term lacks a date; if one does,
  stop and ask. Until the merge, the old live form shows an error if an Admin
  saves a term without dates.
- Local terms without dates block the migration: empty the local copy first
  (test data only).
