import type {
  CmsAutoSeedPlanItem,
  CmsAutoSeedResponse,
  CmsPageAdminOverview,
  CmsPageDocument,
  CmsPageHealthStatus,
  CmsPageSlug,
  CmsRefreshResponse,
  CmsVersionRecord,
  FAQItem,
  HelpArticle,
} from "../lib/types";
import {
  buildDefaultCmsSeedTemplate,
  buildDefaultStarterFaqs,
  buildDefaultStarterHelpArticles,
  buildSeoBilingualFaqDrafts,
  buildSeoGuideHelpDrafts,
  CMS_PAGE_DEFAULT_NAV_VISIBLE,
  CMS_PAGE_DEFAULT_ORDER,
  CMS_PAGE_SLUGS,
  detectUnverifiedClaims,
  getCmsRouteForSlug,
  hasUnreviewedLegalDraftCopy,
  isIncompleteLegacyText,
  isLegalCmsSlug,
  isProtectedCoreCmsSlug,
  isValidCmsSlug,
  validateAndNormalizeCmsPageInput,
  validateFaqPayload,
  validateHelpArticlePayload,
} from "../lib/cms-schema";
import {
  DEFAULT_FAQ_SEED_MARKER_PATH,
  DEFAULT_FAQ_SEED_VERSION,
  DEFAULT_HINDI_FAQS,
} from "../lib/default-faqs-seed";
import {
  DEFAULT_HELP_ARTICLES,
  DEFAULT_HELP_SEED_MARKER_PATH,
  DEFAULT_HELP_SEED_VERSION,
} from "../lib/default-help-articles-seed";
import {
  computeLegalPageLiveHealth,
  isPlaceholderOrLegacyEmail,
  LEGAL_OWNER_FACTS_DOC_PATH,
  normalizeLegalOwnerFacts,
  sanitizeAndResolvePublicCmsPage,
  sanitizePublicCmsSummary,
  type LegalOwnerFacts,
} from "../lib/legal-content";

export interface CmsAuthActor {
  uid: string;
  email: string;
}

const SAFE_DOC_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
const MAX_FAQ_BULK_IDS = 100;
const MAX_SORT_ORDER = 9999;

export interface CmsAuditEntry {
  auditId?: string;
  action: string;
  details: string;
  adminEmail: string;
  adminUid: string;
  actorEmail: string;
  actorUid: string;
  target?: string;
  outcome: "success" | "failure" | "dry_run";
  createdAt: string;
  timestamp: string;
}

export interface CmsStorageAdapter {
  getDoc(path: string): Promise<Record<string, any> | null>;
  setDoc(path: string, data: Record<string, any>, merge?: boolean): Promise<void>;
  createDocIfAbsent?(path: string, data: Record<string, any>): Promise<boolean>;
  deleteDoc(path: string): Promise<void>;
  listCollection(
    collectionPath: string,
    limit?: number
  ): Promise<Array<{ id: string; [key: string]: any }>>;
  addAuditLog(entry: CmsAuditEntry): Promise<void>;
}

export interface CmsHandlerResponse<T = any> {
  status: number;
  body: T;
}

function makeVersionId(version: number, prefix = "v"): string {
  return `${prefix}${version}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function getLegacyTextForSlug(
  slug: CmsPageSlug,
  siteSettings: Record<string, any> | null,
  staticPages: Record<string, any> | null
): string | null {
  switch (slug) {
    case "about": {
      const val = siteSettings?.aboutUsContent || siteSettings?.aboutDescription || "";
      return typeof val === "string" && val.trim() ? val.trim() : null;
    }
    case "privacy": {
      const val = staticPages?.privacy || siteSettings?.privacyPolicyContent || "";
      return typeof val === "string" && val.trim() ? val.trim() : null;
    }
    case "terms": {
      const val = staticPages?.terms || siteSettings?.termsContent || "";
      return typeof val === "string" && val.trim() ? val.trim() : null;
    }
    case "dmca": {
      const val = staticPages?.dmca || siteSettings?.dmcaContent || "";
      return typeof val === "string" && val.trim() ? val.trim() : null;
    }
    case "disclaimer": {
      const val = staticPages?.disclaimer || siteSettings?.disclaimerContent || "";
      return typeof val === "string" && val.trim() ? val.trim() : null;
    }
    default:
      return null;
  }
}

function buildLegacyArchiveSnapshot(
  slug: CmsPageSlug,
  legacyText: string,
  nowIso: string
): CmsPageDocument {
  return {
    slug,
    route: getCmsRouteForSlug(slug),
    title: `Legacy ${slug.toUpperCase()} Snapshot`,
    subtitle: "Archived pre-CMS placeholder content",
    description: "Preserved original legacy text captured prior to CMS migration.",
    blocks: [
      {
        id: `legacy_${slug}`,
        type: "paragraph",
        heading: "Archived Legacy Copy",
        text: legacyText.slice(0, 4000),
      },
    ],
    seo: {
      seoTitle: `${slug.toUpperCase()} — LinkCloud`,
      seoDescription: "Preserved legacy static page record.",
      seoKeywords: slug,
      canonicalUrl: getCmsRouteForSlug(slug),
      noIndex: false,
    },
    status: "draft",
    isLegalPage: isLegalCmsSlug(slug),
    enabled: true,
    publicVisible: true,
    footerVisible: true,
    navVisible: CMS_PAGE_DEFAULT_NAV_VISIBLE[slug],
    displayOrder: CMS_PAGE_DEFAULT_ORDER[slug],
    lastUpdated: nowIso,
    version: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastPublishedAt: null,
    lastPublishedByUid: null,
    lastPublishedByEmail: null,
    updatedByUid: "legacy-archive",
    updatedByEmail: "system@localhost.invalid",
  };
}

function blocksToPlainSummary(page: CmsPageDocument): string {
  const parts: string[] = [];
  if (page.description) parts.push(page.description);
  for (const blk of page.blocks || []) {
    if (blk.heading) parts.push(blk.heading);
    if (blk.text) parts.push(blk.text);
    if (blk.items?.length) parts.push(blk.items.join("\n"));
    if (blk.question || blk.answer) parts.push(`${blk.question || ""}\n${blk.answer || ""}`);
    if (blk.steps?.length) {
      parts.push(blk.steps.map((s) => `${s.title}: ${s.description}`).join("\n"));
    }
    if (blk.contactEmail) {
      parts.push(`${blk.contactEmail}${blk.contactNote ? ` — ${blk.contactNote}` : ""}`);
    }
  }
  return parts.join("\n\n").slice(0, 12000);
}

async function archiveLegacyIfNeeded(
  storage: CmsStorageAdapter,
  slug: CmsPageSlug,
  existingVersions: Array<{ id: string; [key: string]: any }>,
  actor: CmsAuthActor,
  nowIso: string
): Promise<{ archived: boolean; nextVersionStart: number }> {
  const maxExisting = existingVersions.reduce((max, v) => {
    const n = typeof v.version === "number" ? v.version : 0;
    return n > max ? n : max;
  }, 0);

  if (existingVersions.length > 0) {
    return { archived: false, nextVersionStart: maxExisting + 1 };
  }

  const [siteSettings, staticPages] = await Promise.all([
    storage.getDoc("settings/site"),
    storage.getDoc("settings/staticPages"),
  ]);
  const legacyText = getLegacyTextForSlug(slug, siteSettings, staticPages);
  if (!legacyText) {
    return { archived: false, nextVersionStart: 1 };
  }

  const versionId = makeVersionId(0, "vlegacy_");
  const legacyDoc = buildLegacyArchiveSnapshot(slug, legacyText, nowIso);
  const versionRecord: CmsVersionRecord = {
    versionId,
    slug,
    version: 0,
    statusAtSnapshot: "draft",
    snapshot: legacyDoc,
    action: "archived_legacy",
    note: "Automatic pre-CMS legacy placeholder preservation",
    restoredFromVersion: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    createdAt: nowIso,
  };
  await storage.setDoc(`cms_pages/${slug}/versions/${versionId}`, versionRecord, false);
  return { archived: true, nextVersionStart: 1 };
}

async function syncPublishedToLegacySettings(
  storage: CmsStorageAdapter,
  page: CmsPageDocument,
  nowIso: string
): Promise<void> {
  const summary = blocksToPlainSummary(page);

  if (page.slug === "about") {
    await storage.setDoc(
      "settings/site",
      {
        aboutTitle: page.title,
        aboutDescription: page.description,
        aboutUsContent: summary,
        updatedAt: nowIso,
      },
      true
    );
    return;
  }

  const siteFieldMap: Partial<Record<CmsPageSlug, string>> = {
    privacy: "privacyPolicyContent",
    terms: "termsContent",
    dmca: "dmcaContent",
    disclaimer: "disclaimerContent",
  };
  const staticFieldMap: Partial<Record<CmsPageSlug, string>> = {
    privacy: "privacy",
    terms: "terms",
    dmca: "dmca",
    disclaimer: "disclaimer",
  };

  const siteField = siteFieldMap[page.slug];
  const staticField = staticFieldMap[page.slug];
  if (siteField && staticField) {
    await Promise.all([
      storage.setDoc(
        "settings/site",
        {
          [siteField]: summary,
          updatedAt: nowIso,
        },
        true
      ),
      storage.setDoc(
        "settings/staticPages",
        {
          [staticField]: summary,
          updatedAt: nowIso,
        },
        true
      ),
    ]);
  }
}

async function computePageOverview(
  storage: CmsStorageAdapter,
  slug: CmsPageSlug,
  siteSettings: Record<string, any> | null,
  staticPages: Record<string, any> | null,
  ownerFacts?: Partial<LegalOwnerFacts> | null
): Promise<CmsPageAdminOverview> {
  const [draftRaw, publishedRaw, versionsRaw] = await Promise.all([
    storage.getDoc(`cms_drafts/${slug}`),
    storage.getDoc(`cms_pages/${slug}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 100),
  ]);

  const draft =
    draftRaw && draftRaw.slug === slug ? (draftRaw as unknown as CmsPageDocument) : null;
  const published =
    publishedRaw &&
    publishedRaw.slug === slug &&
    publishedRaw.status === "published"
      ? (publishedRaw as unknown as CmsPageDocument)
      : null;

  const legacyText = getLegacyTextForSlug(slug, siteSettings, staticPages);
  const legacyIncomplete = legacyText ? isIncompleteLegacyText(legacyText) : false;

  const isLegalPage = isLegalCmsSlug(slug);
  const activeDoc = published || draft;
  let health: CmsPageHealthStatus = "missing";
  let isIncompletePlaceholder = false;
  const warnings: string[] = [];
  const publishedWarnings: string[] = [];
  const draftWarnings: string[] = [];

  if (published) {
    const check = validateAndNormalizeCmsPageInput(published, {
      requireSubstantiveBlocks: true,
    });
    if (!check.valid) {
      health = "incomplete";
      isIncompletePlaceholder = true;
      const msg = check.error || "Published page failed structural validation.";
      publishedWarnings.push(msg);
      warnings.push(msg);
    } else {
      health = "published";
      const pubClaims = detectUnverifiedClaims(published);
      publishedWarnings.push(...pubClaims);
      warnings.push(...pubClaims);
    }
  }

  if (draft) {
    const check = validateAndNormalizeCmsPageInput(draft, {
      requireSubstantiveBlocks: false,
    });
    if (!check.valid) {
      if (!published) {
        health = "incomplete";
        isIncompletePlaceholder = true;
      }
      const msg = check.error || "Draft failed validation.";
      draftWarnings.push(msg);
      if (!published) warnings.push(msg);
    } else {
      if (!published) {
        health = "draft";
      }
      const draftClaims = detectUnverifiedClaims(draft);
      draftWarnings.push(...draftClaims);
      if (!published) warnings.push(...draftClaims);
    }
  }

  if (!published && !draft) {
    if (legacyText) {
      health = "incomplete";
      isIncompletePlaceholder = legacyIncomplete;
      warnings.push(
        legacyIncomplete
          ? "Only an incomplete 1-line legacy placeholder exists in settings. Run Auto Seed preview or create a structured CMS draft."
          : "Legacy text exists in settings, but no structured CMS page has been created yet."
      );
    } else {
      health = "missing";
    }
  }

  const liveHealth = isLegalPage
    ? computeLegalPageLiveHealth(slug, published, draft, ownerFacts)
    : null;

  const publishedHasDraftNotice = Boolean(
    liveHealth ? liveHealth.liveHasInternalNotice : isLegalPage && published && hasUnreviewedLegalDraftCopy(published)
  );
  const draftHasDraftNotice = Boolean(
    liveHealth ? liveHealth.draftHasInternalNotice : isLegalPage && draft && hasUnreviewedLegalDraftCopy(draft)
  );

  return {
    slug,
    route: getCmsRouteForSlug(slug),
    isLegalPage,
    health,
    hasDraft: Boolean(draft),
    hasPublished: Boolean(published),
    isIncompletePlaceholder,
    legacyPlaceholderFound: Boolean(legacyText),
    legacyTextPreview: legacyText ? legacyText.slice(0, 140) : null,
    draft,
    published,
    versionCount: activeDoc
      ? Math.max(versionsRaw.length, activeDoc.version || 0)
      : versionsRaw.length,
    warnings,
    publishedWarnings,
    draftWarnings,
    publishedHasDraftNotice,
    draftHasDraftNotice,
    publishedReviewStatus: published?.reviewStatus || null,
    draftReviewStatus: draft?.reviewStatus || null,
    publishedEffectiveDate: published?.effectiveDate ?? null,
    draftEffectiveDate: draft?.effectiveDate ?? null,
    liveHealth,
  };
}

