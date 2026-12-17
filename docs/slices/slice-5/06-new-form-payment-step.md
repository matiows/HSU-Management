# 06: New-form payment step (fee, banks, receipt upload)
Status: done ([PR #11](https://github.com/matiows/HSU-Management/pull/11))
Blocked by: 05
Type: AFK

## What it delivers

On the New-form course/payment step: show term fee (Birr/ብር), why-note (hide
if blank for that language), active banks (optional pick), and receipt upload
to temp Storage with Replace/Remove. Next blocked until a required receipt
finished uploading when scholarship is not ticked. Scholarship tick UI can be
a stub until ticket 07, or a disabled placeholder — prefer wiring the checkbox
shell so 07 only adds confirm + step 3.

## Acceptance

- [x] Step order: fee → note → banks → receipt → scholarship tick area at
      bottom.
- [x] Fee formatted with Birr / ብር; no % breakdown.
- [x] Why-note from Settings for current language; omitted when empty.
- [x] Active banks listed with name, holder, number; none → form still works;
      bank selection optional when banks exist.
- [x] Receipt accept JPEG/PNG/WebP/PDF/HEIC, max 10 MB; inline errors for type/
      size; one file; Replace and Remove.
- [x] Temp upload via signed URL from ticket 05; Next disabled while uploading
      or when pay-only and no successful temp upload.
- [x] Amharic and English i18n for payment step chrome (owner may tweak later).
- [x] Browser tests: upload happy path; reject oversize; Next blocked without
      receipt when not on scholarship path (scholarship path may be simulated).

## Notes

- Extend Track A wizard; do not break Track A submit until ticket 08 flips
  rules.
- Until 08, either keep Track A submit or gate the new fields so incomplete
  Track B state cannot submit half-wired — prefer completing 08 soon after.
- Decisions: Track B step 2 layout + receipt upload.
