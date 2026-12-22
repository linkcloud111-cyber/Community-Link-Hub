import type {
  AuthorableCmsBlockType,
  CmsBlockType,
  CmsPageDocument,
  CmsPageSeo,
  CmsPageSlug,
  CmsPageStatus,
  CmsSectionBlock,
  CmsStepItem,
  FAQItem,
  HelpArticle,
} from "./types";

export const CMS_PAGE_SLUGS: readonly CmsPageSlug[] = [
  "about",
  "faq",
  "help",
  "privacy",
  "terms",
  "dmca",
  "disclaimer",
  "contact",
  "complaint",
] as const;

export const LEGAL_PAGE_SLUGS: readonly CmsPageSlug[] = [
  "privacy",
  "terms",
  "dmca",
  "disclaimer",
] as const;

export const CMS_PAGE_ROUTES: Record<CmsPageSlug, string> = {
  about: "/about",
  faq: "/faq",
  help: "/help",
  privacy: "/privacy",
  terms: "/terms",
  dmca: "/dmca",
  disclaimer: "/disclaimer",
  contact: "/contact",
  complaint: "/complaint",
};

export const CMS_PAGE_LABELS: Record<CmsPageSlug, string> = {
  about: "About Us",
  faq: "FAQ",
  help: "Help Center",
  privacy: "Privacy Policy",
  terms: "Terms & Conditions",
  dmca: "DMCA Copyright Policy",
  disclaimer: "Legal Disclaimer",
  contact: "Contact Us",
  complaint: "Grievance Desk",
};

export const CMS_PAGE_DEFAULT_ORDER: Record<CmsPageSlug, number> = {
  about: 1,
  faq: 2,
  help: 3,
  privacy: 4,
  terms: 5,
  dmca: 6,
  disclaimer: 7,
  contact: 8,
  complaint: 9,
};

export const CMS_PAGE_DEFAULT_NAV_VISIBLE: Record<CmsPageSlug, boolean> = {
  about: true,
  faq: false,
  help: false,
  privacy: false,
  terms: false,
  dmca: false,
  disclaimer: false,
  contact: false,
  complaint: false,
};

export const ALLOWED_BLOCK_TYPES: readonly AuthorableCmsBlockType[] = [
  "heading",
  "paragraph",
  "bullet_list",
  "numbered_list",
  "link",
  "notice",
  "steps",
  "contact_info",
] as const;

/**
 * Legacy 1-line placeholder strings shipped in earlier builds.
 * Used strictly to detect incomplete legacy pages and preserve them
 * in revision history without ever presenting them as complete production copy.
 */
export const KNOWN_LEGACY_PLACEHOLDERS: string[] = [
  "linkcloud respects user privacy. we do not store or inspect private chat content, messages, or member lists.",
  "by using linkcloud, users agree not to submit illegal, spam, copyrighted, or prohibited group links.",
  "to file a copyright takedown request under dmca, please email support@linkcloud.in with link details.",
  "linkcloud is a public indexing platform and is not affiliated with whatsapp, telegram, discord, meta, or google.",
  "linkcloud is india's leading verified directory for whatsapp, telegram, and discord communities.",
];

export function isValidCmsSlug(slug: unknown): slug is CmsPageSlug {
  return typeof slug === "string" && (CMS_PAGE_SLUGS as readonly string[]).includes(slug);
}

export function isLegalCmsSlug(slug: unknown): slug is CmsPageSlug {
  return typeof slug === "string" && (LEGAL_PAGE_SLUGS as readonly string[]).includes(slug);
}

export function isProtectedCoreCmsSlug(slug: unknown): slug is CmsPageSlug {
  return isValidCmsSlug(slug);
}

export function getCmsRouteForSlug(slug: CmsPageSlug): string {
  return CMS_PAGE_ROUTES[slug];
}

/**
 * Validates URLs strictly to allow safe relative paths, http(s), and mailto.
 * Explicitly blocks javascript:, data:, vbscript:, file:, and protocol-relative //.
 */
export function isSafeCmsUrl(rawUrl: unknown, allowMailto = false): boolean {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return false;
  // Reject ASCII control chars or whitespace tricks inside scheme
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("file:") ||
    lower.startsWith("//")
  ) {
    return false;
  }

  if (trimmed.startsWith("/")) {
    return true;
  }
  if (allowMailto && lower.startsWith("mailto:")) {
    return /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed);
  }
  return lower.startsWith("https://") || lower.startsWith("http://");
}

/**
 * Strips control characters and dangerous HTML/script payloads from plain text input.
 * LinkCloud CMS stores structured plain text blocks (no raw HTML execution).
 */
export function sanitizeCmsText(raw: unknown, maxLen = 4000): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?(script|style|iframe|object|embed|svg|img|link|meta|form)[^>]*>/gi, "")
    .replace(/\bon\w+\s*=/gi, "")
    .trim()
    .slice(0, maxLen);
}

export function isIncompleteLegacyText(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return true;
  if (KNOWN_LEGACY_PLACEHOLDERS.includes(normalized)) return true;
  return normalized.length < 160 && !normalized.includes("\n");
}

