# 01: Messages and save confirmations, staff site
Status: todo
Blocked by: none
Type: AFK
Problems: 4, 9

## What it delivers
One set of info, success, warning and error messages, shown next to the button
that was pressed, so staff always know whether an action worked.

## Acceptance
- [ ] First reproduce the owner's report: change a term, press Save changes,
      nothing says it was saved. Write the cause here, and whether the change
      was saved. If it was not saved, fix that first.
- [ ] One shared message with four types. Each has its own icon and colour, so
      colour is never the only signal.
- [ ] Success and whole-form errors appear beside the button that was pressed,
      on screen without scrolling (1280px and 360px). Field errors stay under
      their field.
- [ ] Success stays until something in that form changes or the person leaves
      the page. Errors stay until fixed. No pop-ups that disappear.
- [ ] Saving a status or result shows its message. Today the form is rebuilt
      when the saved value changes, which drops the message.
- [ ] Actions with no success message today get one: create term and delete
      term (both move to another page, so the message shows there), and move /
      retire / restore for courses and banks.
- [ ] Every other staff action is checked for the same rule: sign-in and
      password forms, term details, schedule, open / close now, courses,
      banks, payment note, contacts, staff accounts, batch results, profile,
      add / delete history, flags. List the result of each check here.
- [ ] Screen readers hear success politely and errors at once.

## Notes
- `src/components/form-parts.tsx` (`FormError`, `FormWarning`, `FormSuccess`),
  `terms-courses/row-action.tsx`, `terms-courses/actions.ts`,
  `students/student-forms.tsx`, `students/[id]/page.tsx` (the `key` on
  `StatusForm` and `ResultForm`).
- The result form itself is replaced in ticket 08.
