import { AdminShell } from "@/components/admin/Shell";
export const metadata = { title: "Painel" };
export default function L({ children }: { children: React.ReactNode }) { return <AdminShell>{children}</AdminShell>; }