export function generateBlockId(): string {
  return `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export interface CmsValidationResult {
  valid: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  normalized?: {
    slug: CmsPageSlug;
    route: string;
    title: string;
    subtitle: string;
    description: string;
    blocks: CmsSectionBlock[];
    seo: CmsPageSeo;
    isLegalPage: boolean;
    enabled: boolean;
    publicVisible: boolean;
    footerVisible: boolean;
    navVisible: boolean;
    displayOrder: number;
  };
}

export function validateAndNormalizeCmsPageInput(
  raw: any,
  opts?: { requireSubstantiveBlocks?: boolean }
): CmsValidationResult {
  const fieldErrors: Record<string, string> = {};

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "Malformed CMS payload: Expected JSON object." };
  }

  const slug = raw.slug;
  if (!isValidCmsSlug(slug)) {
    return {
      valid: false,
      error: `Invalid CMS page slug '${String(slug || "")}'. Must be one of: ${CMS_PAGE_SLUGS.join(", ")}.`,
    };
  }

  const title = sanitizeCmsText(raw.title, 140);
  if (title.length < 3) {
    fieldErrors.title = "Title must be at least 3 characters.";
  }

  const subtitle = sanitizeCmsText(raw.subtitle || "", 200);
  const description = sanitizeCmsText(raw.description || "", 400);
  if (description.length < 10) {
    fieldErrors.description = "Page summary description must be at least 10 characters.";
  }

  if (!Array.isArray(raw.blocks)) {
    fieldErrors.blocks = "Content blocks must be an array.";
  } else if (raw.blocks.length === 0) {
    fieldErrors.blocks = "At least one structured content section is required.";
  } else if (raw.blocks.length > 60) {
    fieldErrors.blocks = "Maximum 60 structured blocks allowed per CMS page.";
  }

  const normalizedBlocks: CmsSectionBlock[] = [];
  if (Array.isArray(raw.blocks)) {
    for (let i = 0; i < Math.min(raw.blocks.length, 60); i++) {
      const b = raw.blocks[i];
      if (!b || typeof b !== "object") {
        fieldErrors[`blocks.${i}`] = `Block #${i + 1} is malformed.`;
        continue;
      }
      if (b.type === "faq_item") {
        fieldErrors[`blocks.${i}`] =
          `Block #${i + 1} uses retired type 'faq_item'. Actual FAQ questions and answers must be managed exclusively in Webmaster → FAQ Management.`;
        continue;
      }
      if (!ALLOWED_BLOCK_TYPES.includes(b.type)) {
        fieldErrors[`blocks.${i}`] = `Block #${i + 1} has unsupported type '${String(b.type)}'.`;
        continue;
      }

      const id = sanitizeCmsText(b.id || generateBlockId(), 60) || generateBlockId();
      const type = b.type as AuthorableCmsBlockType;
      const heading = sanitizeCmsText(b.heading || "", 180);
      const text = sanitizeCmsText(b.text || "", 4000);

      if (type === "heading") {
        const headingText = text || heading;
        if (headingText.length < 2) {
          fieldErrors[`blocks.${i}`] = `Heading block #${i + 1} requires heading text.`;
        }
        normalizedBlocks.push({
          id,
          type,
          level: b.level === 3 ? 3 : 2,
          text: headingText,
        });
      } else if (type === "paragraph") {
        if (text.length < 5) {
          fieldErrors[`blocks.${i}`] = `Paragraph block #${i + 1} requires at least 5 characters.`;
        }
        normalizedBlocks.push({
          id,
          type,
          ...(heading ? { heading } : {}),
          text,
        });
      } else if (type === "bullet_list" || type === "numbered_list") {
        const items = Array.isArray(b.items)
          ? b.items
              .map((it: any) => sanitizeCmsText(String(it || ""), 500))
              .filter((it: string) => it.length > 0)
              .slice(0, 40)
          : [];
        if (items.length === 0) {
          fieldErrors[`blocks.${i}`] = `List block #${i + 1} requires at least one non-empty item.`;
        }
        normalizedBlocks.push({
          id,
          type,
          ...(heading ? { heading } : {}),
          items,
        });
      } else if (type === "link") {
        const label = sanitizeCmsText(b.label || "", 120);
        const url = typeof b.url === "string" ? b.url.trim() : "";
        if (!label) {
          fieldErrors[`blocks.${i}`] = `Link block #${i + 1} requires a link label.`;
        }
        if (!isSafeCmsUrl(url, true)) {
          fieldErrors[`blocks.${i}`] = `Link block #${i + 1} has a disallowed or invalid URL.`;
        }
        normalizedBlocks.push({
          id,
          type,
          ...(heading ? { heading } : {}),
          ...(text ? { text } : {}),
          label,
          url,
        });
      } else if (type === "notice") {
        if (text.length < 5) {
          fieldErrors[`blocks.${i}`] = `Notice block #${i + 1} requires notice text.`;
        }
        const tone = ["info", "warning", "important", "legal"].includes(b.tone)
          ? b.tone
          : "info";
        normalizedBlocks.push({
          id,
          type,
          ...(heading ? { heading } : {}),
          tone,
          text,
        });
      } else if (type === "steps") {
        const steps: CmsStepItem[] = Array.isArray(b.steps)
          ? b.steps
              .map((st: any) => ({
                title: sanitizeCmsText(st?.title || "", 160),
                description: sanitizeCmsText(st?.description || "", 1000),
              }))
              .filter((st: CmsStepItem) => st.title.length > 0 && st.description.length > 0)
              .slice(0, 25)
          : [];
        if (steps.length === 0) {
          fieldErrors[`blocks.${i}`] = `Steps block #${i + 1} requires at least one step with title & description.`;
        }
        normalizedBlocks.push({
          id,
          type,
          ...(heading ? { heading } : {}),
          steps,
        });
      } else if (type === "contact_info") {
        const contactEmail = sanitizeCmsText(b.contactEmail || "", 160);
        const contactNote = sanitizeCmsText(b.contactNote || "", 600);
        if (!contactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
          fieldErrors[`blocks.${i}`] = `Contact block #${i + 1} requires a valid verified contact email.`;
        }
        normalizedBlocks.push({
          id,
          type,
          ...(heading ? { heading } : {}),
          contactEmail,
          ...(contactNote ? { contactNote } : {}),
        });
      }
    }
  }

  // Publish completeness check
  if (opts?.requireSubstantiveBlocks) {
    const totalChars = normalizedBlocks.reduce((acc, blk) => {
      return (
        acc +
        (blk.text?.length || 0) +
        (blk.answer?.length || 0) +
        (blk.items?.join(" ").length || 0) +
        (blk.steps?.map((s) => `${s.title} ${s.description}`).join(" ").length || 0)
      );
    }, 0);
    if (totalChars < 60) {
      fieldErrors.blocks = "Published page content is too short or incomplete (minimum 60 characters across blocks).";
    }
  }

  const rawSeo = raw.seo && typeof raw.seo === "object" ? raw.seo : {};
  const seoTitle = sanitizeCmsText(rawSeo.seoTitle || title, 160);
  const seoDescription = sanitizeCmsText(rawSeo.seoDescription || description, 320);
  const seoKeywords = sanitizeCmsText(rawSeo.seoKeywords || "", 400);
  const canonicalUrl = typeof rawSeo.canonicalUrl === "string" ? rawSeo.canonicalUrl.trim() : "";
  const ogTitle = sanitizeCmsText(rawSeo.ogTitle || "", 160);
  const ogDescription = sanitizeCmsText(rawSeo.ogDescription || "", 320);
  const ogImage = typeof rawSeo.ogImage === "string" ? rawSeo.ogImage.trim() : "";

  if (canonicalUrl && !isSafeCmsUrl(canonicalUrl, false)) {
    fieldErrors["seo.canonicalUrl"] = "Canonical URL must be a valid relative path or http(s) URL.";
  }
  if (ogImage && !isSafeCmsUrl(ogImage, false)) {
    fieldErrors["seo.ogImage"] = "Open Graph image URL must be a valid relative path or http(s) URL.";
  }

  const errorKeys = Object.keys(fieldErrors);
  if (errorKeys.length > 0) {
    return {
      valid: false,
      error: fieldErrors[errorKeys[0]],
      fieldErrors,
    };
  }

  const rawOrder = Number(raw.displayOrder);
  const displayOrder = Number.isFinite(rawOrder)
    ? Math.max(0, Math.min(999, Math.floor(rawOrder)))
    : CMS_PAGE_DEFAULT_ORDER[slug];

  return {
    valid: true,
    normalized: {
      slug,
      route: getCmsRouteForSlug(slug),
      title,
      subtitle,
      description,
      blocks: normalizedBlocks,
      seo: {
        seoTitle,
        seoDescription,
        seoKeywords,
        ...(canonicalUrl ? { canonicalUrl } : {}),
        ...(ogTitle ? { ogTitle } : {}),
        ...(ogDescription ? { ogDescription } : {}),
        ...(ogImage ? { ogImage } : {}),
        noIndex: Boolean(rawSeo.noIndex),
      },
      isLegalPage: isLegalCmsSlug(slug),
      enabled: raw.enabled !== false,
      publicVisible: raw.publicVisible !== false,
      footerVisible: raw.footerVisible !== false,
      navVisible:
        raw.navVisible !== undefined
          ? Boolean(raw.navVisible)
          : CMS_PAGE_DEFAULT_NAV_VISIBLE[slug],
      displayOrder,
    },
  };
}

