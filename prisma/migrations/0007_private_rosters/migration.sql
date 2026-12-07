-- CreateTable
CREATE TABLE "RosterEntry" (
    "adminId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RosterEntry_pkey" PRIMARY KEY ("adminId","studentId")
);

-- CreateIndex
CREATE INDEX "RosterEntry_studentId_idx" ON "RosterEntry"("studentId");

-- AddForeignKey
ALTER TABLE "RosterEntry" ADD CONSTRAINT "RosterEntry_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RosterEntry" ADD CONSTRAINT "RosterEntry_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Upgrade path: every owner keeps exactly the students already enrolled in their own exams (nobody gains or loses access to a student they actually use).
INSERT INTO "RosterEntry" ("adminId", "studentId")
SELECT DISTINCT e."ownerId", es."studentId" FROM "ExamStudent" es JOIN "Exam" e ON e."id" = es."examId" WHERE e."ownerId" IS NOT NULL
ON CONFLICT DO NOTHING;
