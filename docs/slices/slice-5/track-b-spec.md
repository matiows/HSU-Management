# Slice 5 Track B: New-form payment + scholarship + Storage

## Goal

Extend the Track A New form so a student can pay (fee, banks, receipt) and/or
apply for a scholarship, with private Supabase Storage for receipts. After
submit they see a thank-you status line; edit/cancel still works with the
Track A token rules. Staff review queues stay in Slices 7–8.

## Decisions

All owner decisions are in `docs/decisions.md` under **New student form —
Track B**, plus updated **Payment**, **Scholarships**, and **Files**. Build
split: `docs/slices/slice-5/build-split.md`. Ticket placement: **extra Slice 5
tickets** after Track A (05–08).

## Done when

- Step 2 shows fee (Birr/ብር), why-note (or hidden if blank), active banks,
  receipt upload, and scholarship tick (confirm → step 3).
- Pay-only requires a receipt; scholarship-ticked may skip receipt; both
  allowed. Bank pick optional; `bankAccountId` may be null.
- Receipt: JPEG/PNG/WebP/PDF/HEIC, max 10 MB; temp upload on step 2 (Next
  blocked until done); promote + HEIC→JPEG on submit; 24h temp cleanup cron.
- Scholarship-only submit → `AWAITING_SCHOLARSHIP` + `ScholarshipApplication`
  for the starter course; pay/both → `PENDING_REVIEW` + payment/file rows.
- Thank-you shows path-specific status; Edit/cancel cleans payment/scholarship
  / Storage as decided.
- Rule, database, and browser tests cover the paths (both languages where
  relevant).

## Out of scope

- Staff payment queue UI (Approve → `active` + edit freeze lands with Slice 7
  approve path; decision already recorded)
- Decline, re-upload staff UI, Send payment form
- Scholarship Admin review, grants, carry-over, remainder links, standalone
  `/scholarship`
- Existing form (Slice 6), Telegram (Slice 10)

## Tickets

| #  | Ticket | Blocked by | Type |
|----|--------|------------|------|
| 05 | Storage foundations, schema, file rules, temp cleanup | Track A 02 (stable submit) | AFK |
| 06 | New-form payment step (fee, banks, receipt upload) | 05 | AFK |
| 07 | Scholarship soft confirm + questions step | Track A 03 | AFK |
| 08 | Submit wiring, thank-you status, edit/cancel cleanup | 06, 07 | AFK |

Build order: 05 → 06 → 07 (07 can start after Track A wizard exists) → 08 last.
No feature flag; do not ship payment UI before 05 is green.