// ─── Public Read Handlers (No Drafts / No Versions Exposed) ───────────────────

export async function handlePublicGetCmsPage(
  storage: CmsStorageAdapter,
  slugRaw: unknown,
  options?: { includeDrafts?: unknown; list?: unknown }
): Promise<CmsHandlerResponse> {
  if (options?.includeDrafts === "true" || options?.includeDrafts === true) {
    return {
      status: 403,
      body: {
        success: false,
        error: "Forbidden: Draft content cannot be requested on the public CMS endpoint.",
      },
    };
  }

  const isExploreList =
    options?.list === "explore" ||
    slugRaw === undefined ||
    slugRaw === null ||
    String(slugRaw).trim() === "";

  if (isExploreList) {
    const docs = await Promise.all(
      CMS_PAGE_SLUGS.map((slug) => storage.getDoc(`cms_pages/${slug}`))
    );
    const pages = docs
      .filter(
        (doc): doc is Record<string, any> =>
          Boolean(
            doc &&
              doc.status === "published" &&
              doc.enabled !== false &&
              doc.publicVisible !== false
          )
      )
      .map((doc) => {
        const slug = doc.slug as CmsPageSlug;
        const clean = sanitizePublicCmsSummary({
          title: doc.title,
          subtitle: doc.subtitle,
          description: doc.description,
          seo: doc.seo,
        });
        return {
          slug,
          route: doc.route || getCmsRouteForSlug(slug),
          title: clean.title || doc.title,
          subtitle: clean.subtitle,
          description: clean.description,
          status: "published" as const,
          isLegalPage: Boolean(doc.isLegalPage),
          enabled: true,
          publicVisible: true,
          footerVisible: doc.footerVisible !== false,
          navVisible:
            doc.navVisible !== undefined
              ? Boolean(doc.navVisible)
              : CMS_PAGE_DEFAULT_NAV_VISIBLE[slug],
          displayOrder: Number.isFinite(Number(doc.displayOrder))
            ? Number(doc.displayOrder)
            : CMS_PAGE_DEFAULT_ORDER[slug],
          lastUpdated: doc.lastUpdated || doc.lastPublishedAt || doc.updatedAt,
          lastPublishedAt: doc.lastPublishedAt || doc.updatedAt,
          seo: clean.seo,
        };
      })
      .sort((a, b) => a.displayOrder - b.displayOrder);

    return {
      status: 200,
      body: {
        success: true,
        pages,
      },
    };
  }

  if (!isValidCmsSlug(slugRaw)) {
    return {
      status: 400,
      body: {
        success: false,
        error: `Invalid CMS page slug '${String(slugRaw || "")}'.`,
      },
    };
  }

  const publishedDoc = await storage.getDoc(`cms_pages/${slugRaw}`);
  if (
    publishedDoc &&
    publishedDoc.status === "published" &&
    (publishedDoc.enabled === false || publishedDoc.publicVisible === false)
  ) {
    return {
      status: 200,
      body: {
        success: true,
        published: false,
        disabled: true,
        page: null,
      },
    };
  }

  if (!publishedDoc || publishedDoc.status !== "published") {
    const draftDoc = await storage.getDoc(`cms_drafts/${slugRaw}`);
    const explicitlyDisabled = Boolean(
      draftDoc && (draftDoc.enabled === false || draftDoc.publicVisible === false)
    );
    return {
      status: 200,
      body: {
        success: true,
        published: false,
        disabled: explicitlyDisabled,
        page: null,
      },
    };
  }

  // Load Owner Facts safely (degrades gracefully to empty facts if missing/unavailable)
  let rawOwnerFacts: Record<string, any> | null = null;
  try {
    rawOwnerFacts = await storage.getDoc(LEGAL_OWNER_FACTS_DOC_PATH);
  } catch {
    rawOwnerFacts = null;
  }
  const ownerFacts = normalizeLegalOwnerFacts(rawOwnerFacts);

  // Strip all internal-only audit & review metadata, remove legacy editorial boilerplate,
  // and resolve Owner Facts tokens (omitting only sentences with missing facts).
  const page = publishedDoc as unknown as CmsPageDocument;
  const publicRaw: Record<string, any> = {
    slug: page.slug,
    route: page.route || getCmsRouteForSlug(page.slug),
    title: page.title,
    subtitle: page.subtitle || "",
    description: page.description,
    blocks: Array.isArray(page.blocks) ? page.blocks : [],
    ...(page.titleHi ? { titleHi: page.titleHi } : {}),
    ...(page.subtitleHi ? { subtitleHi: page.subtitleHi } : {}),
    ...(page.descriptionHi ? { descriptionHi: page.descriptionHi } : {}),
    ...(Array.isArray(page.blocksHi) && page.blocksHi.length > 0
      ? { blocksHi: page.blocksHi }
      : {}),
    ...(page.effectiveDate ? { effectiveDate: page.effectiveDate } : {}),
    seo: page.seo,
    status: "published",
    isLegalPage: Boolean(page.isLegalPage),
    enabled: page.enabled !== false,
    publicVisible: page.publicVisible !== false,
    footerVisible: page.footerVisible !== false,
    navVisible:
      page.navVisible !== undefined
        ? Boolean(page.navVisible)
        : CMS_PAGE_DEFAULT_NAV_VISIBLE[page.slug],
    displayOrder: Number.isFinite(Number(page.displayOrder))
      ? Number(page.displayOrder)
      : CMS_PAGE_DEFAULT_ORDER[page.slug],
    lastUpdated: page.lastUpdated || page.lastPublishedAt || page.updatedAt,
    version: page.version,
    updatedAt: page.updatedAt,
    lastPublishedAt: page.lastPublishedAt || page.updatedAt,
  };
  const sanitizedPage = sanitizeAndResolvePublicCmsPage(publicRaw, ownerFacts);

  return {
    status: 200,
    body: {
      success: true,
      published: true,
      disabled: false,
      page: sanitizedPage,
    },
  };
}

export async function handlePublicGetFaqs(
  storage: CmsStorageAdapter
): Promise<CmsHandlerResponse> {
  const raw = await storage.listCollection("faqs", 500);
  const faqs = raw
    .filter((item) => item.enabled !== false && item.status !== "draft")
    .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
    .map((item) => ({
      id: item.id,
      question: item.question,
      answer: item.answer,
      category: item.category || "General",
      enabled: true,
      sortOrder: Number(item.sortOrder) || 0,
      status: item.status || "published",
    }));

  return {
    status: 200,
    body: {
      success: true,
      faqs,
    },
  };
}

export type HelpViewerRole = "public" | "member" | "webmaster";

export function canViewerAccessHelpArticle(
  item: Record<string, any> | null | undefined,
  viewerRole: HelpViewerRole
): boolean {
  if (!item) return false;
  if (item.enabled === false) return false;
  if (item.status === "draft") return false;
  const rawAud = typeof item.audience === "string" ? item.audience.trim().toLowerCase() : "public";
  const audience: HelpViewerRole =
    rawAud === "member" || rawAud === "webmaster" ? rawAud : "public";
  if (audience === "public") return true;
  if (audience === "member") return viewerRole === "member" || viewerRole === "webmaster";
  return viewerRole === "webmaster";
}

export async function handlePublicGetHelpArticles(
  storage: CmsStorageAdapter,
  viewerRole: HelpViewerRole = "public"
): Promise<CmsHandlerResponse> {
  const safeRole: HelpViewerRole =
    viewerRole === "member" || viewerRole === "webmaster" ? viewerRole : "public";
  const raw = await storage.listCollection("help_articles", 500);
  const articles = raw
    .filter((item) => canViewerAccessHelpArticle(item, safeRole))
    .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
    .map((item) => ({
      id: item.id,
      category: item.category || "General",
      title: item.title,
      ...(item.summary ? { summary: item.summary } : {}),
      content: item.content,
      steps: Array.isArray(item.steps) ? item.steps : [],
      ...(Array.isArray(item.troubleshooting) && item.troubleshooting.length > 0
        ? { troubleshooting: item.troubleshooting }
        : {}),
      ...(item.titleHi ? { titleHi: item.titleHi } : {}),
      ...(item.summaryHi ? { summaryHi: item.summaryHi } : {}),
      ...(item.contentHi ? { contentHi: item.contentHi } : {}),
      ...(Array.isArray(item.stepsHi) && item.stepsHi.length > 0 ? { stepsHi: item.stepsHi } : {}),
      ...(Array.isArray(item.troubleshootingHi) && item.troubleshootingHi.length > 0
        ? { troubleshootingHi: item.troubleshootingHi }
        : {}),
      ...(Array.isArray(item.relatedIds) && item.relatedIds.length > 0
        ? { relatedIds: item.relatedIds }
        : {}),
      audience:
        item.audience === "member" || item.audience === "webmaster" ? item.audience : "public",
      language:
        item.language === "hi" || item.language === "bilingual" ? item.language : "en",
      enabled: true,
      sortOrder: Number(item.sortOrder) || 0,
      status: item.status || "published",
      outdatedFlag: item.outdatedFlag === true,
      ...(item.outdatedReason ? { outdatedReason: item.outdatedReason } : {}),
      views: Number(item.views) || 0,
      icon: item.icon || "",
      ...(item.createdAt ? { createdAt: item.createdAt } : {}),
      ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
      ...(item.restoredAt ? { restoredAt: item.restoredAt } : {}),
    }));

  return {
    status: 200,
    body: {
      success: true,
      viewerRole: safeRole,
      articles,
    },
  };
}

// ─── Webmaster CMS Endpoints ──────────────────────────────────────────────────

export async function handleAdminGetCmsPages(
  storage: CmsStorageAdapter,
  slugRaw?: unknown
): Promise<CmsHandlerResponse> {
  if (slugRaw !== undefined && slugRaw !== null && slugRaw !== "") {
    if (!isValidCmsSlug(slugRaw)) {
      return {
        status: 400,
        body: { success: false, error: `Invalid CMS slug '${String(slugRaw)}'.` },
      };
    }
    const [siteSettings, staticPages, rawOwnerFacts] = await Promise.all([
      storage.getDoc("settings/site"),
      storage.getDoc("settings/staticPages"),
      storage.getDoc(LEGAL_OWNER_FACTS_DOC_PATH).catch(() => null),
    ]);
    const ownerFacts = normalizeLegalOwnerFacts(rawOwnerFacts);
    const overview = await computePageOverview(
      storage,
      slugRaw,
      siteSettings,
      staticPages,
      ownerFacts
    );
    return {
      status: 200,
      body: {
        success: true,
        page: overview,
        pages: [overview],
        ownerFacts,
      },
    };
  }

  const [siteSettings, staticPages, rawOwnerFacts] = await Promise.all([
    storage.getDoc("settings/site"),
    storage.getDoc("settings/staticPages"),
    storage.getDoc(LEGAL_OWNER_FACTS_DOC_PATH).catch(() => null),
  ]);
  const ownerFacts = normalizeLegalOwnerFacts(rawOwnerFacts);
  const pages = await Promise.all(
    CMS_PAGE_SLUGS.map((slug) =>
      computePageOverview(storage, slug, siteSettings, staticPages, ownerFacts)
    )
  );
  return {
    status: 200,
    body: {
      success: true,
      pages,
      ownerFacts,
      timestamp: new Date().toISOString(),
    },
  };
}

export async function handleAdminGetLegalOwnerFacts(
  storage: CmsStorageAdapter
): Promise<CmsHandlerResponse> {
  const raw = await storage.getDoc(LEGAL_OWNER_FACTS_DOC_PATH).catch(() => null);
  return {
    status: 200,
    body: {
      success: true,
      ownerFacts: normalizeLegalOwnerFacts(raw),
    },
  };
}

