# 07: Show password
Status: done (ee0aeaa, PR #16)
Blocked by: none
Type: AFK
Problems: 1

## What it delivers
An eye icon in every password field that shows or hides what was typed.

## Acceptance
- [x] One shared password field, used for sign in, and for the current, new and
      confirm fields when setting or changing a password.
- [x] Hidden at first. Each field has its own icon. The button says "Show
      password" / "Hide password" to screen readers and never submits the form.
- [x] The field is hidden again when the form is sent.
- [x] Password managers still fill and save. (Tests check the settings they
      rely on; a real password manager is checked by hand.)
- [x] Easy to tap at 360px; long passwords do not run under the icon.

## Notes
- `src/app/(staff)/sign-in-form.tsx`, `src/app/(staff)/password-form.tsx`.
  Students have no passwords.
