import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useFreshList } from "@/hooks/useFreshList";
import { ListFreshnessBar } from "@/components/ListFreshnessBar";
import {
  getReports,
  updateReport,
  deleteReport,
  getAllGroupsAdmin,
  updateGroupInviteLink,
  toggleGroupHide,
} from "@/lib/firestore";
import type { Report, Group } from "@/lib/types";
import { isSafePublicUrl } from "@/lib/settings-validation";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminRowActions } from "@/components/admin/AdminRowActions";
import {
  AdminActionButton,
  AdminCard,
  AdminSubTabs,
  AdminFilterPills,
  AdminRow,
  AdminField,
  AdminModal,
  AdminEmptyState,
  AdminBadge,
  AdminLoadingBox,
  AdminPagination,
  ADMIN_INPUT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  adminButtonClasses,
} from "@/components/admin/AdminConsoleUI";
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  formatSerialNumber,
  paginateItems,
} from "@/lib/counting";
import { escapeCsvCell } from "@/lib/csv";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Trash2,
  Eye,
  EyeOff,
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
  const [location] = useLocation();
  const resolveTabFromPath = (path: string): "reports" | "linkHealth" =>
    path.includes("/links") ? "linkHealth" : "reports";
  const [tab, setTab] = useState<"reports" | "linkHealth">(() =>
    resolveTabFromPath(location)
  );
  useEffect(() => {
    setTab(resolveTabFromPath(location));
  }, [location]);
  const [reports, setReports] = useState<Report[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportFilter, setReportFilter] = useState<ReportFilter>("pending");
  const [linkSearch, setLinkSearch] = useState("");
  const [reportsPage, setReportsPage] = useState(1);
  const [brokenPage, setBrokenPage] = useState(1);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    setReportsPage(1);
  }, [reportFilter, tab]);

  useEffect(() => {
    setBrokenPage(1);
  }, [linkSearch, tab]);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [hideGroupTarget, setHideGroupTarget] = useState<Group | null>(null);
  const [hideReasonInput, setHideReasonInput] = useState("");

  const loadData = async () => {
    setLoading(true);
    try {
      const [repData, grpData] = await Promise.all([getReports(), getAllGroupsAdmin()]);
      setReports(repData);
      setGroups(grpData);
      freshList.markUpdated();
    } catch {
      toast.error("Failed to load reports and link health data");
    } finally {
      setLoading(false);
    }
  };

  const freshList = useFreshList(loadData);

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
    const nextStatus =
      (group.linkStatus || "active").toLowerCase() === "inactive" ? "active" : "inactive";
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
    if (!group.hidden) {
      setHideReasonInput("Broken or expired invite link reported");
      setHideGroupTarget(group);
      return;
    }
    setUpdatingId(group.id);
    try {
      await toggleGroupHide(group.id, false);
      setGroups((prev) => prev.map((g) => (g.id === group.id ? { ...g, hidden: false } : g)));
      toast.success("Group unhidden");
    } catch {
      toast.error("Failed to update group visibility");
    } finally {
      setUpdatingId(null);
    }
  };

  const confirmHideGroup = async () => {
    if (!hideGroupTarget) return;
    const cleanReason = hideReasonInput.trim();
    if (cleanReason.length < 10) {
      toast.error("Please provide a moderation reason of at least 10 characters.");
      return;
    }
    const target = hideGroupTarget;
    setUpdatingId(target.id);
    try {
      await toggleGroupHide(target.id, true, cleanReason);
      setGroups((prev) => prev.map((g) => (g.id === target.id ? { ...g, hidden: true } : g)));
      toast.success("Group hidden and submitter notified");
      setHideGroupTarget(null);
      setHideReasonInput("");
    } catch (err: any) {
      toast.error(err?.message || "Failed to hide group");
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
      escapeCsvCell(r.id),
      escapeCsvCell(r.groupId),
      escapeCsvCell((r as any).groupTitle || (r as any).groupName || ""),
      escapeCsvCell(r.reason || ""),
      escapeCsvCell((r as any).reporterEmail || (r as any).userEmail || ""),
      escapeCsvCell(r.status),
      escapeCsvCell(
        r.createdAt
          ? new Date(
              (r.createdAt as any)?.toDate
                ? (r.createdAt as any).toDate()
                : (r.createdAt as any)?.seconds
                ? (r.createdAt as any).seconds * 1000
                : (r.createdAt as any)
            ).toISOString()
          : ""
      ),
    ]);

    const csvContent = [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.join(","))].join("\n");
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
  const totalBrokenCount = groups.filter(
    (g) => (g.linkStatus || "active").toLowerCase() === "inactive"
  ).length;

  const brokenGroups = groups.filter((g) => {
    if ((g.linkStatus || "active").toLowerCase() !== "inactive") return false;
    if (linkSearch) {
      return (
        g.name.toLowerCase().includes(linkSearch.toLowerCase()) ||
        g.platform.toLowerCase().includes(linkSearch.toLowerCase())
      );
    }
    return true;
  });

  const pagedReports = paginateItems(filteredReports, reportsPage, DEFAULT_ADMIN_PAGE_SIZE);
  const pagedBroken = paginateItems(brokenGroups, brokenPage, DEFAULT_ADMIN_PAGE_SIZE);

  return (
    <AdminShell
      title="Reports & Link Health"
      subtitle="Audit user abuse reports and monitor community invite link status."
      icon={ShieldAlert}
      activeTab="reports"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ListFreshnessBar
            lastUpdatedAt={freshList.lastUpdatedAt}
            refreshing={loading || freshList.refreshing}
            onRefresh={() => void freshList.triggerRefresh(true)}
          />
          <AdminActionButton
            variant="secondary"
            icon={Download}
            onClick={handleExportReportsCSV}
          >
            Export Reports CSV
          </AdminActionButton>
        </div>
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
              {pagedReports.items.map((report, idx) => (
                <AdminRow key={report.id}>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        title="Sr. No."
                        className="text-xs font-mono text-muted-foreground tabular-nums"
                      >
                        #{formatSerialNumber(pagedReports.page, pagedReports.pageSize, idx)}
                      </span>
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
                      aria-label="View Group Page"
                    >
                      <Eye className="w-4 h-4" />
                    </Link>

                    <AdminRowActions
                      rowLabel={`report ${report.id}`}
                      primary={[
                        ...(report.status !== "reviewed"
                          ? [
                              {
                                id: "review",
                                label: "Mark Reviewed",
                                icon: CheckCircle2,
                                variant: "success-ghost" as const,
                                onClick: () => handleStatus(report.id, "reviewed"),
                              },
                            ]
                          : []),
                        ...(report.status !== "dismissed"
                          ? [
                              {
                                id: "dismiss",
                                label: "Dismiss",
                                icon: XCircle,
                                variant: "secondary" as const,
                                showLabelOnPrimary: true,
                                onClick: () => handleStatus(report.id, "dismissed"),
                              },
                            ]
                          : []),
                      ]}
                      more={[
                        {
                          id: "delete",
                          label: "Delete Report",
                          icon: Trash2,
                          variant: "danger-ghost",
                          destructive: true,
                          confirmTitle: "Delete Report?",
                          confirmDescription: "This permanently removes this report record.",
                          onClick: () => handleDelete(report.id),
                        },
                      ]}
                    />
                  </div>
                </AdminRow>
              ))}
            </div>
          )}
          <AdminPagination
            page={pagedReports.page}
            totalPages={pagedReports.totalPages}
            totalItems={pagedReports.totalItems}
            startItem={pagedReports.startItem}
            endItem={pagedReports.endItem}
            onPageChange={setReportsPage}
            itemLabel="reports"
          />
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
              {pagedBroken.items.map((g, idx) => (
                <AdminRow key={g.id}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        title="Sr. No."
                        className="text-xs font-mono text-muted-foreground tabular-nums"
                      >
                        #{formatSerialNumber(pagedBroken.page, pagedBroken.pageSize, idx)}
                      </span>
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
                    {g.joinUrl && isSafePublicUrl(g.joinUrl, false) ? (
                      <a
                        href={g.joinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={adminButtonClasses("secondary", "sm")}
                      >
                        <ExternalLink className="w-4 h-4 shrink-0" />
                        <span>Test Link</span>
                      </a>
                    ) : (
                      <span className="text-xs font-mono text-rose-500">Unsafe URL blocked</span>
                    )}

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
          <AdminPagination
            page={pagedBroken.page}
            totalPages={pagedBroken.totalPages}
            totalItems={pagedBroken.totalItems}
            startItem={pagedBroken.startItem}
            endItem={pagedBroken.endItem}
            onPageChange={setBrokenPage}
            itemLabel="groups"
          />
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

      <AdminModal
        open={Boolean(hideGroupTarget)}
        onClose={() => {
          setHideGroupTarget(null);
          setHideReasonInput("");
        }}
        title="Hide Group from Public Directory"
        icon={EyeOff}
        maxWidthClass="max-w-md"
      >
        {hideGroupTarget && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1">
              <p className="font-semibold text-foreground">{hideGroupTarget.name}</p>
              <p className="text-muted-foreground">{hideGroupTarget.platform}</p>
            </div>
            <AdminField
              label="Moderation Reason (Required, min 10 chars)"
              helper={`${hideReasonInput.trim().length}/10 minimum characters`}
            >
              <textarea
                value={hideReasonInput}
                onChange={(e) => setHideReasonInput(e.target.value)}
                rows={3}
                placeholder="Explain why this listing is being hidden (sent to owner)..."
                className={ADMIN_TEXTAREA_CLASS}
              />
            </AdminField>
            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => {
                  setHideGroupTarget(null);
                  setHideReasonInput("");
                }}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="primary"
                loading={updatingId === hideGroupTarget.id}
                disabled={hideReasonInput.trim().length < 10}
                onClick={confirmHideGroup}
              >
                Confirm Hide
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>
    </AdminShell>
  );
}