/**
 * Checks structured blocks for potentially unverified claims (fake office street
 * addresses, unverified telephone numbers, absolute security guarantees, etc.)
 * so Webmasters get an explicit review prompt before publishing.
 */
export function detectUnverifiedClaims(page: Pick<CmsPageDocument, "blocks" | "description">): string[] {
  const warnings: string[] = [];
  const combinedText = [
    page.description || "",
    ...page.blocks.map((b) =>
      [
        b.heading,
        b.text,
        b.question,
        b.answer,
        b.contactNote,
        ...(b.items || []),
        ...(b.steps?.map((s) => `${s.title} ${s.description}`) || []),
      ]
        .filter(Boolean)
        .join(" ")
    ),
  ]
    .join(" ")
    .toLowerCase();

  if (/100% secure|unhackable|guaranteed forever|military-grade encryption/.test(combinedText)) {
    warnings.push("Avoid absolute security claims (e.g. '100% secure' or 'military-grade encryption') unless verified.");
  }
  if (/\+91[\s-]?\d{4,5}[\s-]?\d{5}/.test(combinedText)) {
    warnings.push("Verify that any listed telephone/helpline number matches an active, authorized support line.");
  }
  if (/registered office:|headquarters at|suite \d+/.test(combinedText)) {
    warnings.push("Verify any physical street address against official legal registration records before publishing.");
  }

  return warnings;
}

/**
 * Detects whether a legal CMS document still contains unreviewed starter
 * draft notice boilerplate so the Webmaster UI flags it honestly.
 */
export function hasUnreviewedLegalDraftCopy(
  page: Pick<CmsPageDocument, "subtitle" | "description" | "blocks"> | null | undefined
): boolean {
  if (!page) return false;
  const combined = [
    page.subtitle || "",
    page.description || "",
    ...(Array.isArray(page.blocks)
      ? page.blocks.map((b) => `${b.heading || ""} ${b.text || ""}`)
      : []),
  ]
    .join(" ")
    .toLowerCase();

  return (
    combined.includes("draft legal") ||
    combined.includes("requires owner review before publishing") ||
    combined.includes("owner review required") ||
    combined.startsWith("draft ")
  );
}

/**
 * Generates clean, honest, non-fabricated starter draft templates for Auto Seed.
 * Legal pages ALWAYS initialize as 'draft' so they require explicit review & approval.
 */