export async function handleAdminSaveLegalOwnerFacts(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  const normalized = normalizeLegalOwnerFacts(body);
  if (
    normalized.contactEmailConfirmed &&
    isPlaceholderOrLegacyEmail(normalized.legalContactEmail)
  ) {
    return {
      status: 400,
      body: {
        success: false,
        error:
          "Cannot mark a placeholder, invalid, or legacy linkcloud.in address as a confirmed monitored inbox.",
      },
    };
  }

  const nowIso = new Date().toISOString();
  const payload: LegalOwnerFacts = {
    ...normalized,
    updatedAt: nowIso,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
  };

  await storage.setDoc(LEGAL_OWNER_FACTS_DOC_PATH, payload, false);
  await storage
    .addAuditLog({
      action: "Legal Owner Facts Updated",
      details: `Updated settings/legal_owner_facts (operatorName set: ${Boolean(payload.operatorName)}, confirmedEmail: ${payload.contactEmailConfirmed}, jurisdiction set: ${Boolean(payload.jurisdiction)})`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: LEGAL_OWNER_FACTS_DOC_PATH,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  return {
    status: 200,
    body: {
      success: true,
      ownerFacts: payload,
      message: "Owner Facts saved. Changes apply automatically across all legal pages.",
    },
  };
}

export async function handleAdminSaveCmsDraft(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  // Safe fast-path: toggle page enabled/disabled flag directly without touching
  // draft/published copy, pending revisions, reviewStatus, or publication status.
  if (body && typeof body === "object" && body.toggleEnabledOnly === true) {
    if (!isValidCmsSlug(body.slug) || typeof body.enabled !== "boolean") {
      return {
        status: 400,
        body: {
          success: false,
          error: "Valid CMS page slug and boolean 'enabled' flag are required.",
        },
      };
    }

    const slug = body.slug as CmsPageSlug;
    const nextEnabled = body.enabled;
    const nowIso = new Date().toISOString();

    const [existingDraft, existingPublished, existingVersions] = await Promise.all([
      storage.getDoc(`cms_drafts/${slug}`),
      storage.getDoc(`cms_pages/${slug}`),
      storage.listCollection(`cms_pages/${slug}/versions`, 200),
    ]);

    if (!existingDraft && !existingPublished) {
      return {
        status: 404,
        body: {
          success: false,
          error: `No draft or published record found for '${getCmsRouteForSlug(slug)}'. Create a draft first before toggling availability.`,
        },
      };
    }

    const maxVersion = Math.max(
      Number(existingDraft?.version) || 0,
      Number(existingPublished?.version) || 0,
      existingVersions.reduce((m, v) => Math.max(m, Number(v.version) || 0), 0)
    );
    const nextVersion = maxVersion + 1;

    const updatedDraft: CmsPageDocument | null = existingDraft
      ? {
          ...(existingDraft as CmsPageDocument),
          slug,
          route: getCmsRouteForSlug(slug),
          enabled: nextEnabled,
          version: nextVersion,
          lastUpdated: nowIso,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
          updatedByEmail: actor.email,
        }
      : null;

    const updatedPublished: CmsPageDocument | null = existingPublished
      ? {
          ...(existingPublished as CmsPageDocument),
          slug,
          route: getCmsRouteForSlug(slug),
          enabled: nextEnabled,
          lastUpdated: nowIso,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
          updatedByEmail: actor.email,
        }
      : null;

    const snapshotDoc = (updatedDraft || updatedPublished) as CmsPageDocument;
    const versionId = makeVersionId(nextVersion);
    const versionRecord: CmsVersionRecord = {
      versionId,
      slug,
      version: nextVersion,
      statusAtSnapshot: existingPublished?.status === "published" ? "published" : "draft",
      snapshot: snapshotDoc,
      action: "draft_saved",
      note: nextEnabled ? "Enabled page visibility" : "Disabled page visibility",
      restoredFromVersion: null,
      actorUid: actor.uid,
      actorEmail: actor.email,
      createdAt: nowIso,
    };

    const writes: Promise<any>[] = [
      storage.setDoc(`cms_pages/${slug}/versions/${versionId}`, versionRecord, false),
      storage.addAuditLog({
        action: nextEnabled ? "CMS Page Enabled" : "CMS Page Disabled",
        details: `${nextEnabled ? "Enabled" : "Disabled"} CMS page '${slug}' (${getCmsRouteForSlug(slug)}) without altering content [v${nextVersion}]`,
        adminEmail: actor.email,
        adminUid: actor.uid,
        actorEmail: actor.email,
        actorUid: actor.uid,
        target: existingPublished ? `cms_pages/${slug}` : `cms_drafts/${slug}`,
        outcome: "success",
        createdAt: nowIso,
        timestamp: nowIso,
      }),
    ];
    if (updatedDraft) {
      writes.push(storage.setDoc(`cms_drafts/${slug}`, updatedDraft, false));
    }
    if (updatedPublished) {
      writes.push(storage.setDoc(`cms_pages/${slug}`, updatedPublished, false));
    }
    await Promise.all(writes);

    return {
      status: 200,
      body: {
        success: true,
        slug,
        enabled: nextEnabled,
        draft: updatedDraft,
        page: updatedPublished,
        versionId,
        message: `${getCmsRouteForSlug(slug)} is now ${nextEnabled ? "enabled" : "disabled"}.`,
      },
    };
  }

  const validation = validateAndNormalizeCmsPageInput(body, {
    requireSubstantiveBlocks: false,
  });
  if (!validation.valid || !validation.normalized) {
    return {
      status: 400,
      body: {
        success: false,
        error: validation.error || "CMS validation failed.",
        fieldErrors: validation.fieldErrors || {},
      },
    };
  }

  const normalized = validation.normalized;
  const nowIso = new Date().toISOString();

  const [existingDraft, existingPublished, existingVersions] = await Promise.all([
    storage.getDoc(`cms_drafts/${normalized.slug}`),
    storage.getDoc(`cms_pages/${normalized.slug}`),
    storage.listCollection(`cms_pages/${normalized.slug}/versions`, 200),
  ]);

  const archiveRes = await archiveLegacyIfNeeded(
    storage,
    normalized.slug,
    existingVersions,
    actor,
    nowIso
  );

  const prevVersion = Math.max(
    Number(existingDraft?.version) || 0,
    Number(existingPublished?.version) || 0,
    archiveRes.nextVersionStart - 1
  );
  const nextVersion = prevVersion + 1;

  const draftDoc: CmsPageDocument = {
    slug: normalized.slug,
    route: normalized.route,
    title: normalized.title,
    subtitle: normalized.subtitle,
    description: normalized.description,
    blocks: normalized.blocks,
    ...(normalized.titleHi ? { titleHi: normalized.titleHi } : {}),
    ...(normalized.subtitleHi ? { subtitleHi: normalized.subtitleHi } : {}),
    ...(normalized.descriptionHi ? { descriptionHi: normalized.descriptionHi } : {}),
    ...(normalized.blocksHi ? { blocksHi: normalized.blocksHi } : {}),
    ...(normalized.effectiveDate !== undefined
      ? { effectiveDate: normalized.effectiveDate }
      : {}),
    ...(normalized.reviewStatus ? { reviewStatus: normalized.reviewStatus } : {}),
    ...(normalized.internalReviewNotes
      ? { internalReviewNotes: normalized.internalReviewNotes }
      : {}),
    seo: normalized.seo,
    status: existingPublished?.status === "published" ? "published" : "draft",
    isLegalPage: normalized.isLegalPage,
    enabled: normalized.enabled,
    publicVisible: normalized.publicVisible,
    footerVisible: normalized.footerVisible,
    navVisible: normalized.navVisible,
    displayOrder: normalized.displayOrder,
    lastUpdated: nowIso,
    version: nextVersion,
    createdAt: existingDraft?.createdAt || existingPublished?.createdAt || nowIso,
    updatedAt: nowIso,
    lastPublishedAt: existingPublished?.lastPublishedAt || existingDraft?.lastPublishedAt || null,
    lastPublishedByUid:
      existingPublished?.lastPublishedByUid || existingDraft?.lastPublishedByUid || null,
    lastPublishedByEmail:
      existingPublished?.lastPublishedByEmail || existingDraft?.lastPublishedByEmail || null,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
  };

  const versionId = makeVersionId(nextVersion);
  const versionRecord: CmsVersionRecord = {
    versionId,
    slug: normalized.slug,
    version: nextVersion,
    statusAtSnapshot: draftDoc.status,
    snapshot: draftDoc,
    action: "draft_saved",
    note: typeof body.note === "string" ? body.note.trim().slice(0, 200) : "Draft saved",
    restoredFromVersion: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    createdAt: nowIso,
  };

  await Promise.all([
    storage.setDoc(`cms_drafts/${normalized.slug}`, draftDoc, false),
    storage.setDoc(`cms_pages/${normalized.slug}/versions/${versionId}`, versionRecord, false),
    storage.addAuditLog({
      action: "CMS Draft Saved",
      details: `Saved CMS draft for '${normalized.slug}' (${normalized.route}) [v${nextVersion}]`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `cms_drafts/${normalized.slug}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      message: `Draft saved for ${normalized.route} (v${nextVersion}).`,
      draft: draftDoc,
      versionId,
      warnings: detectUnverifiedClaims(draftDoc),
    },
  };
}

export async function handleAdminPublishCmsPage(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  if (!body || typeof body !== "object" || !isValidCmsSlug(body.slug)) {
    return {
      status: 400,
      body: { success: false, error: "Valid CMS page slug is required to publish." },
    };
  }

  const slug = body.slug as CmsPageSlug;
  const nowIso = new Date().toISOString();
  const [existingDraft, existingPublished, existingVersions] = await Promise.all([
    storage.getDoc(`cms_drafts/${slug}`),
    storage.getDoc(`cms_pages/${slug}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 200),
  ]);

  const sourcePayload =
    body.title && Array.isArray(body.blocks)
      ? body
      : existingDraft;

  if (!sourcePayload) {
    return {
      status: 404,
      body: {
        success: false,
        error: `No draft content found for '${slug}'. Save a draft before publishing.`,
      },
    };
  }

  const validation = validateAndNormalizeCmsPageInput(
    { ...sourcePayload, slug },
    { requireSubstantiveBlocks: true }
  );
  if (!validation.valid || !validation.normalized) {
    return {
      status: 400,
      body: {
        success: false,
        error: validation.error || "Cannot publish incomplete CMS page.",
        fieldErrors: validation.fieldErrors || {},
      },
    };
  }

  const archiveRes = await archiveLegacyIfNeeded(
    storage,
    slug,
    existingVersions,
    actor,
    nowIso
  );

  const normalized = validation.normalized;
  const nextVersion =
    Math.max(
      Number(existingDraft?.version) || 0,
      Number(existingPublished?.version) || 0,
      archiveRes.nextVersionStart - 1
    ) + 1;

  const publishedDoc: CmsPageDocument = {
    slug: normalized.slug,
    route: normalized.route,
    title: normalized.title,
    subtitle: normalized.subtitle,
    description: normalized.description,
    blocks: normalized.blocks,
    ...(normalized.titleHi ? { titleHi: normalized.titleHi } : {}),
    ...(normalized.subtitleHi ? { subtitleHi: normalized.subtitleHi } : {}),
    ...(normalized.descriptionHi ? { descriptionHi: normalized.descriptionHi } : {}),
    ...(normalized.blocksHi ? { blocksHi: normalized.blocksHi } : {}),
    ...(normalized.effectiveDate !== undefined
      ? { effectiveDate: normalized.effectiveDate }
      : {}),
    ...(normalized.reviewStatus ? { reviewStatus: normalized.reviewStatus } : {}),
    ...(normalized.internalReviewNotes
      ? { internalReviewNotes: normalized.internalReviewNotes }
      : {}),
    seo: normalized.seo,
    status: "published",
    isLegalPage: normalized.isLegalPage,
    enabled: normalized.enabled,
    publicVisible: normalized.publicVisible,
    footerVisible: normalized.footerVisible,
    navVisible: normalized.navVisible,
    displayOrder: normalized.displayOrder,
    lastUpdated: nowIso,
    version: nextVersion,
    createdAt: existingDraft?.createdAt || existingPublished?.createdAt || nowIso,
    updatedAt: nowIso,
    lastPublishedAt: nowIso,
    lastPublishedByUid: actor.uid,
    lastPublishedByEmail: actor.email,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
  };

  const versionId = makeVersionId(nextVersion);
  const versionRecord: CmsVersionRecord = {
    versionId,
    slug,
    version: nextVersion,
    statusAtSnapshot: "published",
    snapshot: publishedDoc,
    action: "published",
    note: typeof body.note === "string" ? body.note.trim().slice(0, 200) : "Published live",
    restoredFromVersion: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    createdAt: nowIso,
  };

  await Promise.all([
    storage.setDoc(`cms_pages/${slug}`, publishedDoc, false),
    storage.setDoc(`cms_drafts/${slug}`, publishedDoc, false),
    storage.setDoc(`cms_pages/${slug}/versions/${versionId}`, versionRecord, false),
    syncPublishedToLegacySettings(storage, publishedDoc, nowIso),
    storage.addAuditLog({
      action: "CMS Page Published",
      details: `Published CMS page '${slug}' (${publishedDoc.route}) [v${nextVersion}]`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `cms_pages/${slug}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      message: `Published ${publishedDoc.route} live (v${nextVersion}).`,
      page: publishedDoc,
      versionId,
      warnings: detectUnverifiedClaims(publishedDoc),
    },
  };
}

export async function handleAdminUnpublishCmsPage(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  if (!body || typeof body !== "object" || !isValidCmsSlug(body.slug)) {
    return {
      status: 400,
      body: { success: false, error: "Valid CMS page slug is required to unpublish." },
    };
  }

  const slug = body.slug as CmsPageSlug;
  const nowIso = new Date().toISOString();
  const [existingDraft, existingPublished, existingVersions] = await Promise.all([
    storage.getDoc(`cms_drafts/${slug}`),
    storage.getDoc(`cms_pages/${slug}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 200),
  ]);

  const baseDoc = (existingDraft || existingPublished) as CmsPageDocument | null;
  if (!baseDoc) {
    return {
      status: 404,
      body: { success: false, error: `CMS page '${slug}' does not exist.` },
    };
  }

  const maxVer = existingVersions.reduce(
    (m, v) => Math.max(m, Number(v.version) || 0),
    Number(baseDoc.version) || 0
  );
  const nextVersion = maxVer + 1;

  const updatedDraft: CmsPageDocument = {
    ...baseDoc,
    slug,
    route: getCmsRouteForSlug(slug),
    status: "draft",
    lastUpdated: nowIso,
    version: nextVersion,
    updatedAt: nowIso,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
  };

  const versionId = makeVersionId(nextVersion);
  const versionRecord: CmsVersionRecord = {
    versionId,
    slug,
    version: nextVersion,
    statusAtSnapshot: "draft",
    snapshot: updatedDraft,
    action: "unpublished",
    note: "Unpublished from public view (moved back to draft)",
    restoredFromVersion: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    createdAt: nowIso,
  };

  await Promise.all([
    storage.setDoc(`cms_drafts/${slug}`, updatedDraft, false),
    storage.deleteDoc(`cms_pages/${slug}`),
    storage.setDoc(`cms_pages/${slug}/versions/${versionId}`, versionRecord, false),
    storage.addAuditLog({
      action: "CMS Page Unpublished",
      details: `Unpublished CMS page '${slug}' (${updatedDraft.route}) [v${nextVersion}]`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `cms_pages/${slug}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      message: `Unpublished ${updatedDraft.route}. Public projection removed; draft & version history preserved.`,
      draft: updatedDraft,
    },
  };
}

export async function handleAdminDeleteCmsPage(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  const slug = body?.slug;
  if (!isValidCmsSlug(slug)) {
    return {
      status: 400,
      body: { success: false, error: "Valid CMS page slug is required to delete." },
    };
  }

  if (isProtectedCoreCmsSlug(slug)) {
    return {
      status: 403,
      body: {
        success: false,
        protected: true,
        error: `Core Explore & Legal page '${getCmsRouteForSlug(slug)}' is protected and cannot be deleted. Use Unpublish or toggle Public/Footer visibility instead.`,
      },
    };
  }

  const [existingDraft, existingPublished, existingVersions] = await Promise.all([
    storage.getDoc(`cms_drafts/${slug}`),
    storage.getDoc(`cms_pages/${slug}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 200),
  ]);

  if (!existingDraft && !existingPublished) {
    return {
      status: 404,
      body: { success: false, error: `CMS page '${slug}' has no draft or published record.` },
    };
  }

  const isPublished = existingPublished?.status === "published";
  if (isPublished && body?.confirmDeletePublished !== true) {
    return {
      status: 409,
      body: {
        success: false,
        requiresConfirmation: true,
        error:
          "Cannot delete a currently published CMS page without explicit confirmation (confirmDeletePublished: true). Consider unpublishing first.",
      },
    };
  }

  const nowIso = new Date().toISOString();
  const baseDoc = (existingDraft || existingPublished) as CmsPageDocument;
  const maxVer = existingVersions.reduce(
    (m, v) => Math.max(m, Number(v.version) || 0),
    Number(baseDoc.version) || 0
  );
  const archiveVer = maxVer + 1;
  const versionId = makeVersionId(archiveVer, "vdel_");

  // Preserve recoverable snapshot in revision history even on deletion
  const versionRecord: CmsVersionRecord = {
    versionId,
    slug,
    version: archiveVer,
    statusAtSnapshot: isPublished ? "published" : "draft",
    snapshot: baseDoc,
    action: "deleted",
    note: "Archived prior to CMS page deletion (recoverable)",
    restoredFromVersion: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    createdAt: nowIso,
  };

  await storage.setDoc(`cms_pages/${slug}/versions/${versionId}`, versionRecord, false);
  await Promise.all([
    storage.deleteDoc(`cms_drafts/${slug}`),
    storage.deleteDoc(`cms_pages/${slug}`),
    storage.addAuditLog({
      action: "CMS Page Deleted",
      details: `Soft-deleted CMS page '${slug}' (recoverable archive saved as v${archiveVer})`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `cms_pages/${slug}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      message: `Deleted CMS page '${slug}'. A recoverable snapshot (v${archiveVer}) remains in version history.`,
      archivedVersionId: versionId,
    },
  };
}

export async function handleAdminGetCmsVersions(
  storage: CmsStorageAdapter,
  slugRaw: unknown
): Promise<CmsHandlerResponse> {
  if (!isValidCmsSlug(slugRaw)) {
    return {
      status: 400,
      body: { success: false, error: `Invalid CMS slug '${String(slugRaw || "")}'.` },
    };
  }

  const rawVersions = await storage.listCollection(`cms_pages/${slugRaw}/versions`, 200);
  const versions = rawVersions
    .map((v) => ({ ...v, versionId: v.versionId || v.id }) as unknown as CmsVersionRecord)
    .sort((a, b) => {
      const vDiff = (Number(b.version) || 0) - (Number(a.version) || 0);
      if (vDiff !== 0) return vDiff;
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });

  return {
    status: 200,
    body: {
      success: true,
      slug: slugRaw,
      versions,
    },
  };
}

export async function handleAdminRestoreCmsVersion(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  const slug = body?.slug;
  const versionId = typeof body?.versionId === "string" ? body.versionId.trim() : "";

  if (!isValidCmsSlug(slug)) {
    return { status: 400, body: { success: false, error: "Valid CMS slug is required." } };
  }
  if (!versionId || !SAFE_DOC_ID_RE.test(versionId)) {
    return { status: 400, body: { success: false, error: "Valid versionId is required." } };
  }
  if (body?.confirmRestore !== true) {
    return {
      status: 400,
      body: {
        success: false,
        requiresConfirmation: true,
        error: "Explicit confirmation (confirmRestore: true) is required to restore a historical version.",
      },
    };
  }

  const [targetVersion, existingVersions, existingPublished] = await Promise.all([
    storage.getDoc(`cms_pages/${slug}/versions/${versionId}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 200),
    storage.getDoc(`cms_pages/${slug}`),
  ]);

  if (!targetVersion || !targetVersion.snapshot) {
    return {
      status: 404,
      body: { success: false, error: `Revision '${versionId}' not found for '${slug}'.` },
    };
  }

  const snapCheck = validateAndNormalizeCmsPageInput({
    ...(targetVersion.snapshot as Record<string, any>),
    slug,
  });
  if (!snapCheck.valid || !snapCheck.normalized) {
    return {
      status: 400,
      body: {
        success: false,
        error: snapCheck.error || "Stored revision snapshot is invalid and cannot be restored.",
      },
    };
  }

  const nowIso = new Date().toISOString();
  const maxVer = existingVersions.reduce(
    (m, v) => Math.max(m, Number(v.version) || 0),
    0
  );
  const nextVersion = maxVer + 1;
  const snap = snapCheck.normalized;

  // Restore into cms_drafts as draft (never pushes directly over published without review)
  const restoredDraft: CmsPageDocument = {
    ...snap,
    slug,
    route: getCmsRouteForSlug(slug),
    status: existingPublished?.status === "published" ? "published" : "draft",
    enabled: snap.enabled !== false,
    publicVisible: snap.publicVisible !== false,
    footerVisible: snap.footerVisible !== false,
    navVisible:
      snap.navVisible !== undefined
        ? Boolean(snap.navVisible)
        : CMS_PAGE_DEFAULT_NAV_VISIBLE[slug],
    displayOrder: Number.isFinite(Number(snap.displayOrder))
      ? Number(snap.displayOrder)
      : CMS_PAGE_DEFAULT_ORDER[slug],
    lastUpdated: nowIso,
    version: nextVersion,
    createdAt: (targetVersion.snapshot as any)?.createdAt || nowIso,
    updatedAt: nowIso,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
    lastPublishedAt: existingPublished?.lastPublishedAt || null,
    lastPublishedByUid: existingPublished?.lastPublishedByUid || null,
    lastPublishedByEmail: existingPublished?.lastPublishedByEmail || null,
  };

  const newVersionId = makeVersionId(nextVersion);
  const newVersionRecord: CmsVersionRecord = {
    versionId: newVersionId,
    slug,
    version: nextVersion,
    statusAtSnapshot: restoredDraft.status,
    snapshot: restoredDraft,
    action: "restored",
    note: `Restored from v${targetVersion.version} (${versionId})`,
    restoredFromVersion: Number(targetVersion.version) || 0,
    actorUid: actor.uid,
    actorEmail: actor.email,
    createdAt: nowIso,
  };

  await Promise.all([
    storage.setDoc(`cms_drafts/${slug}`, restoredDraft, false),
    storage.setDoc(`cms_pages/${slug}/versions/${newVersionId}`, newVersionRecord, false),
    storage.addAuditLog({
      action: "CMS Version Restored",
      details: `Restored '${slug}' from v${targetVersion.version} into draft v${nextVersion}`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `cms_drafts/${slug}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      message: `Restored v${targetVersion.version} into draft v${nextVersion} for review.`,
      draft: restoredDraft,
      versionId: newVersionId,
    },
  };
}

export async function handleAdminCmsAutoSeed(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse<CmsAutoSeedResponse>> {
  const dryRun = body?.dryRun !== false;
  const nowIso = new Date().toISOString();

  const [siteSettings, staticPages] = await Promise.all([
    storage.getDoc("settings/site"),
    storage.getDoc("settings/staticPages"),
  ]);
  const supportEmail =
    siteSettings?.supportEmail ||
    siteSettings?.officialContactEmail ||
    "";

  const hasTargetSlugs = Array.isArray(body?.targetSlugs);
  const targetSlugs: CmsPageSlug[] = hasTargetSlugs
    ? Array.from(
        new Set(
          body.targetSlugs.filter((s: unknown): s is CmsPageSlug => isValidCmsSlug(s))
        )
      )
    : [...CMS_PAGE_SLUGS];

  if (hasTargetSlugs && targetSlugs.length === 0) {
    return {
      status: 400,
      body: {
        success: false,
        dryRun,
        createdCount: 0,
        skippedCount: 0,
        archivedLegacyCount: 0,
        starterFaqsCreated: 0,
        starterHelpArticlesCreated: 0,
        plan: [],
        timestamp: nowIso,
        error: "At least one valid CMS page slug is required when targetSlugs is specified.",
      } as CmsAutoSeedResponse & { error: string },
    };
  }

  const includeStarterCollections =
    body?.includeStarterCollections !== undefined
      ? body.includeStarterCollections === true
      : !hasTargetSlugs;

  const plan: CmsAutoSeedPlanItem[] = [];
  let createdCount = 0;
  let skippedCount = 0;
  let archivedLegacyCount = 0;

  for (const slug of targetSlugs) {
    const [existingDraft, existingPublished, existingVersions] = await Promise.all([
      storage.getDoc(`cms_drafts/${slug}`),
      storage.getDoc(`cms_pages/${slug}`),
      storage.listCollection(`cms_pages/${slug}/versions`, 50),
    ]);

    const legacyText = getLegacyTextForSlug(slug, siteSettings, staticPages);
    const hasExistingCms = Boolean(existingDraft || existingPublished);

    if (hasExistingCms) {
      skippedCount++;
      plan.push({
        slug,
        route: getCmsRouteForSlug(slug),
        action: "skip_existing",
        reason: existingPublished
          ? "Existing published CMS page preserved (never overwritten)."
          : "Existing CMS draft preserved (never overwritten).",
        legacyPlaceholderFound: Boolean(legacyText),
        willAutoPublish: false,
      });
      continue;
    }

    plan.push({
      slug,
      route: getCmsRouteForSlug(slug),
      action: "create_draft",
      reason: isLegalCmsSlug(slug)
        ? "Missing CMS record; will create un-published legal draft (never auto-published)."
        : "Missing CMS record; will create structured draft for Webmaster review.",
      legacyPlaceholderFound: Boolean(legacyText),
      willAutoPublish: false,
    });

    if (!dryRun) {
      const arch = await archiveLegacyIfNeeded(
        storage,
        slug,
        existingVersions,
        actor,
        nowIso
      );
      if (arch.archived) archivedLegacyCount++;

      const templateDoc = buildDefaultCmsSeedTemplate(
        slug,
        supportEmail,
        nowIso,
        actor
      );
      templateDoc.version = arch.nextVersionStart;
      // Double check safety invariant: Auto Seed NEVER sets published
      templateDoc.status = "draft";

      const versionId = makeVersionId(templateDoc.version, "vseed_");
      const versionRecord: CmsVersionRecord = {
        versionId,
        slug,
        version: templateDoc.version,
        statusAtSnapshot: "draft",
        snapshot: templateDoc,
        action: "seeded",
        note: "Initial non-destructive CMS seed draft",
        restoredFromVersion: null,
        actorUid: actor.uid,
        actorEmail: actor.email,
        createdAt: nowIso,
      };

      await Promise.all([
        storage.setDoc(`cms_drafts/${slug}`, templateDoc, false),
        storage.setDoc(`cms_pages/${slug}/versions/${versionId}`, versionRecord, false),
      ]);
      createdCount++;
    }
  }

  // Non-destructive starter FAQ & Help Center seeding ONLY when collections are completely empty
  // and caller did not restrict restore strictly to Content Management pages.
  let starterFaqsCreated = 0;
  let starterHelpArticlesCreated = 0;
  if (includeStarterCollections) {
    const [existingFaqs, existingHelpArticles] = await Promise.all([
      storage.listCollection("faqs", 5),
      storage.listCollection("help_articles", 5),
    ]);

    if (!dryRun && existingFaqs.length === 0) {
      const starterFaqs = buildDefaultStarterFaqs();
      await Promise.all(
        starterFaqs.map((faq, idx) => {
          const faqId = `faq_seed_${idx + 1}`;
          return storage.setDoc(
            `faqs/${faqId}`,
            {
              id: faqId,
              ...faq,
              status: "draft",
              createdAt: nowIso,
              updatedAt: nowIso,
              createdBy: actor.uid,
              updatedBy: actor.uid,
            },
            false
          );
        })
      );
      starterFaqsCreated = starterFaqs.length;
    }

    if (!dryRun && existingHelpArticles.length === 0) {
      const starterArticles = buildDefaultStarterHelpArticles();
      await Promise.all(
        starterArticles.map((art, idx) => {
          const artId = `help_seed_${idx + 1}`;
          return storage.setDoc(
            `help_articles/${artId}`,
            {
              id: artId,
              ...art,
              status: "draft",
              views: 0,
              createdAt: nowIso,
              updatedAt: nowIso,
              createdBy: actor.uid,
              updatedBy: actor.uid,
            },
            false
          );
        })
      );
      starterHelpArticlesCreated = starterArticles.length;
    }
  }

  if (!dryRun && includeStarterCollections && body?.includeSeoDrafts === true) {
    const seoFaqDrafts = buildSeoBilingualFaqDrafts();
    await Promise.all(
      seoFaqDrafts.map(async (faq) => {
        const existing = await storage.getDoc(`faqs/${faq.id}`);
        if (existing) return;
        await storage.setDoc(
          `faqs/${faq.id}`,
          {
            ...faq,
            status: "draft",
            createdAt: nowIso,
            updatedAt: nowIso,
            createdBy: actor.uid,
            updatedBy: actor.uid,
          },
          false
        );
        starterFaqsCreated++;
      })
    );

    const seoGuideDrafts = buildSeoGuideHelpDrafts();
    await Promise.all(
      seoGuideDrafts.map(async (art) => {
        const existing = await storage.getDoc(`help_articles/${art.id}`);
        if (existing) return;
        await storage.setDoc(
          `help_articles/${art.id}`,
          {
            ...art,
            status: "draft",
            views: 0,
            createdAt: nowIso,
            updatedAt: nowIso,
            createdBy: actor.uid,
            updatedBy: actor.uid,
          },
          false
        );
        starterHelpArticlesCreated++;
      })
    );
  }

  await storage.addAuditLog({
    action: dryRun ? "CMS Auto Seed Preview" : "CMS Auto Seed Executed",
    details: dryRun
      ? `Dry-run Auto Seed evaluated ${targetSlugs.length} CMS page(s) (${plan.filter((p) => p.action === "create_draft").length} eligible drafts, ${skippedCount} preserved)`
      : `Executed Auto Seed for [${targetSlugs.join(", ")}]: created ${createdCount} missing page drafts, ${starterFaqsCreated} starter FAQ drafts, ${starterHelpArticlesCreated} starter Help drafts, preserved ${skippedCount} existing pages, archived ${archivedLegacyCount} legacy placeholders`,
    adminEmail: actor.email,
    adminUid: actor.uid,
    actorEmail: actor.email,
    actorUid: actor.uid,
    target: "cms_drafts",
    outcome: dryRun ? "dry_run" : "success",
    createdAt: nowIso,
    timestamp: nowIso,
  });

  return {
    status: 200,
    body: {
      success: true,
      dryRun,
      createdCount,
      skippedCount,
      archivedLegacyCount,
      starterFaqsCreated,
      starterHelpArticlesCreated,
      plan,
      timestamp: nowIso,
    },
  };
}

export async function handleAdminCmsRefresh(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor
): Promise<CmsHandlerResponse<CmsRefreshResponse>> {
  const nowIso = new Date().toISOString();
  const [siteSettings, staticPages, rawOwnerFacts, faqs, helpArticles] = await Promise.all([
    storage.getDoc("settings/site"),
    storage.getDoc("settings/staticPages"),
    storage.getDoc(LEGAL_OWNER_FACTS_DOC_PATH),
    storage.listCollection("faqs", 500),
    storage.listCollection("help_articles", 500),
  ]);
  const ownerFacts = normalizeLegalOwnerFacts(rawOwnerFacts);

  const pages = await Promise.all(
    CMS_PAGE_SLUGS.map((slug) =>
      computePageOverview(storage, slug, siteSettings, staticPages, ownerFacts)
    )
  );

  const summary = {
    total: pages.length,
    published: pages.filter((p) => p.health === "published").length,
    draft: pages.filter((p) => p.health === "draft").length,
    missing: pages.filter((p) => p.health === "missing").length,
    incomplete: pages.filter((p) => p.health === "incomplete").length,
    error: pages.filter((p) => p.health === "error").length,
    faqCount: faqs.length,
    enabledFaqCount: faqs.filter((f) => f.enabled !== false && f.status !== "draft").length,
    helpArticleCount: helpArticles.length,
    enabledHelpArticleCount: helpArticles.filter(
      (a) => a.enabled !== false && a.status !== "draft"
    ).length,
  };

  await storage.addAuditLog({
    action: "CMS Status Refreshed",
    details: `Rechecked CMS state: ${summary.published} published, ${summary.draft} draft, ${summary.incomplete} incomplete, ${summary.missing} missing`,
    adminEmail: actor.email,
    adminUid: actor.uid,
    actorEmail: actor.email,
    actorUid: actor.uid,
    target: "cms_pages",
    outcome: "success",
    createdAt: nowIso,
    timestamp: nowIso,
  });

  return {
    status: 200,
    body: {
      success: true,
      pages,
      summary,
      timestamp: nowIso,
    },
  };
}

// ─── Webmaster FAQ CRUD Handlers ──────────────────────────────────────────────

let activeFaqSeedRun: Promise<void> | null = null;

export async function seedDefaultFaqsIfNeeded(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor
): Promise<{
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  alreadyCompleted: boolean;
  recreatedIds: string[];
}> {
  if (!actor || !actor.uid) {
    return {
      createdCount: 0,
      skippedCount: 0,
      failedCount: 0,
      alreadyCompleted: false,
      recreatedIds: [],
    };
  }

  // Wait for any in-flight run across any adapter instance in this process/isolate,
  // then re-check once so concurrent requests cannot duplicate writes or audit logs.
  if (activeFaqSeedRun) {
    await activeFaqSeedRun;
    return {
      createdCount: 0,
      skippedCount: DEFAULT_HINDI_FAQS.length,
      failedCount: 0,
      alreadyCompleted: true,
      recreatedIds: [],
    };
  }

  let result = {
    createdCount: 0,
    skippedCount: 0,
    failedCount: 0,
    alreadyCompleted: false,
    recreatedIds: [] as string[],
  };

  const runPromise = (async () => {
    const marker = await storage.getDoc(DEFAULT_FAQ_SEED_MARKER_PATH).catch(() => null);
    const wasPreviouslyCompleted = Boolean(
      marker && marker.completed === true && Number(marker.version || 0) >= DEFAULT_FAQ_SEED_VERSION
    );

    const existingList = await storage.listCollection("faqs", 500).catch(() => []);
    const existingIds = new Set(existingList.map((d) => String(d?.id || "")));

    const nowIso = new Date().toISOString();
    let createdCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const createdIds: string[] = [];

    for (const item of DEFAULT_HINDI_FAQS) {
      if (existingIds.has(item.id)) {
        skippedCount++;
        continue;
      }
      try {
        const current = await storage.getDoc(`faqs/${item.id}`).catch(() => null);
        if (current) {
          existingIds.add(item.id);
          skippedCount++;
          continue;
        }
        const payload = {
          id: item.id,
          seedKey: item.seedKey,
          seedVersion: item.seedVersion,
          question: item.question,
          answer: item.answer,
          category: item.category,
          questionEn: item.questionEn,
          answerEn: item.answerEn,
          categoryEn: item.categoryEn,
          questionHi: item.questionHi,
          answerHi: item.answerHi,
          categoryHi: item.categoryHi,
          sortOrder: item.sortOrder,
          enabled: true,
          status: "draft",
          createdAt: nowIso,
          updatedAt: nowIso,
          createdBy: actor.uid,
          updatedBy: actor.uid,
        };
        if (typeof storage.createDocIfAbsent === "function") {
          const created = await storage.createDocIfAbsent(`faqs/${item.id}`, payload);
          if (!created) {
            existingIds.add(item.id);
            skippedCount++;
            continue;
          }
        } else {
          await storage.setDoc(`faqs/${item.id}`, payload, false);
        }
        existingIds.add(item.id);
        createdIds.push(item.id);
        createdCount++;
      } catch {
        failedCount++;
      }
    }

    const recreatedIds = wasPreviouslyCompleted ? createdIds : [];
    const alreadyCompleted = createdCount === 0 && failedCount === 0 && wasPreviouslyCompleted;
    result = { createdCount, skippedCount, failedCount, alreadyCompleted, recreatedIds };

    if (alreadyCompleted) {
      return;
    }

    await storage.setDoc(
      DEFAULT_FAQ_SEED_MARKER_PATH,
      {
        version: DEFAULT_FAQ_SEED_VERSION,
        completed: failedCount === 0,
        createdCount,
        skippedCount,
        failedCount,
        seededBy: marker?.seededBy || actor.uid,
        updatedAt: nowIso,
        ...(failedCount === 0 && !marker?.completedAt ? { completedAt: nowIso } : {}),
        ...(recreatedIds.length > 0
          ? {
              lastRecreatedAt: nowIso,
              lastRecreatedBy: actor.uid,
              lastRecreatedCount: recreatedIds.length,
              lastRecreatedIds: recreatedIds,
            }
          : {}),
      },
      true
    );

    if (createdCount > 0) {
      const isRecreation = wasPreviouslyCompleted;
      await storage.addAuditLog({
        action: isRecreation ? "FAQ Default Restored" : "FAQ Default Seed",
        details: isRecreation
          ? `Restored ${createdCount} missing default Hindi FAQ(s) as Draft+Enabled: ${createdIds.join(", ")} (skipped ${skippedCount}, failed ${failedCount}).`
          : `Seeded ${createdCount} default Hindi FAQs as Draft+Enabled (skipped ${skippedCount}, failed ${failedCount}).`,
        adminEmail: actor.email,
        adminUid: actor.uid,
        actorEmail: actor.email,
        actorUid: actor.uid,
        target: DEFAULT_FAQ_SEED_MARKER_PATH,
        outcome: failedCount === 0 ? "success" : "failure",
        createdAt: nowIso,
        timestamp: nowIso,
      });
    }
  })().finally(() => {
    activeFaqSeedRun = null;
  });

  activeFaqSeedRun = runPromise;
  await runPromise;
  return result;
}

export async function handleAdminRestoreMissingDefaultFaqs(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor
): Promise<CmsHandlerResponse> {
  if (!actor || !actor.uid) {
    return { status: 401, body: { success: false, error: "Unauthorized" } };
  }
  const seedResult = await seedDefaultFaqsIfNeeded(storage, actor);
  const raw = await storage.listCollection("faqs", 500).catch(() => []);
  const existingIds = new Set(raw.map((item) => String(item?.id || "")));
  const missingDefaultIds = DEFAULT_HINDI_FAQS.filter((d) => !existingIds.has(d.id)).map((d) => d.id);
  const message =
    seedResult.createdCount > 0
      ? `Restored ${seedResult.createdCount} missing default FAQ(s) as Draft + Enabled.`
      : seedResult.failedCount > 0
      ? `Restore completed with ${seedResult.failedCount} error(s).`
      : "All 25 default FAQs are already present.";
  return {
    status: seedResult.failedCount > 0 && seedResult.createdCount === 0 ? 500 : 200,
    body: {
      success: seedResult.failedCount === 0,
      ...seedResult,
      restoredIds: seedResult.recreatedIds,
      missingDefaultCount: missingDefaultIds.length,
      missingDefaultIds,
      message,
    },
  };
}

/**
 * Webmaster dry-run / apply tool to fill missing EN or HI translation fields
 * strictly for UNEDITED seeded default FAQs.
 * - Never modifies custom FAQs (without a matching default id/seedKey).
 * - Never modifies edited default FAQs (question or answer differs from default seed).
 * - Never changes status, enabled, sortOrder, or any existing non-empty translation.
 * - Audit-logged when dryRun is false and at least one record is updated.
 */
export async function handleAdminFillMissingFaqTranslations(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any = {}
): Promise<CmsHandlerResponse> {
  if (!actor || !actor.uid) {
    return { status: 401, body: { success: false, error: "Unauthorized" } };
  }
  const dryRun = body?.dryRun !== false;
  const defaultById = new Map(DEFAULT_HINDI_FAQS.map((d) => [d.id, d]));
  const defaultBySeedKey = new Map(DEFAULT_HINDI_FAQS.map((d) => [d.seedKey, d]));

  const normCmp = (v: unknown) =>
    String(v || "")
      .trim()
      .replace(/\s+/g, " ")
      // Treat historical Devanagari chandrabindu variants as unedited when comparing seed text
      .replace(/जांच/g, "जाँच")
      .replace(/बनाएं/g, "बनाएँ")
      .replace(/जोड़ें/g, "जोड़ें");

  const existingFaqs = await storage.listCollection("faqs", 500);
  const eligibleIds: string[] = [];
  const updatedIds: string[] = [];
  const alreadyCompleteIds: string[] = [];
  const skippedEditedIds: string[] = [];
  const skippedCustomIds: string[] = [];
  const nowIso = new Date().toISOString();

  for (const doc of existingFaqs) {
    const id = String(doc?.id || "");
    const seedKey = typeof doc?.seedKey === "string" ? doc.seedKey.trim() : "";
    const def = defaultById.get(id) || (seedKey ? defaultBySeedKey.get(seedKey) : undefined);
    if (!def) {
      skippedCustomIds.push(id);
      continue;
    }

    const qBase = normCmp(doc.question);
    const aBase = normCmp(doc.answer);
    const matchesHiSeed = qBase === normCmp(def.questionHi) && aBase === normCmp(def.answerHi);
    const matchesEnSeed = qBase === normCmp(def.questionEn) && aBase === normCmp(def.answerEn);
    if (!matchesHiSeed && !matchesEnSeed) {
      skippedEditedIds.push(id);
      continue;
    }

    const patch: Record<string, any> = {};
    if (!String(doc.questionEn || "").trim()) patch.questionEn = def.questionEn;
    if (!String(doc.answerEn || "").trim()) patch.answerEn = def.answerEn;
    if (!String(doc.categoryEn || "").trim()) patch.categoryEn = def.categoryEn;
    if (!String(doc.questionHi || "").trim()) patch.questionHi = def.questionHi;
    if (!String(doc.answerHi || "").trim()) patch.answerHi = def.answerHi;
    if (!String(doc.categoryHi || "").trim()) patch.categoryHi = def.categoryHi;

    if (Object.keys(patch).length === 0) {
      alreadyCompleteIds.push(id);
      continue;
    }

    eligibleIds.push(id);
    if (!dryRun) {
      await storage.setDoc(
        `faqs/${id}`,
        {
          ...patch,
          updatedAt: nowIso,
          updatedBy: actor.uid,
        },
        true
      );
      updatedIds.push(id);
    }
  }

  if (!dryRun && updatedIds.length > 0) {
    await storage.addAuditLog({
      action: "FAQ Translations Filled",
      details: `Filled missing EN/HI translations on ${updatedIds.length} unedited default FAQ(s) (skipped ${skippedEditedIds.length} edited, ${skippedCustomIds.length} custom, ${alreadyCompleteIds.length} already complete).`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: "faqs",
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    });
  }

  return {
    status: 200,
    body: {
      success: true,
      dryRun,
      totalScanned: existingFaqs.length,
      eligibleCount: eligibleIds.length,
      eligibleIds,
      updatedCount: dryRun ? 0 : updatedIds.length,
      updatedIds,
      alreadyCompleteIds,
      skippedEditedIds,
      skippedCustomIds,
      message: dryRun
        ? eligibleIds.length > 0
          ? `Dry run: ${eligibleIds.length} unedited default FAQ(s) can receive missing translations.`
          : "Dry run: No unedited default FAQs are missing translations."
        : updatedIds.length > 0
        ? `Filled missing translations on ${updatedIds.length} unedited default FAQ(s).`
        : "No FAQ records were modified.",
    },
  };
}

export async function handleAdminListFaqs(
  storage: CmsStorageAdapter,
  _actor?: CmsAuthActor
): Promise<CmsHandlerResponse> {
  // L2 Owner Decision #1: GET list NEVER auto-recreates deleted default FAQs.
  // Missing defaults are only restored via explicit Webmaster POST restore-missing-defaults.
  const raw = await storage.listCollection("faqs", 500);
  const existingIds = new Set(raw.map((item) => String(item?.id || "")));
  const missingDefaultIds = DEFAULT_HINDI_FAQS.filter((d) => !existingIds.has(d.id)).map((d) => d.id);
  const faqs = raw
    .map((item) => ({
      ...item,
      id: item.id,
      enabled: item.enabled !== false,
      sortOrder: Number(item.sortOrder) || 0,
      status: item.status || "published",
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    status: 200,
    body: {
      success: true,
      faqs,
      missingDefaultCount: missingDefaultIds.length,
      missingDefaultIds,
    },
  };
}

export async function handleAdminCreateFaq(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  const existingRaw = await storage.listCollection("faqs", 500);
  const existing = existingRaw.map((d) => d as unknown as FAQItem);

  const check = validateFaqPayload(body, existing);
  if (!check.valid || !check.cleaned) {
    return {
      status: check.isDuplicate ? 409 : 400,
      body: { success: false, error: check.error },
    };
  }

  const nowIso = new Date().toISOString();
  const id = `faq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const faqDoc: FAQItem = {
    id,
    ...check.cleaned,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: actor.uid,
    updatedBy: actor.uid,
  };

  await Promise.all([
    storage.setDoc(`faqs/${id}`, faqDoc, false),
    storage.addAuditLog({
      action: "FAQ Created",
      details: `Created FAQ "${faqDoc.question.slice(0, 80)}" [${faqDoc.category}]`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `faqs/${id}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 201,
    body: { success: true, id, faq: faqDoc, message: "FAQ created successfully." },
  };
}

export async function handleAdminUpdateFaq(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  const nowIso = new Date().toISOString();

  // Batch reorder support: { reorder: [{ id, sortOrder }] }
  if (Array.isArray(body?.reorder)) {
    const rawItems = body.reorder.filter(
      (r: any) => typeof r?.id === "string" && Number.isFinite(Number(r?.sortOrder))
    );
    if (rawItems.length === 0) {
      return { status: 400, body: { success: false, error: "Valid reorder items required." } };
    }
    const invalidIds = rawItems
      .map((r: any) => r.id.trim())
      .filter((id: string) => !SAFE_DOC_ID_RE.test(id));
    if (invalidIds.length > 0) {
      return { status: 400, body: { success: false, error: "Invalid FAQ ID format in reorder list." } };
    }
    const seen = new Set<string>();
    const updates: Array<{ id: string; sortOrder: number }> = [];
    for (const item of rawItems) {
      const cleanId = item.id.trim();
      if (seen.has(cleanId)) continue;
      seen.add(cleanId);
      updates.push({
        id: cleanId,
        sortOrder: Math.max(0, Math.min(MAX_SORT_ORDER, Math.floor(Number(item.sortOrder)))),
      });
    }
    let updatedCount = 0;
    const skippedIds: string[] = [];
    for (const u of updates) {
      const existing = await storage.getDoc(`faqs/${u.id}`).catch(() => null);
      if (!existing) {
        skippedIds.push(u.id);
        continue;
      }
      await storage.setDoc(
        `faqs/${u.id}`,
        {
          sortOrder: u.sortOrder,
          updatedAt: nowIso,
          updatedBy: actor.uid,
        },
        true
      );
      updatedCount++;
    }
    await storage.addAuditLog({
      action: "FAQ Updated",
      details: `Reordered ${updatedCount} FAQ items${skippedIds.length ? ` (skipped ${skippedIds.length} missing)` : ""}`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: "faqs",
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    });
    return {
      status: 200,
      body: {
        success: true,
        updatedCount,
        ...(skippedIds.length ? { skippedIds } : {}),
        message: "FAQ order updated.",
      },
    };
  }

  // Batch status/enable support: { bulkAction: { ids, action } }
  if (body?.bulkAction && typeof body.bulkAction === "object") {
    const rawIds = Array.isArray(body.bulkAction.ids) ? body.bulkAction.ids : [];
    const trimmedIds = Array.from(
      new Set(
        rawIds
          .map((id: unknown) => (typeof id === "string" ? id.trim() : ""))
          .filter(Boolean)
      )
    ) as string[];
    const action = String(body.bulkAction.action || "").trim().toLowerCase();
    if (trimmedIds.length === 0) {
      return { status: 400, body: { success: false, error: "Select at least one FAQ item." } };
    }
    if (trimmedIds.length > MAX_FAQ_BULK_IDS) {
      return {
        status: 400,
        body: { success: false, error: `Maximum ${MAX_FAQ_BULK_IDS} FAQ items allowed per bulk request.` },
      };
    }
    if (trimmedIds.some((id) => !SAFE_DOC_ID_RE.test(id))) {
      return { status: 400, body: { success: false, error: "Invalid FAQ ID format in bulk action." } };
    }
    const ids = trimmedIds;
    if (!["publish", "unpublish", "enable", "disable"].includes(action)) {
      return { status: 400, body: { success: false, error: "Invalid FAQ bulk action." } };
    }
    const patch =
      action === "publish"
        ? { status: "published" as const, enabled: true }
        : action === "unpublish"
        ? { status: "draft" as const }
        : action === "enable"
        ? { enabled: true }
        : { enabled: false };

    let updatedCount = 0;
    let skippedCount = 0;
    const failedIds: string[] = [];
    for (const id of ids) {
      try {
        const existing = await storage.getDoc(`faqs/${id}`);
        if (!existing) {
          skippedCount++;
          continue;
        }
        await storage.setDoc(
          `faqs/${id}`,
          {
            ...patch,
            updatedAt: nowIso,
            updatedBy: actor.uid,
          },
          true
        );
        updatedCount++;
      } catch {
        failedIds.push(id);
      }
    }

    await storage.addAuditLog({
      action: "FAQ Bulk Updated",
      details: `Bulk action "${action}" applied to ${updatedCount} FAQ items (skipped ${skippedCount}, failed ${failedIds.length}).`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: "faqs",
      outcome: failedIds.length > 0 ? "failure" : "success",
      createdAt: nowIso,
      timestamp: nowIso,
    });

    return {
      status: 200,
      body: {
        success: failedIds.length === 0,
        action,
        updatedCount,
        skippedCount,
        ...(failedIds.length > 0 ? { failedIds } : {}),
        message: `Updated ${updatedCount} FAQ item(s).`,
      },
    };
  }

  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (!id || !SAFE_DOC_ID_RE.test(id)) {
    return { status: 400, body: { success: false, error: "Valid FAQ ID is required." } };
  }

  const existing = await storage.getDoc(`faqs/${id}`);
  if (!existing) {
    return { status: 404, body: { success: false, error: "FAQ item not found." } };
  }

  const mergedInput = {
    question: body.question !== undefined ? body.question : existing.question,
    answer: body.answer !== undefined ? body.answer : existing.answer,
    category: body.category !== undefined ? body.category : existing.category,
    questionEn: body.questionEn !== undefined ? body.questionEn : existing.questionEn,
    answerEn: body.answerEn !== undefined ? body.answerEn : existing.answerEn,
    categoryEn: body.categoryEn !== undefined ? body.categoryEn : existing.categoryEn,
    questionHi: body.questionHi !== undefined ? body.questionHi : existing.questionHi,
    answerHi: body.answerHi !== undefined ? body.answerHi : existing.answerHi,
    categoryHi: body.categoryHi !== undefined ? body.categoryHi : existing.categoryHi,
    sortOrder: body.sortOrder !== undefined ? body.sortOrder : existing.sortOrder,
    enabled: body.enabled !== undefined ? body.enabled : existing.enabled,
    status: body.status !== undefined ? body.status : existing.status,
  };

  const allFaqs = (await storage.listCollection("faqs", 500)) as unknown as FAQItem[];
  const check = validateFaqPayload(mergedInput, allFaqs, id);
  if (!check.valid || !check.cleaned) {
    return {
      status: check.isDuplicate ? 409 : 400,
      body: { success: false, error: check.error },
    };
  }

  const updatedDoc = {
    ...check.cleaned,
    updatedAt: nowIso,
    updatedBy: actor.uid,
  };

  await Promise.all([
    storage.setDoc(`faqs/${id}`, updatedDoc, true),
    storage.addAuditLog({
      action: "FAQ Updated",
      details: `Updated FAQ "${updatedDoc.question.slice(0, 80)}" (enabled: ${updatedDoc.enabled}, order: ${updatedDoc.sortOrder})`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `faqs/${id}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      faq: { id, ...updatedDoc },
      message: "FAQ updated successfully.",
    },
  };
}

export async function handleAdminDeleteFaq(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  idRaw: unknown
): Promise<CmsHandlerResponse> {
  const id = typeof idRaw === "string" ? idRaw.trim() : "";
  if (!id || !SAFE_DOC_ID_RE.test(id)) {
    return { status: 400, body: { success: false, error: "Valid FAQ ID is required." } };
  }

  const existing = await storage.getDoc(`faqs/${id}`);
  if (!existing) {
    return { status: 404, body: { success: false, error: "FAQ item not found." } };
  }

  const nowIso = new Date().toISOString();
  await Promise.all([
    storage.deleteDoc(`faqs/${id}`),
    storage.addAuditLog({
      action: "FAQ Deleted",
      details: `Deleted FAQ "${String(existing.question || id).slice(0, 80)}"`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `faqs/${id}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return { status: 200, body: { success: true, message: "FAQ deleted successfully." } };
}

// ─── Webmaster Help Center CRUD Handlers ──────────────────────────────────────

let activeHelpSeedRun: Promise<void> | null = null;

export async function seedDefaultHelpArticlesIfNeeded(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor
): Promise<{
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  alreadyCompleted: boolean;
  restoredIds: string[];
}> {
  if (!actor || !actor.uid) {
    return {
      createdCount: 0,
      skippedCount: 0,
      failedCount: 0,
      alreadyCompleted: false,
      restoredIds: [],
    };
  }

  if (activeHelpSeedRun) {
    await activeHelpSeedRun;
    return {
      createdCount: 0,
      skippedCount: DEFAULT_HELP_ARTICLES.length,
      failedCount: 0,
      alreadyCompleted: true,
      restoredIds: [],
    };
  }

  let result = {
    createdCount: 0,
    skippedCount: 0,
    failedCount: 0,
    alreadyCompleted: false,
    restoredIds: [] as string[],
  };

  const runPromise = (async () => {
    const marker = await storage.getDoc(DEFAULT_HELP_SEED_MARKER_PATH).catch(() => null);
    const wasPreviouslyCompleted = Boolean(
      marker && marker.completed === true && Number(marker.version || 0) >= DEFAULT_HELP_SEED_VERSION
    );

    const existingList = await storage.listCollection("help_articles", 500).catch(() => []);
    const existingIds = new Set(existingList.map((d) => String(d?.id || "")));

    const nowIso = new Date().toISOString();
    let createdCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const createdIds: string[] = [];

    for (const item of DEFAULT_HELP_ARTICLES) {
      if (existingIds.has(item.id)) {
        skippedCount++;
        continue;
      }
      try {
        const current = await storage.getDoc(`help_articles/${item.id}`).catch(() => null);
        if (current) {
          existingIds.add(item.id);
          skippedCount++;
          continue;
        }
        const payload: Record<string, any> = {
          id: item.id,
          seedKey: item.seedKey,
          seedVersion: item.seedVersion,
          audience: item.audience,
          language: item.language,
          category: item.category,
          categoryHi: item.categoryHi,
          title: item.title,
          titleHi: item.titleHi,
          summary: item.summary,
          summaryHi: item.summaryHi,
          content: item.content,
          contentHi: item.contentHi,
          steps: item.steps,
          stepsHi: item.stepsHi,
          troubleshooting: item.troubleshooting,
          troubleshootingHi: item.troubleshootingHi,
          relatedIds: item.relatedIds,
          sortOrder: item.sortOrder,
          enabled: true,
          status: "draft",
          outdatedFlag: false,
          views: 0,
          ...(item.icon ? { icon: item.icon } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          ...(wasPreviouslyCompleted ? { restoredAt: nowIso, lastRestoredBy: actor.uid } : {}),
        };
        if (typeof storage.createDocIfAbsent === "function") {
          const created = await storage.createDocIfAbsent(`help_articles/${item.id}`, payload);
          if (!created) {
            existingIds.add(item.id);
            skippedCount++;
            continue;
          }
        } else {
          await storage.setDoc(`help_articles/${item.id}`, payload, false);
        }
        existingIds.add(item.id);
        createdIds.push(item.id);
        createdCount++;
      } catch {
        failedCount++;
      }
    }

    const restoredIds = wasPreviouslyCompleted ? createdIds : [];
    const alreadyCompleted = createdCount === 0 && failedCount === 0 && wasPreviouslyCompleted;
    result = { createdCount, skippedCount, failedCount, alreadyCompleted, restoredIds };

    if (alreadyCompleted) {
      return;
    }

    await storage.setDoc(
      DEFAULT_HELP_SEED_MARKER_PATH,
      {
        version: DEFAULT_HELP_SEED_VERSION,
        completed: failedCount === 0,
        createdCount,
        skippedCount,
        failedCount,
        seededBy: marker?.seededBy || actor.uid,
        updatedAt: nowIso,
        ...(failedCount === 0 && !marker?.completedAt ? { completedAt: nowIso } : {}),
        ...(restoredIds.length > 0
          ? {
              lastRestoredAt: nowIso,
              lastRestoredBy: actor.uid,
              lastRestoredCount: restoredIds.length,
              lastRestoredIds: restoredIds,
            }
          : {}),
      },
      true
    );

    if (createdCount > 0) {
      const isRestore = wasPreviouslyCompleted;
      await storage.addAuditLog({
        action: isRestore ? "Help Article Default Restored" : "Help Article Default Seed",
        details: isRestore
          ? `Restored ${createdCount} missing default Help Article(s) as Draft+Enabled: ${createdIds.join(", ")} (skipped ${skippedCount}, failed ${failedCount}).`
          : `Installed ${createdCount} default Help Articles as Draft+Enabled (skipped ${skippedCount}, failed ${failedCount}).`,
        adminEmail: actor.email,
        adminUid: actor.uid,
        actorEmail: actor.email,
        actorUid: actor.uid,
        target: DEFAULT_HELP_SEED_MARKER_PATH,
        outcome: failedCount === 0 ? "success" : "failure",
        createdAt: nowIso,
        timestamp: nowIso,
      });
    }
  })().finally(() => {
    activeHelpSeedRun = null;
  });

  activeHelpSeedRun = runPromise;
  await runPromise;
  return result;
}

export async function handleAdminRestoreMissingDefaultHelpArticles(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor
): Promise<CmsHandlerResponse> {
  if (!actor || !actor.uid) {
    return { status: 401, body: { success: false, error: "Unauthorized" } };
  }
  const seedResult = await seedDefaultHelpArticlesIfNeeded(storage, actor);
  const raw = await storage.listCollection("help_articles", 500).catch(() => []);
  const existingIds = new Set(raw.map((item) => String(item?.id || "")));
  const missingDefaultIds = DEFAULT_HELP_ARTICLES.filter((d) => !existingIds.has(d.id)).map(
    (d) => d.id
  );
  const message =
    seedResult.createdCount > 0
      ? `Restored ${seedResult.createdCount} missing default Help Center article(s) as Draft + Enabled.`
      : seedResult.failedCount > 0
      ? `Restore completed with ${seedResult.failedCount} error(s).`
      : `All ${DEFAULT_HELP_ARTICLES.length} default Help Center articles are already present.`;
  return {
    status: seedResult.failedCount > 0 && seedResult.createdCount === 0 ? 500 : 200,
    body: {
      success: seedResult.failedCount === 0,
      ...seedResult,
      missingDefaultCount: missingDefaultIds.length,
      missingDefaultIds,
      message,
    },
  };
}

export async function handleAdminListHelpArticles(
  storage: CmsStorageAdapter,
  _actor?: CmsAuthActor
): Promise<CmsHandlerResponse> {
  // L2 Owner Decision #1: GET list NEVER auto-recreates deleted default Help Center articles.
  // Missing defaults are only restored via explicit Webmaster POST restore-missing-defaults.
  const raw = await storage.listCollection("help_articles", 500);
  const existingIds = new Set(raw.map((item) => String(item?.id || "")));
  const missingDefaultIds = DEFAULT_HELP_ARTICLES.filter((d) => !existingIds.has(d.id)).map(
    (d) => d.id
  );
  const articles = raw
    .map((item) => ({
      ...item,
      id: item.id,
      audience:
        item.audience === "member" || item.audience === "webmaster" ? item.audience : "public",
      language:
        item.language === "hi" || item.language === "bilingual" ? item.language : "en",
      steps: Array.isArray(item.steps) ? item.steps : [],
      troubleshooting: Array.isArray(item.troubleshooting) ? item.troubleshooting : [],
      relatedIds: Array.isArray(item.relatedIds) ? item.relatedIds : [],
      enabled: item.enabled !== false,
      outdatedFlag: item.outdatedFlag === true,
      sortOrder: Number(item.sortOrder) || 0,
      status: item.status || "published",
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    status: 200,
    body: {
      success: true,
      articles,
      missingDefaultCount: missingDefaultIds.length,
      missingDefaultIds,
    },
  };
}

export async function handleAdminCreateHelpArticle(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any
): Promise<CmsHandlerResponse> {
  const existing = await storage.listCollection("help_articles", 500);
  const check = validateHelpArticlePayload(body, existing.length);
  if (!check.valid || !check.cleaned) {
    return { status: 400, body: { success: false, error: check.error } };
  }

  const nowIso = new Date().toISOString();
  const id = `help_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const docData: HelpArticle = {
    id,
    ...check.cleaned,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: actor.uid,
    updatedBy: actor.uid,
  };

  await Promise.all([
    storage.setDoc(`help_articles/${id}`, docData, false),
    storage.addAuditLog({
      action: "Help Article Created",
      details: `Created Help Article "${docData.title.slice(0, 80)}" [${docData.category}, audience: ${docData.audience}, status: ${docData.status}, enabled: ${docData.enabled}]`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `help_articles/${id}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 201,
    body: {
      success: true,
      id,
      article: docData,
      message: "Help article created successfully.",
    },
  };
}

export const HELP_ARTICLE_BULK_MAX_IDS = 100;
export const HELP_ARTICLE_BULK_CHUNK_SIZE = 10;
const HELP_ARTICLE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const HELP_BULK_IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{1,48}$/;
export type HelpArticleBulkAction = "publish" | "unpublish" | "enable" | "disable";

const HELP_ARTICLE_BULK_ACTIONS: readonly HelpArticleBulkAction[] = [
  "publish",
  "unpublish",
  "enable",
  "disable",
] as const;

export interface HandleAdminUpdateHelpArticleOptions {
  /** Overrides max unique IDs accepted in a single invocation (e.g. 10 on Cloudflare Workers Free tier). */
  maxBulkIds?: number;
}

function buildDeterministicHelpBulkAuditId(
  action: HelpArticleBulkAction,
  articleId: string,
  idempotencyKey: string
): string {
  return `help_bulk_${action}_${articleId}_${idempotencyKey}`.slice(0, 160);
}

export async function handleAdminUpdateHelpArticle(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  body: any,
  options?: HandleAdminUpdateHelpArticleOptions
): Promise<CmsHandlerResponse> {
  const nowIso = new Date().toISOString();

  // Batch status/enable support: { bulkAction: { ids, action, idempotencyKey?, retryAuditOnly? } }
  // Independent semantics: "publish" & "unpublish" NEVER alter "enabled";
  // "enable" & "disable" NEVER alter "status".
  if (body?.bulkAction !== undefined) {
    if (!actor || typeof actor.uid !== "string" || !actor.uid.trim()) {
      return {
        status: 403,
        body: { success: false, error: "Forbidden: authenticated Webmaster actor required." },
      };
    }
    if (
      !body.bulkAction ||
      typeof body.bulkAction !== "object" ||
      Array.isArray(body.bulkAction)
    ) {
      return {
        status: 400,
        body: { success: false, error: "Invalid bulkAction payload." },
      };
    }

    const rawAction =
      typeof body.bulkAction.action === "string"
        ? body.bulkAction.action.trim().toLowerCase()
        : "";
    if (!HELP_ARTICLE_BULK_ACTIONS.includes(rawAction as HelpArticleBulkAction)) {
      return {
        status: 400,
        body: {
          success: false,
          error: "Invalid bulk action. Allowed: publish, unpublish, enable, disable.",
        },
      };
    }
    const action = rawAction as HelpArticleBulkAction;

    const rawIdemKey =
      typeof body.bulkAction.idempotencyKey === "string"
        ? body.bulkAction.idempotencyKey.trim()
        : "";
    if (rawIdemKey && !HELP_BULK_IDEMPOTENCY_KEY_RE.test(rawIdemKey)) {
      return {
        status: 400,
        body: { success: false, error: "Invalid idempotencyKey format." },
      };
    }
    const idempotencyKey = rawIdemKey || "";
    const retryAuditOnly = body.bulkAction.retryAuditOnly === true;
    if (retryAuditOnly && !idempotencyKey) {
      return {
        status: 400,
        body: {
          success: false,
          error: "idempotencyKey is required when retrying audit logs.",
        },
      };
    }

    if (!Array.isArray(body.bulkAction.ids) || body.bulkAction.ids.length === 0) {
      return {
        status: 400,
        body: { success: false, error: "Select at least one Help Center article." },
      };
    }

    const uniqueIds: string[] = [];
    const seen = new Set<string>();
    const invalidIds: string[] = [];
    for (const raw of body.bulkAction.ids) {
      if (typeof raw !== "string") {
        invalidIds.push(String(raw ?? ""));
        continue;
      }
      const trimmed = raw.trim();
      if (!trimmed || !HELP_ARTICLE_ID_RE.test(trimmed)) {
        invalidIds.push(trimmed.slice(0, 64));
        continue;
      }
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        uniqueIds.push(trimmed);
      }
    }

    if (invalidIds.length > 0) {
      return {
        status: 400,
        body: {
          success: false,
          error: "One or more Help Center article IDs are invalid.",
          invalidCount: invalidIds.length,
        },
      };
    }

    if (uniqueIds.length === 0) {
      return {
        status: 400,
        body: { success: false, error: "Select at least one valid Help Center article." },
      };
    }

    const requestedMax =
      typeof options?.maxBulkIds === "number" &&
      Number.isInteger(options.maxBulkIds) &&
      options.maxBulkIds > 0
        ? Math.min(options.maxBulkIds, HELP_ARTICLE_BULK_MAX_IDS)
        : HELP_ARTICLE_BULK_MAX_IDS;

    if (uniqueIds.length > requestedMax) {
      return {
        status: 400,
        body: {
          success: false,
          error: `Maximum ${requestedMax} unique articles allowed per request invocation.`,
          maxBulkIds: requestedMax,
        },
      };
    }

    const auditActionLabel =
      action === "publish"
        ? "Help Article Published"
        : action === "unpublish"
        ? "Help Article Returned to Draft"
        : action === "enable"
        ? "Help Article Enabled"
        : "Help Article Disabled";

    const updatedIds: string[] = [];
    const unchangedIds: string[] = [];
    const skippedIds: string[] = [];
    const failedIds: string[] = [];
    const auditFailedIds: string[] = [];
    const auditRecoveredIds: string[] = [];
    const errors: Array<{ id: string; stage: "read" | "write" | "audit"; error: string }> = [];

    for (const id of uniqueIds) {
      let existing: Record<string, any> | null;
      try {
        existing = await storage.getDoc(`help_articles/${id}`);
      } catch (err: any) {
        failedIds.push(id);
        errors.push({
          id,
          stage: "read",
          error: err?.message ? String(err.message).slice(0, 160) : "Failed to read article.",
        });
        continue;
      }

      if (!existing) {
        skippedIds.push(id);
        continue;
      }

      const prevEnabled = existing.enabled !== false;
      const prevStatus = existing.status === "draft" ? "draft" : "published";
      const safeTitle = String(existing.title || id).slice(0, 80);
      const safeAudience =
        existing.audience === "member" || existing.audience === "webmaster"
          ? existing.audience
          : "public";
      const safeLang =
        existing.language === "hi" || existing.language === "bilingual"
          ? existing.language
          : "en";

      // Retry-audit-only mode: NEVER re-writes the article document.
      // Writes only the deterministic audit entry (create-if-absent) to prevent duplicates.
      if (retryAuditOnly) {
        const expectedMatches =
          (action === "publish" && prevStatus === "published") ||
          (action === "unpublish" && prevStatus === "draft") ||
          (action === "enable" && prevEnabled) ||
          (action === "disable" && !prevEnabled);
        if (!expectedMatches) {
          skippedIds.push(id);
          continue;
        }
        const auditId = buildDeterministicHelpBulkAuditId(action, id, idempotencyKey);
        try {
          await storage.addAuditLog({
            auditId,
            action: auditActionLabel,
            details: `[Bulk: ${action}] ${auditActionLabel} "${safeTitle}" [${id}] (status: ${prevStatus}, enabled: ${prevEnabled}, audience: ${safeAudience}, language: ${safeLang})`,
            adminEmail: actor.email,
            adminUid: actor.uid,
            actorEmail: actor.email,
            actorUid: actor.uid,
            target: `help_articles/${id}`,
            outcome: "success",
            createdAt: nowIso,
            timestamp: nowIso,
          });
          auditRecoveredIds.push(id);
        } catch (err: any) {
          auditFailedIds.push(id);
          errors.push({
            id,
            stage: "audit",
            error: err?.message
              ? String(err.message).slice(0, 160)
              : "Article already updated, but audit log retry failed.",
          });
        }
        continue;
      }

      let patch: Record<string, any> | null = null;
      let nextEnabled = prevEnabled;
      let nextStatus = prevStatus;

      if (action === "publish") {
        if (prevStatus === "published") {
          unchangedIds.push(id);
          continue;
        }
        patch = { status: "published" };
        nextStatus = "published";
      } else if (action === "unpublish") {
        if (prevStatus === "draft") {
          unchangedIds.push(id);
          continue;
        }
        patch = { status: "draft" };
        nextStatus = "draft";
      } else if (action === "enable") {
        if (prevEnabled) {
          unchangedIds.push(id);
          continue;
        }
        patch = { enabled: true };
        nextEnabled = true;
      } else {
        if (!prevEnabled) {
          unchangedIds.push(id);
          continue;
        }
        patch = { enabled: false };
        nextEnabled = false;
      }

      // Merge strictly the single target field + server-side update metadata.
      // Preserves all content, audience, language, seedKey, seedVersion, createdAt/By, restoredAt/By.
      try {
        await storage.setDoc(
          `help_articles/${id}`,
          {
            ...patch,
            updatedAt: nowIso,
            updatedBy: actor.uid,
          },
          true
        );
      } catch (err: any) {
        failedIds.push(id);
        errors.push({
          id,
          stage: "write",
          error: err?.message ? String(err.message).slice(0, 160) : "Failed to update article.",
        });
        continue;
      }

      updatedIds.push(id);

      const deterministicAuditId = idempotencyKey
        ? buildDeterministicHelpBulkAuditId(action, id, idempotencyKey)
        : undefined;
      try {
        await storage.addAuditLog({
          ...(deterministicAuditId ? { auditId: deterministicAuditId } : {}),
          action: auditActionLabel,
          details: `[Bulk: ${action}] ${auditActionLabel} "${safeTitle}" [${id}] (status: ${nextStatus}, enabled: ${nextEnabled}, audience: ${safeAudience}, language: ${safeLang})`,
          adminEmail: actor.email,
          adminUid: actor.uid,
          actorEmail: actor.email,
          actorUid: actor.uid,
          target: `help_articles/${id}`,
          outcome: "success",
          createdAt: nowIso,
          timestamp: nowIso,
        });
      } catch (err: any) {
        auditFailedIds.push(id);
        errors.push({
          id,
          stage: "audit",
          error: err?.message
            ? String(err.message).slice(0, 160)
            : "Article updated, but audit log write failed.",
        });
      }
    }

    const hasUpdateFailures = failedIds.length > 0;
    const hasAuditFailures = auditFailedIds.length > 0;
    const hasAnyIssues = hasUpdateFailures || hasAuditFailures;
    const allFailed =
      hasUpdateFailures &&
      updatedIds.length === 0 &&
      unchangedIds.length === 0 &&
      skippedIds.length === 0 &&
      auditRecoveredIds.length === 0;
    const status = allFailed ? 500 : hasAnyIssues ? 207 : 200;

    const messageParts: string[] = [];
    if (retryAuditOnly) {
      messageParts.push(`${auditRecoveredIds.length} audit log(s) recovered`);
      if (skippedIds.length > 0) messageParts.push(`${skippedIds.length} skipped`);
      if (auditFailedIds.length > 0) {
        messageParts.push(`${auditFailedIds.length} audit log(s) still failed`);
      }
      if (failedIds.length > 0) messageParts.push(`${failedIds.length} failed to read`);
    } else {
      if (hasAuditFailures) {
        const cleanUpdated = Math.max(0, updatedIds.length - auditFailedIds.length);
        if (cleanUpdated > 0) messageParts.push(`${cleanUpdated} updated`);
        messageParts.push(
          `${auditFailedIds.length} updated but audit logging failed`
        );
      } else {
        messageParts.push(`${updatedIds.length} updated`);
      }
      if (unchangedIds.length > 0) messageParts.push(`${unchangedIds.length} unchanged`);
      if (skippedIds.length > 0) messageParts.push(`${skippedIds.length} missing`);
      if (failedIds.length > 0) messageParts.push(`${failedIds.length} failed`);
    }

    return {
      status,
      body: {
        success: !hasAnyIssues,
        partialFailure: hasAnyIssues && !allFailed,
        auditWarning: hasAuditFailures,
        retryAuditOnly,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        action,
        requestedCount: uniqueIds.length,
        updatedCount: updatedIds.length,
        unchangedCount: unchangedIds.length,
        skippedCount: skippedIds.length,
        failedCount: failedIds.length,
        auditFailedCount: auditFailedIds.length,
        auditRecoveredCount: auditRecoveredIds.length,
        updatedIds,
        unchangedIds,
        skippedIds,
        failedIds,
        auditFailedIds,
        ...(retryAuditOnly ? { auditRecoveredIds } : {}),
        ...(errors.length > 0 ? { errors } : {}),
        message: messageParts.join(", ") + ".",
      },
    };
  }

  if (Array.isArray(body?.reorder)) {
    const rawItems = body.reorder.filter(
      (r: any) => typeof r?.id === "string" && Number.isFinite(Number(r?.sortOrder))
    );
    if (rawItems.length === 0) {
      return { status: 400, body: { success: false, error: "Valid reorder items required." } };
    }
    const invalidIds = rawItems
      .map((r: any) => r.id.trim())
      .filter((id: string) => !HELP_ARTICLE_ID_RE.test(id));
    if (invalidIds.length > 0) {
      return { status: 400, body: { success: false, error: "Invalid Help Article ID format in reorder list." } };
    }
    const seen = new Set<string>();
    const updates: Array<{ id: string; sortOrder: number }> = [];
    for (const item of rawItems) {
      const cleanId = item.id.trim();
      if (seen.has(cleanId)) continue;
      seen.add(cleanId);
      updates.push({
        id: cleanId,
        sortOrder: Math.max(0, Math.min(MAX_SORT_ORDER, Math.floor(Number(item.sortOrder)))),
      });
    }
    let updatedCount = 0;
    const skippedIds: string[] = [];
    for (const u of updates) {
      const existing = await storage.getDoc(`help_articles/${u.id}`).catch(() => null);
      if (!existing) {
        skippedIds.push(u.id);
        continue;
      }
      await storage.setDoc(
        `help_articles/${u.id}`,
        {
          sortOrder: u.sortOrder,
          updatedAt: nowIso,
          updatedBy: actor.uid,
        },
        true
      );
      updatedCount++;
    }
    await storage.addAuditLog({
      action: "Help Article Updated",
      details: `Reordered ${updatedCount} Help Center articles${skippedIds.length ? ` (skipped ${skippedIds.length} missing)` : ""}`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: "help_articles",
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    });
    return {
      status: 200,
      body: {
        success: true,
        updatedCount,
        ...(skippedIds.length ? { skippedIds } : {}),
        message: "Help article order updated.",
      },
    };
  }

  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (!id || !HELP_ARTICLE_ID_RE.test(id)) {
    return { status: 400, body: { success: false, error: "Valid Help Article ID is required." } };
  }

  const existing = await storage.getDoc(`help_articles/${id}`);
  if (!existing) {
    return { status: 404, body: { success: false, error: "Help article not found." } };
  }

  const mergedInput = {
    title: body.title !== undefined ? body.title : existing.title,
    summary: body.summary !== undefined ? body.summary : existing.summary,
    category: body.category !== undefined ? body.category : existing.category,
    categoryHi: body.categoryHi !== undefined ? body.categoryHi : existing.categoryHi,
    content: body.content !== undefined ? body.content : existing.content,
    steps: body.steps !== undefined ? body.steps : existing.steps,
    troubleshooting:
      body.troubleshooting !== undefined ? body.troubleshooting : existing.troubleshooting,
    titleHi: body.titleHi !== undefined ? body.titleHi : existing.titleHi,
    summaryHi: body.summaryHi !== undefined ? body.summaryHi : existing.summaryHi,
    contentHi: body.contentHi !== undefined ? body.contentHi : existing.contentHi,
    stepsHi: body.stepsHi !== undefined ? body.stepsHi : existing.stepsHi,
    troubleshootingHi:
      body.troubleshootingHi !== undefined ? body.troubleshootingHi : existing.troubleshootingHi,
    relatedIds: body.relatedIds !== undefined ? body.relatedIds : existing.relatedIds,
    audience: body.audience !== undefined ? body.audience : existing.audience,
    language: body.language !== undefined ? body.language : existing.language,
    enabled: body.enabled !== undefined ? body.enabled : existing.enabled,
    sortOrder: body.sortOrder !== undefined ? body.sortOrder : existing.sortOrder,
    status: body.status !== undefined ? body.status : existing.status,
    outdatedFlag: body.outdatedFlag !== undefined ? body.outdatedFlag : existing.outdatedFlag,
    outdatedReason:
      body.outdatedReason !== undefined ? body.outdatedReason : existing.outdatedReason,
    views: body.views !== undefined ? body.views : existing.views,
    icon: body.icon !== undefined ? body.icon : existing.icon,
  };

  const check = validateHelpArticlePayload(mergedInput);
  if (!check.valid || !check.cleaned) {
    return { status: 400, body: { success: false, error: check.error } };
  }

  // Always preserve server-controlled metadata and original ID; ignore client timestamps
  const updateDoc: Record<string, any> = {
    ...check.cleaned,
    id,
    ...(existing.seedKey ? { seedKey: existing.seedKey } : {}),
    ...(existing.seedVersion ? { seedVersion: existing.seedVersion } : {}),
    ...(existing.createdAt ? { createdAt: existing.createdAt } : { createdAt: nowIso }),
    ...(existing.createdBy ? { createdBy: existing.createdBy } : {}),
    ...(existing.restoredAt ? { restoredAt: existing.restoredAt } : {}),
    ...(existing.lastRestoredBy ? { lastRestoredBy: existing.lastRestoredBy } : {}),
    updatedAt: nowIso,
    updatedBy: actor.uid,
  };

  const prevEnabled = existing.enabled !== false;
  const nextEnabled = updateDoc.enabled !== false;
  const prevStatus = existing.status === "draft" ? "draft" : "published";
  const nextStatus = updateDoc.status === "draft" ? "draft" : "published";

  const contentChanged =
    body.title !== undefined && body.title !== existing.title ||
    body.content !== undefined && body.content !== existing.content ||
    body.summary !== undefined && body.summary !== existing.summary ||
    body.category !== undefined && body.category !== existing.category ||
    body.audience !== undefined && body.audience !== (existing.audience || "public") ||
    body.language !== undefined && body.language !== (existing.language || "en") ||
    body.outdatedFlag !== undefined && Boolean(body.outdatedFlag) !== Boolean(existing.outdatedFlag) ||
    body.steps !== undefined && JSON.stringify(body.steps) !== JSON.stringify(existing.steps || []) ||
    body.troubleshooting !== undefined && JSON.stringify(body.troubleshooting) !== JSON.stringify(existing.troubleshooting || []);

  const auditActions: Array<{ action: string; details: string }> = [];
  if (prevEnabled !== nextEnabled) {
    auditActions.push({
      action: nextEnabled ? "Help Article Enabled" : "Help Article Disabled",
      details: `${nextEnabled ? "Enabled" : "Disabled"} Help Article "${updateDoc.title.slice(0, 80)}" [${id}] (status: ${nextStatus}, audience: ${updateDoc.audience})`,
    });
  }
  if (prevStatus !== nextStatus) {
    auditActions.push({
      action: nextStatus === "published" ? "Help Article Published" : "Help Article Returned to Draft",
      details: `${nextStatus === "published" ? "Published" : "Returned to Draft"} Help Article "${updateDoc.title.slice(0, 80)}" [${id}] (enabled: ${nextEnabled}, audience: ${updateDoc.audience})`,
    });
  }
  if (contentChanged || auditActions.length === 0) {
    auditActions.push({
      action: "Help Article Updated",
      details: `Updated Help Article "${updateDoc.title.slice(0, 80)}" [${id}] (status: ${nextStatus}, enabled: ${nextEnabled}, audience: ${updateDoc.audience})`,
    });
  }

  await Promise.all([
    storage.setDoc(`help_articles/${id}`, updateDoc, true),
    ...auditActions.map((entry) =>
      storage.addAuditLog({
        action: entry.action,
        details: entry.details,
        adminEmail: actor.email,
        adminUid: actor.uid,
        actorEmail: actor.email,
        actorUid: actor.uid,
        target: `help_articles/${id}`,
        outcome: "success",
        createdAt: nowIso,
        timestamp: nowIso,
      })
    ),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      article: { id, ...updateDoc },
      message: "Help article updated successfully.",
    },
  };
}

export async function handleAdminDeleteHelpArticle(
  storage: CmsStorageAdapter,
  actor: CmsAuthActor,
  idRaw: unknown
): Promise<CmsHandlerResponse> {
  const id = typeof idRaw === "string" ? idRaw.trim() : "";
  if (!id || !HELP_ARTICLE_ID_RE.test(id)) {
    return { status: 400, body: { success: false, error: "Valid Help Article ID is required." } };
  }

  const existing = await storage.getDoc(`help_articles/${id}`);
  if (!existing) {
    return { status: 404, body: { success: false, error: "Help article not found." } };
  }

  const nowIso = new Date().toISOString();
  await Promise.all([
    storage.deleteDoc(`help_articles/${id}`),
    storage.addAuditLog({
      action: "Help Article Deleted",
      details: `Deleted Help Article "${String(existing.title || id).slice(0, 80)}"`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `help_articles/${id}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso,
    }),
  ]);

  return {
    status: 200,
    body: { success: true, message: "Help article deleted successfully." },
  };
}
