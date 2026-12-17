# 07: Scholarship soft confirm + questions step
Status: done ([PR #11](https://github.com/matiows/HSU-Management/pull/11))
Blocked by: Track A ticket 03 (wizard exists); pairs with 06 on step 2
Type: AFK

## What it delivers

“Consider me for scholarship” soft confirm on step 2, then conditional step 3
with intro + five questions (working Amharic/English from decisions). Client
state keeps answers if they untick and retick; no server write until ticket 08.

## Acceptance

- [x] Checkbox click opens confirm; Confirm ticks and unlocks step 3; Cancel
      leaves unticked.
- [x] Confirm copy matches decisions (need-focused; no “receipt optional”
      line).
- [x] Step 3 intro + Q1–Q5 labels/options match decisions; all required when
      step shown; paragraphs max 1000 chars; counter only near the end.
- [x] Untick clears the path to submit without scholarship rows but keeps
      answers in client memory for retick; refresh loses them.
- [x] Answer keys ready for submit: `situation`, `canPay`, `needReason`,
      `courseHelp`, `other`.
- [x] Browser tests: confirm/cancel; step 3 appears only when ticked; cannot
      leave step 3 with empty required fields; both languages render.

## Notes

- i18n in `src/i18n/am.ts` and `en.ts` only.
- Decisions: Track B soft confirm + scholarship step 3.
- Server persistence is ticket 08.
