-- AlterTable
ALTER TABLE "Registration" ADD COLUMN     "editToken" TEXT,
ADD COLUMN     "editTokenExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Registration_editToken_key" ON "Registration"("editToken");
