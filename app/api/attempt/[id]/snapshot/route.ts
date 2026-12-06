import { ok, fail, handle } from "@/lib/api";
import { db } from "@/lib/db";
import { getStudent } from "@/lib/auth";

const MAX_BYTES = 80_000;
const MAX_PER_ATTEMPT = 200;

/** Webcam photo (JPEG) uploaded periodically during the exam. Stored for the teacher's review. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const st = await getStudent();
    if (!st) return fail("Session ended", 401);
    const { id } = await params;
    const a = await db.attempt.findUnique({ where: { id }, include: { exam: true } });
    if (!a || a.studentId !== st.id) return fail("Not found", 404);
    if (a.status !== "in_progress" || !a.exam.requireCamera) return ok({ skipped: true });
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length < 500 || buf.length > MAX_BYTES) return fail("Bad image size");
    if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) return fail("Not a JPEG");
    const last = await db.snapshot.findFirst({ where: { attemptId: id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (last && Date.now() - last.createdAt.getTime() < 10_000) return ok({ skipped: true }); // too frequent
    if ((await db.snapshot.count({ where: { attemptId: id } })) >= MAX_PER_ATTEMPT) return ok({ skipped: true });
    await db.snapshot.create({ data: { attemptId: id, data: buf } });
    return ok();
  } catch (e) { return handle(e); }
}
