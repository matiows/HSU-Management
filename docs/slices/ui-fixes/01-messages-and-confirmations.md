# 01: Messages and save confirmations, staff site
Status: done (commit db5f271, PR #16)
Blocked by: none
Type: AFK
Problems: 4, 9

## What it delivers
One set of info, success, warning and error messages, shown next to the button
that was pressed, so staff always know whether an action worked.

## Acceptance
- [x] First reproduce the owner's report: change a term, press Save changes,
      nothing says it was saved. Write the cause here, and whether the change
      was saved. If it was not saved, fix that first.
      **Result:** the change *was* saved (fee 1600 → 1777 was in the database).
      "Changes saved." was shown, but at the top of the Details form, about
      550px above the Save changes button. Pressing the button scrolls the
      page down, so at 1280×720 the message sat under the fixed navy top bar
      and at 360px it was above the screen. The old tests only checked that
      the message existed (`toBeVisible`), not that it was on screen.
- [x] One shared message with four types. Each has its own icon and colour, so
      colour is never the only signal. (`Message` in `form-parts.tsx`: info ⓘ,
      success ✓, warning ⚠, error ⊘-style circle.)
- [x] Success and whole-form errors appear beside the button that was pressed,
      on screen without scrolling (1280px and 360px). Field errors stay under
      their field. (`FormActions`; a new message that is still off screen,
      e.g. wrapped under a button at the bottom edge, is scrolled into view.)
- [x] Success stays until something in that form changes or the person leaves
      the page. Errors stay until fixed. No pop-ups that disappear.
      (`useSuccessUntilChange`.)
- [x] Saving a status or result shows its message. Today the form is rebuilt
      when the saved value changes, which drops the message. (The `key` on
      `StatusForm` and `ResultForm` is gone.)
- [x] Actions with no success message today get one: create term and delete
      term (both move to another page, so the message shows there), and move /
      retire / restore for courses and banks. ("Term created." on the new
      term's page, "Term deleted." on the list, via `?done=…`, which is taken
      off the address at once so a reload doesn't repeat it. Rows: "Moved
      up.", "Moved down.", "Course retired.", "Course brought back.", "Bank
      account turned off.", "Bank account turned on.", shown inside the row.)
- [x] Every other staff action is checked for the same rule: sign-in and
      password forms, term details, schedule, open / close now, courses,
      banks, payment note, contacts, staff accounts, batch results, profile,
      add / delete history, flags. List the result of each check here.
      - Sign-in: error was above the fields → now under the Sign in button.
      - First password / change password: error and success were at the top
        → now beside the button.
      - Sign-in page notices (signed out, deactivated): page notices, no button
        pressed; kept at the top, now in the shared style.
      - Term details, Delete term: top → beside the button (the owner's bug).
      - Schedule: top → beside Save schedule; the overlap warning now sits
        just above the button instead of above the time rows.
      - Open / close now: already near the button → in `FormActions`.
      - Create term / delete term: no message → shown on the next page.
      - Courses and banks, add / edit (popup): the popup closed with no
        message → shown beside "Add course" / "Add bank account", or in the
        edited row. Errors inside the popup moved beside its buttons.
      - Courses and banks, move / retire / turn off: no success, errors in a
        floating box → both shown inside the row; only the latest action on
        the page keeps its message.
      - Payment note, contacts: top → beside the button.
      - Staff accounts: edit and deactivate / reactivate from the top →
        beside the button; create (popup) error → beside its buttons; reset
        password's temporary password moved under the button, in the success
        style.
      - Batch results: already right under the bar with its button; kept,
        and success now clears when the selection or result changes.
      - Profile: top → beside Save profile (duplicate warning stays just above
        the button).
      - Status, result: top and lost after saving → beside the button, kept.
      - Add history: top → beside the button.
      - Delete history row, resolve conflict, resolve scholarship claim: the
        row or flag disappears, so the success shows in a fixed spot (owner's
        choice, "nearest place"): top of Course history, or under the page
        header where the flag sections are. Errors stay beside the button.
      - Change history "Show more": error now beside the button.
- [x] Screen readers hear success politely and errors at once. (Success sits in
      a `role="status"` region that is always on the page; errors are
      `role="alert"`.)

## Notes
- `src/components/form-parts.tsx` (`FormError`, `FormWarning`, `FormSuccess`),
  `terms-courses/row-action.tsx`, `terms-courses/actions.ts`,
  `students/student-forms.tsx`, `students/[id]/page.tsx` (the `key` on
  `StatusForm` and `ResultForm`).
- The result form itself is replaced in ticket 08.
- Student forms keep their own messages until ticket 02, which should reuse
  `Message` / `FormActions`.
