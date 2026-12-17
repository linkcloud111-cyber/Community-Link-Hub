import { useState, useEffect } from "react";
import {
  broadcastAnnouncement,
  sendUserNotification,
  getAllNotificationsAdmin,
  deleteNotificationAdmin,
  getAllUsers,
  getMailLogsAdmin,
  sendAdminTransactionalEmail,
} from "@/lib/firestore";
import { formatIndianMobileDisplay } from "@/lib/utils";
import type { Notification, UserProfile, MailLog } from "@/lib/types";
import { AdminShell } from "@/components/admin/AdminShell";
import { auth } from "@/lib/firebase";
import { MAIL_MAX_ATTEMPTS } from "@/lib/auth-policy";
import {
  AdminActionButton,
  AdminCard,
  AdminCardTitle,
  AdminField,
  AdminSubTabs,
  AdminFilterPills,
  AdminRow,
  AdminStatCard,
  AdminEmptyState,
  AdminBadge,
  AdminLoadingBox,
  ADMIN_INPUT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  ADMIN_SELECT_CLASS,
} from "@/components/admin/AdminConsoleUI";
import EmailTemplatesStudio from "@/components/admin/EmailTemplatesStudio";
import { toast } from "sonner";
import {
  Bell,
  Send,
  Trash2,
  User,
  Megaphone,
  RefreshCw,
  Mail,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  RotateCw,
  Loader2,
  Ban,
} from "lucide-react";

type NotificationTab = "dispatch" | "mail_logs" | "templates";
type MailLogFilter =
  | "all"
  | "queued"
  | "processing"
  | "retry"
  | "sent"
  | "failed"
  | "disabled"
  | "skipped";

function matchesMailFilter(status: string, filter: MailLogFilter): boolean {
  if (filter === "all") return true;
  if (filter === "sent") return status === "sent" || status === "delivered" || status === "accepted";
  if (filter === "failed") return status === "failed" || status === "bounced" || status === "blocked";
  if (filter === "disabled") return status === "disabled";
  if (filter === "skipped") return status === "skipped" || status === "skipped_quota";
  return status === filter;
}

function formatMailTimestamp(raw: any): string {
  if (!raw) return "Unknown time";
  try {
    const ms =
      typeof raw === "string"
        ? Date.parse(raw)
        : typeof raw?.toMillis === "function"
        ? raw.toMillis()
        : typeof raw === "number"
        ? raw
        : NaN;
    if (isNaN(ms)) return String(raw);
    return new Date(ms).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Unknown time";
  }
}

