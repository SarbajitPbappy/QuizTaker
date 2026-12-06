import AdminApp from "@/components/AdminApp";
import { isAdmin } from "@/lib/auth";
export const dynamic = "force-dynamic";
export default async function Admin() { return <AdminApp authed={await isAdmin()} />; }
