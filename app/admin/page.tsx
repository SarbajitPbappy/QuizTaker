import AdminApp from "@/components/AdminApp";
import { getAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Admin({ searchParams }: { searchParams: Promise<{ email?: string; code?: string }> }) {
  const sp = await searchParams; // the emailed link carries ?email=...&code=...
  return <AdminApp admin={await getAdmin()} prefill={sp.email || sp.code ? { email: sp.email ?? "", code: sp.code ?? "" } : null} />;
}
