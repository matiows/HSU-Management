# 02: Messages on the student forms
Status: todo
Blocked by: 01
Type: AFK
Problems: 9

## What it delivers
The New and Existing forms and their thank-you pages use the same message set,
in Amharic and English.

## Acceptance
- [ ] Whole-form errors, warnings, notes and success use the shared messages at
      the student size, with icons.
- [ ] Every field on both forms shows its error under that field, with an icon.
      Check each one, including search, course cards, payment and scholarship
      questions, and list any that were missing here.
- [ ] Saving an edit and cancelling on both thank-you pages show a clear
      result beside the button.
- [ ] Both languages, 360px and 1280px. Existing wording is kept; any new line
      is shown to the owner before it is used.

## Notes
- `register/shared/form-errors.tsx`, `payment-parts.tsx`, both wizards,
  `find-yourself.tsx`, `course-cards.tsx`, both thanks panels. Text only in
  `src/i18n/`.
