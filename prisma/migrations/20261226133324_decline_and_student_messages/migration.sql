-- Declining a receipt, and remembering who told the student (Slice 7).
-- Additive: the code that is live ignores the new column and never writes the new table.

-- The key of a ready reason; staff's own words stay in "reviewMessage".
ALTER TABLE "PaymentSubmission" ADD COLUMN "reviewReason" TEXT;

-- CreateTable
CREATE TABLE "StudentMessage" (
    "id" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "receiptId" TEXT,
    "kind" TEXT NOT NULL,
    "staffUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudentMessage_registrationId_idx" ON "StudentMessage"("registrationId");

-- CreateIndex
CREATE INDEX "StudentMessage_receiptId_idx" ON "StudentMessage"("receiptId");

-- AddForeignKey
ALTER TABLE "StudentMessage" ADD CONSTRAINT "StudentMessage_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentMessage" ADD CONSTRAINT "StudentMessage_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "PaymentSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentMessage" ADD CONSTRAINT "StudentMessage_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "StaffUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Server-only table, like every other (see lock_down_public_access).
ALTER TABLE "StudentMessage" ENABLE ROW LEVEL SECURITY;
