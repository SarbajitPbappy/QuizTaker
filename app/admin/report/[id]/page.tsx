import ReportView from "@/components/ReportView";
import { getAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdmin();
  if (!admin) return <div className="wrap"><div className="card"><h1>Login required</h1><p><a href="/admin">Log in to the admin site</a>, then open the report again.</p></div></div>;
  return <ReportView id={(await params).id} />;
}
