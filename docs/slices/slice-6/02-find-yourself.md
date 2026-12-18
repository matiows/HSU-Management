# 02: Find yourself: search, rate limit, block screens
Status: todo
Blocked by: 01
Type: AFK

## What it delivers

Step 1 of `/register/existing`: the search box, results, picking a student,
and the screens that stop registration right away. Replaces the placeholder
page. Includes the search rate limit (new table + migration).

## Acceptance

- [ ] Migration `existing_form_search_limit`: a table keyed by a hash of the
      client network address (never the raw IP), counting searches in a
      10-minute window. Local only; production needs the owner's yes.
- [ ] Server search (`src/lib/existing-student.ts`): uses the 01 rules;
      returns at most 10 results with id, full name (first / middle / last)
      and full primary email; never phone; "refine" flag above 10.
- [ ] 31st search within 10 minutes from the same network → "Too many
      searches, try again in a few minutes" + contacts; no query run.
- [ ] Too-short query → inline hint, no server search.
- [ ] Not found → not-found message, New-form link (`/register/new`),
      support contacts.
- [ ] Picking a student → "Registering as {name} · {email}" header; then the
      block state from 01: finished / already registered ({course}) /
      nothing running (closed-style) each with contacts; or no open term at
      all → the closed message (same as New form).
- [ ] Back to search from the picked state.
- [ ] Database tests: search by partial name, email, full phone (both
      formats), secondary phone/email, cap at 10, rate limit, each block
      state.
- [ ] Browser test (Amharic and English, desktop + 360px): search, pick,
      see a block message; not-found path.

## Notes

- Network address on Vercel: first value of `x-forwarded-for`; hash with a
  new server secret `SEARCH_LIMIT_SECRET` (add to `.env.example`, local
  `.env`, and GitHub Actions if tests need it; the owner adds it to Vercel
  before the slice merges). Pattern: `src/lib/sign-in-limit.ts`.
- Text in `src/i18n/am.ts` / `en.ts` only (working copy in decisions).
- The wizard steps after picking come in 04; here an OK pick may show a
  placeholder "continue" state.
