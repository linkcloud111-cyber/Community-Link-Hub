import { useState, useEffect, useCallback } from "react";
import { useLocation } from "wouter";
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
import {
  COMPLAINT_WORKFLOW_STATUSES,
  MAX_COMPLAINT_NOTES_LENGTH,
  getComplaintStatusLabel,
  isSafeHttpsUrl,
} from "@/lib/group-validation";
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
  ClipboardEdit,
  Link2,
} from "lucide-react";

type ContactFilter = "unread" | "read" | "replied" | "all";
type ComplaintFilter =
  | "new"
  | "in_review"
  | "action_taken"
  | "resolved"
  | "closed_rejected"
  | "all";

const CONTACT_EMPTY_COPY: Record<ContactFilter, string> = {
  unread: "No unread contact messages found.",
  read: "No read contact messages found.",
  replied: "No replied contact messages found.",
  all: "No contact messages found.",
};

const COMPLAINT_EMPTY_COPY: Record<ComplaintFilter, string> = {
  new: "No newly received complaints found.",
  in_review: "No complaints currently in review.",
  action_taken: "No complaints with action taken found.",
  resolved: "No resolved complaints found.",
  closed_rejected: "No closed or rejected complaints found.",
  all: "No official complaints found.",
};

function matchesComplaintFilter(status: string, filter: ComplaintFilter): boolean {
  const s = String(status || "").toLowerCase();
  if (filter === "all") return true;
  if (filter === "new") return s === "received" || s === "pending";
  if (filter === "in_review") {
    return (
      s === "acknowledged" ||
      s === "under_review" ||
      s === "more_info_required" ||
      s === "investigating" ||
      s === "reviewed"
    );
  }
  if (filter === "action_taken") return s === "action_taken";
  if (filter === "resolved") return s === "resolved";
  if (filter === "closed_rejected") {
    return s === "closed" || s === "rejected_with_reason" || s === "dismissed";
  }
  return true;
}

function getComplaintBadgeVariant(
  status: string
): "danger" | "warning" | "primary" | "success" | "neutral" {
  const s = String(status || "").toLowerCase();
  if (s === "received" || s === "pending") return "danger";
  if (s === "more_info_required" || s === "under_review" || s === "investigating") return "warning";
  if (s === "acknowledged" || s === "action_taken") return "primary";
  if (s === "resolved") return "success";
  return "neutral";
}

