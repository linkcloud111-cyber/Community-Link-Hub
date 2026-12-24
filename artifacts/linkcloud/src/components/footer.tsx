import { Cloud, Mail, ExternalLink, Phone, MapPin, Clock } from "lucide-react";
import { Link, useLocation } from "wouter";
import { SiWhatsapp } from "react-icons/si";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { buildResponsiveCloudinaryImageProps } from "@/lib/cloudinary";
import { OfficialChannelsBlock } from "@/components/OfficialChannelsBlock";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { usePublishedExplorePages } from "@/lib/cms-client";
import {
  buildFormattedAddress,
  cleanContactValue,
  cleanPublicUrl,
} from "@/lib/contact-utils";
import { formatIndianMobileDisplay, normalizeIndianPhoneOnRead } from "@/lib/utils";
import { shouldShowPublicSubmitCta } from "@/lib/submission-availability";
import type { CmsPageSlug } from "@/lib/types";

export default function Footer() {
  const [location] = useLocation();
  const { settings, settingsReady } = useSiteSettings();
  const { availability: submissionAvailability } = useSubmissionMode();
  const { user, isWebmaster } = useAuth();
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

  // Respect CMS footerVisible flag once explorePages resolves (fail-open during load/error)
  const isCmsFooterLinkVisible = (slug: CmsPageSlug): boolean => {
    if (exploreLoading || exploreError || explorePages.length === 0) {
      return true;
    }
    const found = explorePages.find((p) => p.slug === slug);
    if (!found) {
      return true;
    }
    return found.footerVisible !== false;
  };

  const getCmsFooterLabel = (
    slug: CmsPageSlug,
    enFallback: string,
    hiFallback: string
  ): string => {
    const found = !exploreLoading && !exploreError
      ? explorePages.find((p) => p.slug === slug)
      : undefined;
    if (isHi) {
      return found?.titleHi?.trim() || hiFallback;
    }
    return enFallback;
  };

  const showSubmitLink = shouldShowPublicSubmitCta(
    submissionAvailability,
    Boolean(user),
    Boolean(isWebmaster)
  );
  const showContactLink = settings?.contactFormEnabled !== false;
  const showComplaintLink = settings?.complaintSystemEnabled !== false;
  const showAbout = isCmsFooterLinkVisible("about");
  const showFaq = isCmsFooterLinkVisible("faq");
  const showHelp = isCmsFooterLinkVisible("help");
  const showPrivacy = isCmsFooterLinkVisible("privacy");
  const showTerms = isCmsFooterLinkVisible("terms");
  const showDmca = isCmsFooterLinkVisible("dmca");
  const showDisclaimer = isCmsFooterLinkVisible("disclaimer");

  const linkClass =
    "inline-block py-0.5 text-sm text-muted-foreground hover:text-primary transition-colors leading-snug break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm";
  const headingClass =
    "font-semibold text-xs uppercase tracking-wider text-foreground mb-3.5";

  return (
    <footer className="border-t border-border bg-card mt-auto overflow-x-clip">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-14">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-10 xl:gap-8">
          {/* Brand & Legitimate Configured Details */}
          <div className="xl:col-span-4 space-y-4 min-w-0">
            <Link href="/" className="flex items-center gap-2.5 group w-fit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
              <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground shadow-sm shrink-0">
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
              <p className={`text-sm text-muted-foreground leading-relaxed max-w-sm ${isHi ? "lc-devanagari" : ""}`}>
                {footerDesc}
              </p>
            ) : (
              <div className="space-y-2 max-w-sm" aria-label="Loading site description">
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
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{officialContactEmail}</span>
                  </a>
                )}

                {canShowSupportEmail && (
                  <a
                    href={`mailto:${supportEmail}`}
                    className="flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors text-xs"
                    title="Support Email"
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{supportEmail}</span>
                  </a>
                )}

                {canShowPhone && (
                  <a
                    href={`tel:${normalizeIndianPhoneOnRead(supportMobile).replace(/\s+/g, "")}`}
                    className="flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors text-xs"
                    title="Official Helpline"
                  >
                    <Phone className="w-3.5 h-3.5 shrink-0" />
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
                      <SiWhatsapp className="w-3.5 h-3.5 shrink-0" />
                      <span>{formatIndianMobileDisplay(whatsappContactNumber)}</span>
                    </a>
                  ) : (
                    <div className="flex items-center gap-2 text-muted-foreground text-xs">
                      <SiWhatsapp className="w-3.5 h-3.5 shrink-0" />
                      <span>{formatIndianMobileDisplay(whatsappContactNumber)}</span>
                    </div>
                  )
                )}

                {canShowAddress && (
                  <div className="flex items-start gap-2 text-muted-foreground text-xs leading-relaxed">
                    <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{formattedAddress}</span>
                  </div>
                )}

                {canShowHours && (
                  <div className="flex items-center gap-2 text-muted-foreground text-xs">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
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
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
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
              className="pt-1"
            />
          </div>

          {/* Exactly Four Public Footer Navigation Groups */}
          <nav
            aria-label={t("Footer Navigation", "फ़ूटर नेविगेशन")}
            className={`xl:col-span-8 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-8 min-w-0 ${isHi ? "lc-devanagari" : ""}`}
          >
            {/* Group 1 — EXPLORE */}
            <div className="min-w-0">
              <h2 className={headingClass}>
                {t("Explore", "खोजें")}
              </h2>
              <ul className="space-y-2.5">
                <li>
                  <Link href="/groups" className={linkClass}>
                    {t("Browse Communities", "ग्रुप देखें")}
                  </Link>
                </li>
                {showSubmitLink && (
                  <li>
                    <Link href="/submit" rel="nofollow" className={linkClass}>
                      {t("Submit a Community", "कम्युनिटी जोड़ें")}
                    </Link>
                  </li>
                )}
              </ul>
            </div>

            {/* Group 2 — LINKCLOUD */}
            <div className="min-w-0">
              <h2 className={headingClass}>
                {siteName}
              </h2>
              <ul className="space-y-2.5">
                {showAbout && (
                  <li>
                    <Link href="/about" className={linkClass}>
                      {getCmsFooterLabel(
                        "about",
                        `About ${siteName}`,
                        `${siteName} के बारे में`
                      )}
                    </Link>
                  </li>
                )}
                {showFaq && (
                  <li>
                    <Link href="/faq" className={linkClass}>
                      {getCmsFooterLabel(
                        "faq",
                        "Frequently Asked Questions",
                        "अक्सर पूछे जाने वाले सवाल"
                      )}
                    </Link>
                  </li>
                )}
              </ul>
            </div>

            {/* Group 3 — SUPPORT */}
            <div className="min-w-0">
              <h2 className={headingClass}>
                {t("Support", "सहायता")}
              </h2>
              <ul className="space-y-2.5">
                {showContactLink && (
                  <li>
                    <Link href="/contact" className={linkClass}>
                      {t("Contact Us", "संपर्क करें")}
                    </Link>
                  </li>
                )}
                {showComplaintLink && (
                  <li>
                    <Link
                      href="/complaint"
                      className={`${linkClass} text-destructive/90 hover:text-destructive font-medium`}
                    >
                      {t("Submit a Complaint", "शिकायत दर्ज करें")}
                    </Link>
                  </li>
                )}
                {showHelp && (
                  <li>
                    <Link href="/help" className={linkClass}>
                      {getCmsFooterLabel("help", "Help Center", "सहायता केंद्र")}
                    </Link>
                  </li>
                )}
              </ul>
            </div>

            {/* Group 4 — LEGAL */}
            <div className="min-w-0">
              <h2 className={headingClass}>
                {t("Legal", "कानूनी नीतियाँ")}
              </h2>
              <ul className="space-y-2.5">
                {showPrivacy && (
                  <li>
                    <Link href="/privacy" className={linkClass}>
                      {getCmsFooterLabel("privacy", "Privacy Policy", "गोपनीयता नीति")}
                    </Link>
                  </li>
                )}
                {showTerms && (
                  <li>
                    <Link href="/terms" className={linkClass}>
                      {getCmsFooterLabel("terms", "Terms & Conditions", "नियम एवं शर्तें")}
                    </Link>
                  </li>
                )}
                {showDmca && (
                  <li>
                    <Link href="/dmca" className={linkClass}>
                      {getCmsFooterLabel(
                        "dmca",
                        "DMCA & Copyright Takedown Policy",
                        "DMCA एवं कॉपीराइट नीति"
                      )}
                    </Link>
                  </li>
                )}
                {showDisclaimer && (
                  <li>
                    <Link href="/disclaimer" className={linkClass}>
                      {getCmsFooterLabel("disclaimer", "Legal Disclaimer", "कानूनी अस्वीकरण")}
                    </Link>
                  </li>
                )}
              </ul>
            </div>
          </nav>
        </div>

        {/* Bottom bar: Copyright, Language Switch, Webmaster Login */}
        <div className="border-t border-border mt-10 pt-6 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          {settingsReady ? (
            <p className={`text-center md:text-left break-words min-w-0 ${isHi ? "lc-devanagari" : ""}`}>
              {copyright}
            </p>
          ) : (
            <div className="h-3.5 w-52 rounded skeleton-shimmer" aria-label="Loading copyright" />
          )}

          <div className="flex flex-wrap items-center justify-center md:justify-end gap-x-4 gap-y-2.5">
            <LanguageSwitcher />
            {!isWebmaster && (
              <Link
                href="/webmaster/login"
                rel="nofollow"
                className="font-sans hover:text-primary transition-colors whitespace-nowrap"
              >
                {t("Webmaster Login", "वेबमास्टर लॉगिन")}
              </Link>
            )}
            <span className="flex items-center gap-1 whitespace-nowrap">
              <span className={isHi ? "lc-devanagari" : ""}>
                {t("For Indian communities only", "केवल भारतीय समुदायों के लिए")}
              </span>
              <span aria-hidden="true">🇮🇳</span>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
