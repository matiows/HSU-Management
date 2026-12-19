# 02: Messages on the student forms
Status: done (commit b419591, PR #16)
Blocked by: 01
Type: AFK
Problems: 9

## What it delivers
The New and Existing forms and their thank-you pages use the same message set,
in Amharic and English.

## Acceptance
- [x] Whole-form errors, warnings, notes and success use the shared messages at
      the student size, with icons. (`Message size="student"`: 14px text,
      16px icon; `FormActions` / `FormError` / `FormSuccess` take `size`.)
      - Submit errors (both wizards, every step): above the buttons → beside
        Submit / Continue in `FormActions`.
      - Duplicate phone / email (New form): red box → error message, still
        just above Continue, link and contacts inside.
      - Search: "Something went wrong" → error beside Search; "Too many
        searches" → error; "We couldn't find you" and "More than 10 match" →
        notes (info).
      - Existing form blocks (finished, already registered, closed) → notes.
      - New form closed page, Scholarship / Late submission "not open yet"
        pages → notes.
      - Receipt: "Uploading…" → note, "Receipt uploaded." → success, both in
        a polite live region; Replace / Remove beside it.
      - Thank-you notes: "Your chosen term is no longer open" and "To untick
        this, upload…" → notes.
      - Kept as they are: tick hints (incl. "Only tick this if your
        scholarship was approved"), the gold status box on the thank-you
        pages, the "Registering as" box.
- [x] Every field on both forms shows its error under that field, with an icon.
      (`FieldErrorText` in `form-parts.tsx`, used by `Field`, the course cards,
      and on the staff site by `Dropdown` and `DateSelect` too.
      `expectFieldError` now checks the icon, so every existing field-error
      test covers it.) Checked: first / middle-or-last name, phone, email,
      term, receipt, the five scholarship questions, search (too short),
      course cards, and the thank-you edit fields and receipt. None was
      missing an under-field message; all were missing the icon. Bank and
      feedback fields are optional and have no error.
- [x] Saving an edit and cancelling on both thank-you pages show a clear
      result beside the button. Save → "Your changes were saved." beside
      Edit response (the form and its Save button close, as for staff
      popups); stays until Edit response or Cancel is pressed. Errors on Save
      stay beside Save. Cancel → the cancelled page (D10); a refused cancel
      shows beside Cancel registration. When the link has run out the page
      turns read-only and the buttons go, so the error shows where they were.
      Fixed on the way: the Existing page's refused cancel used to go into
      the closed edit form, so nothing showed; and its save result was lost
      when the edit block was rebuilt after saving.
- [x] Both languages, 360px and 1280px (`e2e/student-messages.spec.ts`, both
      sizes, plus screenshots checked by eye). Existing wording is kept; one
      new line, approved by the owner: "Your changes were saved." ·
      "ለውጦችዎ ተቀምጠዋል።".

## Notes
- `register/shared/form-errors.tsx`, `payment-parts.tsx`, both wizards,
  `find-yourself.tsx`, `course-cards.tsx`, both thanks panels. Text only in
  `src/i18n/`.
