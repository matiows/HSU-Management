# 06: Fixed bars, no bounce
Status: done (bae241e, PR #16)
Blocked by: none
Type: AFK
Problems: 5, 6

## What it delivers
The top bar stays still on every page, staff and student.

## Acceptance
- [x] The student bar stays at the top while scrolling: both forms, thank-you,
      closed and not-found pages.
- [x] Pulling past the top or bottom shows no empty space and does not move the
      bar, on the staff site and the student pages. (Tests check the setting;
      the bounce itself is checked by hand in Safari on a Mac and an iPhone.)
- [x] The staff sidebar and phone menu do not scroll the page behind them.
- [x] Jumping to a field with an error keeps its label visible below the fixed
      bar. Same for opening a new step.
- [x] The bar leaves enough room for the form at 360px, also with the keyboard
      open.

## Notes
- `src/components/brand.tsx` (`BrandBar`, `StaffBar`), `src/app/globals.css`
  (`overscroll-behavior`, `scroll-margin-block`), `staff-shell.tsx`.
- Turning the bounce off may also turn off pull-to-refresh on phones. Check in
  Safari on a Mac and an iPhone; automated tests cannot show the bounce.
