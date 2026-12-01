import { useState, useEffect } from "react";
import {
  broadcastAnnouncement,
  sendUserNotification,
  getAllNotificationsAdmin,
  deleteNotificationAdmin,
  getAllUsers,
} from "@/lib/firestore";
import type { Notification, UserProfile } from "@/lib/types";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  AdminActionButton,
  AdminCard,
  AdminCardTitle,
  AdminField,
  AdminRow,
  AdminEmptyState,
  AdminBadge,
  AdminLoadingBox,
  ADMIN_INPUT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  ADMIN_SELECT_CLASS,
} from "@/components/admin/AdminConsoleUI";
import { toast } from "sonner";
import { Bell, Send, Trash2, User, Megaphone, RefreshCw } from "lucide-react";

export default function AdminNotifications() {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  // Broadcast Form
  const [broadcastTitle, setBroadcastTitle] = useState("");
  const [broadcastMessage, setBroadcastMessage] = useState("");
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  // Single User Form
  const [selectedUserUid, setSelectedUserUid] = useState("");
  const [userTitle, setUserTitle] = useState("");
  const [userMessage, setUserMessage] = useState("");
  const [sendingUserNotif, setSendingUserNotif] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [uList, nList] = await Promise.all([getAllUsers(), getAllNotificationsAdmin()]);
      setUsers(uList);
      setNotifications(nList);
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
      await sendUserNotification(selectedUserUid, userTitle, userMessage, "system");
      toast.success("Direct user notification sent");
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

  return (
    <AdminShell
      title="Notifications & Broadcast Center"
      subtitle="Send site-wide announcements or direct inbox alerts to registered users."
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
                    {u.displayName || "User"} ({u.email || u.phone})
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
    </AdminShell>
  );
}
