# Slice 5 — build split (owner, 17 Dec 2026)

Build and planning are split into two tracks so a working registration can
ship before Storage, receipt upload, and scholarship answers.

Do **not** guess behaviour. When a track finishes grilling, that chat writes
decisions into `docs/decisions.md` and a spec + tickets per `docs/workflow.md`.

## Track A — Slice 5 core (registration only)

**Goal:** `/register/new` — basic info → course/term → submit → thank-you
(with token edit/cancel). Creates Student (`NEW_FORM`, `prospective`) +
Registration. Amharic default, English toggle. No payment or scholarship UI.

**Status:** Grilled. Spec `docs/slices/slice-5/spec.md`; tickets 01–04.
Decisions in `docs/decisions.md` under **New student form — Track A**.

**Out of scope for Track A**

- Bank choice, fee breakdown UI, receipt upload, Storage.
- "Consider me for scholarship" and scholarship questions.
- `PaymentSubmission` / `ScholarshipApplication` rows.
- Staff payment / scholarship review queues.
- Existing student form (Slice 6).

## Track B — New-form payment + scholarship + Storage

**Goal:** Extend the same New form with payment + scholarship student path and
private Supabase Storage (folder / file-name rules). Staff queues stay in
Slices 7–8 unless a decision must land earlier.

**Already decided for payment approve (owner, 17 Dec 2026)**

- New-form create → student status `prospective`.
- When staff **Approve** a receipt → set that student to `active`.
- Receipt approve also ends the Track A edit-token window (see Track A
  decisions). Implement on the payment-approve path (Track B / Slice 7).

**Out of scope for Track B (unless a decision forces earlier)**

- Staff payment queue UI (except status→`active` + edit freeze on Approve).
- Decline defaults, re-upload staff UI, "Send payment form".
- Scholarship Admin review, grant %, carry-over, remainder link, standalone
  `/scholarship`.
- Existing-form payment / "I have sponsorship" (Slice 6).
- Telegram (Slice 10).

**Where tickets live after the Track B grill**

Propose in the Track B spec: extra Slice 5 tickets after Track A, or tickets
under Slices 7–8. Record in `docs/decisions.md` and `docs/v1-plan.md`.

**Status:** Not grilled yet. Fresh chat; read this file + `docs/decisions.md`
first. Do not re-ask Track A.

## Already decided (do not re-ask)

See `docs/decisions.md` — Student forms (including Track A), Payment,
Scholarships, Files, Language and look, Opening registration, Terms and
courses.

## Still open

- Track B: receipt constraints, Storage ops, merge onto Track A, ticket
  placement (Slice 5 vs 7–8).
- Owner may tweak New-form i18n wording during testing (Track A ships real
  copy, not lorem).
