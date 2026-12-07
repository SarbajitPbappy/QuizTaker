-- AlterTable
ALTER TABLE "Attempt" ADD COLUMN     "imageCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "allowGallery" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "AnswerImage" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'camera',
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnswerImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnswerImage_attemptId_questionId_createdAt_idx" ON "AnswerImage"("attemptId", "questionId", "createdAt");

-- AddForeignKey
ALTER TABLE "AnswerImage" ADD CONSTRAINT "AnswerImage_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Handwritten-answer photos are student data: on Supabase this table must never be readable through its public API
-- (harmless on any other PostgreSQL; the app connects as the table owner, which is not affected).
ALTER TABLE "AnswerImage" ENABLE ROW LEVEL SECURITY;
