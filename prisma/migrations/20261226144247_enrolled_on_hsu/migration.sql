-- Staff mark a student as enrolled on HSU: when, and who (Slice 7).
-- Additive: the code that is live ignores both columns, and they stay empty until somebody marks a student.

-- AlterTable
ALTER TABLE "Registration" ADD COLUMN     "enrolledOnHsuAt" TIMESTAMP(3),
ADD COLUMN     "enrolledOnHsuById" TEXT;

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_enrolledOnHsuById_fkey" FOREIGN KEY ("enrolledOnHsuById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
