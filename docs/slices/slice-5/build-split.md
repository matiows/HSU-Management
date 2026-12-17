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

**Where tickets live**

**Extra Slice 5 tickets 05–08** after Track A (owner, Track B grill). Spec:
`docs/slices/slice-5/track-b-spec.md`. Slices 7–8 remain staff-side.

**Status:** Grilled (17–18 Dec 2026). Decisions in `docs/decisions.md` under
**New student form — Track B** (+ Payment / Scholarships / Files updates).
Owner should approve `track-b-spec.md` and tickets 05–08, then build in order
05 → 06 → 07 → 08 (no feature flag; Storage before payment UI).

## Already decided (do not re-ask)

See `docs/decisions.md` — Student forms (Track A + Track B), Payment,
Scholarships, Files, Language and look, Opening registration, Terms and
courses.

## Still open

- Owner may tweak New-form / scholarship i18n wording during testing.
- Staff-side payment and scholarship review behaviour when those slices are
  grilled (7–8), including transitions out of `AWAITING_SCHOLARSHIP`.
