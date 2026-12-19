# 04: Payment block: banks and upload
Status: done (d00bfc6)
Blocked by: 01
Type: AFK
Findings: D7, D8

## What it delivers
On the payment step of both forms each bank is easy to read and copy, and the
browser's file control no longer contradicts a successful upload.

## Acceptance
- [x] D8, 360px + 1280px, both languages: each active bank is its own block
      with bank name, account holder and account number on separate lines;
      the number is larger than the other text and never breaks mid-number.
      Browser test with two local banks (`new-form-payment.spec.ts`).
- [x] D8: each block has a Copy button (EN "Copy", AM "ቅዳ") that copies the
      account number exactly as stored; it then reads "Copied" / "ተቀድቷል".
      Browser test with clipboard permission.
- [x] D8: the "Bank (optional)" dropdown stays below the blocks, unchanged.
      With no active banks the existing empty message shows. Browser test.
- [x] D7, both languages: before upload the browser file control shows as
      today; after a successful upload it is hidden and only "Receipt
      uploaded. (file name)" with Replace and Remove show. Replace opens the
      file chooser; Remove brings the control back. Browser test on the New
      and Existing forms.
- [x] New copy keys live in `src/i18n/am.ts` and `en.ts` (rule test
      `messages.test.ts` keeps the key sets equal).
- [x] Existing tests still pass.

## Notes
- `register/shared/payment-parts.tsx` (`PaymentBlock`, `useReceiptUpload`).
- Clipboard: `navigator.clipboard.writeText`; see `CopyButton` in
  `form-parts.tsx` for the staff version (student copy must come from i18n).
- Check `docs/decisions.md` for a newer student-form layout decision (D20)
  before building.
