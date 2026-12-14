-- Optional date/time window of an exam (UTC). NULL = no limit, so existing exams behave as before.
ALTER TABLE "Exam" ADD COLUMN "opensAt" TIMESTAMP(3);
ALTER TABLE "Exam" ADD COLUMN "closesAt" TIMESTAMP(3);
