# 03: Our own dropdown, staff site
Status: todo
Blocked by: none
Type: AFK
Problems: 7, 8

## What it delivers
One shared dropdown in our own design, replacing the browser's list on every
staff page, on computers and phones.

## Acceptance
- [ ] Plain white list with no glass effect. The selected item has a clear
      highlight and check mark.
- [ ] The arrow has the same space from the right edge as the text has from the
      left.
- [ ] The list opens below the box (above when there is no room), is never cut
      off by a table, panel or popup, and scrolls when long.
- [ ] Keyboard works: open, arrows, type to find, Enter, Escape, Tab. Screen
      readers announce the label, choice and errors. Rows are easy to tap on a
      phone.
- [ ] Works in forms as today: sends its value, required, disabled, reset after
      saving, and an error message when missing.
- [ ] Used for: directory filters, batch result, status, result, add past
      history (3), staff role (2).
- [ ] Browser tests use one helper to pick a choice instead of the browser's
      own list.

## Notes
- Find them with `grep -rn "<select" src`. The date and time dropdowns are
  ticket 05; student forms are ticket 04.
- Prefer a proven accessible base over writing the keyboard and screen reader
  behaviour by hand. A new package needs the owner's yes.
- About 67 `selectOption` calls in `e2e/` depend on the browser's list.
