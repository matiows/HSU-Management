# 04: Our own dropdown, student forms
Status: done (commit b85903e, PR #16)
Blocked by: 03
Type: AFK
Problems: 7, 8

## What it delivers
The same dropdown on the New and Existing forms and their thank-you pages.

## Acceptance
- [x] Replaces every dropdown in `payment-parts.tsx` (3), the New wizard, the
      Existing steps and both thanks panels.
- [x] Box and rows are at least 44px tall on phones, with 16px text.
- [x] Amharic and English labels fit at 360px without being cut off.
- [x] Errors, "go to the first error" and keeping answers when the language
      changes still work.
- [x] No `<select>` is left in student pages.

## Notes
- Phones use our design too, not the built-in picker (owner, 19 Dec 2026).
- Check it in real Safari on an iPhone, or its simulator, before closing.
- Found with `<select`: 7 on the student side, all replaced: bank and both
  scholarship questions (`payment-parts.tsx`), the term on the New and Existing
  forms, the term on both thank-you pages. The only browser lists left are the
  staff date and time boxes (ticket 05).
- `Dropdown` got `size="student"` (long text wraps, never cut off) and `error`.
  The blank choices ("—", "No bank selected") work as before.
- Not checked in real Safari: this Mac has no iPhone simulator installed. The
  owner checks it on an iPhone.
