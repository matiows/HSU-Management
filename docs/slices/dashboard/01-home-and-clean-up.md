# 01: New Home, and the clean-up
Status: done (2 Jan 2027; 45587a4, 196fa6c, c1d4ba8, 9bf396d, 513f6f6)
Blocked by: none
Type: AFK

## What it delivers
Home shows what waits, for everything that already has a list to open. The late submission page
and "CSV import" are gone.

## Acceptance
- [x] Two terms with the number registered, e.g. "Fall 3 · Ends 3 Jan · 16" and "Spring 1 · Starts
      4 Jan · 4". A click opens the directory filtered by that term, with as many students.
- [x] The day a new term starts (Addis Ababa time), the two terms move on. Between two terms the one
      that just ended stays. Without a next term there is one.
- [x] Lines for receipts, scholarships to decide, not told yet, still to enroll (one per term), not
      paid and temporary passwords, for the roles in the spec's table, in its order.
- [x] Each line says how long the oldest has waited, as in its list, and opens that list. "Still to
      enroll" opens the right term, also when HSU enrollment opens on the other one by itself.
- [x] A line with 0 isn't there. Nothing waiting: "Nothing is waiting right now."
- [x] 1 and more than 1 both read right ("1 receipt", "3 receipts").
- [x] No role gets a number of a list it can't open or work on, also not in what the page sends.
- [x] Counting fails: Home opens and says the numbers can't be shown right now.
- [x] "Your sections" and the three staff numbers are gone.
- [x] `/late-submission` answers 404. "CSV import" isn't in the menu. The sign-in page no longer
      mentions late submissions.
- [x] Rule, database and browser tests (desktop and 360px, all four roles).

## Notes
- Count with the same filter as the list, never a second copy of it: `countReceiptsToReview`,
  `countNotPaid`, `countToReview`, `countCoveredToTell`, `countWaiting`. Each needs "the oldest" next
  to it. Read everything for one Home in one `readAtOnce`.
- The two terms: a pure rule in `term-rules.ts` with `hasStarted`. Not `enrollmentTerm`, which
  switches halfway.
- `waitedText` exists (`payment-rules.ts`).
- Keep: the source label "CSV import" on a student's page, the late submission tables and the checks
  on them, for V2.
- Browser tests use `/late-submission` as a simple student page (language, look) and the list of
  sections on Home to get somewhere. Move those checks to another page; don't drop them.
- No migration.
