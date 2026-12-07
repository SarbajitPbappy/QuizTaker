import { db } from "@/lib/db";

/** Days after a report export when the cron job removes the heavy photos of a closed exam. 0 turns it off. */
export const autoPurgeDays = () => Math.max(0, Number(process.env.AUTO_PURGE_AFTER_EXPORT_DAYS ?? 7));

/** Deletes the heavy binary data of an exam (never grades, answer text or violation logs). */
export async function purgeExamPhotos(examId: string) {
  const [w, a] = await Promise.all([
    db.snapshot.deleteMany({ where: { attempt: { examId } } }),
    db.answerImage.deleteMany({ where: { attempt: { examId } } }),
  ]);
  await db.attempt.updateMany({ where: { examId }, data: { snapshotCount: 0, imageCount: 0 } });
  return { webcam: w.count, answers: a.count };
}
