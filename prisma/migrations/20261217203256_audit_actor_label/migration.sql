-- DropForeignKey
ALTER TABLE "AuditEntry" DROP CONSTRAINT "AuditEntry_staffUserId_fkey";

-- AlterTable
ALTER TABLE "AuditEntry" ADD COLUMN     "actorLabel" TEXT,
ALTER COLUMN "staffUserId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "AuditEntry" ADD CONSTRAINT "AuditEntry_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
