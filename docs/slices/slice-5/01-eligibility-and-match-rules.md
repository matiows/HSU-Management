# 01: New-form eligibility and match rules
Status: done (https://github.com/matiows/HSU-Management/pull/10)
Blocked by: none
Type: AFK

## What it delivers

Pure helpers (and focused unit tests) for Track A: starter course from catalog
order, which open terms are eligible, phone/email validation and normalisation,
duplicate match on primary phone or primary email, and fee snapshot from a
term. No UI yet.

## Acceptance

- [x] Starter course = first **active** catalog course by Admin position;
      retired courses are skipped.
- [x] Eligible terms = currently open terms that include that starter course
      as a term course; empty list means registration unavailable for New form.
- [x] Phone: strip spaces, dashes, leading `+`; require at least 9 digits;
      duplicate compare uses digits only on primary phone.
- [x] Email: basic shape check; compare case-insensitively; helper to store
      lowercased.
- [x] Duplicate match: true if another student's primary phone digits or
      primary email (lowercased) equals the candidate; secondary contacts
      ignored.
- [x] Fee snapshot helper: `{ feeAmount, amountDue }` both equal the term's
      fee (Track A has no scholarship %).
- [x] Rule tests in `tests/rules/` cover the above (including several open
      terms, open term without starter, email case, phone punctuation).

## Notes

- Likely `src/lib/new-student-rules.ts` (or split if huge). Reuse directory
  phone-digit helpers if they already exist from Slice 4.
- Do not call the database in this ticket except if a tiny read helper is
  unavoidable — prefer pure functions + db wiring in ticket 02.
- Decisions: `docs/decisions.md` → New student form — Track A.
