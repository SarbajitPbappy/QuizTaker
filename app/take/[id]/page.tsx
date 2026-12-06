import ExamClient from "@/components/ExamClient";
export default async function Take({ params }: { params: Promise<{ id: string }> }) {
  return <ExamClient attemptId={(await params).id} />;
}
