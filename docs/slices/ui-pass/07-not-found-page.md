# 07: Branded not-found page
Status: done (82704a4)
Blocked by: none
Type: AFK
Findings: D18

## What it delivers
Any wrong address shows a St. Philip College page in Amharic and English at
once, with the support contacts, instead of Next.js's default "404".

## Acceptance
- [x] `/register/nope`, `/nope` and a mistyped staff path show: the student
      brand bar (college name + "Holy Sophia University" line), heading
      "ገጹ አልተገኘም።" with "Page not found." under it, the lines "የተሰጠዎትን
      አገናኝ ያረጋግጡ፣ ወይም ከታች ያሉትን መገኛዎች ይጠቀሙ።" and "Check the link you
      were given, or use the contacts below.", and the support contacts from
      Settings. HTTP status stays 404. Browser test, 360px + 1280px, no
      sideways scroll.
- [x] With no contacts set, the page still renders without an empty box.
      Browser test or component test.
- [x] Text lives in `src/i18n/am.ts` / `en.ts` (rule test `messages.test.ts`
      keeps keys equal).

## Notes
- The app has two root layouts (`(student)` and `(staff)`), no shared one; a
  global `not-found` needs its own `<html>` / `<body>`
  (see `node_modules/next/dist/docs/` for `not-found` and `global-not-found`
  in Next 15). Read contacts with the existing settings helper.
- `docs/decisions.md` → UI/UX pass D18.
