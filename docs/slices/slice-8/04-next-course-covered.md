# 04: Next course covered by itself
Status: done (branch `slice-8-scholarships`, commits 7d4e034 to 68cbb8e, and af8780b; reviewed 30 Dec 2026; no migration)
Blocked by: 03
Type: AFK

## What it delivers
A student with a running scholarship registers for the next course on the Existing
form, ticks "I already have a scholarship", and the course is covered at once.

## Acceptance
**Existing form** (nothing on it changes)
- [x] Ticked, no receipt, a running scholarship, and the course is the next one (also
      after a failed one) or the exact course it was given for: covered on Submit, as
      in ticket 01, without a claim for the Admin.
- [x] A repeated course isn't covered by itself, unless an Admin gave the scholarship
      for exactly that course. The claim is raised and the box says "Has a
      scholarship, but this is a repeated course."
- [x] Ticked with a receipt: not covered by itself; the claim says "Has a scholarship
      and sent a receipt."
- [x] No tick, but a scholarship on file, and a receipt sent: the receipt page and the
      student's page show the warning from the spec (5). The Admin can cover the
      course from the student's page.
- [x] The form, the thank-you page and every error read exactly the same with and
      without a scholarship on file. A test compares the two pages word for word
      (`e2e/existing-form-scholarship.spec.ts`, also what the browser gets unseen).

**Within the 48 hours**
- [x] Changing the term keeps it covered. Changing the course checks again: another
      next course stays covered, a repeated one isn't and raises the claim.
- [x] Unticking needs a receipt, as today. The course is no longer covered.
- [x] Cancelling removes the registration. The scholarship stays and covers the course
      when they register again. The student's status goes back to what it was, unless
      someone changed it since.

**Staff**
- [x] Tab "Covered automatically" in Scholarship review: newest first, "Not told yet"
      on top, with message 4. The tab shows how many weren't told yet.
- [x] A scholarship ended at the same moment as the Submit: either covered before the
      end, or a normal claim. Never covered by an ended one.
- [x] Rule, database and browser tests (both languages, desktop and 360px).

## Notes
- The next course gets its own `ScholarshipGrant`, linked by `carriedFromId`.
- One pure rule decides (`coverageFor`: running scholarship, course, choice, receipt);
  Submit and the edit link both use it.
- Lock the student row inside the Submit transaction before reading the scholarship.
- Covered by the site (no `grantedById`) keeps the edit link open; covered by an Admin
  ends it. `isEditTokenActive` needs to know which.
- History: actor "Existing student form", as for its edits.
