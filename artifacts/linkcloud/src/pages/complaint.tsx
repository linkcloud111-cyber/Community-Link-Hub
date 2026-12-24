import { useState, useEffect } from "react";
import { createComplaint } from "@/lib/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "sonner";
import {
  AlertCircle,
  User,
  Mail,
  Phone,
  FileText,
  Send,
  Loader2,
  CheckCircle2,
  Copy,
  Check,
  ShieldAlert,
  Link2,
  Tag,
} from "lucide-react";
import { motion } from "framer-motion";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import { CharacterCounter } from "@/components/character-counter";
import { buildBreadcrumbJsonLd, usePageSEO } from "@/lib/page-meta";
import { usePublishedCmsPage } from "@/lib/cms-client";
import CmsBlockRenderer from "@/components/cms/CmsBlockRenderer";
import { resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import {
  normalizeIndianPhoneOnRead,
  validateIndianMobile,
  validateFullName,
  formatFullName,
} from "@/lib/utils";
import { PhoneInput } from "@/components/ui/phone-input";
import { FullNameInput } from "@/components/ui/full-name-input";
import {
  COMPLAINT_CATEGORIES,
  MAX_COMPLAINT_EVIDENCE_LINKS,
  MAX_COMPLAINT_LISTING_REF_LENGTH,
  MAX_COMPLAINT_SUBJECT_LENGTH,
  MAX_COMPLAINT_MESSAGE_LENGTH,
  parseAndValidateEvidenceLinks,
  validateListingRef,
} from "@/lib/group-validation";

export default function ComplaintPage() {
  const { user, profile } = useAuth();
  const { settings } = useSiteSettings();
  const { isHi, t } = useLanguage();
  const { page: cmsPage, published: cmsPublished } = usePublishedCmsPage("complaint");
  const hasPublishedCms = Boolean(cmsPublished && cmsPage);
  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin: (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
  });
  const pageTitle = hasPublishedCms
    ? (isHi && cmsPage?.titleHi) || cmsPage?.title || t("Submit a Grievance", "शिकायत दर्ज करें")
    : t("Submit a Grievance", "शिकायत दर्ज करें");
  const pageSubtitle = hasPublishedCms
    ? (isHi && cmsPage?.subtitleHi) || cmsPage?.subtitle || t("Official Grievance Desk", "शिकायत सहायता डेस्क")
    : t("Official Grievance Desk", "शिकायत सहायता डेस्क");
  const pageDescription = hasPublishedCms
    ? (isHi && cmsPage?.descriptionHi) ||
      cmsPage?.description ||
      t(
        "Report copyright infringement, unlawful content, unauthorized listings, or community violations under our Public Listing Policies.",
        "कॉपीराइट उल्लंघन, आपत्तिजनक सामग्री, अनधिकृत लिस्टिंग या नीति उल्लंघन की शिकायत यहाँ दर्ज करें।"
      )
    : t(
        "Report copyright infringement, unlawful content, unauthorized listings, or community violations under our Public Listing Policies.",
        "कॉपीराइट उल्लंघन, आपत्तिजनक सामग्री, अनधिकृत लिस्टिंग या नीति उल्लंघन की शिकायत यहाँ दर्ज करें।"
      );
  const isNoIndex = settings?.complaintSystemEnabled === false || Boolean(hasPublishedCms && cmsPage?.seo?.noIndex);
  usePageSEO({
    title: hasPublishedCms && cmsPage?.seo?.seoTitle ? cmsPage.seo.seoTitle : pageTitle,
    subtitle: hasPublishedCms && cmsPage?.subtitle ? cmsPage.subtitle : "Public Grievance Desk",
    description:
      hasPublishedCms && cmsPage?.seo?.seoDescription
        ? cmsPage.seo.seoDescription
        : hasPublishedCms && cmsPage?.description
        ? cmsPage.description
        : "Submit a public grievance, broken invite alert, or policy complaint to the LinkCloud review team.",
    keywords: hasPublishedCms ? cmsPage?.seo?.seoKeywords : undefined,
    canonicalPath: "/complaint",
    canonicalUrl: hasPublishedCms ? cmsPage?.seo?.canonicalUrl : undefined,
    ogTitle: hasPublishedCms ? cmsPage?.seo?.ogTitle : undefined,
    ogDescription: hasPublishedCms ? cmsPage?.seo?.ogDescription : undefined,
    ogImage: hasPublishedCms ? cmsPage?.seo?.ogImage : undefined,
    noIndex: isNoIndex,
    jsonLd: !isNoIndex
      ? buildBreadcrumbJsonLd(canonicalBase, [
          { name: "Home", path: "/" },
          { name: pageTitle, path: "/complaint" },
        ])
      : undefined,
  });

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [category, setCategory] = useState("");
  const [listingRef, setListingRef] = useState("");
  const [evidenceLinksText, setEvidenceLinksText] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [complaintRefNumber, setComplaintRefNumber] = useState("");
  const [copiedRef, setCopiedRef] = useState(false);

  // Prefill user info if logged in
  useEffect(() => {
    if (user || profile) {
      if (profile?.displayName || user?.displayName) {
        setName((prev) => prev || formatFullName(profile?.displayName || user?.displayName || ""));
      }
      if (profile?.email || user?.email) {
        setEmail((prev) => prev || profile?.email || user?.email || "");
      }
      const savedPhone = normalizeIndianPhoneOnRead(profile?.phone || "");
      if (savedPhone) {
        setPhone((prev) => prev || savedPhone);
      }
    }
  }, [user, profile]);

  const handleCopyRef = async () => {
    if (!complaintRefNumber) return;
    await navigator.clipboard.writeText(complaintRefNumber);
    setCopiedRef(true);
    toast.success("Grievance Reference Number copied to clipboard.");
    setTimeout(() => setCopiedRef(false), 2500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (honeypot.trim().length > 0) {
      setSubmitted(true);
      return;
    }
    if (settings?.complaintSystemEnabled === false) {
      toast.error("The grievance desk is currently paused by the webmaster.");
      return;
    }
    if (!name.trim() || !email.trim() || !phone.trim() || !category || !subject.trim() || !message.trim()) {
      toast.error("Please fill in all required complaint fields.");
      return;
    }

    const nameCheck = validateFullName(name);
    if (!nameCheck.valid) {
      toast.error(nameCheck.error || "Please enter a valid full name.");
      return;
    }

    const phoneCheck = validateIndianMobile(phone.trim());
    if (!phoneCheck.valid) {
      toast.error("Please enter a valid 10-digit Indian mobile number.");
      return;
    }

    const listingCheck = validateListingRef(listingRef);
    if (!listingCheck.valid) {
      toast.error(listingCheck.error || "Invalid listing ID or URL.");
      return;
    }

    const evidenceCheck = parseAndValidateEvidenceLinks(evidenceLinksText);
    if (!evidenceCheck.valid) {
      toast.error(evidenceCheck.error || "Please provide valid https:// evidence links.");
      return;
    }

    if (message.trim().length < 20) {
      toast.error("Grievance description must be at least 20 characters long.");
      return;
    }

    setSubmitting(true);
    try {
      const refId = await createComplaint({
        name: nameCheck.formatted,
        email: email.trim(),
        phone: phoneCheck.formatted,
        category,
        listingRef: listingCheck.value,
        evidenceLinks: evidenceCheck.links,
        subject: subject.trim(),
        message: message.trim(),
      });
      setComplaintRefNumber(refId || `GRV-${Date.now().toString().slice(-8)}`);
      toast.success("Complaint registered successfully.");
      setSubmitted(true);
      setCategory("");
      setListingRef("");
      setEvidenceLinksText("");
      setSubject("");
      setMessage("");
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit complaint. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (settings?.complaintSystemEnabled === false) {
    const rawSupport = (settings?.supportEmail || "").trim();
    const supportEmail = settings?.showSupportEmail !== false ? rawSupport : "";
    return (
      <div className={`max-w-2xl mx-auto py-16 px-4 text-center space-y-5 ${isHi ? "lc-devanagari" : ""}`}>
        <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto border border-amber-500/20 shadow-lg">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">
          {t("Grievance Desk Currently Offline", "शिकायत डेस्क अभी अस्थायी रूप से बंद है")}
        </h1>
        <p className="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
          {t(
            "The public grievance desk form is temporarily paused.",
            "सार्वजनिक शिकायत फ़ॉर्म अस्थायी रूप से बंद है।"
          )}
          {supportEmail
            ? t(
                " If you have an urgent grievance or DMCA notice, please email our team directly at:",
                " यदि कोई आवश्यक शिकायत या कॉपीराइट (DMCA) सूचना है, तो कृपया सीधे इस ईमेल पर लिखें:"
              )
            : t(
                " Please check back later once the grievance desk reopens.",
                " कृपया शिकायत डेस्क दोबारा खुलने पर प्रयास करें।"
              )}
        </p>
        {supportEmail && (
          <div className="pt-2">
            <a
              href={`mailto:${supportEmail}`}
              className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition inline-flex items-center gap-2 shadow-md"
            >
              <Mail className="w-4 h-4" /> {supportEmail}
            </a>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`max-w-3xl mx-auto space-y-6 pb-20 ${isHi ? "lc-devanagari" : ""}`}>
      <PageBreadcrumb items={[{ label: t("Grievance Desk", "शिकायत डेस्क") }]} />

      <div className="text-center space-y-3">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-destructive/10 text-destructive text-xs font-semibold uppercase tracking-wider">
          <ShieldAlert className="w-3.5 h-3.5" /> {pageSubtitle}
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{pageTitle}</h1>
        <p className="text-sm sm:text-base text-muted-foreground max-w-xl mx-auto">
          {pageDescription}
        </p>
      </div>

      {hasPublishedCms && Array.isArray(cmsPage?.blocks) && cmsPage.blocks.length > 0 && (
        <div className="bg-card border border-border/80 rounded-3xl p-6 shadow-sm">
          <CmsBlockRenderer
            blocks={
              isHi && Array.isArray(cmsPage.blocksHi) && cmsPage.blocksHi.length > 0
                ? cmsPage.blocksHi
                : cmsPage.blocks
            }
            compact
            lang={isHi ? "hi" : "en"}
          />
        </div>
      )}

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-card border border-border/80 rounded-3xl p-6 sm:p-10 shadow-xl"
      >
        {submitted ? (
          <div className="text-center space-y-6 py-6">
            <div className="w-16 h-16 bg-emerald-500/10 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-bold">Grievance Registered Successfully</h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Your report has been logged with status <strong className="text-foreground">Received</strong>. Keep your reference number below for any follow-up or counter-notice correspondence.
              </p>
            </div>

            {/* Official Reference Token Box */}
            <div className="p-4 bg-muted/60 border border-border rounded-2xl max-w-md mx-auto space-y-2 text-left">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Grievance Reference Number
              </div>
              <div className="flex items-center justify-between gap-3 bg-background p-3 rounded-xl border border-border font-mono text-sm font-bold text-foreground">
                <span className="truncate">{complaintRefNumber}</span>
                <button
                  type="button"
                  onClick={handleCopyRef}
                  className="p-1.5 hover:bg-muted rounded-lg transition text-muted-foreground hover:text-foreground flex-shrink-0"
                  title="Copy reference number"
                >
                  {copiedRef ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Save this reference number for all future tracking and correspondence regarding this claim.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setSubmitted(false);
                setComplaintRefNumber("");
              }}
              className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition cursor-pointer"
            >
              Submit Another Grievance
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="complaint-website-hp">Leave this field empty</label>
              <input
                id="complaint-website-hp"
                type="text"
                name="_hp"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Full Name */}
              <div className="space-y-1.5">
                <label
                  htmlFor="complaint-full-name"
                  className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5"
                >
                  <User className="w-3.5 h-3.5 text-destructive" /> Complainant Full Name *
                </label>
                <FullNameInput
                  id="complaint-full-name"
                  tone="danger"
                  required
                  value={name}
                  onChange={setName}
                  showIcon={false}
                  placeholder="YOUR FULL LEGAL NAME"
                />
              </div>

              {/* Email Address */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-destructive" /> Official Email Address *
                </label>
                <input
                  type="email"
                  required
                  maxLength={150}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email address"
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Mobile Number */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-destructive" /> Mobile Number (India) *
                </label>
                <PhoneInput
                  tone="danger"
                  required
                  value={phone}
                  onChange={(val) => setPhone(val)}
                  placeholder="Enter 10-digit mobile number"
                />
                <span className="text-[10px] text-muted-foreground">Standard 10-digit Indian mobile number</span>
              </div>

              {/* Subject */}
              <div className="space-y-1.5">
                <label
                  htmlFor="complaint-subject"
                  className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5 text-destructive" /> Subject Summary *
                </label>
                <input
                  id="complaint-subject"
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={MAX_COMPLAINT_SUBJECT_LENGTH}
                  placeholder="Brief title of your complaint"
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition"
                />
                <CharacterCounter current={subject.length} max={MAX_COMPLAINT_SUBJECT_LENGTH} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Category (12 options) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="complaint-category"
                  className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5"
                >
                  <Tag className="w-3.5 h-3.5 text-destructive" /> Complaint Category *
                </label>
                <select
                  id="complaint-category"
                  required
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition"
                >
                  <option value="">Select a category...</option>
                  {COMPLAINT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Optional Listing ID / URL */}
              <div className="space-y-1.5">
                <label
                  htmlFor="complaint-listing-ref"
                  className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5 text-destructive" /> Listing ID or URL (Optional)
                </label>
                <input
                  id="complaint-listing-ref"
                  type="text"
                  maxLength={MAX_COMPLAINT_LISTING_REF_LENGTH}
                  value={listingRef}
                  onChange={(e) => setListingRef(e.target.value)}
                  placeholder="e.g. group ID or https://..."
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition"
                />
                <span className="text-[10px] text-muted-foreground">
                  Reference the specific LinkCloud listing or GRV-* ID for appeals/counter-notices.
                </span>
              </div>
            </div>

            {/* Message */}
            <div className="space-y-1.5">
              <label
                htmlFor="complaint-message"
                className="text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Detailed Statement *
              </label>
              <textarea
                id="complaint-message"
                required
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={MAX_COMPLAINT_MESSAGE_LENGTH}
                placeholder="State specific details, timestamps, ownership or rights claim, and basis of grievance (minimum 20 characters)..."
                className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition resize-none"
              />
              <CharacterCounter current={message.length} min={20} max={MAX_COMPLAINT_MESSAGE_LENGTH} />
            </div>

            {/* Evidence Links (HTTPS only — no public file uploads) */}
            <div className="space-y-1.5">
              <label
                htmlFor="complaint-evidence-links"
                className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5 text-destructive" /> Supporting Evidence Links (Optional, HTTPS only)
              </label>
              <textarea
                id="complaint-evidence-links"
                rows={3}
                value={evidenceLinksText}
                onChange={(e) => setEvidenceLinksText(e.target.value)}
                placeholder={"https://your-source-url/original-work\nhttps://your-source-url/reference-proof"}
                className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm font-mono focus:ring-2 focus:ring-destructive outline-none transition resize-none"
              />
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                One <strong>https://</strong> URL per line (maximum {MAX_COMPLAINT_EVIDENCE_LINKS} links). Links are visible only to the Webmaster review team. Do not upload or link sensitive personal documents, government IDs, or passwords.
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 bg-destructive text-destructive-foreground font-bold rounded-xl text-sm hover:bg-destructive/90 transition shadow-lg shadow-destructive/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              {submitting ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Submitting Grievance...</>
              ) : (
                <><Send className="w-4 h-4" /> File Grievance</>
              )}
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
