# 05: Storage foundations, schema, file rules, temp cleanup
Status: done ([PR #11](https://github.com/matiows/HSU-Management/pull/11))
Blocked by: Track A ticket 02 (stable registration submit)
Type: AFK

## What it delivers

Private Storage helpers and schema Track B needs before any payment UI:
`AWAITING_SCHOLARSHIP` on `PaymentStatus`, nullable `PaymentSubmission.bankAccountId`,
path/file-name builders, signed temp upload + promote (including HEIC→JPEG on
promote), seed default payment notes, and a daily cron that deletes `tmp/`
objects older than 24 hours. No New-form UI yet.

## Acceptance

- [x] Migration adds `PaymentStatus.AWAITING_SCHOLARSHIP` and makes
      `PaymentSubmission.bankAccountId` optional (null allowed).
- [x] Rule helpers: term slug (`2026-2027_Fall_3`), course code segment,
      `receipt` type, sanitized First/Last (or First/Middle), Addis Ababa
      timestamp; unit tests cover label→slug and name edge cases.
- [x] Private bucket config documented for local + prod; server can mint a
      signed temp upload URL (2h) and promote temp → final path writing
      `StoredFile` metadata shape (kind `PAYMENT_RECEIPT`).
- [x] HEIC promote produces JPEG bytes and `.jpg` in the final object key /
      `fileName`.
- [x] Settings seed/fallback: working EN + AM why-we-charge notes (AM keeps
      “USD”); empty note for a language still means “hide on form” later.
- [x] Vercel cron (or equivalent route) deletes `tmp/` objects older than 24h;
      protected from public abuse (secret/header).
- [x] Rule/db tests for schema + naming; storage helpers tested without
      pointing at production.

## Notes

- Decisions: `docs/decisions.md` → Track B + Files.
- Bucket name e.g. `hsu-files`; temp under `tmp/`. No public policies.
- Do not wire the New form yet (ticket 06).
- Production bucket/migration only with the owner’s yes when shipping.
