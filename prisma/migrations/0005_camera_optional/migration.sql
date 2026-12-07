-- Camera is now opt-in per exam: default off, and existing exams are switched off (re-tick it in the exam's Manage page).
ALTER TABLE "Exam" ALTER COLUMN "requireCamera" SET DEFAULT false;
UPDATE "Exam" SET "requireCamera" = false;
