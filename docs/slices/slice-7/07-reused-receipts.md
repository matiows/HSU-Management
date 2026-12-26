# 07: Reused receipts
Status: done (branch `slice-7-payments`, commits 11a99e4 to db8a5b6; reviewed; migration on production)
Blocked by: 01
Type: AFK

## What it delivers
The reviewer is warned when a receipt is exactly the same file as an earlier one,
and when a student chose their course themselves.

## Acceptance
- [x] On the receipt: "This receipt was already used", with the name, term and
      state of each earlier one and a link to it. "To review" marks such rows.
- [x] Counts receipts of other students and of the same student in another term
      or after a decline. Approving stays possible.
- [x] A different screenshot of the same payment gives no warning.
- [x] Students see nothing of it, on any form.
- [x] An iPhone picture (HEIC, turned into JPEG) sent twice is recognised.
- [x] A script fills in receipts that came in before this ticket; running it twice
      changes nothing. It runs locally first, then once on the live site. (Live site,
      26 Dec 2026, only showing: 0 receipts on file, nothing to fill in. **Run it once more after
      the release**, for receipts that came in until then; see `docs/setup.md`.)
- [x] On the receipt: "No past courses on file. Check that this is the right course."
      for a registration from the Existing student form whose student has no other
      course on file (they chose from every course; owner, 26 Dec 2026). Also for someone
      who first came through the New form and was cancelled. Not for a registration made
      with the New form. Approving stays possible.
- [x] Rule, database and browser tests (desktop and 360px).

## Notes
- Migration: `StoredFile.sha256` (`String?`, with an index), worked out in
  `promoteTempReceipt` from the bytes that are stored, so the script gets the
  same value from the stored file.
- A cancelled registration's files are deleted, so its receipts aren't
  recognised any more.
- Migration `20261226182420_stored_file_fingerprint`.
- No column says which form made a registration; `madeWithExistingForm`
  (`receipt-warning-rules.ts`) tells it from the student's source, the choice and the history,
  also for registrations from before this ticket.
