import React from "react";
import type { LucideIcon } from "lucide-react";
import AnnouncementBanner from "@/components/announcement-banner";
import Navbar from "@/components/navbar";
import Footer from "@/components/footer";
import {
  ADMIN_CONTAINER_CLASS,
  AdminPageHeader,
  AdminTabBar,
  type AdminNavStats,
  type AdminTabId,
} from "@/components/admin/AdminConsoleUI";

export type { AdminTabId, AdminNavStats };

export interface AdminShellProps {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  actions?: React.ReactNode;
  activeTab: AdminTabId;
  navStats?: AdminNavStats;
  children: React.ReactNode;
}

export function AdminShell({
  title,
  subtitle,
  icon,
  actions,
  activeTab,
  navStats,
  children,
}: AdminShellProps) {
  return (
    <div className="admin-console flex-1 flex flex-col w-full">
      <AnnouncementBanner />
      <Navbar />
      <div className={`${ADMIN_CONTAINER_CLASS} flex-1`}>
        <AdminPageHeader
          title={title}
          subtitle={subtitle}
          icon={icon}
          actions={actions}
        />
        <AdminTabBar activeTab={activeTab} stats={navStats} />
        <main
          id="main-content"
          tabIndex={-1}
          className="space-y-6 pt-6 pb-10"
        >
          {children}
        </main>
      </div>
      <Footer />
    </div>
  );
}

export default AdminShell;
