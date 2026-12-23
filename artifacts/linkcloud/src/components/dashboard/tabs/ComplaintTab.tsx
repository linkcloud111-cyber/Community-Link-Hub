import { useState } from "react";
import { AlertOctagon, Send, ShieldAlert, Loader2, Link2 } from "lucide-react";
import { toast } from "sonner";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import type { Complaint } from "@/lib/types";
import {
  COMPLAINT_CATEGORIES,
  MAX_COMPLAINT_EVIDENCE_LINKS,
  MAX_COMPLAINT_LISTING_REF_LENGTH,
  MAX_COMPLAINT_MESSAGE_LENGTH,
  MAX_COMPLAINT_SUBJECT_LENGTH,
  getComplaintStatusLabel,
  parseAndValidateEvidenceLinks,
  validateListingRef,
} from "@/lib/group-validation";

interface ComplaintTabProps {
  complaints: Complaint[];
  onSubmitComplaint: (payload: {
    category: string;
    subject: string;
    description: string;
    listingRef?: string;
    evidenceLinks?: string[];
  }) => Promise<void>;
}

export function ComplaintTab({ complaints, onSubmitComplaint }: ComplaintTabProps) {
  const { settings } = useSiteSettings();
  const [category, setCategory] = useState<string>("");
  const [listingRef, setListingRef] = useState("");
  const [evidenceLinksText, setEvidenceLinksText] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [loading, setLoading] = useState(false);

  const complaintEnabled = settings?.complaintSystemEnabled !== false;
  const visibleContactEmail =
    settings?.showCompleteContactSection !== false
      ? (settings?.showSupportEmail !== false && settings?.supportEmail) ||
        (settings?.showContactEmail !== false && settings?.officialContactEmail) ||
        ""
      : "";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (honeypot.trim().length > 0) {
      return;
    }
    if (!complaintEnabled) {
      toast.error("The grievance & complaint portal is currently paused by the webmaster.");
      return;
    }
    if (!category || !subject.trim() || !description.trim()) {
      toast.error("Please select a category and fill in both Subject and Description.");
      return;
    }
    if (subject.trim().length < 3 || subject.trim().length > MAX_COMPLAINT_SUBJECT_LENGTH) {
      toast.error(`Subject must be between 3 and ${MAX_COMPLAINT_SUBJECT_LENGTH} characters.`);
      return;
    }
    if (description.trim().length < 20) {
      toast.error("Detailed description must be at least 20 characters long.");
      return;
    }

    const listingCheck = validateListingRef(listingRef);
    if (!listingCheck.valid) {
      toast.error(listingCheck.error || "Invalid listing ID or URL.");
      return;
    }

    const evidenceCheck = parseAndValidateEvidenceLinks(evidenceLinksText);
    if (!evidenceCheck.valid) {
      toast.error(evidenceCheck.error || "Evidence links must be valid https:// URLs.");
      return;
    }

    setLoading(true);
    try {
      await onSubmitComplaint({
        category,
        subject: subject.trim(),
        description: description.trim(),
        listingRef: listingCheck.value,
        evidenceLinks: evidenceCheck.links,
      });
      setCategory("");
      setListingRef("");
      setEvidenceLinksText("");
      setSubject("");
      setDescription("");
    } catch (err: any) {
      toast.error(err.message || "Failed to submit grievance.");
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (timestamp: any) => {
    if (!timestamp) return "N/A";
    try {
      const d =
        timestamp.toDate?.() ||
        (timestamp.seconds ? new Date(timestamp.seconds * 1000) : new Date(timestamp));
      return new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(d);
    } catch {
      return "N/A";
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center text-rose-600 dark:text-rose-400 flex-shrink-0">
            <AlertOctagon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Report a Problem & Grievance Desk
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Submit formal complaints regarding copyright, unlawful listings, counter-notices, or account issues
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Form (7 cols) */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
            Submit New Grievance
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Each submission receives a tracked reference ID (GRV-*) visible to you and the Webmaster review team.
          </p>

          {!complaintEnabled ? (
            <div className="p-6 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-center space-y-2">
              <ShieldAlert className="w-6 h-6 text-amber-600 dark:text-amber-400 mx-auto" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Grievance Submissions Temporarily Paused
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Formal complaint submissions are currently paused by the webmaster.
                {visibleContactEmail ? ` For urgent legal notices, email ${visibleContactEmail}.` : ""}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="dash-comp-hp">Leave this field empty</label>
                <input
                  id="dash-comp-hp"
                  type="text"
                  name="_hp"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="dash-comp-category"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Complaint Category <span className="text-rose-500">*</span>
                </label>
                <select
                  id="dash-comp-category"
                  required
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-purple-600 focus:outline-none"
                >
                  <option value="">Select a category...</option>
                  {COMPLAINT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="dash-comp-listing-ref"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Listing ID or URL (Optional)
                </label>
                <input
                  id="dash-comp-listing-ref"
                  type="text"
                  maxLength={MAX_COMPLAINT_LISTING_REF_LENGTH}
                  value={listingRef}
                  onChange={(e) => setListingRef(e.target.value)}
                  placeholder="e.g. group ID, GRV-* reference, or https://..."
                  className="w-full px-3.5 py-2 rounded-xl text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-purple-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="dash-comp-subject"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Subject <span className="text-rose-500">*</span>
                </label>
                <input
                  id="dash-comp-subject"
                  type="text"
                  required
                  maxLength={MAX_COMPLAINT_SUBJECT_LENGTH}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary of the issue..."
                  className="w-full px-3.5 py-2 rounded-xl text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-purple-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="dash-comp-description"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                  >
                    Detailed Description <span className="text-rose-500">*</span>
                  </label>
                  <span
                    className={`text-[11px] font-medium ${
                      description.trim().length < 20
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {description.trim().length}/{MAX_COMPLAINT_MESSAGE_LENGTH} (min 20)
                  </span>
                </div>
                <textarea
                  id="dash-comp-description"
                  required
                  rows={5}
                  minLength={20}
                  maxLength={MAX_COMPLAINT_MESSAGE_LENGTH}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Provide specific details, timestamps, or basis of grievance (minimum 20 characters)..."
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-purple-600 focus:outline-none resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="dash-comp-evidence"
                  className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  <Link2 className="w-3.5 h-3.5 text-rose-500" /> Evidence Links (Optional, HTTPS only)
                </label>
                <textarea
                  id="dash-comp-evidence"
                  rows={3}
                  value={evidenceLinksText}
                  onChange={(e) => setEvidenceLinksText(e.target.value)}
                  placeholder={"https://your-source-url/original-work\nhttps://your-source-url/reference-proof"}
                  className="w-full px-3.5 py-2.5 rounded-xl text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-purple-600 focus:outline-none resize-none"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  One https:// URL per line (max {MAX_COMPLAINT_EVIDENCE_LINKS}). Links are visible only to the Webmaster review team. Do not link sensitive personal IDs or passwords.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading || !category || !subject.trim() || description.trim().length < 20}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 transition shadow-sm cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Submitting grievance...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit Formal Grievance</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        {/* Submitted Grievances History (5 cols) */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
              My Submitted Grievances
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Track resolution progress with tracking IDs
            </p>

            {complaints.length === 0 ? (
              <div className="p-8 text-center rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60 text-xs text-slate-400">
                No active complaints filed.
              </div>
            ) : (
              <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                {complaints.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                        {c.subject}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold flex-shrink-0">
                        {getComplaintStatusLabel(c.status)}
                      </span>
                    </div>

                    {c.category ? (
                      <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        {c.category}
                      </div>
                    ) : null}

                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                      {c.message || (c as any).description}
                    </p>

                    <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1">
                      <span className="font-mono">{(c as any).ticketNumber || c.id}</span>
                      <span>{formatDate(c.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
