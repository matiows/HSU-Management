# UI/UX pass: findings (review of 18–19 Dec 2026)

Reviewed in a real browser at 1280px and 360px, Amharic and English, as
Teacher, Assistant, Admin and Super Admin, against the local copy. No page
scrolls sideways at 360px. Severity: **blocks use** / **confusing** /
**polish**. Each finding lands in exactly one ticket (see `spec.md`).

## Obvious fixes (owner saw the list on 18 Dec 2026, no vetoes)

| Id | Page · view | What's wrong | Severity | Fix |
|----|-------------|--------------|----------|-----|
| O1 | All student forms · phone, both languages | Controls 32px tall, text 12–13px (staff scale); 13px inputs make iPhones zoom in on every field | blocks use | Student-only sizes: controls ≥ 44px tall on phone, 16px input text, 14–15px labels and body |
| O2 | All student steps · both languages | One error at a time, at the bottom of the step, far from the field; field not marked | confusing | Error under each field, red border, `aria-invalid` + `aria-describedby`, focus the first bad field |
| O3 | New step 2, Existing course step, Existing edit after untick | Submit / Save greyed out with no reason; the existing messages ("Upload a screenshot…", "Choose a course.") never appear | confusing | Button stays enabled (except while sending / uploading); click shows the existing message |
| O4 | New thank-you edit / cancel, New submit · Amharic | Server errors shown in English ("Enter your first name.", "This response can no longer be cancelled.", unavailable / ineligible term) | confusing | Map error codes to existing am/en copy (fall back to `errors.generic`) |
| O5 | New duplicate block, Existing not-found, "Not you? Search again", contact links | Links look like plain text | confusing | Underlined link style |
| O6 | New step 1 · phone | Duplicate phone/email notice appears at the top, off screen | confusing | Show it just above Continue |
| O7 | New / Existing wizards · phone | Next step opens part-scrolled (step 3 at 97px) | polish | Scroll to top on step change |
| O8 | Student fields | Borders `#e3e6ee` barely visible on white | polish | Border ≥ 3:1 against white on student pages |
| O9 | Existing course cards | Selected card only changes border colour | polish | Add a tick / radio mark |
| O10 | Thank-you pages | Edit + Cancel buttons touching (Existing); status line tiny plain text | polish | Gap; status line in a highlighted box |
| O11 | All student pages | Tab title always "St. Philip College" in English | polish | "{page title} · {college name}" in the page language, existing copy |
| O12 | Existing search | Hint and "too short" error say the same thing one under the other | polish | Hide the hint while the too-short message shows |
| O13 | Directory list · desktop | "Withdrawal submitted" badge overlaps the Latest course text | confusing | Wider status column / badge may wrap |
| O14 | Directory list · desktop | Latest course cut mid-term ("…2026-2027: Fal…") | confusing | Course on line 1, term · result on line 2 |
| O15 | Student page · desktop | History table squeezed into the narrow right column (term on 3 lines, codes break) | slows staff | Course history full width |
| O16 | Student page, Add past course history · desktop | Term / Course dropdowns clipped | polish | Stack or widen |
| O17 | Student page, Course history · desktop | "Result" label repeated in every row under the Result header | polish | Label only in the phone layout |
| O18 | Terms list | Lone "—" under every term without dates | polish | Hide the line when there are no dates |
| O19 | Staff sign-in · phone | Navy panel takes the top third, empty | polish | Compact panel on phone |
| O20 | Staff pages · phone | Course up/down arrows 24px, pagination 28px, breadcrumb 15px, Home "Manage" 16px, "Edit profile fields" 20px; Edit / Retire different widths | polish | Tap area ≥ 32px; matching widths |
| O21 | Directory batch bar · desktop | "Select all" tick and result dropdown misaligned | polish | Align |

## Needs discussion (answers in `docs/decisions.md`, "UI/UX pass")

| Id | Topic | Answer |
|----|-------|--------|
| D1 | Language switch wipes the form | Keep typed answers for that tab |
| D2 | Thank-you never says to keep the link | No change now; email the edit link later (parked) |
| D3 | Gold focus outline invisible on white / gold | Navy on light, gold on navy |
| D4 | Batch mode shows latest course | Show the result in the filtered course + term |
| D5 | Student page order | Flags → Course history → Status → Add past course history → Profile → Change history; phone + email in the header |
| D6 | Existing form repeats contacts at the top of every step | Contacts at the page bottom |
| D7 | Browser "Choose File / No file chosen" on Amharic pages | Keep the browser control; hide it after a successful upload |
| D8 | Bank list run-on line + repeated dropdown | Card per bank + Copy button; dropdown stays |
| D9 | Thank-you edit form: no heading, no close, "Open terms" label | Heading + Close + "Term" |
| D10 | Cancelled page says "Thank you"; no way back | Cancelled line as heading + link to the same form |
| D11 | Amharic "Keep it" = "አቁም" | "አይ፣ ይቆይ" |
| D12 | No step counter | Leave as is |
| D13 | Directory filters need Apply; fill the phone screen | Auto-apply dropdowns; fold behind "Filters (n)" on phone |
| D14 | Open term sorts to the bottom of the terms list | Open first, then by start date or year + season from the label |
| D15 | Staff wording ("Teacher+", Payment tab "Students pick one", no "n selected") | Replace "Teacher+"; batch "Set result for {n} selected"; Payment tab text unchanged |
| D16 | Amharic "ተርም" vs "የትምህርት ጊዜ" | "ተርም" everywhere |
| D17 | Amharic Q4 "ይፈለጉበት" | "የፈለጉበት" |
| D18 | 404 page default English | Branded page, both languages at once, contacts |
| D19 | Staff date fields mm/dd/yyyy | Day / month / year dropdowns |
| D20 | Existing form reads like "a bunch of text in the middle of the page" (owner, 19 Dec 2026) | Out of this pass: owner redesigns the student forms in a separate chat (two agent mockups rejected) |