export function buildDefaultCmsSeedTemplate(
  slug: CmsPageSlug,
  supportEmail = "",
  nowIso = new Date().toISOString(),
  actor = { uid: "system-seed", email: "system@localhost.invalid" }
): CmsPageDocument {
  const safeSupportEmail =
    typeof supportEmail === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail.trim())
      ? supportEmail.trim()
      : "";

  const baseMeta = {
    slug,
    route: getCmsRouteForSlug(slug),
    isLegalPage: isLegalCmsSlug(slug),
    enabled: true,
    publicVisible: true,
    footerVisible: true,
    navVisible: CMS_PAGE_DEFAULT_NAV_VISIBLE[slug],
    displayOrder: CMS_PAGE_DEFAULT_ORDER[slug],
    lastUpdated: nowIso,
    // Never auto-publish legal pages or unreviewed seeded templates
    status: "draft" as CmsPageStatus,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastPublishedAt: null,
    lastPublishedByUid: null,
    lastPublishedByEmail: null,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
  };

  switch (slug) {
    case "about":
      return {
        ...baseMeta,
        title: "About LinkCloud",
        subtitle: "Public Community Discovery Directory & Moderation Guidelines",
        description:
          "Learn how LinkCloud helps visitors discover public community invite links, how user accounts and submissions work, and how moderation and abuse reporting protect the directory.",
        seo: {
          seoTitle: "About Us — LinkCloud Community Directory",
          seoDescription:
            "Discover how LinkCloud organizes public messaging communities, handles account sign-in and group submissions, and moderates reported links.",
          seoKeywords: "about linkcloud, public community directory, group link guidelines, submit group",
          canonicalUrl: "/about",
          noIndex: false,
        },
        blocks: [
          {
            id: "about_intro",
            type: "paragraph",
            heading: "What LinkCloud Is",
            text: "LinkCloud is a structured public directory for discovering community invite links across messaging platforms such as WhatsApp, Telegram, Discord, and other social channels—organized by topic category, language, platform, and region.",
          },
          {
            id: "about_discovery",
            type: "bullet_list",
            heading: "Public Discovery & Search",
            items: [
              "Visitors can browse approved, active community listings without creating an account.",
              "Directory filters support searching by keyword, category, platform, language, and enabled state/district/city locations.",
              "Each group detail page displays platform info, category, tags, rules provided by the submitter, and safety reporting tools.",
            ],
          },
          {
            id: "about_accounts_submissions",
            type: "bullet_list",
            heading: "Accounts, Submissions & Moderation",
            items: [
              "Registered users can sign in via Email/Password, Google Sign-In, or Mobile OTP / Password login when enabled by the Webmaster.",
              "Signed-in members can submit public invite links through /submit when group submissions are open. Listings enter Webmaster review before public publication unless auto-approval is explicitly enabled.",
              "Members can manage submitted groups, saved favorites, profile information, verified email changes, and account deletion requests inside /dashboard.",
            ],
          },
          {
            id: "about_safety_reporting",
            type: "bullet_list",
            heading: "Reporting, Grievances & Support",
            items: [
              "Any visitor can report an invalid, expired, spam, or policy-violating invite link directly from a community card or detail page.",
              "Formal takedown notices and copyright or abuse escalations can be filed via the /complaint portal with a tracked Grievance Reference.",
              "General support and listing questions can be sent through the /contact page.",
            ],
          },
          {
            id: "about_independence",
            type: "notice",
            heading: "Platform Independence",
            tone: "info",
            text: "LinkCloud indexes publicly submitted community invite links only. It does not host external chat rooms or monitor private conversations inside third-party messaging platforms.",
          },
          {
            id: "about_links",
            type: "link",
            heading: "Explore & Help Resources",
            text: "Browse communities, read step-by-step walkthroughs, or review common questions.",
            label: "Browse Public Directory",
            url: "/groups",
          },
          ...(safeSupportEmail
            ? [
                {
                  id: "about_contact",
                  type: "contact_info" as const,
                  heading: "Official Support Contact",
                  contactEmail: safeSupportEmail,
                  contactNote:
                    "For listing help or general directory questions, use /contact or write to our official support address.",
                },
              ]
            : [
                {
                  id: "about_contact",
                  type: "link" as const,
                  heading: "Official Support Contact",
                  text: "For listing help or general directory questions, reach out through our official Contact form.",
                  label: "Open Contact Page",
                  url: "/contact",
                },
              ]),
        ],
      };

    case "faq":
      return {
        ...baseMeta,
        title: "Frequently Asked Questions",
        subtitle: "Answers on Discovery, Accounts, Submissions & Safety",
        description:
          "Clear answers explaining how to browse communities, register or sign in, submit invite links for review, manage your account, and report unsafe or broken listings.",
        seo: {
          seoTitle: "Frequently Asked Questions — LinkCloud",
          seoDescription:
            "Find answers about discovering public communities, account sign-in, submitting groups for approval, and reporting issues on LinkCloud.",
          seoKeywords: "linkcloud faq, submit group help, account help, report broken group link",
          canonicalUrl: "/faq",
          noIndex: false,
        },
        blocks: [
          {
            id: "faq_intro",
            type: "paragraph",
            heading: "Directory & Support Overview",
            text: "Published Q&A items below are managed in Webmaster FAQ Management. For detailed step-by-step walkthroughs, visit the Help Center (/help), or reach out via /contact and /complaint for direct assistance.",
          },
          {
            id: "faq_topics_summary",
            type: "bullet_list",
            heading: "Key Platform Topics Covered",
            items: [
              "Account Registration & Sign-In: Email + password verification, Google Sign-In, and mobile OTP options controlled by Webmaster settings.",
              "Finding Groups: Browse /groups using keyword search, platform, category, language, and location filters.",
              "Submitting & Approval: Submit public invite URLs at /submit; new entries are reviewed in the Webmaster queue before public listing.",
              "Dashboard & Profile: Track submitted groups, manage favorites, verify email changes via confirmation link, or request account deletion.",
              "Complaints & Safety: Use the Report button on any listing or submit a grievance at /complaint.",
            ],
          },
          {
            id: "faq_help_link",
            type: "link",
            heading: "Step-by-Step Guides",
            text: "Looking for guided instructions on using your dashboard or submitting a group?",
            label: "Open Help Center",
            url: "/help",
          },
          ...(safeSupportEmail
            ? [
                {
                  id: "faq_contact_info",
                  type: "contact_info" as const,
                  heading: "Support Desk",
                  contactEmail: safeSupportEmail,
                  contactNote: "Use /contact for general questions or /complaint for urgent takedowns.",
                },
              ]
            : [
                {
                  id: "faq_contact_link",
                  type: "link" as const,
                  heading: "Need Additional Help?",
                  text: "If your question is not answered below, send a message through our official Contact form.",
                  label: "Contact Support Desk",
                  url: "/contact",
                },
              ]),
        ],
      };

    case "help":
      return {
        ...baseMeta,
        title: "Help Center",
        subtitle: "Guides for Visitors, Community Owners & Account Security",
        description:
          "Step-by-step documentation for registering and signing in, finding communities, submitting and editing listings, managing your profile, and reporting broken or abusive links.",
        seo: {
          seoTitle: "Help Center — LinkCloud Guides & Support",
          seoDescription:
            "Read LinkCloud Help Center guides on account login, community search, group submission review, profile controls, and abuse reporting.",
          seoKeywords: "linkcloud help center, submit group guide, email change help, report complaint help",
          canonicalUrl: "/help",
          noIndex: false,
        },
        blocks: [
          {
            id: "help_intro",
            type: "paragraph",
            heading: "Using the LinkCloud Help Center",
            text: "Follow the workflow summaries below or search individual Knowledgebase guides managed by the Webmaster for step-by-step help across all directory features.",
          },
          {
            id: "help_steps",
            type: "steps",
            heading: "Core Platform Workflows",
            steps: [
              {
                title: "1. Register & Sign In",
                description:
                  "Create an account at /register with a valid Gmail address, mobile number, or Google Sign-In (depending on active Webmaster login settings), and complete email or OTP verification before accessing member tools.",
              },
              {
                title: "2. Discover & Search Communities",
                description:
                  "Visit /groups to filter public approved communities by category, messaging platform, language, state, district, or city without needing to log in.",
              },
              {
                title: "3. Submit a Group for Review",
                description:
                  "Sign in and open /submit to enter your group name, category, location, tags, description, and valid external invite URL. Pending submissions can be tracked or edited under Dashboard → My Groups.",
              },
              {
                title: "4. Manage Profile, Email Changes & Favorites",
                description:
                  "Open /dashboard to bookmark favorites, update permitted profile details, initiate a verified email change (confirmed via link sent to your new Gmail), or submit an account deletion request.",
              },
              {
                title: "5. Report Broken Links & Escalate Complaints",
                description:
                  "Click Report on any community listing to flag invalid links or policy violations, or file a formal grievance via /complaint and track it using your Grievance Reference.",
              },
            ],
          },
          {
            id: "help_contact_link",
            type: "link",
            heading: "Contact & Grievance Desk",
            text: "Need manual assistance with a listing, account recovery, or copyright takedown?",
            label: "Open Complaint Portal",
            url: "/complaint",
          },
          ...(safeSupportEmail
            ? [
                {
                  id: "help_contact_info",
                  type: "contact_info" as const,
                  heading: "Verified Support Contact",
                  contactEmail: safeSupportEmail,
                  contactNote: "You can also submit structured inquiries directly through /contact.",
                },
              ]
            : [
                {
                  id: "help_contact_direct",
                  type: "link" as const,
                  heading: "General Inquiries",
                  text: "Reach the Webmaster support desk with any listing or account questions.",
                  label: "Open Contact Page",
                  url: "/contact",
                },
              ]),
        ],
      };

    case "privacy":
      return {
        ...baseMeta,
        title: "Privacy Policy",
        subtitle: "Draft Legal Notice — Requires Owner Review Before Publishing",
        description:
          "Draft Privacy Policy describing account credentials, directory listing metadata, third-party infrastructure used by LinkCloud, and user deletion controls.",
        seo: {
          seoTitle: "Privacy Policy — LinkCloud",
          seoDescription:
            "Review the draft Privacy Policy explaining what data LinkCloud collects, how accounts and submissions work, and how deletion inquiries are handled.",
          seoKeywords: "linkcloud privacy policy, account data, community submissions, deletion requests",
          canonicalUrl: "/privacy",
          noIndex: false,
        },
        blocks: [
          {
            id: "privacy_notice",
            type: "notice",
            heading: "Owner & Legal Review Required",
            tone: "legal",
            text: "Draft Notice: This template accurately reflects current codebase behavior (Firebase Auth, Firestore, optional Cloudinary uploads, and Resend email verification), but must be reviewed and customized by the Website Owner for jurisdiction, retention, and legal compliance before publishing.",
          },
          {
            id: "privacy_info",
            type: "paragraph",
            heading: "1. Information Submitted & Collected",
            text: "When you register or interact with LinkCloud, the platform stores information you directly provide: account details (such as display name, Gmail address, optional phone number, and authentication identifiers), community listing metadata submitted via /submit, saved favorites, and messages submitted through /contact, /complaint, or group report forms.",
          },
          {
            id: "privacy_infrastructure",
            type: "bullet_list",
            heading: "2. Service Infrastructure & Storage",
            items: [
              "Firebase Authentication & Cloud Firestore store user account records, authentication states, community listings, moderation queues, and support/complaint submissions.",
              "Transactional verification links for account email changes are dispatched via Resend when configured.",
              "If optional media uploads are enabled by the Webmaster, uploaded group logos or profile images are processed through Cloudinary.",
              "Browser session/local storage is used strictly for authentication state and UI preferences such as dismissed announcement notices.",
            ],
          },
          {
            id: "privacy_thirdparty_chats",
            type: "paragraph",
            heading: "3. External Messaging Platforms",
            text: "LinkCloud indexes publicly submitted invite URLs only. LinkCloud does not inspect, store, or monitor private chat messages, member phone numbers, or activity inside WhatsApp, Telegram, Discord, or other external platforms.",
          },
          {
            id: "privacy_rights",
            type: "bullet_list",
            heading: "4. Account Controls & Deletion Requests",
            items: [
              "Signed-in users can view and update permitted profile details and initiate email address changes from /dashboard.",
              "Users can delete pending submissions or submit an account deletion request from dashboard security settings.",
              "Privacy or data-removal inquiries may be submitted via /contact or /complaint.",
            ],
          },
          ...(safeSupportEmail
            ? [
                {
                  id: "privacy_contact",
                  type: "contact_info" as const,
                  heading: "5. Privacy Contact",
                  contactEmail: safeSupportEmail,
                  contactNote:
                    "Verify designated privacy/grievance contact details and applicable local law disclosures before publishing.",
                },
              ]
            : [
                {
                  id: "privacy_contact",
                  type: "link" as const,
                  heading: "5. Privacy Contact",
                  text: "Configure a verified support email in Contact Settings or route privacy requests through the Contact portal.",
                  label: "Open Contact Page",
                  url: "/contact",
                },
              ]),
        ],
      };

    case "terms":
      return {
        ...baseMeta,
        title: "Terms & Conditions",
        subtitle: "Draft Legal Agreement — Requires Owner Review Before Publishing",
        description:
          "Draft Terms and Conditions outlining permitted directory use, account responsibilities, community submission rules, moderation discretion, and third-party link risks.",
        seo: {
          seoTitle: "Terms & Conditions — LinkCloud",
          seoDescription:
            "Review the draft Terms and Conditions covering directory browsing, user accounts, group link submissions, and moderation on LinkCloud.",
          seoKeywords: "linkcloud terms of service, terms and conditions, community submission rules",
          canonicalUrl: "/terms",
          noIndex: false,
        },
        blocks: [
          {
            id: "terms_notice",
            type: "notice",
            heading: "Owner & Legal Review Required",
            tone: "legal",
            text: "Draft Notice: This Terms & Conditions draft requires Website Owner review (including governing law, minimum age/eligibility, and dispute terms) before publishing.",
          },
          {
            id: "terms_accounts",
            type: "paragraph",
            heading: "1. Directory Access & Accounts",
            text: "Public directory pages may be browsed without registration. Submitting community links, bookmarking favorites, and managing personal listings require an active authenticated account. You are responsible for maintaining accurate account credentials and complying with applicable laws.",
          },
          {
            id: "terms_conduct",
            type: "bullet_list",
            heading: "2. Prohibited Submissions & Conduct",
            items: [
              "Do not submit unlawful, fraudulent, deceptive, spam, malware-bearing, or unauthorized copyrighted community links.",
              "Ensure listing titles, descriptions, categories, locations, and tags accurately describe the destination community.",
              "Do not attempt automated scraping, rate-limit circumvention, unauthorized admin access, or abuse of reporting and contact workflows.",
            ],
          },
          {
            id: "terms_moderation",
            type: "paragraph",
            heading: "3. Moderation & Listing Removal",
            text: "LinkCloud Webmaster moderators may approve, reject, hide, mark inactive, or remove any community listing, and may suspend or ban accounts that violate directory guidelines, without prior notice.",
          },
          {
            id: "terms_external",
            type: "paragraph",
            heading: "4. Third-Party Communities & Discretion",
            text: "External invite links lead to third-party messaging platforms outside LinkCloud's operational control. LinkCloud does not guarantee availability, membership eligibility, or conduct inside external communities; visitors join external groups at their own discretion.",
          },
          {
            id: "terms_contact",
            type: "link",
            heading: "5. Questions & Policy Reports",
            text: "Use the Complaint portal to request listing removal or Contact Support for account questions.",
            label: "Open Contact Page",
            url: "/contact",
          },
        ],
      };

    case "dmca":
      return {
        ...baseMeta,
        title: "DMCA & Copyright Takedown Policy",
        subtitle: "Draft Legal Notice — Requires Owner Review Before Publishing",
        description:
          "Draft copyright infringement reporting procedure and required notice elements for requesting removal of directory listings on LinkCloud.",
        seo: {
          seoTitle: "DMCA & Copyright Policy — LinkCloud",
          seoDescription:
            "Instructions and required information for submitting a copyright infringement or listing takedown notice on LinkCloud.",
          seoKeywords: "linkcloud dmca, copyright takedown policy, report infringement",
          canonicalUrl: "/dmca",
          noIndex: false,
        },
        blocks: [
          {
            id: "dmca_notice",
            type: "notice",
            heading: "Owner & Legal Review Required",
            tone: "legal",
            text: "Draft Notice: Confirm designated copyright contact details and applicable statutory requirements with legal counsel or the Website Owner before publishing.",
          },
          {
            id: "dmca_scope",
            type: "paragraph",
            heading: "1. Copyright Respect & Takedown Scope",
            text: "LinkCloud does not host external messaging conversations or user files stored on third-party platforms, but responds to valid notices requesting removal of infringing community titles, descriptions, logos, or directory listings hosted on LinkCloud.",
          },
          {
            id: "dmca_elements",
            type: "numbered_list",
            heading: "2. Information Required in a Takedown Notice",
            items: [
              "Identification of the copyrighted work, trademark, or proprietary material claimed to be infringed.",
              "The exact LinkCloud listing URL or group ID you are requesting to have reviewed or removed.",
              "Your full name and valid contact email address so the Webmaster can follow up regarding the request.",
              "A clear statement explaining why the listing use is unauthorized and confirming your notice is submitted in good faith.",
            ],
          },
          {
            id: "dmca_portal",
            type: "link",
            heading: "3. Submit Online Notice",
            text: "Copyright and takedown notices can be submitted through the Complaint portal for tracked review.",
            label: "Go to Complaint Portal",
            url: "/complaint",
          },
          ...(safeSupportEmail
            ? [
                {
                  id: "dmca_contact",
                  type: "contact_info" as const,
                  heading: "4. Copyright Desk Email",
                  contactEmail: safeSupportEmail,
                  contactNote: "Verify that this inbox is monitored for copyright notices before publishing.",
                },
              ]
            : []),
        ],
      };

    case "disclaimer":
      return {
        ...baseMeta,
        title: "Legal Disclaimer",
        subtitle: "Draft Legal Notice — Requires Owner Review Before Publishing",
        description:
          "Draft disclaimer clarifying LinkCloud's role as an independent public directory index, limits on third-party group verification, and platform non-affiliation.",
        seo: {
          seoTitle: "Legal Disclaimer — LinkCloud",
          seoDescription:
            "Important notice clarifying LinkCloud directory index scope, external link responsibility, and non-affiliation with third-party messaging platforms.",
          seoKeywords: "linkcloud disclaimer, third party non affiliation notice",
          canonicalUrl: "/disclaimer",
          noIndex: false,
        },
        blocks: [
          {
            id: "disc_notice",
            type: "notice",
            heading: "Owner & Legal Review Required",
            tone: "legal",
            text: "Draft Notice: Verify disclaimer scope and liability language with the Website Owner prior to publishing.",
          },
          {
            id: "disc_nature",
            type: "paragraph",
            heading: "1. Independent Directory Scope",
            text: "LinkCloud operates strictly as an informational index of user-submitted community invite links. LinkCloud does not own, manage, or moderate conversations occurring inside external messaging groups.",
          },
          {
            id: "disc_accuracy",
            type: "paragraph",
            heading: "2. Listing Availability & User Caution",
            text: "While Webmaster moderators review submissions and act on user reports, community administrators on external platforms may change invite links, group names, rules, or membership behavior at any time. Visitors should exercise caution before sharing personal details or joining external groups.",
          },
          {
            id: "disc_trademarks",
            type: "paragraph",
            heading: "3. Non-Affiliation With Messaging Platforms",
            text: "LinkCloud is an independent directory and is not affiliated with, endorsed by, or sponsored by WhatsApp, Meta, Telegram, Discord, Google, or any other third-party platform referenced in listings.",
          },
          {
            id: "disc_report",
            type: "link",
            heading: "4. Report Broken or Misleading Listings",
            text: "If you encounter a revoked invite link or misleading group entry, flag it via our Complaint portal or the listing Report action.",
            label: "Submit a Complaint",
            url: "/complaint",
          },
        ],
      };

    case "contact":
      return {
        ...baseMeta,
        footerVisible: false,
        title: "Contact Webmaster",
        subtitle: "Support & Inquiries",
        description:
          "Reach the LinkCloud Webmaster team for directory support, community listing inquiries, or account assistance.",
        seo: {
          seoTitle: "Contact Webmaster — LinkCloud",
          seoDescription:
            "Contact the LinkCloud Webmaster team for directory support, community listing questions, or assistance.",
          seoKeywords: "contact linkcloud, directory support, webmaster helpdesk",
          canonicalUrl: "/contact",
          noIndex: false,
        },
        blocks: [
          {
            id: "contact_intro",
            type: "paragraph",
            heading: "How to Reach Us",
            text: "Use the contact form below for general questions, feedback, or assistance with a community listing. Published contact channels such as email, office hours, and address are configured separately in Settings & SEO -> Contact & Social.",
          },
          {
            id: "contact_grievance_link",
            type: "link",
            heading: "Reporting Policy or Copyright Issues",
            text: "For formal takedown notices, copyright claims, or listing abuse grievances, please submit a report through the Grievance Desk so it receives a tracking reference number.",
            label: "Open Grievance Desk",
            url: "/complaint",
          },
          ...(safeSupportEmail
            ? [
                {
                  id: "contact_email_info",
                  type: "contact_info" as const,
                  heading: "Configured Support Address",
                  text: "You may also email our configured support address directly.",
                  contactEmail: safeSupportEmail,
                },
              ]
            : []),
        ],
      };

    case "complaint":
      return {
        ...baseMeta,
        footerVisible: false,
        title: "Submit a Grievance",
        subtitle: "Public Grievance Desk",
        description:
          "Report copyright infringement, unlawful content, unauthorized listings, or policy violations for Webmaster review.",
        seo: {
          seoTitle: "Submit a Grievance — LinkCloud",
          seoDescription:
            "Submit a public grievance, broken invite alert, or policy complaint to the LinkCloud review team.",
          seoKeywords: "linkcloud grievance desk, report listing, dmca complaint",
          canonicalUrl: "/complaint",
          noIndex: false,
        },
        blocks: [
          {
            id: "complaint_intro",
            type: "paragraph",
            heading: "What to Include in a Grievance",
            text: "Provide the exact community listing URL or name, a clear summary of the issue, and any relevant supporting details so the moderation team can review your request promptly.",
          },
          {
            id: "complaint_notice",
            type: "notice",
            heading: "Tracking Reference Number",
            tone: "info",
            text: "After submitting the form below, save the generated grievance reference number for follow-up correspondence. For broken or expired invite links on a specific group, you can also use the Report action directly on that listing page.",
          },
        ],
      };
  }
}

