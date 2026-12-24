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
    toast.success(
      t("Reference number copied.", "संदर्भ संख्या कॉपी हो गई।")
    );
    setTimeout(() => setCopiedRef(false), 2500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (honeypot.trim().length > 0) {
      setSubmitted(true);
      return;
    }
    if (settings?.complaintSystemEnabled === false) {
      toast.error(
        t(
          "The grievance desk is currently paused by the Webmaster.",
          "शिकायत डेस्क अभी अस्थायी रूप से बंद है।"
        )
      );
      return;
    }
    if (!name.trim() || !email.trim() || !phone.trim() || !category || !subject.trim() || !message.trim()) {
      toast.error(
        t("Please fill in all required fields.", "कृपया सभी आवश्यक फ़ील्ड भरें।")
      );
      return;
    }

    const nameCheck = validateFullName(name);
    if (!nameCheck.valid) {
      toast.error(
        nameCheck.error ||
          t("Please enter a valid full name.", "कृपया सही पूरा नाम दर्ज करें।")
      );
      return;
    }

    const phoneCheck = validateIndianMobile(phone.trim());
    if (!phoneCheck.valid) {
      toast.error(
        t(
          "Please enter a valid 10-digit Indian mobile number.",
          "कृपया सही 10 अंकों का भारतीय मोबाइल नंबर दर्ज करें।"
        )
      );
      return;
    }

    const listingCheck = validateListingRef(listingRef);
    if (!listingCheck.valid) {
      toast.error(
        listingCheck.error ||
          t("Invalid listing ID or URL.", "अमान्य लिस्टिंग ID या URL।")
      );
      return;
    }

    const evidenceCheck = parseAndValidateEvidenceLinks(evidenceLinksText);
    if (!evidenceCheck.valid) {
      toast.error(
        evidenceCheck.error ||
          t(
            "Please provide valid https:// evidence links.",
            "कृपया सही https:// साक्ष्य लिंक दर्ज करें।"
          )
      );
      return;
    }

    if (message.trim().length < 20) {
      toast.error(
        t(
          "Grievance statement must be at least 20 characters long.",
          "शिकायत विवरण कम से कम 20 अक्षरों का होना चाहिए।"
        )
      );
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
      toast.success(
        t("Grievance registered successfully.", "आपकी शिकायत सफलतापूर्वक दर्ज हो गई है।")
      );
      setSubmitted(true);
      setCategory("");
      setListingRef("");
      setEvidenceLinksText("");
      setSubject("");
      setMessage("");
    } catch (err: any) {
      toast.error(
        err?.message ||
          t(
            "Unable to submit grievance. Please try again.",
            "शिकायत दर्ज नहीं हो सकी। कृपया फिर से प्रयास करें।"
          )
      );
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

      <div className="text-center space-y-2.5">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-destructive tracking-wide">
          <ShieldAlert className="w-3.5 h-3.5" /> {pageSubtitle}
        </p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">{pageTitle}</h1>
        <p className="text-sm sm:text-base text-muted-foreground max-w-xl mx-auto leading-relaxed">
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
              <h2 className="text-2xl font-bold">{t("Grievance Registered", "शिकायत दर्ज हो गई")}</h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
                {t(
                  "Your report has been logged with status Received. Keep the reference number below for future follow-up or counter-notice correspondence.",
                  "आपकी शिकायत प्राप्त (Received) स्थिति के साथ दर्ज हो गई है। भविष्य के फ़ॉलो-अप या प्रत्युत्तर के लिए नीचे दी गई संदर्भ संख्या सुरक्षित रखें।"
                )}
              </p>
            </div>

            {/* Official Reference Token Box */}
            <div className="p-4 bg-muted/60 border border-border rounded-2xl max-w-md mx-auto space-y-2 text-left">
              <div className="text-[11px] font-semibold tracking-wide text-muted-foreground">
                {t("Grievance Reference Number", "शिकायत संदर्भ संख्या")}
              </div>
              <div className="flex items-center justify-between gap-3 bg-background p-3 rounded-xl border border-border font-mono text-sm font-bold text-foreground">
                <span className="truncate">{complaintRefNumber}</span>
                <button
                  type="button"
                  onClick={handleCopyRef}
                  className="p-1.5 hover:bg-muted rounded-lg transition text-muted-foreground hover:text-foreground flex-shrink-0"
                  title={t("Copy reference number", "संदर्भ संख्या कॉपी करें")}
                  aria-label={t("Copy reference number", "संदर्भ संख्या कॉपी करें")}
                >
                  {copiedRef ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {t(
                  "Save this reference number for tracking or follow-up regarding this claim.",
                  "इस शिकायत की ट्रैकिंग या किसी अगले संपर्क के लिए यह संदर्भ संख्या सहेज कर रखें।"
                )}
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
              {t("Submit Another Grievance", "एक और शिकायत दर्ज करें")}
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
                  className="text-xs font-semibold text-foreground tracking-wide flex items-center gap-1.5"
                >
                  <User className="w-3.5 h-3.5 text-destructive" /> {t("Complainant Full Name *", "शिकायतकर्ता का पूरा नाम *")}
                </label>
                <FullNameInput
                  id="complaint-full-name"
                  tone="danger"
                  required
                  value={name}
                  onChange={setName}
                  showIcon={false}
                  placeholder={t("Your full legal name", "अपना पूरा नाम लिखें")}
                />
              </div>

              {/* Email Address */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground tracking-wide flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-destructive" /> {t("Email Address *", "ईमेल पता *")}
                </label>
                <input
                  type="email"
                  required
                  maxLength={150}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("Enter your email address", "अपना ईमेल पता दर्ज करें")}
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Mobile Number */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground tracking-wide flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-destructive" /> {t("Mobile Number (India) *", "मोबाइल नंबर (भारत) *")}
                </label>
                <PhoneInput
                  tone="danger"
                  required
                  value={phone}
                  onChange={(val) => setPhone(val)}
                  placeholder={t("Enter 10-digit mobile number", "10 अंकों का मोबाइल नंबर दर्ज करें")}
                />
                <span className="text-[11px] text-muted-foreground">
                  {t("Standard 10-digit Indian mobile number", "मान्य 10 अंकों का भारतीय मोबाइल नंबर")}
                </span>
              </div>

              {/* Subject */}
              <div className="space-y-1.5">
                <label
                  htmlFor="complaint-subject"
                  className="text-xs font-semibold text-foreground tracking-wide flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5 text-destructive" /> {t("Subject *", "विषय *")}
                </label>
                <input
                  id="complaint-subject"
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={MAX_COMPLAINT_SUBJECT_LENGTH}
                  placeholder={t("Brief summary of your complaint", "शिकायत का संक्षिप्त विषय")}
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition"
                />
                <CharacterCounter current={subject.length} max={MAX_COMPLAINT_SUBJECT_LENGTH} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Category */}
              <div className="space-y-1.5">
                <label
                  htmlFor="complaint-category"
                  className="text-xs font-semibold text-foreground tracking-wide flex items-center gap-1.5"
                >
                  <Tag className="w-3.5 h-3.5 text-destructive" /> {t("Complaint Category *", "शिकायत की श्रेणी *")}
                </label>
                <select
                  id="complaint-category"
                  required
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition"
                >
                  <option value="">{t("Select a category...", "श्रेणी चुनें...")}</option>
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
                  className="text-xs font-semibold text-foreground tracking-wide flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5 text-destructive" /> {t("Listing ID or URL (Optional)", "लिस्टिंग ID या URL (वैकल्पिक)")}
                </label>
                <input
                  id="complaint-listing-ref"
                  type="text"
                  maxLength={MAX_COMPLAINT_LISTING_REF_LENGTH}
                  value={listingRef}
                  onChange={(e) => setListingRef(e.target.value)}
                  placeholder={t("e.g. group ID or https://...", "जैसे: ग्रुप ID या https://...")}
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition"
                />
                <span className="text-[11px] text-muted-foreground">
                  {t(
                    "Include the specific LinkCloud listing ID or GRV-* number for follow-ups.",
                    "अपील या फ़ॉलो-अप के लिए संबंधित ग्रुप ID या GRV-* संदर्भ संख्या लिखें।"
                  )}
                </span>
              </div>
            </div>

            {/* Message */}
            <div className="space-y-1.5">
              <label
                htmlFor="complaint-message"
                className="text-xs font-semibold text-foreground tracking-wide"
              >
                {t("Detailed Statement *", "विस्तृत विवरण *")}
              </label>
              <textarea
                id="complaint-message"
                required
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={MAX_COMPLAINT_MESSAGE_LENGTH}
                placeholder={t(
                  "Describe the issue clearly, including relevant dates, ownership claim, and supporting context (minimum 20 characters)...",
                  "शिकायत का विवरण, संबंधित तिथियाँ और अधिकार या समस्या का कारण स्पष्ट रूप से लिखें (कम से कम 20 अक्षर)..."
                )}
                className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-destructive outline-none transition resize-none"
              />
              <CharacterCounter current={message.length} min={20} max={MAX_COMPLAINT_MESSAGE_LENGTH} />
            </div>

            {/* Evidence Links (HTTPS only — no public file uploads) */}
            <div className="space-y-1.5">
              <label
                htmlFor="complaint-evidence-links"
                className="text-xs font-semibold text-foreground tracking-wide flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5 text-destructive" /> {t("Supporting Evidence Links (Optional, HTTPS only)", "सहायक साक्ष्य लिंक (वैकल्पिक, केवल HTTPS)")}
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
                {t(
                  `One https:// URL per line (maximum ${MAX_COMPLAINT_EVIDENCE_LINKS} links). Visible only to the review team. Do not link government IDs, passwords, or sensitive personal records.`,
                  `प्रति पंक्ति एक https:// लिंक लिखें (अधिकतम ${MAX_COMPLAINT_EVIDENCE_LINKS} लिंक)। ये लिंक केवल समीक्षा टीम को दिखाई देते हैं। कृपया सरकारी पहचान पत्र, पासवर्ड या संवेदनशील निजी दस्तावेज़ साझा न करें।`
                )}
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 bg-destructive text-destructive-foreground font-bold rounded-xl text-sm hover:bg-destructive/90 transition shadow-lg shadow-destructive/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
            >
              {submitting ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> {t("Submitting...", "दर्ज किया जा रहा है...")}</>
              ) : (
                <><Send className="w-4 h-4" /> {t("Submit Grievance", "शिकायत दर्ज करें")}</>
              )}
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
