-- The secret in the address of a student's payment page, made the first time staff send the link (Slice 7).
-- Additive: empty for every registration until then, and the code that is live ignores it.
ALTER TABLE "Registration" ADD COLUMN "paymentToken" TEXT;

CREATE UNIQUE INDEX "Registration_paymentToken_key" ON "Registration"("paymentToken");
