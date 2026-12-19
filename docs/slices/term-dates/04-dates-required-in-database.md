# 04: Dates required in the database
Status: todo
Blocked by: 01, 02 and 03 merged and live
Type: HITL (real dates and production, owner's yes)

## What it delivers
The database refuses a term without a start or end date, so no script or
later bug can bring the problem back.

## Acceptance
- [ ] The owner has given the real start and end dates. Every live term is
      listed with its current and new dates, and the owner approves the list.
- [ ] The dates are saved on the live site with the owner's yes, audited, and
      pass the checks from ticket 01 (no overlap, months match the label).
- [ ] Migration: `startsOn` and `endsOn` NOT NULL, plus a check that the end
      isn't before the start. It fails and changes nothing if a term still has
      no date; it never fills in a guess.
- [ ] Local first, then production **only with the owner's yes** for this
      migration: it is stricter, not additive, so the standing approval in
      `AGENTS.md` doesn't cover it.
- [ ] The label-months fallback from ticket 02 and all "no date" handling are
      deleted.
- [ ] Seed data, test helpers and scripts always give dates. Full test run
      passes.

## Notes
- The script that loaded the Populi terms (`scripts/seed-terms.ts`) used whole
  calendar months as dates, so live dates may be filled in but not real.
- If the owner's dates show a clear pattern, propose pre-filling them on the
  new term page as a separate small ticket.
