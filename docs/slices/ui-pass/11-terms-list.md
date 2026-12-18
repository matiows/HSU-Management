# 11: Terms list
Status: todo
Blocked by: none
Type: AFK
Findings: O18, D14

## What it delivers
The Terms tab lists open terms first and drops the empty date line.

## Acceptance
- [ ] D14: order is open and scheduled terms first; then the rest newest
      first by start date, or, when a term has no start date, by academic
      year then season number read from the label (newest added first as the
      last tie-break). Rule test with mixed terms (some dated, some not, one
      open, one scheduled); database test on the list query.
- [ ] O18: a term with no start or end date shows no "—" line under its label.
      Browser test (`terms-courses.spec.ts`), 1280px + 360px.
- [ ] Existing tests still pass (`terms-courses.spec.ts`, `tests/db/terms.test.ts`;
      update any that assert the old order).

## Notes
- Order today: `src/lib/terms.ts` (`orderBy: startsOn desc nulls first,
  createdAt desc`). Reuse the label parsing in `catalog-rules.ts` and the
  comparison in `existing-student-rules.ts` (`compareTermsNewer`).
- `docs/decisions.md` → Terms (Slice 2) list order, updated by D14.
