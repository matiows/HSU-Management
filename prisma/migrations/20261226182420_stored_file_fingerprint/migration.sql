-- Fingerprint (SHA-256) of each stored file, so staff are warned about a receipt that was already used (Slice 7).
-- Additive: the code that is live ignores the column. Files that came in before get theirs from
-- `scripts/fill-receipt-fingerprints.ts`; empty means no warning.

-- AlterTable
ALTER TABLE "StoredFile" ADD COLUMN "sha256" TEXT;

-- CreateIndex
CREATE INDEX "StoredFile_sha256_idx" ON "StoredFile"("sha256");
