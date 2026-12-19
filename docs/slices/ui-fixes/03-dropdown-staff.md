# 03: Our own dropdown, staff site
Status: done (commit f9f6948, PR #16)
Blocked by: none
Type: AFK
Problems: 7, 8

## What it delivers
One shared dropdown in our own design, replacing the browser's list on every
staff page, on computers and phones.

## Acceptance
- [x] Plain white list with no glass effect. The selected item has a clear
      highlight and check mark.
- [x] The arrow has the same space from the right edge as the text has from the
      left.
- [x] The list opens below the box (above when there is no room), is never cut
      off by a table, panel or popup, and scrolls when long.
- [x] Keyboard works: open, arrows, type to find, Enter, Escape, Tab. Screen
      readers announce the label, choice and errors. Rows are easy to tap on a
      phone.
- [x] Works in forms as today: sends its value, required, disabled, reset after
      saving, and an error message when missing.
- [x] Used for: directory filters, batch result, status, result, add past
      history (3), staff role (2).
- [x] Browser tests use one helper to pick a choice instead of the browser's
      own list.

## Notes
- Find them with `grep -rn "<select" src`. The date and time dropdowns are
  ticket 05; student forms are ticket 04.
- Prefer a proven accessible base over writing the keyboard and screen reader
  behaviour by hand. A new package needs the owner's yes.
- About 67 `selectOption` calls in `e2e/` depend on the browser's list.
- Built on Base UI (`@base-ui/react`, owner's yes 19 Dec 2026); the owner
  approved the look from screenshots before it went on every page.
- Found with `<select`: 12 lists on the staff site now use `Dropdown`
  (directory filters 4, batch result, status, result, add past history 3,
  staff role 2). Left for their own tickets: date and time (`date-select.tsx`,
  `term-forms.tsx`, ticket 05) and 7 on the student forms (ticket 04).
- A missing staff role is now explained under the box ("Choose a role.")
  instead of in the browser's bubble.
- Leftover open test terms in the local database (several tests in
  `student-directory.spec.ts` don't remove theirs) can make "Save schedule and
  Open now" in `staff-messages.spec.ts` fail on the phone size, with or
  without this ticket. `npm test` clears them.
