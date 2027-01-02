# V1 plan: slices

Target: slices 0 to 8 (3 is parked), a staff dashboard and a clean-up, live before the January
term. Slices 9 to 11 moved to V2 (owner, 29 Dec 2026).

V1 is built in slices. Each slice is a small, complete piece the owner can try
on their own, shipped with automated tests that prove it works.

## How every slice runs

Details and the prompts to paste are in `docs/workflow.md`. One fresh chat per
step; never one long chat for a whole slice.

1. **Grill.** The agent interviews the owner until nothing in the slice is
   undecided. Nothing is guessed.
2. **Spec and tickets.** Written to `docs/slices/slice-N/`; the owner approves
   them once. Each ticket is a thin end-to-end piece that fits one chat.
3. **Build, one ticket per chat.** Tests first, then code, until green.
4. **Close.** A few screenshots, Status updated below.
5. **Ship.** Each slice is a branch and pull request. GitHub runs the tests; the
   owner merges, which deploys to production. Each migration is applied to
   local and production as soon as its ticket passes, before the code that
   needs it is merged (owner, 18 Dec 2026).

### Tests

- **Rule tests:** pure logic (fee and scholarship math, course choice rules,
  term labels, file names, CSV parsing, role permissions).
- **Database tests:** real form submissions and staff actions against the local
  Supabase copy.
- **Browser tests:** each slice's main flow in a real browser, both languages
  where relevant.

All tests run on every push and refuse to run against any database that isn't
on `127.0.0.1` / `localhost`.

## Status (update after every slice)

