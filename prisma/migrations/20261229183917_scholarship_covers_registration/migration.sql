-- Which registration a scholarship covers, and what was there before (Slice 8).
-- Additive: every column may be empty, and the code that is live neither reads nor writes them. Deleting
-- a registration only empties the link: the scholarship itself stays.
ALTER TABLE "ScholarshipGrant" ADD COLUMN     "carriedFromId" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "paymentStatusBefore" "PaymentStatus",
ADD COLUMN     "registrationId" TEXT,
ADD COLUMN     "studentStatusBefore" "StudentStatus";

-- One scholarship per registration
CREATE UNIQUE INDEX "ScholarshipGrant_registrationId_key" ON "ScholarshipGrant"("registrationId");

-- AddForeignKey
ALTER TABLE "ScholarshipGrant" ADD CONSTRAINT "ScholarshipGrant_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipGrant" ADD CONSTRAINT "ScholarshipGrant_carriedFromId_fkey" FOREIGN KEY ("carriedFromId") REFERENCES "ScholarshipGrant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