function formatComplaintTimestamp(ts: any): string {
  try {
    if (!ts) return "";
    const date =
      typeof ts?.toDate === "function"
        ? ts.toDate()
        : typeof ts === "string" || typeof ts === "number"
        ? new Date(ts)
        : null;
    if (!date || Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return "";
  }
}

export default function AdminContacts() {
  const [location] = useLocation();
  const resolveTabFromPath = (path: string): "contacts" | "complaints" =>
    path.includes("/complaints") || path.includes("/grievances") ? "complaints" : "contacts";
  const [activeTab, setActiveTab] = useState<"contacts" | "complaints">(() =>
    resolveTabFromPath(location)
  );
  useEffect(() => {
    setActiveTab(resolveTabFromPath(location));
  }, [location]);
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
  const [reviewTarget, setReviewTarget] = useState<Complaint | null>(null);
  const [reviewStatus, setReviewStatus] = useState<Complaint["status"]>("received");
  const [reviewNotes, setReviewNotes] = useState("");
  const [reviewActionTaken, setReviewActionTaken] = useState("");
  const [savingReview, setSavingReview] = useState(false);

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
      toast.success(`Complaint status updated to ${getComplaintStatusLabel(status)}`);
    } catch {
      toast.error("Failed to update complaint");
    }
  };

  const openReviewModal = (comp: Complaint) => {
    setReviewTarget(comp);
    setReviewStatus(comp.status);
    setReviewNotes(comp.reviewerNotes || "");
    setReviewActionTaken(comp.actionTaken || "");
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setSavingReview(true);
    try {
      await updateComplaintStatus(reviewTarget.id, reviewStatus, {
        reviewerNotes: reviewNotes,
        actionTaken: reviewActionTaken,
      });
      setComplaints((prev) =>
        prev.map((c) =>
          c.id === reviewTarget.id
            ? {
                ...c,
                status: reviewStatus,
                reviewerNotes: reviewNotes.trim(),
                actionTaken: reviewActionTaken.trim(),
              }
            : c
        )
      );
      toast.success("Complaint review updated and logged.");
      setReviewTarget(null);
    } catch (err: any) {
      toast.error(err?.message || "Failed to save complaint review.");
    } finally {
      setSavingReview(false);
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
  const filteredComplaints = complaints.filter((c) =>
    matchesComplaintFilter(c.status, complaintFilter)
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
                key: "new",
                label: "Received",
                count: complaints.filter((c) => matchesComplaintFilter(c.status, "new")).length,
              },
              {
                key: "in_review",
                label: "In Review",
                count: complaints.filter((c) => matchesComplaintFilter(c.status, "in_review")).length,
              },
              {
                key: "action_taken",
                label: "Action Taken",
                count: complaints.filter((c) => matchesComplaintFilter(c.status, "action_taken")).length,
              },
              {
                key: "resolved",
                label: "Resolved",
                count: complaints.filter((c) => matchesComplaintFilter(c.status, "resolved")).length,
              },
              {
                key: "closed_rejected",
                label: "Closed / Rejected",
                count: complaints.filter((c) => matchesComplaintFilter(c.status, "closed_rejected")).length,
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
              {pagedComplaints.items.map((comp, idx) => {
                const safeEvidence = Array.isArray(comp.evidenceLinks)
                  ? comp.evidenceLinks.filter((u) => isSafeHttpsUrl(u))
                  : [];
                const isNew = comp.status === "received" || comp.status === "pending";
                const resolvedDateText = formatComplaintTimestamp(comp.resolvedAt);
                const isLegacyStatus = !COMPLAINT_WORKFLOW_STATUSES.some((s) => s.key === comp.status);

                return (
                  <AdminRow key={comp.id} highlighted={isNew}>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          title="Sr. No."
                          className="text-xs font-mono text-muted-foreground tabular-nums"
                        >
                          #{formatSerialNumber(pagedComplaints.page, pagedComplaints.pageSize, idx)}
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {comp.id}
                        </span>
                        <AdminBadge variant={getComplaintBadgeVariant(comp.status)}>
                          {getComplaintStatusLabel(comp.status)}
                        </AdminBadge>
                        {comp.category ? (
                          <AdminBadge variant="neutral">{comp.category}</AdminBadge>
                        ) : null}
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
                        {resolvedDateText ? (
                          <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                            Closed: {resolvedDateText}
                          </span>
                        ) : null}
                      </div>

                      {comp.listingRef ? (
                        <div className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="font-semibold text-foreground">Listing Ref:</span>
                          {isSafeHttpsUrl(comp.listingRef) ? (
                            <a
                              href={comp.listingRef}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary underline break-all inline-flex items-center gap-1"
                            >
                              {comp.listingRef}
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <span className="font-mono break-all">{comp.listingRef}</span>
                          )}
                        </div>
                      ) : null}

                      <p className="text-sm text-foreground bg-muted/40 border border-border rounded-lg p-3 whitespace-pre-wrap leading-relaxed">
                        {comp.message}
                      </p>

                      {safeEvidence.length > 0 ? (
                        <div className="space-y-1 text-xs">
                          <div className="font-semibold text-foreground">
                            Evidence Links (Private to Webmaster):
                          </div>
                          <ul className="space-y-1 pl-1">
                            {safeEvidence.map((url) => (
                              <li key={url}>
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-primary underline break-all inline-flex items-center gap-1"
                                >
                                  {url}
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      {(comp.reviewerNotes || comp.actionTaken) ? (
                        <div className="rounded-lg border border-border/80 bg-background/60 p-3 space-y-1.5 text-xs">
                          {comp.actionTaken ? (
                            <div>
                              <span className="font-semibold text-foreground">Action Taken: </span>
                              <span className="text-muted-foreground whitespace-pre-wrap">
                                {comp.actionTaken}
                              </span>
                            </div>
                          ) : null}
                          {comp.reviewerNotes ? (
                            <div>
                              <span className="font-semibold text-foreground">Reviewer Notes: </span>
                              <span className="text-muted-foreground whitespace-pre-wrap">
                                {comp.reviewerNotes}
                              </span>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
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
                        {isLegacyStatus ? (
                          <option value={comp.status}>{getComplaintStatusLabel(comp.status)}</option>
                        ) : null}
                        {COMPLAINT_WORKFLOW_STATUSES.map((st) => (
                          <option key={st.key} value={st.key}>
                            {st.label}
                          </option>
                        ))}
                      </select>

                      <AdminRowActions
                        rowLabel={comp.name || comp.email}
                        primary={[
                          {
                            id: "review-notes",
                            label: "Notes",
                            icon: ClipboardEdit,
                            variant: "secondary",
                            onClick: () => openReviewModal(comp),
                          },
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
                );
              })}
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
                  {COMPLAINT_WORKFLOW_STATUSES.map((st) => (
                    <option key={st.key} value={st.key}>
                      {st.label}
                    </option>
                  ))}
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

      <AdminModal
        open={!!reviewTarget}
        onClose={() => !savingReview && setReviewTarget(null)}
        title="Review Complaint & Case Notes"
        icon={ClipboardEdit}
      >
        {reviewTarget ? (
          <form onSubmit={handleSaveReview} className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-mono text-muted-foreground">{reviewTarget.id}</span>
                {reviewTarget.category ? (
                  <AdminBadge variant="neutral">{reviewTarget.category}</AdminBadge>
                ) : null}
              </div>
              <p className="font-semibold text-foreground">{reviewTarget.subject}</p>
            </div>

            <AdminField label="Workflow Stage">
              <select
                value={reviewStatus}
                onChange={(e) => setReviewStatus(e.target.value as Complaint["status"])}
                className={ADMIN_SELECT_CLASS}
              >
                {!COMPLAINT_WORKFLOW_STATUSES.some((s) => s.key === reviewStatus) ? (
                  <option value={reviewStatus}>{getComplaintStatusLabel(reviewStatus)}</option>
                ) : null}
                {COMPLAINT_WORKFLOW_STATUSES.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.label}
                  </option>
                ))}
              </select>
            </AdminField>

            <AdminField
              label="Action Taken"
              helper="Summary of moderation action (e.g., listing paused, appeal accepted, more evidence requested)."
            >
              <textarea
                value={reviewActionTaken}
                onChange={(e) => setReviewActionTaken(e.target.value)}
                maxLength={MAX_COMPLAINT_NOTES_LENGTH}
                placeholder="Describe any action taken on this complaint..."
                className={ADMIN_TEXTAREA_CLASS}
                rows={3}
              />
            </AdminField>

            <AdminField
              label="Internal Reviewer Notes (Private)"
              helper="Visible only to Webmasters. Do not store passwords or sensitive personal IDs."
            >
              <textarea
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                maxLength={MAX_COMPLAINT_NOTES_LENGTH}
                placeholder="Internal review findings, cross-references, or follow-up details..."
                className={ADMIN_TEXTAREA_CLASS}
                rows={3}
              />
            </AdminField>

            <div className="flex items-center justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                size="sm"
                onClick={() => setReviewTarget(null)}
                disabled={savingReview}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                type="submit"
                variant="primary"
                size="sm"
                icon={CheckCircle2}
                loading={savingReview}
              >
                Save Review
              </AdminActionButton>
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
