import { Cloud, Mail, ExternalLink, Phone, MapPin, Clock, Linkedin } from "lucide-react";
import { Link, useLocation } from "wouter";
import {
  SiWhatsapp,
  SiTelegram,
  SiDiscord,
  SiFacebook,
  SiInstagram,
  SiX,
  SiYoutube,
  SiReddit,
  SiGithub,
} from "react-icons/si";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { PlatformIcon } from "@/components/platform-icon";
import { usePublishedExplorePages } from "@/lib/cms-client";
import { CMS_PAGE_LABELS } from "@/lib/cms-schema";
import {
  buildFormattedAddress,
  cleanContactValue,
  cleanPublicUrl,
  getBalancedSocialGridClass,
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
    "Discover and share moderated WhatsApp, Telegram, Discord, and other public community groups across India.";
  const copyright =
    settings?.copyrightText || `© ${year} ${siteName}. All rights reserved.`;

  // Dynamic official social links from Webmaster configuration (configured & valid only)
  const socialLinks = [
    { name: "WhatsApp", url: cleanPublicUrl(settings?.whatsappUrl), icon: SiWhatsapp, hover: "hover:text-green-600 dark:hover:text-green-400" },
    { name: "Telegram", url: cleanPublicUrl(settings?.telegramUrl), icon: SiTelegram, hover: "hover:text-sky-600 dark:hover:text-sky-400" },
    { name: "Discord", url: cleanPublicUrl((settings as { discordUrl?: string } | undefined)?.discordUrl), icon: SiDiscord, hover: "hover:text-indigo-600 dark:hover:text-indigo-400" },
    { name: "YouTube", url: cleanPublicUrl(settings?.youtubeUrl), icon: SiYoutube, hover: "hover:text-red-600 dark:hover:text-red-400" },
    { name: "Instagram", url: cleanPublicUrl(settings?.instagramUrl), icon: SiInstagram, hover: "hover:text-pink-600 dark:hover:text-pink-400" },
    { name: "Facebook", url: cleanPublicUrl(settings?.facebookUrl), icon: SiFacebook, hover: "hover:text-blue-600 dark:hover:text-blue-400" },
    { name: "LinkedIn", url: cleanPublicUrl(settings?.linkedinUrl), icon: Linkedin, hover: "hover:text-blue-600 dark:hover:text-blue-400" },
    { name: "X", url: cleanPublicUrl(settings?.twitterUrl), icon: SiX, hover: "hover:text-foreground" },
    { name: "Reddit", url: cleanPublicUrl(settings?.redditUrl), icon: SiReddit, hover: "hover:text-orange-600 dark:hover:text-orange-400" },
    { name: "GitHub", url: cleanPublicUrl(settings?.githubUrl), icon: SiGithub, hover: "hover:text-foreground" },
  ].filter((s) => Boolean(s.url));

  const socialGridColsClass = getBalancedSocialGridClass(socialLinks.length);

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
                    src={settings.logoUrl}
                    alt={siteName}
                    width={20}
                    height={20}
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

            {/* Official Social Channels configured by Webmaster */}
            {socialLinks.length > 0 && (
              <div className="pt-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  Official Channels
                </p>
                <div className={`inline-grid ${socialGridColsClass} gap-2 w-fit`}>
                  {socialLinks.map((s) => {
                    const Icon = s.icon;
                    return (
                      <a
                        key={s.name}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`w-9 h-9 rounded-lg bg-background border border-border flex items-center justify-center text-muted-foreground ${s.hover} hover:border-primary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                        title={s.name}
                        aria-label={s.name}
                      >
                        <Icon className="w-4 h-4" />
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Explore */}
          <div>
            <h2 className="font-semibold text-sm uppercase tracking-wider text-foreground mb-4">
              Explore
            </h2>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              <li>
                <Link href="/groups" className="hover:text-primary transition-colors">
                  Browse Communities
                </Link>
              </li>
              {shouldShowPublicSubmitCta(
                submissionAvailability,
                Boolean(user),
                Boolean(isWebmaster)
              ) && (
                <li>
                  <Link href="/submit" rel="nofollow" className="hover:text-primary transition-colors">
                    Submit a Community
                  </Link>
                </li>
              )}
              {!user && (
                <li>
                  <Link href="/login" rel="nofollow" className="hover:text-primary transition-colors">
                    Sign In
                  </Link>
                </li>
              )}
              {!user && settings?.userRegistrationEnabled !== false && (
                <li>
                  <Link href="/register" rel="nofollow" className="hover:text-primary transition-colors">
                    Create Account
                  </Link>
                </li>
              )}
              {exploreLoading || exploreError ? (
                <>
                  <li>
                    <Link href="/about" className="hover:text-primary transition-colors">
                      About {siteName}
                    </Link>
                  </li>
                  <li>
                    <Link href="/faq" className="hover:text-primary transition-colors">
                      FAQ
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
                          ? p.title || `About ${siteName}`
                          : p.title || CMS_PAGE_LABELS[p.slug]}
                      </Link>
                    </li>
                  ))
              )}
            </ul>
          </div>

          {/* Legal & Support */}
          <div>
            <h2 className="font-semibold text-sm uppercase tracking-wider text-foreground mb-4">
              Support &amp; Legal
            </h2>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              {settings?.contactFormEnabled !== false && (
                <li>
                  <Link href="/contact" className="hover:text-primary transition-colors">
                    Contact Us
                  </Link>
                </li>
              )}
              {settings?.complaintSystemEnabled !== false && (
                <li>
                  <Link href="/complaint" className="hover:text-primary transition-colors text-destructive font-semibold">
                    Submit Complaint
                  </Link>
                </li>
              )}
              {exploreLoading || exploreError ? (
                <>
                  <li>
                    <Link href="/help" className="hover:text-primary transition-colors">
                      Help Center
                    </Link>
                  </li>
                  <li>
                    <Link href="/privacy" className="hover:text-primary transition-colors">
                      Privacy Policy
                    </Link>
                  </li>
                  <li>
                    <Link href="/terms" className="hover:text-primary transition-colors">
                      Terms of Service
                    </Link>
                  </li>
                  <li>
                    <Link href="/dmca" className="hover:text-primary transition-colors">
                      DMCA
                    </Link>
                  </li>
                  <li>
                    <Link href="/disclaimer" className="hover:text-primary transition-colors">
                      Disclaimer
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
                  .map((p) => (
                    <li key={p.slug}>
                      <Link href={p.route} className="hover:text-primary transition-colors">
                        {p.title || CMS_PAGE_LABELS[p.slug]}
                      </Link>
                    </li>
                  ))
              )}
            </ul>
          </div>

          {/* Platforms */}
          <div>
            <h2 className="font-semibold text-sm uppercase tracking-wider text-foreground mb-4">
              Platforms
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
                  Webmaster Login
                </Link>
                <span aria-hidden="true">•</span>
              </>
            )}
            <span className="flex items-center gap-1">
              <span>For Indian communities only</span>
              <span aria-hidden="true">🇮🇳</span>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

