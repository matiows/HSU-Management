# 02: What students see
Status: done (rules and server cb3ddc9, closed message 059fd42, start note
d9a3369, browser tests dbd2bf3)
Blocked by: 01
Type: AFK

## What it delivers
Students always know when their term starts, and when to come back if their
form isn't open yet.

## Acceptance
- [x] When no term is open for a form but one has an opening time ahead, the
      closed message names the term and the date, e.g. "Registration for
      2026-2027: Spring 3 (3-4/2027) opens on 22 Feb 2027", with the support
      contacts. It shows where the closed message shows today.
- [x] With no opening ahead, the usual closed message shows.
- [x] With one open term, both forms and their thank-you pages show the same
      note as with several: "Upcoming, starts 1 Mar 2027" or "Current, started
      4 Jan 2027".
- [x] Amharic and English, 360px. The owner approves the Amharic sentence.
- [x] Rule and browser tests.

## Notes
- Student text in `src/i18n/am.ts` and `en.ts` only; the term label and the
  date stay in English inside Amharic text.
- `termOptions` leaves the note out for a single term; the test "with one,
  nothing extra" in `e2e/dropdown-student.spec.ts` changes with it.
