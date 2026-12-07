-- AlterTable
ALTER TABLE "Attempt" ADD COLUMN     "lastCameraWarnAt" TIMESTAMP(3),
ADD COLUMN     "lastIp" TEXT,
ADD COLUMN     "lastSnapshotAt" TIMESTAMP(3),
ADD COLUMN     "snapshotCount" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Attempt_examId_status_idx" ON "Attempt"("examId", "status");


-- Keep existing attempts consistent with the new counters.
UPDATE "Attempt" a SET
  "snapshotCount" = s.n,
  "lastSnapshotAt" = s.last
FROM (SELECT "attemptId", count(*)::int AS n, max("createdAt") AS last FROM "Snapshot" GROUP BY "attemptId") s
WHERE a."id" = s."attemptId";
