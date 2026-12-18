# 02: Find yourself: search, rate limit, block screens
Status: done (branch slice-6-existing-form, commit 3004530)
Blocked by: 01
Type: AFK

## What it delivers

Step 1 of `/register/existing`: the search box, results, picking a student,
and the screens that stop registration right away. Replaces the placeholder
page. Includes the search rate limit (new table + migration).

## Acceptance

- [x] Migration `existing_form_search_limit`: a table keyed by a hash of the
      client network address (never the raw IP), counting searches in a
      10-minute window. Local only; production needs the owner's yes.
- [x] Server search (`src/lib/existing-student.ts`): uses the 01 rules;
      returns at most 10 results with id, full name (first / middle / last)
      and full primary email; never phone; "refine" flag above 10.
- [x] 31st search within 10 minutes from the same network → "Too many
      searches, try again in a few minutes" + contacts; no query run.
- [x] Too-short query → inline hint, no server search.
- [x] Not found → not-found message, New-form link (`/register/new`),
      support contacts.
- [x] Picking a student → "Registering as {name} · {email}" header; then the
      block state from 01: finished / already registered ({course}) /
      nothing running (closed-style) each with contacts; or no open term at
      all → the closed message (same as New form).
- [x] Back to search from the picked state.
- [x] Database tests: search by partial name, email, full phone (both
      formats), secondary phone/email, cap at 10, rate limit, each block
      state.
- [x] Browser test (Amharic and English, desktop + 360px): search, pick,
      see a block message; not-found path.

## Notes

- Network address on Vercel: first value of `x-forwarded-for`; hash with a
  new server secret `SEARCH_LIMIT_SECRET` (add to `.env.example`, local
  `.env`, and GitHub Actions if tests need it; the owner adds it to Vercel
  before the slice merges). Pattern: `src/lib/sign-in-limit.ts`.
- Text in `src/i18n/am.ts` / `en.ts` only (working copy in decisions).
- The wizard steps after picking come in 04; here an OK pick may show a
  placeholder "continue" state.
- Built: `src/lib/search-limit.ts` (HMAC key, atomic upsert, fixed 10-minute
  window), `searchExistingStudents` / `getExistingPickState` /
  `loadExistingContext` / `cardOptionsFor` in `src/lib/existing-student.ts`,
  page + `find-yourself.tsx` + `existing-form-wizard.tsx` + `actions.ts` in
  `src/app/(student)/register/existing/`. Migration
  `20261218…_existing_form_search_limit` (table `SearchLimit`).
- Schema: `PaymentSubmission.bankAccount` now says `onDelete: Restrict`,
  matching what `init` created in the database (the schema implied SetNull;
  no database change).
- NO_OPEN_TERM and NOTHING_RUNNING share `existingForm.blocks.closed`
  (the New-form closed text names "new students", so it has its own copy).
- Browser tests set their own `x-forwarded-for` (`useOwnNetwork` in
  `e2e/existing-helpers.ts`) so the limit never trips across tests.