- **Done:** Slice 0, merged in [PR #1](https://github.com/matiows/HSU-Management/pull/1)
  and live. Production has migrations `init`, `lock_down_public_access`,
  `audit_history`.
- **Done:** Slice 1, staff login and roles, merged in
  [PR #2](https://github.com/matiows/HSU-Management/pull/2). Production has
  migrations `staff_sign_in` and `sign_in_limit` and the owner's Super Admin
  (`matiowsgebremeskell@gmail.com`, "Matiows"). The site moved to a new
  Vercel project: https://st-philip-college.vercel.app.
- **Done:** Slice 2, terms, courses and settings, merged in
  [PR #5](https://github.com/matiows/HSU-Management/pull/5). Production has
  migration `terms_courses_settings` (applied with the owner's yes on
  11 Dec 2026, before the merge) and the three courses.
- **Done (outside the slice plan):** 117 students from the Populi PDF
  (phones confirmed) loaded into production on 17 Dec 2026 with the owner's
  yes, after migration `student_profile_fields`. Loaded by a one-off script;
  one audit entry records the load.
- **Done (outside the slice plan):** course history of 23 of them, from the
  owner's HSU class lists of Fall 3 (11-12/2026), loaded into production on
  26 Dec 2026 with the owner's yes: 16 current courses without a result, and
  30 earlier ones as passed (being in a course means the earlier ones were
  passed; terms: the ones right before). Results for Fall 3 are still to be
  entered after it ends on 3 Jan 2027: until then its Apologetics students can
  only pick Apologetics again. The other 94 have no course on file
  and choose their course on the Existing form (pull request 20, live since 26 Dec 2026).
- **Parked:** Slice 3, CSV import, until after V1 (owner's decision, 17 Dec
  2026). Results and status are entered by hand in the student directory
  (Slice 4).
- **Done:** Slice 4, student directory, merged in
  [PR #8](https://github.com/matiows/HSU-Management/pull/8) and
  [PR #9](https://github.com/matiows/HSU-Management/pull/9).
- **Done:** Slice 5, New student form: Track A (register, thank-you, edit /
  cancel) in [PR #10](https://github.com/matiows/HSU-Management/pull/10),
  Track B (payment, scholarship step, private Storage) in
  [PR #11](https://github.com/matiows/HSU-Management/pull/11). Production has
  migrations `registration_edit_token`, `audit_actor_label` and
  `track_b_storage_foundations`, the private Storage bucket and the cron
  secret (owner, 18 Dec 2026).
- **Done:** Slice 6, Existing student form (spec and tickets in
  `docs/slices/slice-6/`), merged in
  [PR #13](https://github.com/matiows/HSU-Management/pull/13).
  Production has migration `existing_form_search_limit` (table
  `SearchLimit`; applied with the owner's yes on 18 Dec 2026), and Vercel
  (Production) has `SEARCH_LIMIT_SECRET` (checked 19 Dec 2026).
- **Done:** UI/UX pass (owner, 19 Dec 2026), all 13 tickets, merged in
  [PR #15](https://github.com/matiows/HSU-Management/pull/15).
  No migrations and no new settings. Includes ticket 13: the Existing form
  offers the next course by course order. Spec, findings and tickets in
  `docs/slices/ui-pass/`; decisions in `docs/decisions.md` → UI/UX pass.
  The student-form redesign (D20) runs in a separate owner chat.
- **Done:** UI fixes from the owner's second review (19 Dec 2026), all 10
  tickets, merged in
  [PR #16](https://github.com/matiows/HSU-Management/pull/16). No
  migrations and no new settings. All 12 problems checked in a browser at
  360px and 1280px (20 Dec 2026). Spec and tickets in `docs/slices/ui-fixes/`;
  decisions in `docs/decisions.md` → UI fixes, second review.
- **Done:** Term dates and order (owner, 19 Dec 2026), all 3 tickets, merged
  in [PR #17](https://github.com/matiows/HSU-Management/pull/17) on
  26 Dec 2026: labels written by the site, required term dates, one term order
  everywhere, registration closes by halfway. Spec and tickets in
  `docs/slices/term-dates/`. Production has migration `required_term_dates`.
  The live site has 17 terms since 26 Dec 2026, `2025-2026: Fall 3` to
  `2027-2028: Summer 3` (fee 1600, all three courses, registration closed).
  Dates come from HSU's calendar; the six terms before Fall 3 2026, and its
  start date, were worked out from it. The owner confirmed all of them
  (26 Dec 2026).
- **Done:** Next term opens automatically (owner, 26 Dec 2026), all 3 tickets,
  merged in [PR #18](https://github.com/matiows/HSU-Management/pull/18) on
  26 Dec 2026. Spec and tickets in `docs/slices/auto-opening/`. Production has
  migration `opening_times_per_form`.
- **Live since 26 Dec 2026:** Spring 1 2027 is open for new and existing
  students until 1 Feb 2027 (opened at the owner's request, before Payments was
  built). The bank account (confirmed by the owner) and the support contacts are
  on the live site.
- **Done:** Slice 7, Payments, all 8 tickets, merged in
  [PR #19](https://github.com/matiows/HSU-Management/pull/19) and live since 27 Dec 2026.
  Spec and tickets in `docs/slices/slice-7/`. Its five migrations are on production. The
  script `fill-receipt-fingerprints` found no receipts there after the release, so it isn't
  needed again. **Still to check:** open the first real receipt on the live site.
- **Done:** Slice 8, Scholarships, all 5 tickets, merged in
  [PR #21](https://github.com/matiows/HSU-Management/pull/21) and live since 30 Dec 2026. Spec and
  tickets in `docs/slices/slice-8/`. Its two migrations are on production. The owner decided the five
  main open questions before the merge; the smaller choices are marked "for the owner to confirm" in
  `docs/decisions.md`.
- **Next, still in V1** (owner, 29 Dec 2026): Home as a dashboard for every role (small spec
  and tickets first; decided content in `docs/decisions.md` → The end of V1), with the clean-up:
  `/late-submission` and "CSV import" go. Then the owner's trial run.
  Spec and 3 tickets in `docs/slices/dashboard/`, approved 2 Jan 2027, on branch `dashboard`: all three are done and reviewed (new Home and clean-up; results missing and late results; numbers in the menu). Merging waits for the owner.
- **Done (outside the slice plan):** a nightly backup, which also keeps the free database awake, since
  29 Dec 2026 (`docs/setup.md` → Backup).
- **Waiting on the owner:** late submission wording when Slice 9 starts (V2); Populi CSV export sample
  (Slice 3, after V1). Bank accounts and contacts are entered by an Admin on the live
  site (Terms and courses → Payment / Contacts). The owner may tweak the
  New-form, Existing-form and scholarship wording during testing (working
  copy is in `docs/decisions.md`).

## Site layout

- Main address (`/`) is the staff sign-in page (Teacher, Assistant, Admin,
  Super Admin). Staff pages are English only.
- Students have no home page; they arrive through direct form links.
- Student pages are Amharic by default with an English switch; the browser
  remembers the choice, and `?lang=en` opens a link in English.
- Student font: Noto Sans Ethiopic. Branded **St. Philip College** under Holy
  Sophia University; navy and gold from the HSU logo (details in
  `docs/decisions.md`).
- Staff pages are a dashboard: full-width navy bar with a gold bottom line
  (college name and seal on the left, account menu on the right), left
  sidebar below it (Home plus the role's sections), content in a white panel. New staff pages use `PageHeader` / `SettingsSection`
  (`src/components/page-header.tsx`) and the 13px type scale.

## Slices

- [x] **0. Foundation:** test tooling, GitHub test runs, seed script, audit
  history table, page layout with Amharic/English switch.
- [x] **1. Staff login and roles:** Super Admin creates staff with a temporary
  password; forced change at first sign-in; four roles enforced on every page.
- [x] **2. Terms, courses and settings (Admin+):** one "Terms and courses"
  section with tabs Terms, Courses, Payment, Contacts. Course catalog (add,
  edit, reorder, retire), Populi-format terms with a fee per term, courses per
  term, open/close now or on a schedule (Addis Ababa time), bank accounts,
  "why we charge" note, contacts.
- [ ] **3. CSV import (Admin+): PARKED until after V1.** Template, upload, review
  summary (new vs update), last course / term / result / status / scholarship.
- [x] **4. Student directory (staff):** search, history, pass/fail and status
  (Teacher+), recorded in audit history.
- [x] **5. New student form:** Amharic and English, built in two tracks
  (`docs/slices/slice-5/`): Track A basic info → course/term → submit →
  thank-you (token edit / cancel); Track B payment + scholarship step on the
  same form + private Storage.
- [x] **6. Existing student form:** find yourself (name / email / full
  phone), optional feedback on the previous course, term + course cards from
  history, payment as on the New form, "I already have a scholarship" tick
  with a staff flag (Admin+ resolve), thank-you with edit / cancel. Full fee
  always (grants applied in Slice 8). Spec: `docs/slices/slice-6/spec.md`.
- [x] **7. Payments:** spec and 8 tickets in `docs/slices/slice-7/`: review list
  with Approve / Decline (& next), a personal payment link per registration,
  ready messages staff send, "Not paid" list with cancelling, "Enrolled on HSU"
  tick, undo by Admins, warning about a reused receipt. Approve sets the student
  to Active (unless Graduated) and ends the edit window.
- [x] **8. Scholarships:** spec and 5 tickets in `docs/slices/slice-8/` (approved
  by the owner 26 Dec 2026): Admin review of applications from both forms, a
  scholarship given directly (from a claim or a student's page), full only in V1
  (partial % after V1), the next course covered on Submit (including "continue after
  fail"; never a repeated course), ending and undoing. The separate scholarship form
  comes after V1.
- [ ] **9. Late submissions (V2):** find self, course + week 1–8 + type, why late,
  PDF/images; Telegram username for audio/video; staff list.
- [ ] **10. Student Telegram bot (V2):** connect link, payment and scholarship
  notifications (Amharic default), website links.
- [ ] **11. Ready to launch (V2):** the backup, the keep-awake job, the bank account and the contacts
  are done already; left are wording and the go-live checklist.

## After V1 (agreed, parked)

Staff Telegram alerts, finance view, graduation form, Google Drive sync,
saving half-finished forms, automatic receipt reading, retaking any course
(including a passed one), a staff feedback list / report, partial
scholarship grants with fee breakdown and remainder links (V1 grants are
full only).
