-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "section" TEXT;

-- AlterTable
ALTER TABLE "RosterEntry" ADD COLUMN     "section" TEXT;

-- CreateIndex
CREATE INDEX "RosterEntry_adminId_section_idx" ON "RosterEntry"("adminId", "section");

