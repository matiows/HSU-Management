# 03: New-form wizard UI
Status: done (https://github.com/matiows/HSU-Management/pull/10)
Blocked by: 02
Type: AFK

## What it delivers

Replace the `/register/new` placeholder with the Track A wizard: basic info →
course/term → submit, Amharic/English, closed state, duplicate checks on blur
and submit, using ticket 02’s server path. Lands on thank-you route (page body
may be minimal until ticket 04).

## Acceptance

- [x] No eligible open term: closed-style message + support contacts (from
      settings); form not shown.
- [x] Step 1: fields first / middle / last / phone / email; required rules;
      light validation messages; language toggle works.
- [x] Leaving phone or email runs duplicate check; on match, block continue /
      show Existing-form link + contacts.
- [x] Step 2: shows starter course (Amharic/English name as appropriate);
      if multiple eligible terms, term picker; if one, show it confirmed.
      Back returns to step 1.
- [x] Submit disables the button after first click; success redirects to
      thank-you with the edit token (or equivalent); failure shows the same
      duplicate / validation errors.
- [x] Real i18n copy in `am.ts` / `en.ts` (working final, not “TODO” lorem).
- [x] Browser tests: closed state; happy path in Amharic; duplicate on blur;
      English toggle; desktop and 360px phone.

## Notes

- Student layout / lang switch already exist under `src/app/(student)/`.
- Keep step state client-side; no half-finished save (parked).
- Thank-you and edit UI are ticket 04 — this ticket only needs a successful
  redirect into that route (stub page OK if 04 not merged yet).