export function buildDefaultStarterFaqs(): Array<{
  question: string;
  answer: string;
  category: string;
  sortOrder: number;
  enabled: boolean;
  status: "draft" | "published";
}> {
  return [
    {
      question: "Do I need an account to browse public groups on LinkCloud?",
      answer:
        "No. Public visitors can browse approved communities, filter by category, platform, language, or location, and open group detail pages without signing in. An account is only required to submit a community listing, save favorites, or manage personal dashboard settings.",
      category: "Discovery",
      sortOrder: 1,
      enabled: true,
      status: "draft",
    },
    {
      question: "How do I register or sign in to my LinkCloud account?",
      answer:
        "Visit /register to create a member account or /login to sign in. Depending on active Webmaster settings, you can use a verified personal Gmail address with password, Google Sign-In, or Indian mobile OTP / password login.",
      category: "Account & Login",
      sortOrder: 2,
      enabled: true,
      status: "draft",
    },
    {
      question: "How do community submissions and Webmaster approvals work?",
      answer:
        "Signed-in users can submit a community at /submit when group submissions are enabled. Submissions enter a pending moderation queue for Webmaster review (unless auto-approval is turned on) before becoming publicly searchable.",
      category: "Submissions",
      sortOrder: 3,
      enabled: true,
      status: "draft",
    },
    {
      question: "How can I update my profile, change my email, or request account deletion?",
      answer:
        "Open /dashboard while signed in to update permitted profile fields, manage saved favorites, submit pending listing edits, initiate a verified Gmail change (confirmed by clicking the verification link sent to your new address), or submit an account deletion request.",
      category: "Account & Security",
      sortOrder: 4,
      enabled: true,
      status: "draft",
    },
    {
      question: "How do I report a broken invite link, spam group, or copyright concern?",
      answer:
        "Click the Report button on any community card or detail page to flag invalid links or abuse. For formal takedown notices, copyright claims, or urgent grievances, submit a report through /complaint to receive a Grievance Reference.",
      category: "Safety & Reporting",
      sortOrder: 5,
      enabled: true,
      status: "draft",
    },
    {
      question: "How do I contact the LinkCloud Webmaster support desk?",
      answer:
        "For general directory inquiries, listing questions, or account support, use the /contact page to reach the Webmaster inbox directly.",
      category: "Support",
      sortOrder: 6,
      enabled: true,
      status: "draft",
    },
  ];
}

