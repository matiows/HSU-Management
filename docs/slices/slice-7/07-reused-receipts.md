# 07: Reused receipts
Status: todo
Blocked by: 01
Type: AFK

## What it delivers
The reviewer is warned when a receipt is exactly the same file as an earlier one,
and when a student chose their course themselves.

## Acceptance
- [ ] On the receipt: "This receipt was already used", with the name, term and
      state of each earlier one and a link to it. "To review" marks such rows.
- [ ] Counts receipts of other students and of the same student in another term
      or after a decline. Approving stays possible.
- [ ] A different screenshot of the same payment gives no warning.
- [ ] Students see nothing of it, on any form.
- [ ] An iPhone picture (HEIC, turned into JPEG) sent twice is recognised.
- [ ] A script fills in receipts that came in before this ticket; running it twice
      changes nothing. It runs locally first, then once on the live site.
- [ ] On the receipt: "No past courses on file. Check that this is the right course."
      for a registration from the Existing student form whose student has no other
      course on file (they chose from every course; owner, 26 Dec 2026). Also for someone
      who first came through the New form and was cancelled. Not for a registration made
      with the New form. Approving stays possible.
- [ ] Rule, database and browser tests (desktop and 360px).

## Notes
- Migration: `StoredFile.sha256` (`String?`, with an index), worked out in
  `promoteTempReceipt` from the bytes that are stored, so the script gets the
  same value from the stored file.
- A cancelled registration's files are deleted, so its receipts aren't
  recognised any more.
