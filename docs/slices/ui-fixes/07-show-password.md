# 07: Show password
Status: todo
Blocked by: none
Type: AFK
Problems: 1

## What it delivers
An eye icon in every password field that shows or hides what was typed.

## Acceptance
- [ ] One shared password field, used for sign in, and for the current, new and
      confirm fields when setting or changing a password.
- [ ] Hidden at first. Each field has its own icon. The button says "Show
      password" / "Hide password" to screen readers and never submits the form.
- [ ] The field is hidden again when the form is sent.
- [ ] Password managers still fill and save.
- [ ] Easy to tap at 360px; long passwords do not run under the icon.

## Notes
- `src/app/(staff)/sign-in-form.tsx`, `src/app/(staff)/password-form.tsx`.
  Students have no passwords.