export function buildDefaultStarterHelpArticles(): Array<{
  title: string;
  category: string;
  content: string;
  steps: string[];
  enabled: boolean;
  sortOrder: number;
  status: "draft" | "published";
}> {
  return [
    {
      title: "Creating an Account & Signing In Safely",
      category: "Account & Access",
      content:
        "LinkCloud supports member sign-in via verified Gmail/password, Google Sign-In, and mobile OTP or password methods enabled in site settings.",
      steps: [
        "Open /register to create a new account or /login if you already have one.",
        "Complete email verification or OTP confirmation if prompted.",
        "Access /dashboard after signing in to manage submissions, favorites, and security.",
      ],
      enabled: true,
      sortOrder: 1,
      status: "draft",
    },
    {
      title: "Searching & Filtering Public Communities",
      category: "Discovery",
      content:
        "Find active communities across supported messaging platforms using real-time search and taxonomy filters on /groups.",
      steps: [
        "Open /groups from the top navigation or homepage.",
        "Enter keywords or filter by category, messaging platform, language, state, district, or city.",
        "Open any community card to review tags, rules, and join status before visiting the external invite URL.",
      ],
      enabled: true,
      sortOrder: 2,
      status: "draft",
    },
    {
      title: "Submitting & Managing Your Community Listing",
      category: "Submissions",
      content:
        "Community organizers can submit public group invite links for directory review when group submissions are enabled by the Webmaster.",
      steps: [
        "Sign in and navigate to /submit.",
        "Fill in group name, platform, category, location, tags, description, rules, and valid invite URL.",
        "Track approval status or edit pending/resubmittable listings inside Dashboard → My Groups.",
      ],
      enabled: true,
      sortOrder: 3,
      status: "draft",
    },
    {
      title: "Updating Profile & Changing Your Account Email",
      category: "Dashboard & Security",
      content:
        "Manage personal settings, bookmarks, and verified email address changes directly from your user dashboard.",
      steps: [
        "Open /dashboard and choose Profile Settings or Account Security.",
        "For email changes, enter your new personal Gmail address and confirm your password.",
        "Open the verification link sent to your new Gmail inbox within 5 minutes, then refresh verification status if needed.",
      ],
      enabled: true,
      sortOrder: 4,
      status: "draft",
    },
    {
      title: "Reporting Invalid Links & Filing Complaints",
      category: "Safety & Grievances",
      content:
        "Visitors can flag broken or policy-violating groups immediately or escalate urgent copyright and compliance requests.",
      steps: [
        "Use the Report option on a group card or detail page for invalid links, spam, or duplicate entries.",
        "Use /complaint for copyright takedown notices, abuse escalations, or legal requests to receive a Grievance Reference.",
        "Use /contact for general support questions with the Webmaster.",
      ],
      enabled: true,
      sortOrder: 5,
      status: "draft",
    },
  ];
}

