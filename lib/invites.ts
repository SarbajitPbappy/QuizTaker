import { db } from "./db";
import { getSettings } from "./settings";
import { sendInviteMail } from "./mail";
import { formatWhen } from "./schedule";

/**
 * Make sure every ENROLLED student with an email has an Invite row for the exam; reset ones whose email changed.
 * Always 2-3 queries however many students there are (it used to need two queries per student).
 */
export async function syncInvites(examId: string) {
  const [students, existing] = await Promise.all([
    db.student.findMany({ where: { email: { not: null }, enrollments: { some: { examId } } }, select: { id: true, email: true } }),
    db.invite.findMany({ where: { examId }, select: { id: true, studentId: true, email: true } }),
  ]);
  const byStudent = new Map(existing.map((i) => [i.studentId, i]));
  const toCreate = students.filter((s) => s.email && !byStudent.has(s.id)).map((s) => ({ examId, studentId: s.id, email: s.email! }));
  if (toCreate.length) await db.invite.createMany({ data: toCreate, skipDuplicates: true });
  for (const s of students) {
    const inv = byStudent.get(s.id);
    if (inv && s.email && inv.email !== s.email) // email changed since the invite was made: send again
      await db.invite.update({ where: { id: inv.id }, data: { email: s.email, state: "pending", error: null, sentAt: null } });
  }
}

/** Send all pending/failed invites for an exam. Does nothing when the email toggle is off. */
export async function sendPendingInvites(examId: string, onlyStudentId?: string) {
  const settings = await getSettings();
  if (!settings.emailEnabled) return { sent: 0, failed: 0, skipped: "email disabled" as const };
  const exam = await db.exam.findUnique({ where: { id: examId } });
  if (!exam || exam.status !== "published") return { sent: 0, failed: 0, skipped: "exam not published" as const };
  await syncInvites(examId);
  const invites = await db.invite.findMany({
    where: { examId, state: { in: ["pending", "failed"] }, ...(onlyStudentId ? { studentId: onlyStudentId } : {}) },
    include: { student: true },
  });
  const link = `${settings.appUrl}/exam/${exam.accessToken}`;
  const times = [exam.opensAt && `Opens: ${formatWhen(exam.opensAt)}`, exam.closesAt && `Closes: ${formatWhen(exam.closesAt)}`].filter(Boolean);
  const when = times.length ? `\n${times.join("\n")}\n` : "";
  let sent = 0, failed = 0;
  for (let i = 0; i < invites.length; i += 5) {
    await Promise.all(invites.slice(i, i + 5).map(async (inv) => {
      const r = await sendInviteMail(inv.email, inv.student.name, exam.title, link, { teacherId: exam.ownerId }, when); // sent as the exam's teacher
      await db.invite.update({
        where: { id: inv.id },
        data: r.ok ? { state: "sent", sentAt: new Date(), error: null } : { state: "failed", error: r.error },
      });
      r.ok ? sent++ : failed++;
    }));
  }
  return { sent, failed };
}

/** Called when a student's email is added or changed: mails them the link of every published exam they are enrolled in. */
export async function onEmailChanged(studentDbId: string) {
  const exams = await db.exam.findMany({ where: { status: "published", enrollments: { some: { studentId: studentDbId } } } });
  for (const e of exams) {
    await syncInvites(e.id);
    await sendPendingInvites(e.id, studentDbId);
  }
}