export default function AdminNotifications() {
  const [activeTab, setActiveTab] = useState<NotificationTab>("dispatch");
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [mailLogs, setMailLogs] = useState<MailLog[]>([]);
  const [mailFilter, setMailFilter] = useState<MailLogFilter>("all");
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryingQueue, setRetryingQueue] = useState(false);

  // Broadcast Form
  const [broadcastTitle, setBroadcastTitle] = useState("");
  const [broadcastMessage, setBroadcastMessage] = useState("");
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  // Single User Form
  const [selectedUserUid, setSelectedUserUid] = useState("");
  const [userTitle, setUserTitle] = useState("");
  const [userMessage, setUserMessage] = useState("");
  const [alsoEmailUser, setAlsoEmailUser] = useState(true);
  const [sendingUserNotif, setSendingUserNotif] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [uList, nList, mList] = await Promise.all([
        getAllUsers(),
        getAllNotificationsAdmin(),
        getMailLogsAdmin(150),
      ]);
      setUsers(uList);
      setNotifications(nList);
      setMailLogs(mList);
    } catch {
      toast.error("Failed to load notifications data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastMessage.trim()) return;
    setSendingBroadcast(true);
    try {
      await broadcastAnnouncement(broadcastTitle, broadcastMessage);
      toast.success(
        `Broadcast announcement dispatched to all ${users.length} registered ${users.length === 1 ? "user" : "users"}`
      );
      setBroadcastTitle("");
      setBroadcastMessage("");
      await loadData();
    } catch {
      toast.error("Failed to send broadcast announcement");
    } finally {
      setSendingBroadcast(false);
    }
  };

  const handleSendUserNotif = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserUid || !userTitle.trim() || !userMessage.trim()) {
      toast.error("Please fill in all fields");
      return;
    }
    setSendingUserNotif(true);
    try {
      await sendUserNotification(selectedUserUid, userTitle.trim(), userMessage.trim(), "system");
      if (alsoEmailUser) {
        const mailRes = await sendAdminTransactionalEmail({
          event: "announcement_notice",
          uid: selectedUserUid,
          announcementTitle: userTitle.trim(),
          announcementMessage: userMessage.trim(),
        });
        if (mailRes.sent) {
          toast.success("Direct notification sent to inbox and email");
        } else if (mailRes.skipped) {
          toast.success("Direct in-app notification sent (email skipped per preference or configuration)");
        } else {
          toast.warning(`In-app notification sent; email failed: ${mailRes.error || "Delivery error"}`);
        }
      } else {
        toast.success("Direct user notification sent");
      }
      setUserTitle("");
      setUserMessage("");
      setSelectedUserUid("");
      await loadData();
    } catch {
      toast.error("Failed to send notification");
    } finally {
      setSendingUserNotif(false);
    }
  };

  const handleDeleteNotification = async (id: string) => {
    try {
      await deleteNotificationAdmin(id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      toast.success("Notification record removed");
    } catch {
      toast.error("Failed to delete notification");
    }
  };

  const handleRetryMail = async (mailLogId?: string) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      toast.error("Webmaster authentication session missing.");
      return;
    }
    if (mailLogId) {
      setRetryingId(mailLogId);
    } else {
      setRetryingQueue(true);
    }
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch("/api/admin/mail/retry", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(mailLogId ? { mailLogId } : {}),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.success) {
        throw new Error(payload?.error || `Retry request failed (${res.status}).`);
      }
      if (mailLogId) {
        toast.success("Retry attempt processed for email log entry.");
      } else {
        toast.success(
          `Retry queue processed (${Number(payload.sent || payload.processed || 0)} updated).`
        );
      }
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to retry transactional email.");
    } finally {
      setRetryingId(null);
      setRetryingQueue(false);
    }
  };

  const mailCounts = {
    queued: mailLogs.filter((m) => matchesMailFilter(m.status, "queued")).length,
    processing: mailLogs.filter((m) => matchesMailFilter(m.status, "processing")).length,
    retry: mailLogs.filter((m) => matchesMailFilter(m.status, "retry")).length,
    sent: mailLogs.filter((m) => matchesMailFilter(m.status, "sent")).length,
    failed: mailLogs.filter((m) => matchesMailFilter(m.status, "failed")).length,
    disabled: mailLogs.filter((m) => matchesMailFilter(m.status, "disabled")).length,
    skipped: mailLogs.filter((m) => matchesMailFilter(m.status, "skipped")).length,
  };

  const filteredMailLogs = mailLogs.filter((entry) =>
    matchesMailFilter(entry.status, mailFilter)
  );

  return (
    <AdminShell
      title="Notifications & Broadcast Center"
      subtitle="Send site-wide announcements, direct inbox alerts, and inspect transactional email delivery logs."
      icon={Bell}
      activeTab="notifications"
      actions={
        <AdminActionButton
          variant="secondary"
          icon={RefreshCw}
          onClick={loadData}
          loading={loading}
        >
          Refresh Data
        </AdminActionButton>
      }
    >
      <AdminSubTabs
        activeKey={activeTab}
        onSelect={setActiveTab}
        items={[
          {
            key: "dispatch",
            label: "In-App Alerts & Broadcasts",
            count: notifications.length,
            icon: Bell,
          },
          {
            key: "mail_logs",
            label: "Transactional Mail Log",
            count: mailLogs.length,
            icon: Mail,
          },
          {
            key: "templates",
            label: "Email Templates",
            count: 11,
            icon: FileText,
          },
        ]}
      />

      {activeTab === "templates" ? (
        <EmailTemplatesStudio />
      ) : activeTab === "dispatch" ? (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Broadcast Form */}
            <AdminCard>
              <form onSubmit={handleSendBroadcast} className="space-y-4">
                <AdminCardTitle
                  icon={Megaphone}
                  title="Broadcast Site-Wide Announcement"
                  helper={
                    <>
                      This message will be delivered to the notification bell inboxes of all{" "}
                      <strong>{users.length}</strong>{" "}
                      registered {users.length === 1 ? "user" : "users"}.
                    </>
                  }
                />

                <AdminField label="Announcement Title">
                  <input
                    value={broadcastTitle}
                    onChange={(e) => setBroadcastTitle(e.target.value)}
                    placeholder="e.g. Site Maintenance Update or New Platform Addition"
                    className={ADMIN_INPUT_CLASS}
                    required
                  />
                </AdminField>

                <AdminField label="Announcement Content">
                  <textarea
                    value={broadcastMessage}
                    onChange={(e) => setBroadcastMessage(e.target.value)}
                    placeholder="Write clear announcement instructions..."
                    className={ADMIN_TEXTAREA_CLASS}
                    required
                  />
                </AdminField>

                <AdminActionButton
                  type="submit"
                  variant="primary"
                  size="submit"
                  icon={Send}
                  loading={sendingBroadcast}
                >
                  Broadcast to All Users
                </AdminActionButton>
              </form>
            </AdminCard>

            {/* Direct User Notification Form */}
            <AdminCard>
              <form onSubmit={handleSendUserNotif} className="space-y-4">
                <AdminCardTitle
                  icon={User}
                  title="Send Direct User Alert"
                  helper="Target a specific registered account by name or email address."
                />

                <AdminField label="Select Recipient Account">
                  <select
                    value={selectedUserUid}
                    onChange={(e) => setSelectedUserUid(e.target.value)}
                    className={ADMIN_SELECT_CLASS}
                    required
                  >
                    <option value="">-- Choose User Account --</option>
                    {users.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName || "User"} ({u.email || formatIndianMobileDisplay(u.phone)})
                      </option>
                    ))}
                  </select>
                </AdminField>

                <AdminField label="Notification Title">
                  <input
                    value={userTitle}
                    onChange={(e) => setUserTitle(e.target.value)}
                    placeholder="e.g. Account Notice or Group Resubmission Update"
                    className={ADMIN_INPUT_CLASS}
                    required
                  />
                </AdminField>

                <AdminField label="Notification Message">
                  <textarea
                    value={userMessage}
                    onChange={(e) => setUserMessage(e.target.value)}
                    placeholder="Write direct message..."
                    className={ADMIN_TEXTAREA_CLASS}
                    required
                  />
                </AdminField>

                <label className="flex items-center gap-2.5 text-xs text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={alsoEmailUser}
                    onChange={(e) => setAlsoEmailUser(e.target.checked)}
                    className="w-4 h-4 rounded border-border accent-primary cursor-pointer"
                  />
                  <span>Also dispatch transactional email (honors user email alert preference)</span>
                </label>

                <AdminActionButton
                  type="submit"
                  variant="primary"
                  size="submit"
                  icon={Send}
                  loading={sendingUserNotif}
                >
                  Send Direct Notification
                </AdminActionButton>
              </form>
            </AdminCard>
          </div>

          {/* Sent Notifications Log */}
          <AdminCard>
            <AdminCardTitle
              icon={Bell}
              title="Sent Notifications Log"
              helper="Most recent site-wide broadcasts and direct user notifications."
              right={<AdminBadge variant="neutral">{notifications.length}</AdminBadge>}
            />

            {loading ? (
              <AdminLoadingBox label="Loading notification history..." />
            ) : notifications.length === 0 ? (
              <AdminEmptyState icon={Bell} message="No notification history recorded yet." />
            ) : (
              <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                {notifications.map((n) => (
                  <AdminRow key={n.id}>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground">{n.title}</span>
                        <AdminBadge variant="primary">{n.type || "system"}</AdminBadge>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">{n.message}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 ml-auto">
                      <AdminActionButton
                        variant="danger-ghost"
                        size="icon"
                        icon={Trash2}
                        onClick={() => handleDeleteNotification(n.id)}
                        title="Delete Notification"
                        aria-label="Delete Notification"
                      />
                    </div>
                  </AdminRow>
                ))}
              </div>
            )}
          </AdminCard>
        </>
      ) : (
        <AdminCard className="space-y-4">
          <AdminCardTitle
            icon={Mail}
            title="Transactional Email Delivery Log"
            helper="Server-recorded delivery outcomes (metadata only; message bodies and provider keys are never stored)."
            right={
              <div className="flex items-center gap-2">
                {mailCounts.retry + mailCounts.queued > 0 && (
                  <AdminActionButton
                    variant="secondary"
                    size="sm"
                    icon={RotateCw}
                    loading={retryingQueue}
                    disabled={retryingQueue || Boolean(retryingId)}
                    onClick={() => void handleRetryMail()}
                  >
                    Process Retry Queue
                  </AdminActionButton>
                )}
                <AdminBadge variant="neutral">{mailLogs.length}</AdminBadge>
              </div>
            }
          />

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <AdminStatCard icon={Clock} label="Queued" value={mailCounts.queued} />
            <AdminStatCard icon={Loader2} label="Processing" value={mailCounts.processing} />
            <AdminStatCard icon={RotateCw} label="Retry" value={mailCounts.retry} tone="warning" />
            <AdminStatCard icon={CheckCircle2} label="Sent" value={mailCounts.sent} tone="success" />
            <AdminStatCard icon={AlertTriangle} label="Failed" value={mailCounts.failed} tone="danger" />
            <AdminStatCard icon={Ban} label="Disabled" value={mailCounts.disabled} />
          </div>

          <AdminFilterPills
            activeKey={mailFilter}
            onSelect={setMailFilter}
            items={[
              { key: "all", label: "All", count: mailLogs.length },
              { key: "queued", label: "Queued", count: mailCounts.queued },
              { key: "processing", label: "Processing", count: mailCounts.processing },
              { key: "retry", label: "Retry", count: mailCounts.retry },
              { key: "sent", label: "Sent", count: mailCounts.sent },
              { key: "failed", label: "Failed", count: mailCounts.failed },
              { key: "disabled", label: "Disabled", count: mailCounts.disabled },
              { key: "skipped", label: "Skipped", count: mailCounts.skipped },
            ]}
          />

          {loading ? (
            <AdminLoadingBox label="Loading transactional mail log..." />
          ) : filteredMailLogs.length === 0 ? (
            <AdminEmptyState
              icon={Mail}
              message="No transactional mail delivery records match this filter."
            />
          ) : (
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {filteredMailLogs.map((entry) => {
                const canRetry =
                  entry.status === "retry" ||
                  entry.status === "failed" ||
                  entry.status === "queued";
                const badgeVariant = matchesMailFilter(entry.status, "sent")
                  ? "success"
                  : matchesMailFilter(entry.status, "failed")
                  ? "danger"
                  : entry.status === "retry"
                  ? "warning"
                  : entry.status === "queued" || entry.status === "processing"
                  ? "primary"
                  : "neutral";
                const maxAttempts = entry.maxAttempts || MAIL_MAX_ATTEMPTS;

                return (
                  <AdminRow key={entry.id}>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <AdminBadge variant={badgeVariant}>{entry.status}</AdminBadge>
                        <AdminBadge variant="neutral">{entry.event}</AdminBadge>
                        {typeof entry.attempts === "number" && (
                          <AdminBadge variant="neutral">
                            {`Attempt ${entry.attempts}/${maxAttempts}`}
                          </AdminBadge>
                        )}
                        {entry.isForced ? (
                          <AdminBadge variant="primary">Forced Security</AdminBadge>
                        ) : null}
                        {entry.recipientMasked ? (
                          <span className="text-xs font-mono text-foreground">
                            {entry.recipientMasked}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {entry.errorSummary
                          ? `Error: ${entry.errorSummary}`
                          : entry.reason
                          ? `Outcome: ${entry.reason}`
                          : "Logged"}
                        {entry.provider ? ` • Provider: ${entry.provider}` : ""}
                        {entry.providerMessageId || entry.resendId
                          ? ` • ID: ${entry.providerMessageId || entry.resendId}`
                          : ""}
                        {entry.nextRetryAt
                          ? ` • Next retry: ${formatMailTimestamp(entry.nextRetryAt)}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 ml-auto">
                      {canRetry && (
                        <AdminActionButton
                          variant="secondary"
                          size="sm"
                          icon={RotateCw}
                          loading={retryingId === entry.id}
                          disabled={retryingQueue || (retryingId !== null && retryingId !== entry.id)}
                          onClick={() => void handleRetryMail(entry.id)}
                        >
                          Retry now
                        </AdminActionButton>
                      )}
                      <span className="text-xs text-muted-foreground font-mono">
                        {formatMailTimestamp(entry.createdAt)}
                      </span>
                    </div>
                  </AdminRow>
                );
              })}
            </div>
          )}
        </AdminCard>
      )}
    </AdminShell>
  );
}
