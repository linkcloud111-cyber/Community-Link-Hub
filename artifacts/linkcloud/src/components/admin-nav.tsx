import { AdminTabBar, type AdminNavStats } from "@/components/admin/AdminConsoleUI";

interface AdminNavProps {
  stats?: AdminNavStats;
}

export default function AdminNav({ stats }: AdminNavProps) {
  return <AdminTabBar stats={stats} />;
}
