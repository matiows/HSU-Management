-- AlterTable
ALTER TABLE "StaffUser" ADD COLUMN     "authUserId" TEXT,
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE UNIQUE INDEX "StaffUser_authUserId_key" ON "StaffUser"("authUserId");

