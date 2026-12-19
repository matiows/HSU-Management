# 11: Terms list
Status: done (f02471b)
Blocked by: none
Type: AFK
Findings: O18, D14

## What it delivers
The Terms tab lists open terms first and drops the empty date line.

## Acceptance
- [x] D14: order is open and scheduled terms first; then the rest newest
      first by start date, or, when a term has no start date, by academic
      year, season (Fall → Spring → Summer), then number read from the label
      (newest added first as the last tie-break). Open before scheduled
      (both: owner, 19 Dec 2026). Rule test with mixed terms (some dated, some not, one
      open, one scheduled); database test on the list query.
- [x] O18: a term with no start or end date shows no "—" line under its label.
      Browser test (`terms-courses.spec.ts`), 1280px + 360px.
- [x] Existing tests still pass (`terms-courses.spec.ts`, `tests/db/terms.test.ts`;
      update any that assert the old order).

## Notes
- Order today: `src/lib/terms.ts` (`orderBy: startsOn desc nulls first,
  createdAt desc`). Reuse the label parsing in `catalog-rules.ts` and the
  comparison in `existing-student-rules.ts` (`compareTermsNewer`).
- `docs/decisions.md` → Terms (Slice 2) list order, updated by D14.
