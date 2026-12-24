import { Cloud, Mail, ExternalLink, Phone, MapPin, Clock } from "lucide-react";
import { Link, useLocation } from "wouter";
import { SiWhatsapp } from "react-icons/si";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { buildResponsiveCloudinaryImageProps } from "@/lib/cloudinary";
import { PlatformIcon } from "@/components/platform-icon";
import { OfficialChannelsBlock } from "@/components/OfficialChannelsBlock";
import { usePublishedExplorePages } from "@/lib/cms-client";
import { CMS_PAGE_LABELS } from "@/lib/cms-schema";
import {
  buildFormattedAddress,
  cleanContactValue,
  cleanPublicUrl,
} from "@/lib/contact-utils";
import { formatIndianMobileDisplay, normalizeIndianPhoneOnRead } from "@/lib/utils";
import { slugifySeoSegment } from "@/lib/seo-builder";
import { shouldShowPublicSubmitCta } from "@/lib/submission-availability";

export default function Footer() {
  const [location] = useLocation();
  const { settings, settingsReady } = useSiteSettings();
  const { availability: submissionAvailability } = useSubmissionMode();
  const { user, isWebmaster } = useAuth();
  const { activePlatforms: enabledPlatforms } = useTaxonomy();
  const { t, isHi } = useLanguage();
  const { pages: explorePages, loading: exploreLoading, error: exploreError } =
    usePublishedExplorePages();
  const year = new Date().getFullYear();

  // Hide global footer on Webmaster Login page
  if (location === "/webmaster/login") {
    return null;
  }

  // Respect Webmaster's Homepage Section Toggle: footerEnabled
  if (settings?.footerEnabled === false) {
    return null;
  }

  const siteName = settings?.siteName || "LinkCloud";
  const officialContactEmail = cleanContactValue(settings?.officialContactEmail);
  const supportEmail = cleanContactValue(settings?.supportEmail);
  const supportMobile = cleanContactValue(settings?.supportMobile);
  const whatsappContactNumber = cleanContactValue(settings?.whatsappContactNumber);
  const whatsappDigits = whatsappContactNumber.replace(/[^0-9]/g, "");
  const officialWebsiteUrl = cleanPublicUrl(settings?.officialWebsiteUrl);
  const officeHours = cleanContactValue(settings?.officeHours);
  const formattedAddress = buildFormattedAddress(settings);

  const showFooterContacts =
    settings?.showCompleteContactSection !== false &&
    settings?.showContactInFooter !== false;
  const canShowContactEmail = showFooterContacts && settings?.showContactEmail !== false && Boolean(officialContactEmail);
  const canShowSupportEmail = showFooterContacts && settings?.showSupportEmail !== false && Boolean(supportEmail);
  const canShowPhone = showFooterContacts && settings?.showPhoneNumber !== false && Boolean(supportMobile);
  const canShowWhatsApp = showFooterContacts && settings?.showWhatsAppContact !== false && Boolean(whatsappContactNumber);
  const canShowAddress = showFooterContacts && settings?.showAddress !== false && Boolean(formattedAddress);
  const canShowHours = showFooterContacts && settings?.showOfficeHours !== false && Boolean(officeHours);
  const canShowWebsite = showFooterContacts && settings?.showOfficialWebsite !== false && Boolean(officialWebsiteUrl);

  const footerDesc =
    settings?.footerDescription ||
    t(
      "Discover and share moderated WhatsApp, Telegram, Discord, and other public community groups across India.",
      "भारत भर के जाँचे गए WhatsApp, Telegram, Discord और अन्य सार्वजनिक कम्युनिटी ग्रुप खोजें और साझा करें।"
    );
  const copyright =
    settings?.copyrightText ||
    t(
      `© ${year} ${siteName}. All rights reserved.`,
      `© ${year} ${siteName}. सर्वाधिकार सुरक्षित।`
    );

  return (
    <footer className="border-t border-border bg-card mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
          {/* Brand */}
          <div className="lg:col-span-1 space-y-4">
            <Link href="/" className="flex items-center gap-2.5 group w-fit">
              <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground shadow-sm">
                {settings?.logoUrl ? (
                  <img
                    {...buildResponsiveCloudinaryImageProps(settings.logoUrl, 20, 20, { mode: "limit", sizes: "20px" })}
                    alt={siteName}
                    loading="lazy"
                    decoding="async"
                    className="w-5 h-5 rounded object-contain"
                  />
                ) : (
                  <Cloud className="w-4 h-4" />
                )}
              </div>
              <span className="font-bold text-lg tracking-tight text-foreground">{siteName}</span>
            </Link>
            {settingsReady ? (
              <p className="text-sm text-muted-foreground leading-relaxed max-w-xs">
                {footerDesc}
              </p>
            ) : (
              <div className="space-y-2 max-w-xs" aria-label="Loading site description">
                <div className="h-3.5 w-full rounded skeleton-shimmer" />
                <div className="h-3.5 w-4/5 rounded skeleton-shimmer" />
              </div>
            )}

            {(canShowContactEmail || canShowSupportEmail || canShowPhone || canShowWhatsApp || canShowAddress || canShowHours || canShowWebsite) && (
              <div className="space-y-1.5 text-sm">
                {canShowContactEmail && (
                  <a
                    href={`mailto:${officialContactEmail}`}
                    className="flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors text-xs"
                    title="Official Contact Email"
                  >
                    <Mail className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{officialContactEmail}</span>
                  </a>
                )}

                {canShowSupportEmail && (
                  <a
                    href={`mailto:${supportEmail}`}
                    className="flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors text-xs"
                    title="Support Email"
                  >
                    <Mail className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{supportEmail}</span>
                  </a>
                )}

                {canShowPhone && (
                  <a
                    href={`tel:${normalizeIndianPhoneOnRead(supportMobile).replace(/\s+/g, "")}`}
                    className="flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors text-xs"
                    title="Official Helpline"
                  >
                    <Phone className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>{formatIndianMobileDisplay(supportMobile)}</span>
                  </a>
                )}

                {canShowWhatsApp && (
                  whatsappDigits.length >= 10 ? (
                    <a
                      href={`https://wa.me/${whatsappDigits}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 text-muted-foreground hover:text-green-600 dark:hover:text-green-400 transition-colors text-xs"
                      title="WhatsApp Support"
                    >
                      <SiWhatsapp className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{formatIndianMobileDisplay(whatsappContactNumber)}</span>
                    </a>
                  ) : (
                    <div className="flex items-center gap-2 text-muted-foreground text-xs">
                      <SiWhatsapp className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{formatIndianMobileDisplay(whatsappContactNumber)}</span>
                    </div>
                  )
                )}

                {canShowAddress && (
                  <div className="flex items-start gap-2 text-muted-foreground text-xs leading-relaxed">
                    <MapPin className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    <span>{formattedAddress}</span>
                  </div>
                )}

                {canShowHours && (
                  <div className="flex items-center gap-2 text-muted-foreground text-xs">
                    <Clock className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>{officeHours}</span>
                  </div>
                )}

                {canShowWebsite && (
                  <a
                    href={officialWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors text-xs"
                    title="Official Website"
                  >
                    <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{officialWebsiteUrl}</span>
                  </a>
                )}
              </div>
            )}

            {/* Official Social Channels configured by Webmaster (renders nothing when disabled or empty) */}
            <OfficialChannelsBlock
              settings={settings}
              heading={t("Official Channels", "आधिकारिक चैनल")}
              variant="footer"
              className="pt-2"
            />
          </div>

          {/* Explore */}
          <div className={isHi ? "lc-devanagari" : ""}>
            <h2 className="font-semibold text-sm uppercase tracking-wider text-foreground mb-4">
              {t("Explore", "खोजें")}
            </h2>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              <li>
                <Link href="/groups" className="hover:text-primary transition-colors">
                  {t("Browse Communities", "ग्रुप देखें")}
                </Link>
              </li>
              {shouldShowPublicSubmitCta(
                submissionAvailability,
                Boolean(user),
                Boolean(isWebmaster)
              ) && (
                <li>
                  <Link href="/submit" rel="nofollow" className="hover:text-primary transition-colors">
                    {t("Submit a Community", "अपना ग्रुप जोड़ें")}
                  </Link>
                </li>
              )}
              {!user && (
                <li>
                  <Link href="/login" rel="nofollow" className="hover:text-primary transition-colors">
                    {t("Sign In", "लॉगिन")}
                  </Link>
                </li>
              )}
              {!user && settings?.userRegistrationEnabled !== false && (
                <li>
                  <Link href="/register" rel="nofollow" className="hover:text-primary transition-colors">
                    {t("Create Account", "खाता बनाएँ")}
                  </Link>
                </li>
              )}
              {exploreLoading || exploreError ? (
                <>
                  <li>
                    <Link href="/about" className="hover:text-primary transition-colors">
                      {t(`About ${siteName}`, `${siteName} के बारे में`)}
                    </Link>
                  </li>
                  <li>
                    <Link href="/faq" className="hover:text-primary transition-colors">
                      {t("FAQ", "सामान्य प्रश्न")}
                    </Link>
                  </li>
                </>
              ) : (
                explorePages
                  .filter(
                    (p) =>
                      p.footerVisible !== false &&
                      (p.slug === "about" || p.slug === "faq")
                  )
                  .map((p) => (
                    <li key={p.slug}>
                      <Link href={p.route} className="hover:text-primary transition-colors">
                        {p.slug === "about"
                          ? (isHi && p.titleHi) || p.title || t(`About ${siteName}`, `${siteName} के बारे में`)
                          : (isHi && p.titleHi) || p.title || t(CMS_PAGE_LABELS[p.slug], "सामान्य प्रश्न")}
                      </Link>
                    </li>
                  ))
              )}
            </ul>
          </div>

          {/* Legal & Support */}
          <div className={isHi ? "lc-devanagari" : ""}>
            <h2 className="font-semibold text-sm uppercase tracking-wider text-foreground mb-4">
              {t("Support & Legal", "सहायता व नीतियाँ")}
            </h2>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              {settings?.contactFormEnabled !== false && (
                <li>
                  <Link href="/contact" className="hover:text-primary transition-colors">
                    {t("Contact Us", "संपर्क करें")}
                  </Link>
                </li>
              )}
              {settings?.complaintSystemEnabled !== false && (
                <li>
                  <Link href="/complaint" className="hover:text-primary transition-colors text-destructive font-semibold">
                    {t("Submit Complaint", "शिकायत दर्ज करें")}
                  </Link>
                </li>
              )}
              {exploreLoading || exploreError ? (
                <>
                  <li>
                    <Link href="/help" className="hover:text-primary transition-colors">
                      {t("Help Center", "सहायता केंद्र")}
                    </Link>
                  </li>
                  <li>
                    <Link href="/privacy" className="hover:text-primary transition-colors">
                      {t("Privacy Policy", "गोपनीयता नीति")}
                    </Link>
                  </li>
                  <li>
                    <Link href="/terms" className="hover:text-primary transition-colors">
                      {t("Terms of Service", "सेवा की शर्तें")}
                    </Link>
                  </li>
                  <li>
                    <Link href="/dmca" className="hover:text-primary transition-colors">
                      {t("DMCA", "कॉपीराइट (DMCA)")}
                    </Link>
                  </li>
                  <li>
                    <Link href="/disclaimer" className="hover:text-primary transition-colors">
                      {t("Disclaimer", "अस्वीकरण")}
                    </Link>
                  </li>
                </>
              ) : (
                explorePages
                  .filter(
                    (p) =>
                      p.footerVisible !== false &&
                      (p.slug === "help" || p.isLegalPage)
                  )
                  .map((p) => {
                    const hiFallback: Partial<Record<string, string>> = {
                      help: "सहायता केंद्र",
                      privacy: "गोपनीयता नीति",
                      terms: "सेवा की शर्तें",
                      dmca: "कॉपीराइट (DMCA)",
                      disclaimer: "अस्वीकरण",
                    };
                    return (
                      <li key={p.slug}>
                        <Link href={p.route} className="hover:text-primary transition-colors">
                          {isHi
                            ? p.titleHi || hiFallback[p.slug] || p.title || CMS_PAGE_LABELS[p.slug]
                            : p.title || CMS_PAGE_LABELS[p.slug]}
                        </Link>
                      </li>
                    );
                  })
              )}
            </ul>
          </div>

          {/* Platforms */}
          <div className={isHi ? "lc-devanagari" : ""}>
            <h2 className="font-semibold text-sm uppercase tracking-wider text-foreground mb-4">
              {t("Platforms", "प्लेटफॉर्म")}
            </h2>
            <ul className="space-y-2 text-sm text-muted-foreground">
              {enabledPlatforms.map((p) => {
                const platSlug = slugifySeoSegment((p as any).slug || p.name || p.id);
                const platformHref =
                  settings?.filterSettings?.platformFilterEnabled !== false && platSlug
                    ? `/platform/${encodeURIComponent(platSlug)}`
                    : "/groups";
                return (
                  <li key={p.id || p.name}>
                    <Link
                      href={platformHref}
                      className="flex items-center gap-2 hover:text-primary transition-colors group"
                    >
                      <PlatformIcon
                        platform={p.name}
                        color={p.themeColor}
                        icon={p.icon}
                        className="w-4 h-4 flex-shrink-0"
                      />
                      <span>{p.name}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="border-t border-border mt-12 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          {settingsReady ? (
            <p className="text-center sm:text-left break-words min-w-0">{copyright}</p>
          ) : (
            <div className="h-3.5 w-52 rounded skeleton-shimmer" aria-label="Loading copyright" />
          )}
          <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-sans">
            {!isWebmaster && (
              <>
                <Link
                  href="/webmaster/login"
                  rel="nofollow"
                  className="font-sans hover:text-primary transition-colors"
                >
                  {t("Webmaster Login", "वेबमास्टर लॉगिन")}
                </Link>
                <span aria-hidden="true">•</span>
              </>
            )}
            <span className="flex items-center gap-1">
              <span>{t("For Indian communities only", "केवल भारतीय समुदायों के लिए")}</span>
              <span aria-hidden="true">🇮🇳</span>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

