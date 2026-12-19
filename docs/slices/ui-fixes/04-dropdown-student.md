# 04: Our own dropdown, student forms
Status: todo
Blocked by: 03
Type: AFK
Problems: 7, 8

## What it delivers
The same dropdown on the New and Existing forms and their thank-you pages.

## Acceptance
- [ ] Replaces every dropdown in `payment-parts.tsx` (3), the New wizard, the
      Existing steps and both thanks panels.
- [ ] Box and rows are at least 44px tall on phones, with 16px text.
- [ ] Amharic and English labels fit at 360px without being cut off.
- [ ] Errors, "go to the first error" and keeping answers when the language
      changes still work.
- [ ] No `<select>` is left in student pages.

## Notes
- Phones use our design too, not the built-in picker (owner, 19 Dec 2026).
- Check it in real Safari on an iPhone, or its simulator, before closing.
