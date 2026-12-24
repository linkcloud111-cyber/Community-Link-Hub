import { useState, useEffect } from "react";
import { createContactMessage } from "@/lib/firestore";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "sonner";
import {
  Mail,
  Phone,
  User,
  MessageSquare,
  Send,
  Loader2,
  CheckCircle2,
  MapPin,
  Clock,
  ShieldCheck,
} from "lucide-react";
import { motion } from "framer-motion";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import { CharacterCounter } from "@/components/character-counter";
import { buildBreadcrumbJsonLd, usePageSEO } from "@/lib/page-meta";
import { usePublishedCmsPage } from "@/lib/cms-client";
import CmsBlockRenderer from "@/components/cms/CmsBlockRenderer";
import { resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import {
  formatIndianMobileDisplay,
  normalizeIndianPhoneOnRead,
  validateIndianMobile,
  validateFullName,
  formatFullName,
} from "@/lib/utils";
import { PhoneInput } from "@/components/ui/phone-input";
import { FullNameInput } from "@/components/ui/full-name-input";
import {
  buildFormattedAddress,
  cleanContactValue,
  cleanPublicUrl,
} from "@/lib/contact-utils";
import { OfficialChannelsBlock } from "@/components/OfficialChannelsBlock";

export default function ContactPage() {
  const { user, profile } = useAuth();
  const { settings } = useSiteSettings();
  const { isHi, t } = useLanguage();
  const { page: cmsPage, published: cmsPublished } = usePublishedCmsPage("contact");
  const hasPublishedCms = Boolean(cmsPublished && cmsPage);
  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin: (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
  });
  const pageTitle = hasPublishedCms
    ? (isHi && cmsPage?.titleHi) || cmsPage?.title || t("Contact Webmaster", "संपर्क करें")
    : t("Contact Webmaster", "संपर्क करें");
  const pageSubtitle = hasPublishedCms
    ? (isHi && cmsPage?.subtitleHi) || cmsPage?.subtitle || t("Support & Inquiries", "सहायता व पूछताछ")
    : t("Support & Inquiries", "सहायता व पूछताछ");
  const pageDescription = hasPublishedCms
    ? (isHi && cmsPage?.descriptionHi) ||
      cmsPage?.description ||
      t(
        "Have a question, feedback, partnership request, or need help with a listing? Connect directly with our team.",
        "कोई सवाल, सुझाव या ग्रुप से जुड़ी मदद चाहिए? सीधे हमारी टीम से संपर्क करें।"
      )
    : t(
        "Have a question, feedback, partnership request, or need help with a listing? Connect directly with our team.",
        "कोई सवाल, सुझाव या ग्रुप से जुड़ी मदद चाहिए? सीधे हमारी टीम से संपर्क करें।"
      );
  const isNoIndex = settings?.contactFormEnabled === false || Boolean(hasPublishedCms && cmsPage?.seo?.noIndex);
  usePageSEO({
    title: hasPublishedCms && cmsPage?.seo?.seoTitle ? cmsPage.seo.seoTitle : pageTitle,
    subtitle: pageSubtitle,
    description:
      hasPublishedCms && cmsPage?.seo?.seoDescription
        ? cmsPage.seo.seoDescription
        : hasPublishedCms && cmsPage?.description
        ? cmsPage.description
        : "Contact the LinkCloud Webmaster team for directory support, community listing inquiries, or assistance.",
    keywords: hasPublishedCms ? cmsPage?.seo?.seoKeywords : undefined,
    canonicalPath: "/contact",
    canonicalUrl: hasPublishedCms ? cmsPage?.seo?.canonicalUrl : undefined,
    ogTitle: hasPublishedCms ? cmsPage?.seo?.ogTitle : undefined,
    ogDescription: hasPublishedCms ? cmsPage?.seo?.ogDescription : undefined,
    ogImage: hasPublishedCms ? cmsPage?.seo?.ogImage : undefined,
    noIndex: isNoIndex,
    jsonLd: !isNoIndex
      ? buildBreadcrumbJsonLd(canonicalBase, [
          { name: "Home", path: "/" },
          { name: pageTitle, path: "/contact" },
        ])
      : undefined,
  });

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Prefill user data if logged in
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

  const officialContactEmail = cleanContactValue(settings?.officialContactEmail);
  const supportEmail = cleanContactValue(settings?.supportEmail);
  const supportMobile = cleanContactValue(settings?.supportMobile);
  const whatsappContactNumber = cleanContactValue(settings?.whatsappContactNumber);
  const officialWebsiteUrl = cleanPublicUrl(settings?.officialWebsiteUrl);
  const officeHours = cleanContactValue(settings?.officeHours);

  const formattedAddress = buildFormattedAddress(settings);

  const showContactSection =
    settings?.showCompleteContactSection !== false &&
    settings?.showContactOnContactPage !== false;
  const canShowContactEmail = showContactSection && settings?.showContactEmail !== false && Boolean(officialContactEmail);
  const canShowSupportEmail = showContactSection && settings?.showSupportEmail !== false && Boolean(supportEmail);
  const canShowPhone = showContactSection && settings?.showPhoneNumber !== false && Boolean(supportMobile);
  const canShowWhatsApp = showContactSection && settings?.showWhatsAppContact !== false && Boolean(whatsappContactNumber);
  const canShowAddress = showContactSection && settings?.showAddress !== false && Boolean(formattedAddress);
  const canShowHours = showContactSection && settings?.showOfficeHours !== false && Boolean(officeHours);
  const canShowWebsite = showContactSection && settings?.showOfficialWebsite !== false && Boolean(officialWebsiteUrl);

  const hasAnyVisibleCard =
    canShowContactEmail ||
    canShowSupportEmail ||
    canShowPhone ||
    canShowWhatsApp ||
    canShowHours ||
    canShowAddress ||
    canShowWebsite;

  const fallbackEmail =
    (settings?.showSupportEmail !== false && supportEmail) ||
    (settings?.showContactEmail !== false && officialContactEmail) ||
    "";

  const whatsappDigits = whatsappContactNumber.replace(/[^0-9]/g, "");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (honeypot.trim().length > 0) {
      setSubmitted(true);
      return;
    }
    if (settings?.contactFormEnabled === false) {
      toast.error("Contact form is currently paused by the webmaster.");
      return;
    }
    if (!name.trim() || !email.trim() || !subject.trim() || !message.trim()) {
      toast.error("Please fill in all required fields.");
      return;
    }

    const nameCheck = validateFullName(name);
    if (!nameCheck.valid) {
      toast.error(nameCheck.error || "Please enter a valid full name.");
      return;
    }

    let canonicalPhone = "";
    if (phone.trim()) {
      const mobileCheck = validateIndianMobile(phone.trim());
      if (!mobileCheck.valid) {
        toast.error("Please enter a valid 10-digit Indian mobile number (6000000000 - 9999999999).");
        return;
      }
      canonicalPhone = mobileCheck.formatted;
    }

    if (message.trim().length < 20) {
      toast.error("Message must be at least 20 characters long.");
      return;
    }

    setSubmitting(true);
    try {
      await createContactMessage({
        name: nameCheck.formatted,
        email: email.trim(),
        phone: canonicalPhone,
        subject: subject.trim(),
        message: message.trim(),
      });
      toast.success("Your message has been sent to the webmaster!");
      setSubmitted(true);
      setSubject("");
      setMessage("");
    } catch (err: any) {
      toast.error(err?.message || "Failed to send message. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`max-w-4xl mx-auto space-y-8 pb-20 ${isHi ? "lc-devanagari" : ""}`}>
      <PageBreadcrumb items={[{ label: t("Contact Webmaster", "संपर्क करें") }]} />

      <div className="text-center space-y-3">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-primary/10 text-primary text-xs font-semibold uppercase tracking-wider">
          {pageSubtitle}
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

      {/* Official Directory Contact Information from Webmaster Settings */}
      {hasAnyVisibleCard && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {canShowContactEmail && (
            <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-1">
              <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-2">
                <Mail className="w-4 h-4" />
              </div>
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Contact Email</p>
              <a
                href={`mailto:${officialContactEmail}`}
                className="text-xs font-semibold text-foreground hover:text-primary transition-colors block truncate"
                title={officialContactEmail}
              >
                {officialContactEmail}
              </a>
            </div>
          )}

          {canShowSupportEmail && (
            <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-1">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center mb-2">
                <Mail className="w-4 h-4" />
              </div>
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Support Email</p>
              <a
                href={`mailto:${supportEmail}`}
                className="text-xs font-semibold text-foreground hover:text-primary transition-colors block truncate"
                title={supportEmail}
              >
                {supportEmail}
              </a>
            </div>
          )}

          {canShowPhone && (
            <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-1">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center mb-2">
                <Phone className="w-4 h-4" />
              </div>
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Helpline</p>
              <a
                href={`tel:${normalizeIndianPhoneOnRead(supportMobile).replace(/\s+/g, "")}`}
                className="text-xs font-semibold text-foreground hover:text-emerald-500 transition-colors block"
              >
                {formatIndianMobileDisplay(supportMobile)}
              </a>
            </div>
          )}

          {canShowWhatsApp && (
            <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-1">
              <div className="w-8 h-8 rounded-xl bg-green-500/10 text-green-500 flex items-center justify-center mb-2">
                <MessageSquare className="w-4 h-4" />
              </div>
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">WhatsApp Desk</p>
              {whatsappDigits.length >= 10 ? (
                <a
                  href={`https://wa.me/${whatsappDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-foreground hover:text-green-500 transition-colors block"
                >
                  {formatIndianMobileDisplay(whatsappContactNumber)}
                </a>
              ) : (
                <p className="text-xs font-semibold text-foreground">{formatIndianMobileDisplay(whatsappContactNumber)}</p>
              )}
            </div>
          )}

          {canShowHours && (
            <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-1">
              <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center mb-2">
                <Clock className="w-4 h-4" />
              </div>
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Desk Hours</p>
              <p className="text-xs text-foreground font-medium leading-relaxed">{officeHours}</p>
            </div>
          )}

          {canShowAddress && (
            <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-1">
              <div className="w-8 h-8 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center mb-2">
                <MapPin className="w-4 h-4" />
              </div>
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Office Address</p>
              <p className="text-xs text-foreground font-medium leading-relaxed" title={formattedAddress}>
                {formattedAddress}
              </p>
            </div>
          )}

          {canShowWebsite && (
            <div className="p-4 rounded-2xl bg-card border border-border/80 shadow-sm space-y-1">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center mb-2">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Official Website</p>
              <a
                href={officialWebsiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-foreground hover:text-primary transition-colors block truncate"
                title={officialWebsiteUrl}
              >
                {officialWebsiteUrl}
              </a>
            </div>
          )}
        </div>
      )}

      {settings?.contactFormEnabled === false ? (
        <div className="bg-card border border-border/80 rounded-3xl p-8 sm:p-12 text-center space-y-4 shadow-xl">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto border border-amber-500/20">
            <Mail className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold">Contact Form Temporarily Closed</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
            Direct web submissions are currently paused.
            {fallbackEmail
              ? " You can reach the webmaster team directly via email:"
              : " Please check back later when public inquiries reopen."}
          </p>
          {fallbackEmail && (
            <div className="pt-2">
              <a
                href={`mailto:${fallbackEmail}`}
                className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition inline-flex items-center gap-2"
              >
                <Mail className="w-4 h-4" /> {fallbackEmail}
              </a>
            </div>
          )}
        </div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-card border border-border/80 rounded-3xl p-6 sm:p-10 shadow-xl"
        >
          {submitted ? (
            <div className="text-center space-y-4 py-8">
              <div className="w-16 h-16 bg-emerald-500/10 text-emerald-500 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <h2 className="text-2xl font-bold">Message Sent Successfully</h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Thank you for reaching out. The webmaster team will review your message and respond via email as soon as possible.
              </p>
              <button
                type="button"
                onClick={() => setSubmitted(false)}
                className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition"
              >
                Send Another Message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="contact-website-hp">Leave this field empty</label>
                <input
                  id="contact-website-hp"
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
                    htmlFor="contact-full-name"
                    className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5"
                  >
                    <User className="w-3.5 h-3.5 text-primary" /> Full Name *
                  </label>
                  <FullNameInput
                    id="contact-full-name"
                    required
                    value={name}
                    onChange={setName}
                    showIcon={false}
                    placeholder="YOUR FULL NAME"
                  />
                </div>

                {/* Email Address */}
                <div className="space-y-1.5">
                  <label htmlFor="contact-email" className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-primary" /> Email Address *
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    maxLength={150}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email address"
                    className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none transition"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {/* Mobile Number */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-primary" /> Mobile Number (Optional)
                  </label>
                  <PhoneInput
                    value={phone}
                    onChange={(val) => setPhone(val)}
                    required={false}
                    placeholder="Enter 10-digit mobile number"
                  />
                </div>

                {/* Subject */}
                <div className="space-y-1.5">
                  <label htmlFor="contact-subject" className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-primary" /> Subject *
                  </label>
                  <input
                    id="contact-subject"
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    maxLength={100}
                    placeholder="e.g. Listing Inquiry, Support, Bug Report"
                    className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none transition"
                  />
                  <CharacterCounter current={subject.length} max={100} />
                </div>
              </div>

              {/* Message */}
              <div className="space-y-1.5">
                <label htmlFor="contact-message" className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Message Content *
                </label>
                <textarea
                  id="contact-message"
                  required
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={1000}
                  placeholder="Describe your message or request in detail (minimum 20 characters)..."
                  className="w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none transition resize-none"
                />
                <CharacterCounter current={message.length} min={20} max={1000} />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 bg-primary text-primary-foreground font-bold rounded-xl text-sm hover:bg-primary/90 transition shadow-lg shadow-primary/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
              >
                {submitting ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Sending Message...</>
                ) : (
                  <><Send className="w-4 h-4" /> Send Message</>
                )}
              </button>
            </form>
          )}
        </motion.div>
      )}

      <OfficialChannelsBlock
        settings={settings}
        heading="Official Channels"
        variant="card"
      />
    </div>
  );
}
