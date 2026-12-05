-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('TEACHER', 'ASSISTANT', 'ADMIN', 'SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "StudentStatus" AS ENUM ('ACTIVE', 'GRADUATED', 'NOT_ACTIVE', 'WITHDRAWAL_SUBMITTED', 'PROSPECTIVE', 'DEFERRED');

-- CreateEnum
CREATE TYPE "StudentSource" AS ENUM ('NEW_FORM', 'CSV_IMPORT', 'STAFF');

-- CreateEnum
CREATE TYPE "RegistrationChoice" AS ENUM ('NEW_STUDENT', 'NEXT_COURSE', 'RETAKE', 'CONTINUE_AFTER_FAIL', 'STAFF_SELECTED', 'IMPORTED_HISTORY');

-- CreateEnum
CREATE TYPE "CourseResult" AS ENUM ('UNSET', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('NOT_SUBMITTED', 'PENDING_REVIEW', 'APPROVED', 'DECLINED', 'COVERED_BY_SCHOLARSHIP');

-- CreateEnum
CREATE TYPE "PaymentReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- CreateEnum
CREATE TYPE "ScholarshipStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "GrantStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "AssignmentType" AS ENUM ('PRACTICAL_EXERCISE', 'DISCUSSION', 'PERSONAL_REFLECTION', 'MIDTERM_EXAM', 'RESEARCH_PAPER', 'EXAM');

-- CreateEnum
CREATE TYPE "StorageProvider" AS ENUM ('SUPABASE', 'GOOGLE_DRIVE');

-- CreateEnum
CREATE TYPE "FileKind" AS ENUM ('PAYMENT_RECEIPT', 'LATE_WORK');

-- CreateEnum
CREATE TYPE "FlagType" AS ENUM ('SPONSORSHIP_CLAIM_MISMATCH', 'RETAKE_SCHOLARSHIP_REVIEW', 'RESULT_CONFLICT');

-- CreateEnum
CREATE TYPE "TemplateKey" AS ENUM ('SCHOLARSHIP_APPROVED', 'SCHOLARSHIP_DECLINED', 'PAYMENT_APPROVED', 'PAYMENT_DECLINED', 'PAY_REMAINDER');

-- CreateTable
CREATE TABLE "StaffUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Course" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameAm" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,

    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Term" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "seasonNumber" INTEGER NOT NULL,
    "startsOn" TIMESTAMP(3),
    "endsOn" TIMESTAMP(3),
    "acceptingRegistrations" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Term_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TermCourse" (
    "id" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,

    CONSTRAINT "TermCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Student" (
    "id" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "status" "StudentStatus" NOT NULL DEFAULT 'PROSPECTIVE',
    "source" "StudentSource" NOT NULL,
    "intakeAnswers" JSONB,
    "telegramChatId" TEXT,
    "telegramLinkToken" TEXT,
    "telegramLanguage" TEXT NOT NULL DEFAULT 'am',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Registration" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "termCourseId" TEXT NOT NULL,
    "choice" "RegistrationChoice" NOT NULL,
    "result" "CourseResult" NOT NULL DEFAULT 'UNSET',
    "wantsScholarship" BOOLEAN NOT NULL DEFAULT false,
    "claimsSponsorship" BOOLEAN NOT NULL DEFAULT false,
    "feeAmount" INTEGER NOT NULL,
    "scholarshipPercent" INTEGER NOT NULL DEFAULT 0,
    "amountDue" INTEGER NOT NULL,
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
    "feedbackAnswers" JSONB,
    "notActiveLastTerm" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Registration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankAccount" (
    "id" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentSubmission" (
    "id" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "bankAccountId" TEXT NOT NULL,
    "receiptFileId" TEXT NOT NULL,
    "amountExpected" INTEGER NOT NULL,
    "status" "PaymentReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewMessage" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScholarshipApplication" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "registrationId" TEXT,
    "answers" JSONB NOT NULL,
    "status" "ScholarshipStatus" NOT NULL DEFAULT 'PENDING',
    "decisionMessage" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScholarshipApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScholarshipApplicationCourse" (
    "applicationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,

    CONSTRAINT "ScholarshipApplicationCourse_pkey" PRIMARY KEY ("applicationId","courseId")
);

-- CreateTable
CREATE TABLE "ScholarshipGrant" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "percent" INTEGER NOT NULL,
    "status" "GrantStatus" NOT NULL DEFAULT 'ACTIVE',
    "applicationId" TEXT,
    "grantedById" TEXT,
    "revokedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScholarshipGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LateSubmission" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "assignmentType" "AssignmentType" NOT NULL,
    "lateReason" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LateSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoredFile" (
    "id" TEXT NOT NULL,
    "kind" "FileKind" NOT NULL,
    "provider" "StorageProvider" NOT NULL DEFAULT 'SUPABASE',
    "bucket" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "driveFileId" TEXT,
    "studentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffFlag" (
    "id" TEXT NOT NULL,
    "type" "FlagType" NOT NULL,
    "registrationId" TEXT NOT NULL,
    "note" TEXT,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settings" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "registrationFee" INTEGER NOT NULL DEFAULT 1600,
    "paymentNoteAm" TEXT,
    "paymentNoteEn" TEXT,
    "supportEmail" TEXT,
    "supportPhone" TEXT,
    "supportTelegram" TEXT,
    "lateMediaTelegram" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageTemplate" (
    "key" "TemplateKey" NOT NULL,
    "bodyAm" TEXT NOT NULL,
    "bodyEn" TEXT NOT NULL,

    CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffUser_email_key" ON "StaffUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Course_code_key" ON "Course"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Course_sequence_key" ON "Course"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "Term_label_key" ON "Term"("label");

-- CreateIndex
CREATE UNIQUE INDEX "TermCourse_termId_courseId_key" ON "TermCourse"("termId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_telegramChatId_key" ON "Student"("telegramChatId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_telegramLinkToken_key" ON "Student"("telegramLinkToken");

-- CreateIndex
CREATE INDEX "Student_firstName_idx" ON "Student"("firstName");

-- CreateIndex
CREATE INDEX "Student_lastName_idx" ON "Student"("lastName");

-- CreateIndex
CREATE INDEX "Student_phone_idx" ON "Student"("phone");

-- CreateIndex
CREATE INDEX "Student_email_idx" ON "Student"("email");

-- CreateIndex
CREATE INDEX "Registration_termCourseId_idx" ON "Registration"("termCourseId");

-- CreateIndex
CREATE INDEX "Registration_paymentStatus_idx" ON "Registration"("paymentStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Registration_studentId_termId_key" ON "Registration"("studentId", "termId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSubmission_receiptFileId_key" ON "PaymentSubmission"("receiptFileId");

-- CreateIndex
CREATE INDEX "PaymentSubmission_status_idx" ON "PaymentSubmission"("status");

-- CreateIndex
CREATE INDEX "ScholarshipApplication_status_idx" ON "ScholarshipApplication"("status");

-- CreateIndex
CREATE INDEX "ScholarshipGrant_studentId_courseId_status_idx" ON "ScholarshipGrant"("studentId", "courseId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LateSubmission_fileId_key" ON "LateSubmission"("fileId");

-- CreateIndex
CREATE INDEX "LateSubmission_registrationId_week_idx" ON "LateSubmission"("registrationId", "week");

-- CreateIndex
CREATE INDEX "StoredFile_studentId_idx" ON "StoredFile"("studentId");

-- CreateIndex
CREATE INDEX "StaffFlag_resolved_type_idx" ON "StaffFlag"("resolved", "type");

-- AddForeignKey
ALTER TABLE "TermCourse" ADD CONSTRAINT "TermCourse_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TermCourse" ADD CONSTRAINT "TermCourse_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_termCourseId_fkey" FOREIGN KEY ("termCourseId") REFERENCES "TermCourse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_receiptFileId_fkey" FOREIGN KEY ("receiptFileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipApplication" ADD CONSTRAINT "ScholarshipApplication_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipApplication" ADD CONSTRAINT "ScholarshipApplication_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipApplication" ADD CONSTRAINT "ScholarshipApplication_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipApplicationCourse" ADD CONSTRAINT "ScholarshipApplicationCourse_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "ScholarshipApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipApplicationCourse" ADD CONSTRAINT "ScholarshipApplicationCourse_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipGrant" ADD CONSTRAINT "ScholarshipGrant_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipGrant" ADD CONSTRAINT "ScholarshipGrant_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipGrant" ADD CONSTRAINT "ScholarshipGrant_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "ScholarshipApplication"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipGrant" ADD CONSTRAINT "ScholarshipGrant_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScholarshipGrant" ADD CONSTRAINT "ScholarshipGrant_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LateSubmission" ADD CONSTRAINT "LateSubmission_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LateSubmission" ADD CONSTRAINT "LateSubmission_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LateSubmission" ADD CONSTRAINT "LateSubmission_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffFlag" ADD CONSTRAINT "StaffFlag_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffFlag" ADD CONSTRAINT "StaffFlag_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
