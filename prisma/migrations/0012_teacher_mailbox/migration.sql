-- AlterTable
ALTER TABLE "Admin" ADD COLUMN     "mailPasswordEnc" TEXT,
ADD COLUMN     "mailVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "MailLog" ADD COLUMN     "fromEmail" TEXT;

