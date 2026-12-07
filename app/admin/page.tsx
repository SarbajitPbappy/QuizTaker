import AdminApp from "@/components/AdminApp";
import { getAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Admin() {
  return <AdminApp admin={await getAdmin()} />;
}
