# 03: Language switch keeps answers
Status: done (cb5b8ca)
Blocked by: none (run after 02: same wizard files)
Type: AFK
Findings: D1

## What it delivers
Switching Amharic ⇄ English in the middle of the New or Existing form keeps
the step, everything typed, the ticks and an uploaded receipt, for that
browser tab only.

## Acceptance
- [x] New form, 360px: type all of step 1, Continue, upload a receipt, tick
      "consider me" (confirm), switch language → same step 2 in the other
      language with the receipt shown as uploaded and the tick on; Back shows
      the typed basic info. Browser test (both directions am→en, en→am).
- [x] Existing form, 1280px: pick a student, rate 4 + comment, Continue,
      choose a card, switch language → same course step, same student, card
      still chosen; Back shows the rating and comment. Browser test.
- [x] Scholarship answers typed on step 3 survive a switch. Browser test.
- [x] Nothing is written to the server or database by the switch; the saved
      state is in `sessionStorage` for that tab only and is cleared on submit,
      on cancel and on "Not you? Search again". Browser test: after submit,
      opening the form again in the same tab starts empty.
- [x] A new tab opens the form empty (the state is per tab). Browser test.
- [x] Existing tests still pass.

## Notes
- The switch is a plain link (`src/components/language-switch.tsx`) through
  the middleware, so the page reloads; restore the wizard state from
  `sessionStorage` on mount.
- A temp receipt (`tmp/…`) stays valid 2 hours; keep its path and name in the
  saved state. Don't save the File object.
- Decision: `docs/decisions.md` → UI/UX pass D1 ("saving half-finished
  forms" stays parked: no server storage, nothing across tabs or visits).
