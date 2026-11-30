import { useState, useEffect } from "react";
import { Link } from "wouter";
import {
  getReports,
  updateReport,
  deleteReport,
  getAllGroupsAdmin,
  updateGroupInviteLink,
  toggleGroupHide,
} from "@/lib/firestore";
import type { Report, Group } from "@/lib/types";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  AdminActionButton,
  AdminCard,
  AdminSubTabs,
  AdminFilterPills,
  AdminRow,
  AdminEmptyState,
  AdminBadge,
  AdminLoadingBox,
  ADMIN_INPUT_CLASS,
  adminButtonClasses,
} from "@/components/admin/AdminConsoleUI";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import {
  ShieldAlert,
  CheckCircle2,
  Trash2,
  Eye,
  Link as LinkIcon,
  ExternalLink,
  Search,
  Download,
} from "lucide-react";

type ReportFilter = "pending" | "reviewed" | "dismissed" | "all";

const REPORT_EMPTY_COPY: Record<ReportFilter, string> = {
  pending: "No pending reports found.",
  reviewed: "No reviewed reports found.",
  dismissed: "No dismissed reports found.",
  all: "No reports found.",
};

export default function AdminReports() {
  const [tab, setTab] = useState<"reports" | "linkHealth">("reports");
  const [reports, setReports] = useState<Report[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportFilter, setReportFilter] = useState<ReportFilter>("pending");
  const [linkSearch, setLinkSearch] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [repData, grpData] = await Promise.all([getReports(), getAllGroupsAdmin()]);
      setReports(repData);
      setGroups(grpData);
    } catch {
      toast.error("Failed to load reports and link health data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleStatus = async (id: string, status: Report["status"]) => {
    try {
      await updateReport(id, status);
      setReports((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      toast.success(`Report marked as ${status}`);
    } catch {
      toast.error("Failed to update report");
    }
  };

  const handleDelete = (id: string) => {
    setDeleteConfirmId(id);
  };

  const confirmDeleteReport = async () => {
    if (!deleteConfirmId) return;
    const id = deleteConfirmId;
    try {
      await deleteReport(id);
      setReports((prev) => prev.filter((r) => r.id !== id));
      toast.success("Report deleted");
      setDeleteConfirmId(null);
    } catch {
      toast.error("Failed to delete report");
    }
  };

  const handleToggleLinkHealth = async (group: Group) => {
    const nextStatus = group.linkStatus === "inactive" ? "active" : "inactive";
    setUpdatingId(group.id);
    try {
      await updateGroupInviteLink(group.id, group.joinUrl, nextStatus);
      setGroups((prev) => prev.map((g) => (g.id === group.id ? { ...g, linkStatus: nextStatus } : g)));
      toast.success(`Invite link set to ${nextStatus}`);
    } catch {
      toast.error("Failed to update invite link health");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleHideGroup = async (group: Group) => {
    setUpdatingId(group.id);
    try {
      await toggleGroupHide(group.id, !group.hidden);
      setGroups((prev) => prev.map((g) => (g.id === group.id ? { ...g, hidden: !group.hidden } : g)));
      toast.success(group.hidden ? "Group unhidden" : "Group hidden");
    } catch {
      toast.error("Failed to update group visibility");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleExportReportsCSV = () => {
    if (reports.length === 0) {
      toast.info("No report records to export.");
      return;
    }

    const headers = ["Report ID", "Group ID", "Group Title", "Reason", "Reporter Email", "Status", "Created At"];
    const rows = reports.map((r) => [
      `"${r.id}"`,
      `"${r.groupId}"`,
      `"${((r as any).groupTitle || (r as any).groupName || "").replace(/"/g, '""')}"`,
      `"${(r.reason || "").replace(/"/g, '""')}"`,
      `"${(r as any).reporterEmail || (r as any).userEmail || ""}"`,
      `"${r.status}"`,
      `"${
        r.createdAt
          ? new Date(
              (r.createdAt as any)?.toDate
                ? (r.createdAt as any).toDate()
                : (r.createdAt as any)?.seconds
                ? (r.createdAt as any).seconds * 1000
                : (r.createdAt as any)
            ).toISOString()
          : ""
      }"`,
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `LinkCloud_Reports_Export_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast.success(`Exported ${reports.length} report records to CSV.`);
  };

  const filteredReports = reports.filter((r) => reportFilter === "all" || r.status === reportFilter);
  const pendingReports = reports.filter((r) => r.status === "pending");
  const totalBrokenCount = groups.filter((g) => g.linkStatus === "inactive").length;

  const brokenGroups = groups.filter((g) => {
    if (g.linkStatus !== "inactive") return false;
    if (linkSearch) {
      return (
        g.name.toLowerCase().includes(linkSearch.toLowerCase()) ||
        g.platform.toLowerCase().includes(linkSearch.toLowerCase())
      );
    }
    return true;
  });

  return (
    <AdminShell
      title="Reports & Link Health"
      subtitle="Audit user abuse reports and monitor community invite link status."
      icon={ShieldAlert}
      activeTab="reports"
      actions={
        <AdminActionButton
          variant="secondary"
          icon={Download}
          onClick={handleExportReportsCSV}
        >
          Export Reports CSV
        </AdminActionButton>
      }
      navStats={{ pendingReports: pendingReports.length }}
    >
      <AdminSubTabs
        activeKey={tab}
        onSelect={setTab}
        items={[
          {
            key: "reports",
            label: "Abuse Reports",
            count: pendingReports.length,
            icon: ShieldAlert,
          },
          {
            key: "linkHealth",
            label: "Broken Link Detector",
            count: totalBrokenCount,
            icon: LinkIcon,
          },
        ]}
      />

      {tab === "reports" ? (
        <AdminCard className="space-y-4">
          <AdminFilterPills
            activeKey={reportFilter}
            onSelect={setReportFilter}
            items={[
              { key: "pending", label: "Pending", count: pendingReports.length },
              {
                key: "reviewed",
                label: "Reviewed",
                count: reports.filter((r) => r.status === "reviewed").length,
              },
              {
                key: "dismissed",
                label: "Dismissed",
                count: reports.filter((r) => r.status === "dismissed").length,
              },
              { key: "all", label: "All", count: reports.length },
            ]}
          />

          {loading ? (
            <AdminLoadingBox label="Loading abuse reports..." />
          ) : filteredReports.length === 0 ? (
            <AdminEmptyState
              icon={ShieldAlert}
              message={REPORT_EMPTY_COPY[reportFilter]}
            />
          ) : (
            <div className="space-y-3">
              {filteredReports.map((report) => (
                <AdminRow key={report.id}>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <AdminBadge
                        variant={
                          report.status === "pending"
                            ? "warning"
                            : report.status === "reviewed"
                            ? "success"
                            : "neutral"
                        }
                      >
                        {report.status}
                      </AdminBadge>
                      <AdminBadge variant="danger">{report.reason}</AdminBadge>
                    </div>

                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        Group:{" "}
                        <Link href={`/groups/${report.groupId}`} className="text-primary hover:underline">
                          {report.groupName}
                        </Link>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Reported by: {report.reportedByName || "Anonymous User"}
                      </p>
                    </div>

                    {report.details ? (
                      <p className="text-sm text-foreground bg-muted/40 border border-border rounded-lg p-3 whitespace-pre-wrap leading-relaxed">
                        {report.details}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
                    <Link
                      href={`/groups/${report.groupId}`}
                      className={adminButtonClasses("secondary", "icon")}
                      title="View Group Page"
                    >
                      <Eye className="w-4 h-4" />
                    </Link>

                    {report.status !== "reviewed" ? (
                      <AdminActionButton
                        variant="success-ghost"
                        size="icon"
                        icon={CheckCircle2}
                        onClick={() => handleStatus(report.id, "reviewed")}
                        title="Mark Reviewed"
                        aria-label="Mark Reviewed"
                      />
                    ) : null}

                    {report.status !== "dismissed" ? (
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={() => handleStatus(report.id, "dismissed")}
                      >
                        Dismiss
                      </AdminActionButton>
                    ) : null}

                    <AdminActionButton
                      variant="danger-ghost"
                      size="icon"
                      icon={Trash2}
                      onClick={() => handleDelete(report.id)}
                      title="Delete Report"
                      aria-label="Delete Report"
                    />
                  </div>
                </AdminRow>
              ))}
            </div>
          )}
        </AdminCard>
      ) : (
        <AdminCard className="space-y-4">
          <div className="relative w-full">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              value={linkSearch}
              onChange={(e) => setLinkSearch(e.target.value)}
              placeholder="Search broken links by group name or platform..."
              className={`${ADMIN_INPUT_CLASS} pl-10`}
            />
          </div>

          {loading ? (
            <AdminLoadingBox label="Scanning invite link status..." />
          ) : brokenGroups.length === 0 ? (
            <AdminEmptyState icon={LinkIcon} message="No broken links found." />
          ) : (
            <div className="space-y-3">
              {brokenGroups.map((g) => (
                <AdminRow key={g.id}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-foreground truncate">{g.name}</p>
                      <AdminBadge variant="danger">Inactive Link</AdminBadge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      <span>{g.platform}</span>
                      <span> • </span>
                      <span className="font-mono">{g.joinUrl}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
                    <a
                      href={g.joinUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={adminButtonClasses("secondary", "sm")}
                    >
                      <ExternalLink className="w-4 h-4 shrink-0" />
                      <span>Test Link</span>
                    </a>

                    <AdminActionButton
                      variant="success-ghost"
                      size="sm"
                      onClick={() => handleToggleLinkHealth(g)}
                      disabled={updatingId === g.id}
                    >
                      Mark Active
                    </AdminActionButton>

                    <AdminActionButton
                      variant="secondary"
                      size="sm"
                      onClick={() => handleToggleHideGroup(g)}
                      disabled={updatingId === g.id}
                    >
                      {g.hidden ? "Unhide" : "Hide Group"}
                    </AdminActionButton>
                  </div>
                </AdminRow>
              ))}
            </div>
          )}
        </AdminCard>
      )}

      <ConfirmDialog
        open={!!deleteConfirmId}
        onOpenChange={(open) => !open && setDeleteConfirmId(null)}
        title="Delete Report"
        description="Are you sure you want to delete this report record? This action cannot be undone."
        confirmText="Delete Report"
        cancelText="Cancel"
        variant="destructive"
        onConfirm={confirmDeleteReport}
      />
    </AdminShell>
  );
}
