# 01: Existing-form rules (search, latest, cards, tick)
Status: done (branch slice-6-existing-form, commit b570810)
Blocked by: none
Type: AFK

## What it delivers

Pure rules in `src/lib/existing-student-rules.ts` (no database, safe in
client components) that every later ticket uses, with rule tests in
`tests/rules/existing-student-rules.test.ts`. This is the riskiest logic, so
it goes first.

## Acceptance

- [x] Search query parsing: trimmed query under 3 characters → "too short";
      a query that looks like a phone (digits and phone punctuation only) is
      a phone search and needs ≥ 9 digits; otherwise a text search.
- [x] Phone match: digits only, last 9 digits equal (`0911223344` matches
      `+251 911 223 344`), on primary or secondary phone.
- [x] Text match: partial, case-insensitive, on first / middle / last name,
      the joined full name, primary and secondary email.
- [x] Result cap: at most 10; a flag says "more than 10" when exceeded.
- [x] Latest registration: newest term by `startsOn`; terms without it
      ordered by academic year, then season number, then term `createdAt`.
- [x] Course cards for a chosen term, given catalog (sequence, active), the
      student's registrations (course, result, term) and the term's course
      ids:
  - [x] No history → starter card only (first active course), choice
        `NEW_STUDENT`.
  - [x] Next course (next by sequence after the latest course; none if
        latest is the last) → `NEXT_COURSE` after Passed or Not set,
        `CONTINUE_AFTER_FAIL` after Failed.
  - [x] Latest course again when Failed or Not set → `RETAKE`.
  - [x] Any earlier course with a Failed and no Passed registration →
        `RETAKE`.
  - [x] Never a passed course; no duplicates; retired or not-in-term courses
        dropped; card kind (next / again / starter) for the neutral wording.
- [x] Block state after picking: `FINISHED` (latest is the last course,
      Passed, and no cards from any open fail), `ALREADY_REGISTERED` (every
      open term with courses already has a registration for this student;
      returns that course), `NOTHING_RUNNING` (no card in any remaining open
      term), else OK with the list of eligible open terms.
- [x] Payment step rules: "consider me" and "I already have a scholarship"
      are exclusive; receipt required unless one of them is ticked;
      resulting `paymentStatus` / `wantsScholarship` / `claimsSponsorship`
      for each path (pay, consider me, both, tick, tick + receipt).
- [x] Feedback parsing: rating 1–5 or empty, comment ≤ 1000 characters or
      empty; both empty = no feedback.

## Notes

- Reuse `digitsOnly` (`student-directory-rules.ts`), `findStarterCourse` /
  `listEligibleTerms` (`new-student-rules.ts`), `windowState`
  (`catalog-rules.ts`), `SCHOLARSHIP_PARAGRAPH_MAX` and the counter rule.
- Decisions: `docs/decisions.md` → Existing student form (Slice 6).
- Built in `src/lib/existing-student-rules.ts`; tests in
  `tests/rules/existing-student-rules.test.ts`. Edge case: when the next
  course was failed before (and never passed), its card is "again" /
  `RETAKE` ("same or earlier course again → RETAKE"). `FINISHED` ignores a
  fail on a retired course (it can't be retaken). Block order: FINISHED →
  NO_OPEN_TERM (closed message) → ALREADY_REGISTERED → NOTHING_RUNNING → OK.
