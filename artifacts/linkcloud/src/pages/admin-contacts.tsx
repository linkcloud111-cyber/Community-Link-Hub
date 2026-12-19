import { useState, useEffect, useCallback } from "react";
import {
  getContactMessages,
  updateContactMessage,
  deleteContactMessage,
  getComplaints,
  updateComplaintStatus,
  deleteComplaint,
  sendContactOrComplaintReply,
} from "@/lib/firestore";
import { formatIndianMobileDisplay } from "@/lib/utils";
import type { ContactMessage, Complaint } from "@/lib/types";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminRowActions } from "@/components/admin/AdminRowActions";
import {
  AdminActionButton,
  AdminCard,
  AdminSubTabs,
  AdminFilterPills,
  AdminRow,
  AdminEmptyState,
  AdminBadge,
  AdminField,
  AdminModal,
  AdminLoadingBox,
  AdminPagination,
  ADMIN_SELECT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  adminButtonClasses,
} from "@/components/admin/AdminConsoleUI";
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  formatSerialNumber,
  paginateItems,
} from "@/lib/counting";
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
  Send,
  ExternalLink,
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
  const [messagesPage, setMessagesPage] = useState(1);
  const [complaintsPage, setComplaintsPage] = useState(1);

  useEffect(() => {
    setMessagesPage(1);
  }, [contactFilter, activeTab]);

  useEffect(() => {
    setComplaintsPage(1);
  }, [complaintFilter, activeTab]);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    id: string;
    type: "message" | "complaint";
  } | null>(null);
  const [replyTarget, setReplyTarget] = useState<{
    recordType: "contact" | "complaint";
    id: string;
    email: string;
    name: string;
    subject: string;
    originalMessage: string;
    currentStatus: string;
  } | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replyNextStatus, setReplyNextStatus] = useState("replied");
  const [sendingReply, setSendingReply] = useState(false);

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

  const openReplyModal = (target: {
    recordType: "contact" | "complaint";
    id: string;
    email: string;
    name: string;
    subject: string;
    originalMessage: string;
    currentStatus: string;
  }) => {
    setReplyTarget(target);
    setReplyBody("");
    setReplyNextStatus(target.recordType === "contact" ? "replied" : "resolved");
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget) return;
    if (replyBody.trim().length < 5) {
      toast.error("Please enter a response of at least 5 characters.");
      return;
    }
    setSendingReply(true);
    try {
      const result = await sendContactOrComplaintReply({
        recordType: replyTarget.recordType,
        id: replyTarget.id,
        email: replyTarget.email,
        recipientName: replyTarget.name,
        subject: replyTarget.subject,
        replyMessage: replyBody.trim(),
        nextStatus: replyNextStatus,
      });

      if (replyTarget.recordType === "contact") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === replyTarget.id ? { ...m, status: replyNextStatus as ContactMessage["status"] } : m
          )
        );
      } else {
        setComplaints((prev) =>
          prev.map((c) =>
            c.id === replyTarget.id ? { ...c, status: replyNextStatus as Complaint["status"] } : c
          )
        );
      }

      if (result.emailResult.sent) {
        toast.success(
          `Reply emailed to ${replyTarget.email}${result.inAppSent ? " and delivered in-app" : ""}.`
        );
      } else if (result.emailResult.skipped) {
        toast.success(
          `Reply saved (${result.emailResult.reason === "not_configured" ? "email provider not configured" : "email skipped by user preferences"}${result.inAppSent ? "; in-app alert sent" : ""}).`
        );
      } else {
        toast.warning(
          `Status updated, though email dispatch failed: ${result.emailResult.error || "Unknown error"}`
        );
      }
      setReplyTarget(null);
      setReplyBody("");
    } catch (err: any) {
      toast.error(err?.message || "Failed to send response.");
    } finally {
      setSendingReply(false);
    }
  };

  const filteredMessages = messages.filter(
    (m) => contactFilter === "all" || m.status === contactFilter
  );
  const filteredComplaints = complaints.filter(
    (c) => complaintFilter === "all" || c.status === complaintFilter
  );
  const unreadCount = messages.filter((m) => m.status === "unread").length;
  const pagedMessages = paginateItems(filteredMessages, messagesPage, DEFAULT_ADMIN_PAGE_SIZE);
  const pagedComplaints = paginateItems(filteredComplaints, complaintsPage, DEFAULT_ADMIN_PAGE_SIZE);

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
              {pagedMessages.items.map((msg, idx) => (
                <AdminRow key={msg.id} highlighted={msg.status === "unread"}>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        title="Sr. No."
                        className="text-xs font-mono text-muted-foreground tabular-nums"
                      >
                        #{formatSerialNumber(pagedMessages.page, pagedMessages.pageSize, idx)}
                      </span>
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
                          <span>{formatIndianMobileDisplay(msg.phone)}</span>
                        </span>
                      ) : null}
                    </div>

                    <p className="text-sm text-foreground bg-muted/40 border border-border rounded-lg p-3 whitespace-pre-wrap leading-relaxed">
                      {msg.message}
                    </p>
                  </div>

                  <AdminRowActions
                    rowLabel={msg.name || msg.email}
                    primary={[
                      {
                        id: "reply",
                        label: "Reply",
                        icon: Send,
                        variant: "primary",
                        showLabelOnPrimary: true,
                        onClick: () =>
                          openReplyModal({
                            recordType: "contact",
                            id: msg.id,
                            email: msg.email,
                            name: msg.name,
                            subject: msg.subject,
                            originalMessage: msg.message,
                            currentStatus: msg.status,
                          }),
                      },
                      ...(msg.status === "unread"
                        ? [
                            {
                              id: "mark-read",
                              label: "Mark Read",
                              icon: CheckCircle2,
                              variant: "secondary" as const,
                              onClick: () => handleStatusMsg(msg.id, "read"),
                            },
                          ]
                        : []),
                    ]}
                    more={[
                      ...(msg.status !== "replied"
                        ? [
                            {
                              id: "mark-replied",
                              label: "Mark Replied",
                              icon: CheckCircle2,
                              variant: "success-ghost" as const,
                              onClick: () => handleStatusMsg(msg.id, "replied"),
                            },
                          ]
                        : []),
                      {
                        id: "delete",
                        label: "Delete Message",
                        icon: Trash2,
                        variant: "danger-ghost",
                        destructive: true,
                        confirmTitle: "Delete Contact Message?",
                        confirmDescription: "This permanently deletes this message from the inbox.",
                        onClick: () => handleDeleteMsg(msg.id),
                      },
                    ]}
                  />
                </AdminRow>
              ))}
            </div>
          )}
          <AdminPagination
            page={pagedMessages.page}
            totalPages={pagedMessages.totalPages}
            totalItems={pagedMessages.totalItems}
            startItem={pagedMessages.startItem}
            endItem={pagedMessages.endItem}
            onPageChange={setMessagesPage}
            itemLabel="messages"
          />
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
              {pagedComplaints.items.map((comp, idx) => (
                <AdminRow key={comp.id} highlighted={comp.status === "pending"}>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        title="Sr. No."
                        className="text-xs font-mono text-muted-foreground tabular-nums"
                      >
                        #{formatSerialNumber(pagedComplaints.page, pagedComplaints.pageSize, idx)}
                      </span>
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
                          <span>{formatIndianMobileDisplay(comp.phone)}</span>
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

                    <AdminRowActions
                      rowLabel={comp.name || comp.email}
                      primary={[
                        {
                          id: "respond",
                          label: "Respond",
                          icon: Send,
                          variant: "primary",
                          showLabelOnPrimary: true,
                          onClick: () =>
                            openReplyModal({
                              recordType: "complaint",
                              id: comp.id,
                              email: comp.email,
                              name: comp.name,
                              subject: comp.subject,
                              originalMessage: comp.message,
                              currentStatus: comp.status,
                            }),
                        },
                      ]}
                      more={[
                        {
                          id: "delete",
                          label: "Delete Complaint",
                          icon: Trash2,
                          variant: "danger-ghost",
                          destructive: true,
                          confirmTitle: "Delete Complaint?",
                          confirmDescription: "This permanently removes this grievance record.",
                          onClick: () => handleDeleteComp(comp.id),
                        },
                      ]}
                    />
                  </div>
                </AdminRow>
              ))}
            </div>
          )}
          <AdminPagination
            page={pagedComplaints.page}
            totalPages={pagedComplaints.totalPages}
            totalItems={pagedComplaints.totalItems}
            startItem={pagedComplaints.startItem}
            endItem={pagedComplaints.endItem}
            onPageChange={setComplaintsPage}
            itemLabel="complaints"
          />
        </AdminCard>
      )}

      <AdminModal
        open={!!replyTarget}
        onClose={() => !sendingReply && setReplyTarget(null)}
        title={replyTarget?.recordType === "complaint" ? "Respond to Official Complaint" : "Reply to Contact Inquiry"}
        icon={Mail}
      >
        {replyTarget ? (
          <form onSubmit={handleSendReply} className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold text-foreground">{replyTarget.name}</span>
                <span className="font-mono text-muted-foreground">{replyTarget.email}</span>
              </div>
              <p className="font-medium text-foreground">{replyTarget.subject}</p>
              <p className="text-muted-foreground line-clamp-3 whitespace-pre-wrap">
                {replyTarget.originalMessage}
              </p>
            </div>

            {replyTarget.recordType === "complaint" ? (
              <AdminField label="Update Complaint Status After Response">
                <select
                  value={replyNextStatus}
                  onChange={(e) => setReplyNextStatus(e.target.value)}
                  className={ADMIN_SELECT_CLASS}
                >
                  <option value="investigating">Investigating</option>
                  <option value="resolved">Resolved</option>
                  <option value="dismissed">Dismissed</option>
                </select>
              </AdminField>
            ) : null}

            <AdminField
              label="Response Message"
              helper="Dispatched via transactional email (if enabled) and recorded in the sender's in-app inbox if registered."
            >
              <textarea
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a clear, helpful response..."
                className={ADMIN_TEXTAREA_CLASS}
                rows={4}
                required
              />
            </AdminField>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <a
                href={`mailto:${replyTarget.email}?subject=Re: ${encodeURIComponent(replyTarget.subject)}`}
                className={adminButtonClasses("secondary", "sm")}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Mail App</span>
              </a>

              <div className="flex items-center gap-2">
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setReplyTarget(null)}
                  disabled={sendingReply}
                >
                  Cancel
                </AdminActionButton>
                <AdminActionButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  icon={Send}
                  loading={sendingReply}
                >
                  Send Reply
                </AdminActionButton>
              </div>
            </div>
          </form>
        ) : null}
      </AdminModal>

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
