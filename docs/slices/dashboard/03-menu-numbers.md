# 03: Numbers in the menu
Status: ready to build (approved 2 Jan 2027)
Blocked by: 01
Type: AFK

## What it delivers
Staff see from every page how much work waits for them, not only on Home.

## Acceptance
- [ ] Payment review, Scholarship review and HSU enrollment show their number (spec, point 10), on
      computers and in the opened phone menu. No number when it is 0, and none for Assistants at HSU
      enrollment. The menu button on phones gets no dot (owner, 2 Jan 2027).
- [ ] The same numbers as on Home and on the tabs of the page itself.
- [ ] Right after approving, declining, undoing, telling, enrolling or cancelling, the number is right,
      without a reload.
- [ ] A student registers while staff work: the number is right on the next page staff open, also
      through the menu and with the Back button.
- [ ] A slow or failed count never holds up or breaks a page: the menu is there without numbers.
- [ ] A screen reader hears what the number means, e.g. "Payment review, 3 to review".
- [ ] A long name with a number of 3 digits fits at 360px and in the sidebar.
- [ ] Rule, database and browser tests (desktop and 360px, all four roles).

## Notes
- The trap: the signed-in layout isn't drawn again when staff go from page to page, so numbers counted
  there stay old until a reload. Test with a real click in the menu, not with `page.goto`.
- Count once per page, with the functions of ticket 01, and only what the role sees.
- No migration.
