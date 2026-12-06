import StudentPortal from "@/components/StudentPortal";
// The emailed link only points here; the student must still log in with their ID (+ email code if enabled).
export default async function ExamLink({ params }: { params: Promise<{ token: string }> }) {
  return <StudentPortal token={(await params).token} />;
}
