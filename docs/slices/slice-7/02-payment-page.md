# 02: Payment page for students
Status: done (branch slice-7-payments, commits 9675b72 to a0daf07; its migration is on the local database only)
Blocked by: 01
Type: AFK

## What it delivers
A personal link where a registered student uploads a receipt. First use: the
Admin sends it from the "Scholarship claims" box when no scholarship is found.

## Acceptance
**Page** (`/register/payment/{secret}`, Amharic default, English switch)
- [x] Shows the student's name, term, course, amount due, the "why we charge"
      note, the banks (pick optional) and the receipt upload, looking and working
      as on the forms.
- [x] After sending: "Your receipt is pending review." and no upload. The receipt
      appears in "To review".
- [x] Works after registration has closed and after the 48-hour edit link ended.
- [x] Paid: "Your payment is confirmed. Thank you." and no upload.
- [x] Cancelled or a wrong address: "This link is no longer valid, or the
      registration was cancelled." with the support contacts.
- [x] Two sends at once store one receipt; the other file is removed.
- [x] One link per registration, always the same one.

**Scholarship claims box** (student page, Admin and Super Admin)
- [x] For a claim without a receipt: "Send payment link" replaces "Mark as
      checked". The registration then waits for payment, the box closes, and
      History says who did it. "Mark as checked" stays for claims that came with
      a receipt.
- [x] Staff then get message 4 (no scholarship found) with name, course, term,
      amount and link filled in. They can edit it, switch it to English, copy it,
      or open it in their email app. Without an email address only Copy shows,
      with the phone number.
- [x] The student's thank-you page then says the payment is still missing and
      links to the payment page, instead of "we'll check your scholarship".
- [x] Rule, database and browser tests (both languages, desktop and 360px).

## Text (approved with the spec)
- Heading: "የኮርስ ክፍያ" · "Course payment"
- Button: "ደረሰኙን ይላኩ" · "Send receipt"
- Thank-you page: "ክፍያዎ ገና አልደረሰንም።" · "We haven't received your payment yet."
  with the link "ደረሰኝ ይጫኑ" · "Upload a receipt"
- Email subject: "የኮርስ ክፍያ · St. Philip College" · "Course payment · St. Philip
  College"
- Everything else already exists in `src/i18n`.

## Notes
- Migration: `Registration.paymentToken` (`String? @unique`), made the first time
  a link is needed. A secret like the edit token (`newEditToken`).
- State: `AWAITING_SCHOLARSHIP` → `NOT_SUBMITTED` when the link is sent →
  `PENDING_REVIEW` when the receipt comes in.
- Reuse `PaymentBlock` / `useReceiptUpload`, `receipt-actions.ts`,
  `createReceiptRows`, `promoteTempReceipt`. Actor in History: "Payment page".
- Message texts with placeholders in `src/i18n`; the filling-in is a pure rule.
  The message box is one component; tickets 03 and 05 use it too.