export function buildSeoGuideHelpDrafts(): Array<{
  id: string;
  title: string;
  category: string;
  content: string;
  steps: string[];
  enabled: boolean;
  sortOrder: number;
  status: "draft";
}> {
  return [
    {
      id: "help_seo_guide_1",
      title: "How to Check a Public WhatsApp or Telegram Invite Link Before Joining",
      category: "Safety & Verification",
      content:
        "LinkCloud lists user-submitted community links as an independent directory and is not affiliated with WhatsApp, Meta, Telegram, or Discord. Before opening any external invite link, review the listing category, language, posted group rules, and recent link status so you know what to expect.",
      steps: [
        "Open the community detail page on LinkCloud to read its description, category, tags, and posted rules.",
        "Check that the invite URL domain matches the listed platform (for example, chat.whatsapp.com or t.me) when redirected.",
        "Never share OTP codes, financial details, or private identification inside public messaging groups, and use the Report button if an invite link appears spammy or revoked.",
      ],
      enabled: true,
      sortOrder: 6,
      status: "draft",
    },
    {
      id: "help_seo_guide_2",
      title: "How LinkCloud Moderates Submitted Community Listings",
      category: "Moderation Policy",
      content:
        "Every newly submitted listing goes through automated safety checks and moderation review workflows configured by the Webmaster. Listings that contain misleading descriptions, broken invite links, or prohibited topics are rejected, hidden, or marked inactive.",
      steps: [
        "Verify that the group name, description, and rules clearly represent a genuine community topic.",
        "Ensure the selected category, platform, language, and Indian location match the actual community scope.",
        "Confirm the external invite URL is active and complies with platform rules before submitting for review.",
      ],
      enabled: true,
      sortOrder: 7,
      status: "draft",
    },
    {
      id: "help_seo_guide_3",
      title: "Browsing State and District Community Directories Across India",
      category: "Location Discovery",
      content:
        "LinkCloud organizes approved communities by Indian state and district alongside topic categories and messaging platforms. Location hubs only become search-indexable once sufficient approved active communities exist for that region.",
      steps: [
        "Open the /groups directory and select a State or District filter to narrow regional communities.",
        "Visit active category or state hub pages when linked from a community detail page or footer.",
        "Switch filters or clear query selections anytime to explore national Pan-India listings.",
      ],
      enabled: true,
      sortOrder: 8,
      status: "draft",
    },
    {
      id: "help_seo_guide_4",
      title: "Hindi & Hinglish Guide: सुरक्षित तरीके से पब्लिक कम्युनिटी ग्रुप कैसे खोजें और जॉइन करें",
      category: "Hindi / Hinglish Guides",
      content:
        "LinkCloud एक स्वतंत्र (non-affiliated) पब्लिक कम्युनिटी डायरेक्टरी है और यह WhatsApp, Meta, Telegram, Discord या Google से संबद्ध नहीं है। किसी भी बाहरी ग्रुप को जॉइन करने से पहले ग्रुप विवरण, नियम, भाषा और लिंक स्टेटस जरूर जांचें।",
      steps: [
        "/groups पेज पर जाकर अपनी पसंद की कैटेगरी, प्लेटफॉर्म (जैसे WhatsApp या Telegram) या राज्य चुनें।",
        "ग्रुप कार्ड खोलकर उसके नियम, भाषा और विवरण ध्यान से पढ़ें।",
        "यदि कोई इनवाइट लिंक टूटा हुआ या संदिग्ध लगे, तो तुरंत Report बटन या /complaint पेज का उपयोग करें।",
      ],
      enabled: true,
      sortOrder: 9,
      status: "draft",
    },
    {
      id: "help_seo_guide_5",
      title: "Organizer Checklist: Preparing an Accurate Community Listing for Submission",
      category: "Submissions",
      content:
        "Clear, factual listing details help visitors decide whether your public group matches their interests and help moderators approve eligible communities faster without back-and-forth edits.",
      steps: [
        "Write a concise, descriptive group title without ALL-CAPS spam or misleading claims.",
        "Specify realistic group rules, language (Hindi, English, Hinglish, or regional), and relevant topic tags.",
        "Keep your external invite link active and update or remove the listing via /dashboard if the group closes.",
      ],
      enabled: true,
      sortOrder: 10,
      status: "draft",
    },
  ];
}

