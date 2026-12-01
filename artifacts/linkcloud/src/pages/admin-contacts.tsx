import { useState, useEffect, useCallback } from "react";
import {
  getContactMessages,
  updateContactMessage,
  deleteContactMessage,
  getComplaints,
  updateComplaintStatus,
  deleteComplaint,
} from "@/lib/firestore";
import type { ContactMessage, Complaint } from "@/lib/types";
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
  ADMIN_SELECT_CLASS,
  adminButtonClasses,
} from "@/components/admin/AdminConsoleUI";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import {
  MessageSquare,
  Mail,
  Phone,
  CheckCircle2,
  Trash2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

type ContactFilter = "unread" | "read" | "replied" | "all";
type ComplaintFilter = "pending" | "investigating" | "resolved" | "dismissed" | "all";

const CONTACT_EMPTY_COPY: Record<ContactFilter, string> = {
  unread: "No unread contact messages found.",
  read: "No read contact messages found.",
  replied: "No replied contact messages found.",
  all: "No contact messages found.",
};

const COMPLAINT_EMPTY_COPY: Record<ComplaintFilter, string> = {
  pending: "No pending official complaints found.",
  investigating: "No investigating official complaints found.",
  resolved: "No resolved official complaints found.",
  dismissed: "No dismissed official complaints found.",
  all: "No official complaints found.",
};

export default function AdminContacts() {
  const [activeTab, setActiveTab] = useState<"contacts" | "complaints">("contacts");
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [contactFilter, setContactFilter] = useState<ContactFilter>("all");
  const [complaintFilter, setComplaintFilter] = useState<ComplaintFilter>("all");
  const [deleteConfirm, setDeleteConfirm] = useState<{
    id: string;
    type: "message" | "complaint";
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [msgs, comps] = await Promise.all([getContactMessages(), getComplaints()]);
      setMessages(msgs);
      setComplaints(comps);
    } catch {
      toast.error("Failed to load records");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleStatusMsg = async (id: string, status: ContactMessage["status"]) => {
    try {
      await updateContactMessage(id, status);
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, status } : m)));
      toast.success(`Marked message as ${status}`);
    } catch {
      toast.error("Failed to update message");
    }
  };

  const handleDeleteMsg = (id: string) => {
    setDeleteConfirm({ id, type: "message" });
  };

  const handleStatusComp = async (id: string, status: Complaint["status"]) => {
    try {
      await updateComplaintStatus(id, status);
      setComplaints((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
      toast.success(`Complaint status updated to ${status}`);
    } catch {
      toast.error("Failed to update complaint");
    }
  };

  const handleDeleteComp = (id: string) => {
    setDeleteConfirm({ id, type: "complaint" });
  };

  const confirmDeleteAction = async () => {
    if (!deleteConfirm) return;
    const { id, type } = deleteConfirm;
    try {
      if (type === "message") {
        await deleteContactMessage(id);
        setMessages((prev) => prev.filter((m) => m.id !== id));
        toast.success("Message deleted");
      } else {
        await deleteComplaint(id);
        setComplaints((prev) => prev.filter((c) => c.id !== id));
        toast.success("Complaint deleted");
      }
      setDeleteConfirm(null);
    } catch {
      toast.error(`Failed to delete ${type}`);
    }
  };

  const filteredMessages = messages.filter(
    (m) => contactFilter === "all" || m.status === contactFilter
  );
  const filteredComplaints = complaints.filter(
    (c) => complaintFilter === "all" || c.status === complaintFilter
  );
  const unreadCount = messages.filter((m) => m.status === "unread").length;

  return (
    <AdminShell
      title="Inbox & Grievance Console"
      subtitle="Review inquiries submitted via Contact Webmaster and official grievance forms."
      icon={MessageSquare}
      activeTab="contacts"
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
      navStats={{ unreadContacts: unreadCount }}
    >
      <AdminSubTabs
        activeKey={activeTab}
        onSelect={(next) => setActiveTab(next)}
        items={[
          {
            key: "contacts",
            label: "Contact Messages",
            count: messages.length,
            icon: MessageSquare,
          },
          {
            key: "complaints",
            label: "Official Complaints",
            count: complaints.length,
            icon: AlertCircle,
          },
        ]}
      />

      {activeTab === "contacts" ? (
        <AdminCard className="space-y-4">
          <AdminFilterPills
            activeKey={contactFilter}
            onSelect={setContactFilter}
            items={[
              {
                key: "unread",
                label: "Unread",
                count: messages.filter((m) => m.status === "unread").length,
              },
              {
                key: "read",
                label: "Read",
                count: messages.filter((m) => m.status === "read").length,
              },
              {
                key: "replied",
                label: "Replied",
                count: messages.filter((m) => m.status === "replied").length,
              },
              { key: "all", label: "All", count: messages.length },
            ]}
          />

          {loading ? (
            <AdminLoadingBox label="Loading contact messages..." />
          ) : filteredMessages.length === 0 ? (
            <AdminEmptyState
              icon={MessageSquare}
              message={CONTACT_EMPTY_COPY[contactFilter]}
            />
          ) : (
            <div className="space-y-3">
              {filteredMessages.map((msg) => (
                <AdminRow key={msg.id} highlighted={msg.status === "unread"}>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <AdminBadge
                        variant={
                          msg.status === "unread"
                            ? "primary"
                            : msg.status === "replied"
                            ? "success"
                            : "neutral"
                        }
                      >
                        {msg.status}
                      </AdminBadge>
                      <span className="text-sm font-semibold text-foreground">{msg.subject}</span>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Mail className="w-4 h-4 text-primary shrink-0" />
                        <span>
                          {msg.name} ({msg.email})
                        </span>
                      </span>
                      {msg.phone ? (
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>{msg.phone}</span>
                        </span>
                      ) : null}
                    </div>

                    <p className="text-sm text-foreground bg-muted/40 border border-border rounded-lg p-3 whitespace-pre-wrap leading-relaxed">
                      {msg.message}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
                    {msg.status === "unread" ? (
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={() => handleStatusMsg(msg.id, "read")}
                      >
                        Mark Read
                      </AdminActionButton>
                    ) : null}

                    {msg.status !== "replied" ? (
                      <AdminActionButton
                        variant="success-ghost"
                        size="icon"
                        icon={CheckCircle2}
                        onClick={() => handleStatusMsg(msg.id, "replied")}
                        title="Mark replied"
                        aria-label="Mark replied"
                      />
                    ) : null}

                    <a
                      href={`mailto:${msg.email}?subject=Re: ${msg.subject}`}
                      className={adminButtonClasses("primary", "sm")}
                    >
                      Reply
                    </a>

                    <AdminActionButton
                      variant="danger-ghost"
                      size="icon"
                      icon={Trash2}
                      onClick={() => handleDeleteMsg(msg.id)}
                      title="Delete message"
                      aria-label="Delete message"
                    />
                  </div>
                </AdminRow>
              ))}
            </div>
          )}
        </AdminCard>
      ) : (
        <AdminCard className="space-y-4">
          <AdminFilterPills
            activeKey={complaintFilter}
            onSelect={setComplaintFilter}
            items={[
              {
                key: "pending",
                label: "Pending",
                count: complaints.filter((c) => c.status === "pending").length,
              },
              {
                key: "investigating",
                label: "Investigating",
                count: complaints.filter((c) => c.status === "investigating").length,
              },
              {
                key: "resolved",
                label: "Resolved",
                count: complaints.filter((c) => c.status === "resolved").length,
              },
              {
                key: "dismissed",
                label: "Dismissed",
                count: complaints.filter((c) => c.status === "dismissed").length,
              },
              { key: "all", label: "All", count: complaints.length },
            ]}
          />

          {loading ? (
            <AdminLoadingBox label="Loading official complaints..." />
          ) : filteredComplaints.length === 0 ? (
            <AdminEmptyState
              icon={AlertCircle}
              message={COMPLAINT_EMPTY_COPY[complaintFilter]}
            />
          ) : (
            <div className="space-y-3">
              {filteredComplaints.map((comp) => (
                <AdminRow key={comp.id} highlighted={comp.status === "pending"}>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <AdminBadge
                        variant={
                          comp.status === "pending"
                            ? "danger"
                            : comp.status === "investigating"
                            ? "warning"
                            : comp.status === "resolved"
                            ? "success"
                            : "neutral"
                        }
                      >
                        {comp.status}
                      </AdminBadge>
                      <span className="text-sm font-semibold text-foreground">{comp.subject}</span>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Mail className="w-4 h-4 text-primary shrink-0" />
                        <span>
                          {comp.name} ({comp.email})
                        </span>
                      </span>
                      {comp.phone ? (
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>{comp.phone}</span>
                        </span>
                      ) : null}
                    </div>

                    <p className="text-sm text-foreground bg-muted/40 border border-border rounded-lg p-3 whitespace-pre-wrap leading-relaxed">
                      {comp.message}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
                    <select
                      value={comp.status}
                      onChange={(e) =>
                        handleStatusComp(comp.id, e.target.value as Complaint["status"])
                      }
                      aria-label="Update complaint status"
                      className={`${ADMIN_SELECT_CLASS} w-auto h-9 text-xs font-semibold`}
                    >
                      <option value="pending">Pending</option>
                      <option value="investigating">Investigating</option>
                      <option value="resolved">Resolved</option>
                      <option value="dismissed">Dismissed</option>
                    </select>

                    <a
                      href={`mailto:${comp.email}?subject=Re: Complaint - ${comp.subject}`}
                      className={adminButtonClasses("primary", "sm")}
                    >
                      Respond
                    </a>

                    <AdminActionButton
                      variant="danger-ghost"
                      size="icon"
                      icon={Trash2}
                      onClick={() => handleDeleteComp(comp.id)}
                      title="Delete complaint"
                      aria-label="Delete complaint"
                    />
                  </div>
                </AdminRow>
              ))}
            </div>
          )}
        </AdminCard>
      )}

      <ConfirmDialog
        open={!!deleteConfirm}
        onOpenChange={(open) => !open && setDeleteConfirm(null)}
        title={deleteConfirm?.type === "message" ? "Delete Contact Message" : "Delete Complaint Record"}
        description={`Are you sure you want to permanently delete this ${
          deleteConfirm?.type || "record"
        }? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        variant="destructive"
        onConfirm={confirmDeleteAction}
      />
    </AdminShell>
  );
}
