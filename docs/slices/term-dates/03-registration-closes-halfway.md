# 03: Registration closes by halfway
Status: done (b88965a, tags 8934c52, local sample 2701610, browser tests 4449061)
Blocked by: 01
Type: AFK

## What it delivers
A term takes no registrations past the middle of its learning dates, staff
see the real closing date, and students choosing between terms see which is
current and which is upcoming.

## Acceptance
- [x] Rule tests: last day = start + half the days rounded down, until 11:59
      PM Addis Ababa time, counting both the first and the last day (1 Nov –
      31 Dec → 1 Dec; 4 Jan – 28 Feb → 1 Feb); the earlier of that and the
      Admin's closing time wins.
- [x] It applies everywhere "open" is checked: both student forms, submit on
      the server, edit links, staff lists, overlap warnings.
- [x] With no closing time set, the Terms tab and term page show "Open until
      {halfway}".
- [x] "Open now", or a window that starts after halfway, is refused with a
      message naming the last day. A closing time after halfway is refused.
- [x] Changing a term's dates so that its closing date moves shows the new
      date and asks to confirm; Cancel saves nothing.
- [x] A date change that would leave a scheduled opening after the new closing
      date is refused, with a message to move the opening time first. Nothing
      is saved.
- [x] Student forms with two or more terms to choose from: each shows
      "Current" · በመካሄድ ላይ or "Upcoming" · ቀጣይ with its start date:
      "starts {date}" · በ{date} ይጀምራል, "started {date}" · በ{date} ተጀምሯል. With
      one term nothing extra shows. Amharic and English, 360px.
- [x] Rule, database and browser tests.

## Notes
- `windowState` in `catalog-rules.ts` is the one place "open" is decided; give
  it the term's dates rather than adding checks around it.
- The date stays in English inside the Amharic text: በ4 Jan 2027 ይጀምራል.
- Student text in `src/i18n/am.ts` and `en.ts` only.
- `scripts/seed-local-half-students.ts` opens Fall 3 2026 "now"; after this
  ticket that term is past halfway (2 Dec 2026), so the script must open a
  term whose halfway day is still ahead.
- Test terms opened in the past need dates whose halfway day is still ahead.
- Before release: see "Order and release" in `spec.md`.