export function buildSeoBilingualFaqDrafts(): Array<{
  id: string;
  question: string;
  answer: string;
  category: string;
  sortOrder: number;
  enabled: boolean;
  status: "draft";
}> {
  return [
    {
      id: "faq_seo_bilingual_1",
      question: "Is LinkCloud affiliated with WhatsApp, Meta, Telegram, Discord, or Google?",
      answer:
        "No. LinkCloud is an independent community directory that indexes publicly submitted invite links. It is not affiliated with, endorsed by, or operated by WhatsApp, Meta, Telegram, Discord, Signal, or Google.",
      category: "General & Platform",
      sortOrder: 7,
      enabled: true,
      status: "draft",
    },
    {
      id: "faq_seo_bilingual_2",
      question: "How are state, district, category, and platform pages selected for indexing?",
      answer:
        "Only active categories, platforms, states, and districts that have enough approved active communities and valid metadata are marked indexable and listed in the sitemap. Thin or empty filter combinations remain excluded to preserve directory quality.",
      category: "Discovery",
      sortOrder: 8,
      enabled: true,
      status: "draft",
    },
    {
      id: "faq_seo_bilingual_3",
      question: "LinkCloud पर पब्लिक ग्रुप कैसे खोजें और क्या यह WhatsApp या Telegram का आधिकारिक प्लेटफॉर्म है?",
      answer:
        "आप /groups पेज पर कैटेगरी, प्लेटफॉर्म, भाषा या राज्य के अनुसार पब्लिक कम्युनिटी खोज सकते हैं। ध्यान दें कि LinkCloud एक स्वतंत्र डायरेक्टरी है और यह WhatsApp, Meta, Telegram, Discord या Google का आधिकारिक उत्पाद या भागीदार नहीं है।",
      category: "Hindi / Hinglish FAQ",
      sortOrder: 9,
      enabled: true,
      status: "draft",
    },
    {
      id: "faq_seo_bilingual_4",
      question: "Agar koi group invite link kaam na kare ya spam ho to complaint kaise karein?",
      answer:
        "Har listing page par maujood Report button ka upyog karke toota hua link ya spam flag kar sakte hain. Copyright ya gambhir shikayat ke liye /complaint portal par Grievance Reference ke saath request submit karein.",
      category: "Hindi / Hinglish FAQ",
      sortOrder: 10,
      enabled: true,
      status: "draft",
    },
  ];
}


export function normalizeQuestionKey(question: string): string {
  return sanitizeCmsText(question, 300).toLowerCase().replace(/\s+/g, " ");
}

export function validateFaqPayload(
  raw: any,
  existingFaqs: FAQItem[],
  editingId?: string
): {
  valid: boolean;
  error?: string;
  isDuplicate?: boolean;
  cleaned?: {
    question: string;
    answer: string;
    category: string;
    sortOrder: number;
    enabled: boolean;
    status: "draft" | "published";
  };
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "Malformed FAQ payload." };
  }

  const question = sanitizeCmsText(raw.question, 300);
  const answer = sanitizeCmsText(raw.answer, 4000);
  const category = sanitizeCmsText(raw.category || "General", 80) || "General";
  const sortOrderRaw = Number(raw.sortOrder);
  const sortOrder = Number.isFinite(sortOrderRaw)
    ? Math.max(0, Math.min(9999, Math.floor(sortOrderRaw)))
    : existingFaqs.length + 1;
  const enabled = raw.enabled !== false;
  const status: "draft" | "published" = raw.status === "draft" ? "draft" : "published";

  if (question.length < 5) {
    return { valid: false, error: "FAQ question must be at least 5 characters." };
  }
  if (answer.length < 10) {
    return { valid: false, error: "FAQ answer must be at least 10 characters." };
  }

  const normKey = normalizeQuestionKey(question);
  const duplicate = existingFaqs.find(
    (f) => f.id !== editingId && normalizeQuestionKey(f.question) === normKey
  );
  if (duplicate) {
    return {
      valid: false,
      isDuplicate: true,
      error: `Duplicate FAQ question already exists (ID: ${duplicate.id}).`,
    };
  }

  return {
    valid: true,
    cleaned: {
      question,
      answer,
      category,
      sortOrder,
      enabled,
      status,
    },
  };
}

export const HELP_AUDIENCE_LABELS: Record<"public" | "member" | "webmaster", string> = {
  public: "Public Visitor",
  member: "Registered Member",
  webmaster: "Webmaster Only",
};

export function formatIstTimestamp(iso?: unknown): string | null {
  if (!iso || typeof iso !== "string") return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  try {
    return (
      new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(parsed) + " IST"
    );
  } catch {
    return parsed.toISOString();
  }
}

export function validateHelpArticlePayload(
  raw: any,
  existingCount = 0
): {
  valid: boolean;
  error?: string;
  cleaned?: Omit<HelpArticle, "id">;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "Malformed Help Article payload." };
  }

  const title = sanitizeCmsText(raw.title, 180);
  const summary = sanitizeCmsText(raw.summary || "", 400);
  const category = sanitizeCmsText(raw.category || "General", 80) || "General";
  const content = sanitizeCmsText(raw.content, 8000);
  const titleHi = sanitizeCmsText(raw.titleHi || "", 220);
  const summaryHi = sanitizeCmsText(raw.summaryHi || "", 500);
  const contentHi = sanitizeCmsText(raw.contentHi || "", 8000);
  const icon = sanitizeCmsText(raw.icon || "", 60);
  const enabled = raw.enabled !== false;
  const status: "draft" | "published" = raw.status === "draft" ? "draft" : "published";
  const rawAudience = typeof raw.audience === "string" ? raw.audience.trim().toLowerCase() : "public";
  const audience: "public" | "member" | "webmaster" =
    rawAudience === "member" || rawAudience === "webmaster" ? rawAudience : "public";
  const rawLanguage = typeof raw.language === "string" ? raw.language.trim().toLowerCase() : "en";
  const language: "en" | "hi" | "bilingual" =
    rawLanguage === "hi" || rawLanguage === "bilingual" ? rawLanguage : "en";
  const outdatedFlag = raw.outdatedFlag === true;
  const outdatedReason = outdatedFlag ? sanitizeCmsText(raw.outdatedReason || "", 300) : "";

  const sortOrderRaw = Number(raw.sortOrder);
  const sortOrder = Number.isFinite(sortOrderRaw)
    ? Math.max(0, Math.min(9999, Math.floor(sortOrderRaw)))
    : existingCount + 1;
  const viewsRaw = Number(raw.views);
  const views = Number.isFinite(viewsRaw) && viewsRaw >= 0 ? Math.floor(viewsRaw) : 0;

  if (title.length < 3) {
    return { valid: false, error: "Help article title must be at least 3 characters." };
  }
  if (content.length < 10) {
    return { valid: false, error: "Help article content must be at least 10 characters." };
  }

  const normalizeLines = (arr: any, maxItems = 30, maxLen = 500): string[] => {
    if (!Array.isArray(arr)) return [];
    return arr
      .map((s: any) => sanitizeCmsText(String(s || ""), maxLen))
      .filter((s: string) => s.length > 0)
      .slice(0, maxItems);
  };

  const steps = normalizeLines(raw.steps, 30, 500);
  const stepsHi = normalizeLines(raw.stepsHi, 30, 500);
  const troubleshooting = normalizeLines(raw.troubleshooting, 20, 500);
  const troubleshootingHi = normalizeLines(raw.troubleshootingHi, 20, 500);
  const relatedIds = normalizeLines(raw.relatedIds, 12, 80);

  return {
    valid: true,
    cleaned: {
      title,
      ...(summary ? { summary } : {}),
      category,
      content,
      steps,
      ...(troubleshooting.length > 0 ? { troubleshooting } : {}),
      ...(titleHi ? { titleHi } : {}),
      ...(summaryHi ? { summaryHi } : {}),
      ...(contentHi ? { contentHi } : {}),
      ...(stepsHi.length > 0 ? { stepsHi } : {}),
      ...(troubleshootingHi.length > 0 ? { troubleshootingHi } : {}),
      ...(relatedIds.length > 0 ? { relatedIds } : {}),
      audience,
      language,
      enabled,
      sortOrder,
      status,
      outdatedFlag,
      ...(outdatedReason ? { outdatedReason } : {}),
      views,
      ...(icon ? { icon } : {}),
    },
  };
}
