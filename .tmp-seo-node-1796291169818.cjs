var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// <stdin>
var stdin_exports = {};
__export(stdin_exports, {
  buildDynamicRobotsResult: () => buildDynamicRobotsResult,
  buildDynamicRobotsTxt: () => buildDynamicRobotsTxt,
  buildDynamicSitemapResult: () => buildDynamicSitemapResult,
  buildDynamicSitemapXml: () => buildDynamicSitemapXml,
  buildStaticRobotsResult: () => buildStaticRobotsResult,
  createCmsNodeHandlers: () => createCmsNodeHandlers,
  createFirebaseAdminCmsAdapter: () => createFirebaseAdminCmsAdapter,
  handleAdminCmsDeleteRequest: () => handleAdminCmsDeleteRequest,
  handleAdminCmsDraftSaveRequest: () => handleAdminCmsDraftSaveRequest,
  handleAdminCmsPagesGetRequest: () => handleAdminCmsPagesGetRequest,
  handleAdminCmsPublishRequest: () => handleAdminCmsPublishRequest,
  handleAdminCmsRefreshRequest: () => handleAdminCmsRefreshRequest,
  handleAdminCmsRestoreRequest: () => handleAdminCmsRestoreRequest,
  handleAdminCmsSeedRequest: () => handleAdminCmsSeedRequest,
  handleAdminCmsUnpublishRequest: () => handleAdminCmsUnpublishRequest,
  handleAdminCmsVersionsRequest: () => handleAdminCmsVersionsRequest,
  handleAdminFaqsRequest: () => handleAdminFaqsRequest,
  handleAdminHelpArticlesRequest: () => handleAdminHelpArticlesRequest,
  handleDynamicRobotsRequest: () => handleDynamicRobotsRequest,
  handleDynamicSitemapRequest: () => handleDynamicSitemapRequest,
  handlePublicCmsPagesGetRequest: () => handlePublicCmsPagesGetRequest,
  handlePublicFaqsGetRequest: () => handlePublicFaqsGetRequest,
  handlePublicHelpArticlesGetRequest: () => handlePublicHelpArticlesGetRequest,
  invalidateNodeSeoCaches: () => invalidateNodeSeoCaches,
  isCompleteValidSitemapResult: () => isCompleteValidSitemapResult,
  resetNodeSeoCachesForTests: () => resetNodeSeoCachesForTests,
  resolveDynamicSeoOrigin: () => resolveDynamicSeoOrigin
});
module.exports = __toCommonJS(stdin_exports);

// artifacts/linkcloud/src/server/seo-endpoints.ts
var import_firestore2 = require("firebase-admin/firestore");

// artifacts/linkcloud/src/server/admin-api.ts
var import_app = require("firebase-admin/app");
var import_auth = require("firebase-admin/auth");
var import_firestore = require("firebase-admin/firestore");

// artifacts/linkcloud/src/lib/settings-validation.ts
var DISALLOWED_PROTOCOL_PREFIXES = [
  "javascript:",
  "data:",
  "vbscript:",
  "file:"
];
function hasDisallowedUrlScheme(rawUrl) {
  const collapsed = rawUrl.replace(/[\x00-\x1F\x7F\s]+/g, "").toLowerCase();
  if (DISALLOWED_PROTOCOL_PREFIXES.some((p) => collapsed.startsWith(p))) {
    return true;
  }
  try {
    const decoded = decodeURIComponent(collapsed).replace(/[\x00-\x1F\x7F\s]+/g, "").toLowerCase();
    if (DISALLOWED_PROTOCOL_PREFIXES.some((p) => decoded.startsWith(p))) {
      return true;
    }
  } catch {
  }
  return false;
}
var OFFICIAL_CANONICAL_ORIGIN = "https://community-link-hub.pages.dev";
var UNVERIFIED_LEGACY_HOSTS = /* @__PURE__ */ new Set(["linkcloud.in", "www.linkcloud.in"]);
function extractHostnameFromCandidate(candidate) {
  if (!candidate || typeof candidate !== "string") return "";
  const trimmed = candidate.trim();
  if (!trimmed) return "";
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return "";
  }
}
function isUnverifiedLegacyDomain(candidate) {
  const host = extractHostnameFromCandidate(candidate);
  return Boolean(host && UNVERIFIED_LEGACY_HOSTS.has(host));
}
function isEphemeralOrLocalHost(candidate) {
  const host = extractHostnameFromCandidate(candidate);
  if (!host) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") return true;
  if (host.endsWith(".run.app") || host.endsWith(".replit.dev") || host.endsWith(".repl.co") || host.endsWith(".community-link-hub.pages.dev")) {
    return true;
  }
  return false;
}
function normalizeAbsoluteHttpOrigin(candidate) {
  if (!candidate || typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed || hasDisallowedUrlScheme(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return null;
  }
}
function resolveActiveCanonicalOrigin(options) {
  const fromRuntime = normalizeAbsoluteHttpOrigin(options.runtimeOrigin);
  const fromRequestUrl = normalizeAbsoluteHttpOrigin(options.requestUrl);
  let fromHostHeader = null;
  const rawHost = (options.hostHeader || "").trim();
  if (rawHost) {
    const proto = options.forwardedProto?.split(",")[0]?.trim() || (rawHost.includes("localhost") || rawHost.startsWith("127.0.0.1") ? "http" : "https");
    fromHostHeader = normalizeAbsoluteHttpOrigin(`${proto}://${rawHost}`);
  }
  const activeHostOrigin = fromRuntime || fromRequestUrl || fromHostHeader;
  const activeHostIsLegacy = isUnverifiedLegacyDomain(activeHostOrigin);
  const fromConfigured = normalizeAbsoluteHttpOrigin(options.configuredCanonicalUrl);
  if (fromConfigured && !isEphemeralOrLocalHost(fromConfigured)) {
    if (!isUnverifiedLegacyDomain(fromConfigured) || activeHostIsLegacy) {
      return fromConfigured;
    }
  }
  const fromEnv = normalizeAbsoluteHttpOrigin(options.envOrigin);
  if (fromEnv && !isEphemeralOrLocalHost(fromEnv) && (!isUnverifiedLegacyDomain(fromEnv) || activeHostIsLegacy)) {
    return fromEnv;
  }
  if (activeHostOrigin && !isEphemeralOrLocalHost(activeHostOrigin) && (!isUnverifiedLegacyDomain(activeHostOrigin) || activeHostIsLegacy)) {
    return activeHostOrigin;
  }
  return OFFICIAL_CANONICAL_ORIGIN;
}

// artifacts/linkcloud/src/server/admin-api.ts
var adminApp = null;
function getFirebaseAdminApp() {
  if (adminApp) return adminApp;
  const existingApps = (0, import_app.getApps)();
  if (existingApps.length > 0 && existingApps[0]) {
    adminApp = existingApps[0];
    return adminApp;
  }
  try {
    const projectId = process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || "linkcloud-5bb2f";
    let credential;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      try {
        const sa = typeof process.env.FIREBASE_SERVICE_ACCOUNT_KEY === "string" ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY) : process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
        credential = (0, import_app.cert)(sa);
      } catch (saErr) {
        console.warn("[Firebase Admin SDK] Could not parse FIREBASE_SERVICE_ACCOUNT_KEY:", saErr);
      }
    }
    adminApp = (0, import_app.initializeApp)({
      projectId,
      ...credential ? { credential } : {}
    });
    return adminApp;
  } catch (err) {
    console.warn("[Firebase Admin SDK] Initialization notice:", err);
    return null;
  }
}
function isFirestoreQuotaError(err) {
  const code = Number(err?.code);
  const msg = String(err?.message || err || "");
  return code === 8 || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("Quota exceeded");
}
function isFirestoreTransientError(err) {
  const code = Number(err?.code);
  const msg = String(err?.message || err || "");
  return isFirestoreQuotaError(err) || code === 14 || code === 4 || msg.includes("UNAVAILABLE") || msg.includes("DEADLINE_EXHAUSTED") || msg.includes("DEADLINE_EXCEEDED");
}
var WEBMASTER_ROLE_CACHE_TTL_MS = 6e4;
var webmasterRoleCache = /* @__PURE__ */ new Map();
var inFlightRoleChecks = /* @__PURE__ */ new Map();
async function resolveWebmasterAuthorityInFirestore(app, uid) {
  const now = Date.now();
  const cachedExpiry = webmasterRoleCache.get(uid);
  if (cachedExpiry && cachedExpiry > now) {
    return true;
  }
  if (cachedExpiry) {
    webmasterRoleCache.delete(uid);
  }
  const pending = inFlightRoleChecks.get(uid);
  if (pending) {
    return pending;
  }
  const checkPromise = (async () => {
    const firestore = (0, import_firestore.getFirestore)(app);
    const webmasterDoc = await firestore.collection("webmaster").doc(uid).get();
    if (webmasterDoc.exists) {
      const data = webmasterDoc.data() || {};
      if (data.active !== false && (data.role === "webmaster" || !data.role)) {
        if (webmasterRoleCache.size >= 50) {
          webmasterRoleCache.clear();
        }
        webmasterRoleCache.set(uid, Date.now() + WEBMASTER_ROLE_CACHE_TTL_MS);
        return true;
      }
    }
    const userDoc = await firestore.collection("users").doc(uid).get();
    if (userDoc.exists) {
      const data = userDoc.data() || {};
      if (data.role === "webmaster" && data.status === "active") {
        if (webmasterRoleCache.size >= 50) {
          webmasterRoleCache.clear();
        }
        webmasterRoleCache.set(uid, Date.now() + WEBMASTER_ROLE_CACHE_TTL_MS);
        return true;
      }
    }
    return false;
  })().finally(() => {
    inFlightRoleChecks.delete(uid);
  });
  inFlightRoleChecks.set(uid, checkPromise);
  return checkPromise;
}
async function verifyWebmasterToken(req) {
  const authHeader = req.headers["authorization"] || "";
  if (!authHeader.startsWith("Bearer ")) {
    return {
      valid: false,
      error: "Authentication required: Missing Bearer token.",
      statusCode: 401
    };
  }
  const idToken = authHeader.replace("Bearer ", "").trim();
  if (!idToken) {
    return {
      valid: false,
      error: "Authentication required: Empty Bearer token.",
      statusCode: 401
    };
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    return {
      valid: false,
      error: "Server authentication service unavailable.",
      statusCode: 503
    };
  }
  let uid;
  let email = "";
  try {
    const auth = (0, import_auth.getAuth)(app);
    const decoded = await auth.verifyIdToken(idToken);
    uid = decoded.uid;
    email = decoded.email || "";
  } catch (err) {
    console.warn("[Admin API] Token verification failed:", err?.message || err);
    return {
      valid: false,
      error: "Invalid or expired authentication token.",
      statusCode: 401
    };
  }
  try {
    const isAuthorized = await resolveWebmasterAuthorityInFirestore(app, uid);
    if (isAuthorized) {
      return { valid: true, uid, email };
    }
    return {
      valid: false,
      error: "Forbidden: Webmaster authority required.",
      statusCode: 403
    };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      console.warn(
        "[Admin API] Firestore quota exceeded during Webmaster verification:",
        err?.message || err
      );
      return {
        valid: false,
        error: "Firestore daily quota exceeded. Daily quota resets tomorrow; please wait or check your Firebase Spark/Blaze plan usage.",
        statusCode: 503
      };
    }
    if (isFirestoreTransientError(err)) {
      console.warn(
        "[Admin API] Firestore temporarily unavailable during Webmaster verification:",
        err?.message || err
      );
      return {
        valid: false,
        error: "Database service is temporarily unavailable while verifying Webmaster permissions. Please try again shortly.",
        statusCode: 503
      };
    }
    console.warn("[Admin API] Webmaster authority lookup failed:", err?.message || err);
    return {
      valid: false,
      error: "Unable to verify Webmaster permissions at this time.",
      statusCode: 503
    };
  }
}

// artifacts/linkcloud/src/lib/cms-schema.ts
var CMS_PAGE_SLUGS = [
  "about",
  "faq",
  "help",
  "privacy",
  "terms",
  "dmca",
  "disclaimer"
];
var LEGAL_PAGE_SLUGS = [
  "privacy",
  "terms",
  "dmca",
  "disclaimer"
];
var CMS_PAGE_ROUTES = {
  about: "/about",
  faq: "/faq",
  help: "/help",
  privacy: "/privacy",
  terms: "/terms",
  dmca: "/dmca",
  disclaimer: "/disclaimer"
};
var CMS_PAGE_DEFAULT_ORDER = {
  about: 1,
  faq: 2,
  help: 3,
  privacy: 4,
  terms: 5,
  dmca: 6,
  disclaimer: 7
};
var CMS_PAGE_DEFAULT_NAV_VISIBLE = {
  about: true,
  faq: false,
  help: false,
  privacy: false,
  terms: false,
  dmca: false,
  disclaimer: false
};
var ALLOWED_BLOCK_TYPES = [
  "heading",
  "paragraph",
  "bullet_list",
  "numbered_list",
  "link",
  "notice",
  "steps",
  "contact_info"
];
var KNOWN_LEGACY_PLACEHOLDERS = [
  "linkcloud respects user privacy. we do not store or inspect private chat content, messages, or member lists.",
  "by using linkcloud, users agree not to submit illegal, spam, copyrighted, or prohibited group links.",
  "to file a copyright takedown request under dmca, please email support@linkcloud.in with link details.",
  "linkcloud is a public indexing platform and is not affiliated with whatsapp, telegram, discord, meta, or google.",
  "linkcloud is india's leading verified directory for whatsapp, telegram, and discord communities."
];
function isValidCmsSlug(slug) {
  return typeof slug === "string" && CMS_PAGE_SLUGS.includes(slug);
}
function isLegalCmsSlug(slug) {
  return typeof slug === "string" && LEGAL_PAGE_SLUGS.includes(slug);
}
function isProtectedCoreCmsSlug(slug) {
  return isValidCmsSlug(slug);
}
function getCmsRouteForSlug(slug) {
  return CMS_PAGE_ROUTES[slug];
}
function isSafeCmsUrl(rawUrl, allowMailto = false) {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:") || lower.startsWith("file:") || lower.startsWith("//")) {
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
function sanitizeCmsText(raw, maxLen = 4e3) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "").replace(/<\/?(script|style|iframe|object|embed|svg|img|link|meta|form)[^>]*>/gi, "").replace(/\bon\w+\s*=/gi, "").trim().slice(0, maxLen);
}
function isIncompleteLegacyText(raw) {
  if (typeof raw !== "string") return false;
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return true;
  if (KNOWN_LEGACY_PLACEHOLDERS.includes(normalized)) return true;
  return normalized.length < 160 && !normalized.includes("\n");
}
function generateBlockId() {
  return `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
function validateAndNormalizeCmsPageInput(raw, opts) {
  const fieldErrors = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "Malformed CMS payload: Expected JSON object." };
  }
  const slug = raw.slug;
  if (!isValidCmsSlug(slug)) {
    return {
      valid: false,
      error: `Invalid CMS page slug '${String(slug || "")}'. Must be one of: ${CMS_PAGE_SLUGS.join(", ")}.`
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
  const normalizedBlocks = [];
  if (Array.isArray(raw.blocks)) {
    for (let i = 0; i < Math.min(raw.blocks.length, 60); i++) {
      const b = raw.blocks[i];
      if (!b || typeof b !== "object") {
        fieldErrors[`blocks.${i}`] = `Block #${i + 1} is malformed.`;
        continue;
      }
      if (b.type === "faq_item") {
        fieldErrors[`blocks.${i}`] = `Block #${i + 1} uses retired type 'faq_item'. Actual FAQ questions and answers must be managed exclusively in Webmaster \u2192 FAQ Management.`;
        continue;
      }
      if (!ALLOWED_BLOCK_TYPES.includes(b.type)) {
        fieldErrors[`blocks.${i}`] = `Block #${i + 1} has unsupported type '${String(b.type)}'.`;
        continue;
      }
      const id = sanitizeCmsText(b.id || generateBlockId(), 60) || generateBlockId();
      const type = b.type;
      const heading = sanitizeCmsText(b.heading || "", 180);
      const text = sanitizeCmsText(b.text || "", 4e3);
      if (type === "heading") {
        const headingText = text || heading;
        if (headingText.length < 2) {
          fieldErrors[`blocks.${i}`] = `Heading block #${i + 1} requires heading text.`;
        }
        normalizedBlocks.push({
          id,
          type,
          level: b.level === 3 ? 3 : 2,
          text: headingText
        });
      } else if (type === "paragraph") {
        if (text.length < 5) {
          fieldErrors[`blocks.${i}`] = `Paragraph block #${i + 1} requires at least 5 characters.`;
        }
        normalizedBlocks.push({
          id,
          type,
          ...heading ? { heading } : {},
          text
        });
      } else if (type === "bullet_list" || type === "numbered_list") {
        const items = Array.isArray(b.items) ? b.items.map((it) => sanitizeCmsText(String(it || ""), 500)).filter((it) => it.length > 0).slice(0, 40) : [];
        if (items.length === 0) {
          fieldErrors[`blocks.${i}`] = `List block #${i + 1} requires at least one non-empty item.`;
        }
        normalizedBlocks.push({
          id,
          type,
          ...heading ? { heading } : {},
          items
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
          ...heading ? { heading } : {},
          ...text ? { text } : {},
          label,
          url
        });
      } else if (type === "notice") {
        if (text.length < 5) {
          fieldErrors[`blocks.${i}`] = `Notice block #${i + 1} requires notice text.`;
        }
        const tone = ["info", "warning", "important", "legal"].includes(b.tone) ? b.tone : "info";
        normalizedBlocks.push({
          id,
          type,
          ...heading ? { heading } : {},
          tone,
          text
        });
      } else if (type === "steps") {
        const steps = Array.isArray(b.steps) ? b.steps.map((st) => ({
          title: sanitizeCmsText(st?.title || "", 160),
          description: sanitizeCmsText(st?.description || "", 1e3)
        })).filter((st) => st.title.length > 0 && st.description.length > 0).slice(0, 25) : [];
        if (steps.length === 0) {
          fieldErrors[`blocks.${i}`] = `Steps block #${i + 1} requires at least one step with title & description.`;
        }
        normalizedBlocks.push({
          id,
          type,
          ...heading ? { heading } : {},
          steps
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
          ...heading ? { heading } : {},
          contactEmail,
          ...contactNote ? { contactNote } : {}
        });
      }
    }
  }
  if (opts?.requireSubstantiveBlocks) {
    const totalChars = normalizedBlocks.reduce((acc, blk) => {
      return acc + (blk.text?.length || 0) + (blk.answer?.length || 0) + (blk.items?.join(" ").length || 0) + (blk.steps?.map((s) => `${s.title} ${s.description}`).join(" ").length || 0);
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
      fieldErrors
    };
  }
  const rawOrder = Number(raw.displayOrder);
  const displayOrder = Number.isFinite(rawOrder) ? Math.max(0, Math.min(999, Math.floor(rawOrder))) : CMS_PAGE_DEFAULT_ORDER[slug];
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
        ...canonicalUrl ? { canonicalUrl } : {},
        ...ogTitle ? { ogTitle } : {},
        ...ogDescription ? { ogDescription } : {},
        ...ogImage ? { ogImage } : {},
        noIndex: Boolean(rawSeo.noIndex)
      },
      isLegalPage: isLegalCmsSlug(slug),
      enabled: raw.enabled !== false,
      publicVisible: raw.publicVisible !== false,
      footerVisible: raw.footerVisible !== false,
      navVisible: raw.navVisible !== void 0 ? Boolean(raw.navVisible) : CMS_PAGE_DEFAULT_NAV_VISIBLE[slug],
      displayOrder
    }
  };
}
function detectUnverifiedClaims(page) {
  const warnings = [];
  const combinedText = [
    page.description || "",
    ...page.blocks.map(
      (b) => [
        b.heading,
        b.text,
        b.question,
        b.answer,
        b.contactNote,
        ...b.items || [],
        ...b.steps?.map((s) => `${s.title} ${s.description}`) || []
      ].filter(Boolean).join(" ")
    )
  ].join(" ").toLowerCase();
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
function buildDefaultCmsSeedTemplate(slug, supportEmail = "", nowIso = (/* @__PURE__ */ new Date()).toISOString(), actor = { uid: "system-seed", email: "system@localhost.invalid" }) {
  const safeSupportEmail = typeof supportEmail === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail.trim()) ? supportEmail.trim() : "";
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
    status: "draft",
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastPublishedAt: null,
    lastPublishedByUid: null,
    lastPublishedByEmail: null,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email
  };
  switch (slug) {
    case "about":
      return {
        ...baseMeta,
        title: "About LinkCloud",
        subtitle: "Public Community Discovery Directory & Moderation Guidelines",
        description: "Learn how LinkCloud helps visitors discover public community invite links, how user accounts and submissions work, and how moderation and abuse reporting protect the directory.",
        seo: {
          seoTitle: "About Us \u2014 LinkCloud Community Directory",
          seoDescription: "Discover how LinkCloud organizes public messaging communities, handles account sign-in and group submissions, and moderates reported links.",
          seoKeywords: "about linkcloud, public community directory, group link guidelines, submit group",
          canonicalUrl: "/about",
          noIndex: false
        },
        blocks: [
          {
            id: "about_intro",
            type: "paragraph",
            heading: "What LinkCloud Is",
            text: "LinkCloud is a structured public directory for discovering community invite links across messaging platforms such as WhatsApp, Telegram, Discord, and other social channels\u2014organized by topic category, language, platform, and region."
          },
          {
            id: "about_discovery",
            type: "bullet_list",
            heading: "Public Discovery & Search",
            items: [
              "Visitors can browse approved, active community listings without creating an account.",
              "Directory filters support searching by keyword, category, platform, language, and enabled state/district/city locations.",
              "Each group detail page displays platform info, category, tags, rules provided by the submitter, and safety reporting tools."
            ]
          },
          {
            id: "about_accounts_submissions",
            type: "bullet_list",
            heading: "Accounts, Submissions & Moderation",
            items: [
              "Registered users can sign in via Email/Password, Google Sign-In, or Mobile OTP / Password login when enabled by the Webmaster.",
              "Signed-in members can submit public invite links through /submit when group submissions are open. Listings enter Webmaster review before public publication unless auto-approval is explicitly enabled.",
              "Members can manage submitted groups, saved favorites, profile information, verified email changes, and account deletion requests inside /dashboard."
            ]
          },
          {
            id: "about_safety_reporting",
            type: "bullet_list",
            heading: "Reporting, Grievances & Support",
            items: [
              "Any visitor can report an invalid, expired, spam, or policy-violating invite link directly from a community card or detail page.",
              "Formal takedown notices and copyright or abuse escalations can be filed via the /complaint portal with a tracked Grievance Reference.",
              "General support and listing questions can be sent through the /contact page."
            ]
          },
          {
            id: "about_independence",
            type: "notice",
            heading: "Platform Independence",
            tone: "info",
            text: "LinkCloud indexes publicly submitted community invite links only. It does not host external chat rooms or monitor private conversations inside third-party messaging platforms."
          },
          {
            id: "about_links",
            type: "link",
            heading: "Explore & Help Resources",
            text: "Browse communities, read step-by-step walkthroughs, or review common questions.",
            label: "Browse Public Directory",
            url: "/groups"
          },
          ...safeSupportEmail ? [
            {
              id: "about_contact",
              type: "contact_info",
              heading: "Official Support Contact",
              contactEmail: safeSupportEmail,
              contactNote: "For listing help or general directory questions, use /contact or write to our verified support address."
            }
          ] : [
            {
              id: "about_contact",
              type: "link",
              heading: "Official Support Contact",
              text: "For listing help or general directory questions, reach out through our official Contact form.",
              label: "Open Contact Page",
              url: "/contact"
            }
          ]
        ]
      };
    case "faq":
      return {
        ...baseMeta,
        title: "Frequently Asked Questions",
        subtitle: "Answers on Discovery, Accounts, Submissions & Safety",
        description: "Clear answers explaining how to browse communities, register or sign in, submit invite links for review, manage your account, and report unsafe or broken listings.",
        seo: {
          seoTitle: "Frequently Asked Questions \u2014 LinkCloud",
          seoDescription: "Find answers about discovering public communities, account sign-in, submitting groups for approval, and reporting issues on LinkCloud.",
          seoKeywords: "linkcloud faq, submit group help, account help, report broken group link",
          canonicalUrl: "/faq",
          noIndex: false
        },
        blocks: [
          {
            id: "faq_intro",
            type: "paragraph",
            heading: "Directory & Support Overview",
            text: "Published Q&A items below are managed in Webmaster FAQ Management. For detailed step-by-step walkthroughs, visit the Help Center (/help), or reach out via /contact and /complaint for direct assistance."
          },
          {
            id: "faq_topics_summary",
            type: "bullet_list",
            heading: "Key Platform Topics Covered",
            items: [
              "Account Registration & Sign-In: Email + password verification, Google Sign-In, and mobile OTP options controlled by Webmaster settings.",
              "Finding Groups: Browse /groups using keyword search, platform, category, language, and location filters.",
              "Submitting & Approval: Submit verified public invite URLs at /submit; new entries are reviewed in the Webmaster queue before public listing.",
              "Dashboard & Profile: Track submitted groups, manage favorites, verify email changes via confirmation link, or request account deletion.",
              "Complaints & Safety: Use the Report button on any listing or submit a grievance at /complaint."
            ]
          },
          {
            id: "faq_help_link",
            type: "link",
            heading: "Step-by-Step Guides",
            text: "Looking for guided instructions on using your dashboard or submitting a group?",
            label: "Open Help Center",
            url: "/help"
          },
          ...safeSupportEmail ? [
            {
              id: "faq_contact_info",
              type: "contact_info",
              heading: "Support Desk",
              contactEmail: safeSupportEmail,
              contactNote: "Use /contact for general questions or /complaint for urgent takedowns."
            }
          ] : [
            {
              id: "faq_contact_link",
              type: "link",
              heading: "Need Additional Help?",
              text: "If your question is not answered below, send a message through our official Contact form.",
              label: "Contact Support Desk",
              url: "/contact"
            }
          ]
        ]
      };
    case "help":
      return {
        ...baseMeta,
        title: "Help Center",
        subtitle: "Guides for Visitors, Community Owners & Account Security",
        description: "Step-by-step documentation for registering and signing in, finding communities, submitting and editing listings, managing your profile, and reporting broken or abusive links.",
        seo: {
          seoTitle: "Help Center \u2014 LinkCloud Guides & Support",
          seoDescription: "Read LinkCloud Help Center guides on account login, community search, group submission review, profile controls, and abuse reporting.",
          seoKeywords: "linkcloud help center, submit group guide, email change help, report complaint help",
          canonicalUrl: "/help",
          noIndex: false
        },
        blocks: [
          {
            id: "help_intro",
            type: "paragraph",
            heading: "Using the LinkCloud Help Center",
            text: "Follow the workflow summaries below or search individual Knowledgebase guides managed by the Webmaster for step-by-step help across all directory features."
          },
          {
            id: "help_steps",
            type: "steps",
            heading: "Core Platform Workflows",
            steps: [
              {
                title: "1. Register & Sign In",
                description: "Create an account at /register with a valid Gmail address, mobile number, or Google Sign-In (depending on active Webmaster login settings), and complete email or OTP verification before accessing member tools."
              },
              {
                title: "2. Discover & Search Communities",
                description: "Visit /groups to filter public approved communities by category, messaging platform, language, state, district, or city without needing to log in."
              },
              {
                title: "3. Submit a Group for Review",
                description: "Sign in and open /submit to enter your group name, category, location, tags, description, and valid external invite URL. Pending submissions can be tracked or edited under Dashboard \u2192 My Groups."
              },
              {
                title: "4. Manage Profile, Email Changes & Favorites",
                description: "Open /dashboard to bookmark favorites, update permitted profile details, initiate a verified email change (confirmed via link sent to your new Gmail), or submit an account deletion request."
              },
              {
                title: "5. Report Broken Links & Escalate Complaints",
                description: "Click Report on any community listing to flag invalid links or policy violations, or file a formal grievance via /complaint and track it using your Grievance Reference."
              }
            ]
          },
          {
            id: "help_contact_link",
            type: "link",
            heading: "Contact & Grievance Desk",
            text: "Need manual assistance with a listing, account recovery, or copyright takedown?",
            label: "Open Complaint Portal",
            url: "/complaint"
          },
          ...safeSupportEmail ? [
            {
              id: "help_contact_info",
              type: "contact_info",
              heading: "Verified Support Contact",
              contactEmail: safeSupportEmail,
              contactNote: "You can also submit structured inquiries directly through /contact."
            }
          ] : [
            {
              id: "help_contact_direct",
              type: "link",
              heading: "General Inquiries",
              text: "Reach the Webmaster support desk with any listing or account questions.",
              label: "Open Contact Page",
              url: "/contact"
            }
          ]
        ]
      };
    case "privacy":
      return {
        ...baseMeta,
        title: "Privacy Policy",
        subtitle: "Draft Legal Notice \u2014 Requires Owner Review Before Publishing",
        description: "Draft Privacy Policy describing account credentials, directory listing metadata, third-party infrastructure used by LinkCloud, and user deletion controls.",
        seo: {
          seoTitle: "Privacy Policy \u2014 LinkCloud",
          seoDescription: "Review the draft Privacy Policy explaining what data LinkCloud collects, how accounts and submissions work, and how deletion inquiries are handled.",
          seoKeywords: "linkcloud privacy policy, account data, community submissions, deletion requests",
          canonicalUrl: "/privacy",
          noIndex: false
        },
        blocks: [
          {
            id: "privacy_notice",
            type: "notice",
            heading: "Owner & Legal Review Required",
            tone: "legal",
            text: "Draft Notice: This template accurately reflects current codebase behavior (Firebase Auth, Firestore, optional Cloudinary uploads, and Resend email verification), but must be reviewed and customized by the Website Owner for jurisdiction, retention, and legal compliance before publishing."
          },
          {
            id: "privacy_info",
            type: "paragraph",
            heading: "1. Information Submitted & Collected",
            text: "When you register or interact with LinkCloud, the platform stores information you directly provide: account details (such as display name, Gmail address, optional phone number, and authentication identifiers), community listing metadata submitted via /submit, saved favorites, and messages submitted through /contact, /complaint, or group report forms."
          },
          {
            id: "privacy_infrastructure",
            type: "bullet_list",
            heading: "2. Service Infrastructure & Storage",
            items: [
              "Firebase Authentication & Cloud Firestore store user account records, authentication states, community listings, moderation queues, and support/complaint submissions.",
              "Transactional verification links for account email changes are dispatched via Resend when configured.",
              "If optional media uploads are enabled by the Webmaster, uploaded group logos or profile images are processed through Cloudinary.",
              "Browser session/local storage is used strictly for authentication state and UI preferences such as dismissed announcement notices."
            ]
          },
          {
            id: "privacy_thirdparty_chats",
            type: "paragraph",
            heading: "3. External Messaging Platforms",
            text: "LinkCloud indexes publicly submitted invite URLs only. LinkCloud does not inspect, store, or monitor private chat messages, member phone numbers, or activity inside WhatsApp, Telegram, Discord, or other external platforms."
          },
          {
            id: "privacy_rights",
            type: "bullet_list",
            heading: "4. Account Controls & Deletion Requests",
            items: [
              "Signed-in users can view and update permitted profile details and initiate email address changes from /dashboard.",
              "Users can delete pending submissions or submit an account deletion request from dashboard security settings.",
              "Privacy or data-removal inquiries may be submitted via /contact or /complaint."
            ]
          },
          ...safeSupportEmail ? [
            {
              id: "privacy_contact",
              type: "contact_info",
              heading: "5. Privacy Contact",
              contactEmail: safeSupportEmail,
              contactNote: "Verify designated privacy/grievance contact details and applicable local law disclosures before publishing."
            }
          ] : [
            {
              id: "privacy_contact",
              type: "link",
              heading: "5. Privacy Contact",
              text: "Configure a verified support email in Contact Settings or route privacy requests through the Contact portal.",
              label: "Open Contact Page",
              url: "/contact"
            }
          ]
        ]
      };
    case "terms":
      return {
        ...baseMeta,
        title: "Terms & Conditions",
        subtitle: "Draft Legal Agreement \u2014 Requires Owner Review Before Publishing",
        description: "Draft Terms and Conditions outlining permitted directory use, account responsibilities, community submission rules, moderation discretion, and third-party link risks.",
        seo: {
          seoTitle: "Terms & Conditions \u2014 LinkCloud",
          seoDescription: "Review the draft Terms and Conditions covering directory browsing, user accounts, group link submissions, and moderation on LinkCloud.",
          seoKeywords: "linkcloud terms of service, terms and conditions, community submission rules",
          canonicalUrl: "/terms",
          noIndex: false
        },
        blocks: [
          {
            id: "terms_notice",
            type: "notice",
            heading: "Owner & Legal Review Required",
            tone: "legal",
            text: "Draft Notice: This Terms & Conditions draft requires Website Owner review (including governing law, minimum age/eligibility, and dispute terms) before publishing."
          },
          {
            id: "terms_accounts",
            type: "paragraph",
            heading: "1. Directory Access & Accounts",
            text: "Public directory pages may be browsed without registration. Submitting community links, bookmarking favorites, and managing personal listings require an active authenticated account. You are responsible for maintaining accurate account credentials and complying with applicable laws."
          },
          {
            id: "terms_conduct",
            type: "bullet_list",
            heading: "2. Prohibited Submissions & Conduct",
            items: [
              "Do not submit unlawful, fraudulent, deceptive, spam, malware-bearing, or unauthorized copyrighted community links.",
              "Ensure listing titles, descriptions, categories, locations, and tags accurately describe the destination community.",
              "Do not attempt automated scraping, rate-limit circumvention, unauthorized admin access, or abuse of reporting and contact workflows."
            ]
          },
          {
            id: "terms_moderation",
            type: "paragraph",
            heading: "3. Moderation & Listing Removal",
            text: "LinkCloud Webmaster moderators may approve, reject, hide, mark inactive, or remove any community listing, and may suspend or ban accounts that violate directory guidelines, without prior notice."
          },
          {
            id: "terms_external",
            type: "paragraph",
            heading: "4. Third-Party Communities & Discretion",
            text: "External invite links lead to third-party messaging platforms outside LinkCloud's operational control. LinkCloud does not guarantee availability, membership eligibility, or conduct inside external communities; visitors join external groups at their own discretion."
          },
          {
            id: "terms_contact",
            type: "link",
            heading: "5. Questions & Policy Reports",
            text: "Use the Complaint portal to request listing removal or Contact Support for account questions.",
            label: "Open Contact Page",
            url: "/contact"
          }
        ]
      };
    case "dmca":
      return {
        ...baseMeta,
        title: "DMCA & Copyright Takedown Policy",
        subtitle: "Draft Legal Notice \u2014 Requires Owner Review Before Publishing",
        description: "Draft copyright infringement reporting procedure and required notice elements for requesting removal of directory listings on LinkCloud.",
        seo: {
          seoTitle: "DMCA & Copyright Policy \u2014 LinkCloud",
          seoDescription: "Instructions and required information for submitting a copyright infringement or listing takedown notice on LinkCloud.",
          seoKeywords: "linkcloud dmca, copyright takedown policy, report infringement",
          canonicalUrl: "/dmca",
          noIndex: false
        },
        blocks: [
          {
            id: "dmca_notice",
            type: "notice",
            heading: "Owner & Legal Review Required",
            tone: "legal",
            text: "Draft Notice: Confirm designated copyright contact details and applicable statutory requirements with legal counsel or the Website Owner before publishing."
          },
          {
            id: "dmca_scope",
            type: "paragraph",
            heading: "1. Copyright Respect & Takedown Scope",
            text: "LinkCloud does not host external messaging conversations or user files stored on third-party platforms, but responds to valid notices requesting removal of infringing community titles, descriptions, logos, or directory listings hosted on LinkCloud."
          },
          {
            id: "dmca_elements",
            type: "numbered_list",
            heading: "2. Information Required in a Takedown Notice",
            items: [
              "Identification of the copyrighted work, trademark, or proprietary material claimed to be infringed.",
              "The exact LinkCloud listing URL or group ID you are requesting to have reviewed or removed.",
              "Your full name and valid contact email address so the Webmaster can follow up regarding the request.",
              "A clear statement explaining why the listing use is unauthorized and confirming your notice is submitted in good faith."
            ]
          },
          {
            id: "dmca_portal",
            type: "link",
            heading: "3. Submit Online Notice",
            text: "Copyright and takedown notices can be submitted through the Complaint portal for tracked review.",
            label: "Go to Complaint Portal",
            url: "/complaint"
          },
          ...safeSupportEmail ? [
            {
              id: "dmca_contact",
              type: "contact_info",
              heading: "4. Copyright Desk Email",
              contactEmail: safeSupportEmail,
              contactNote: "Verify that this inbox is monitored for copyright notices before publishing."
            }
          ] : []
        ]
      };
    case "disclaimer":
      return {
        ...baseMeta,
        title: "Legal Disclaimer",
        subtitle: "Draft Legal Notice \u2014 Requires Owner Review Before Publishing",
        description: "Draft disclaimer clarifying LinkCloud's role as an independent public directory index, limits on third-party group verification, and platform non-affiliation.",
        seo: {
          seoTitle: "Legal Disclaimer \u2014 LinkCloud",
          seoDescription: "Important notice clarifying LinkCloud directory index scope, external link responsibility, and non-affiliation with third-party messaging platforms.",
          seoKeywords: "linkcloud disclaimer, third party non affiliation notice",
          canonicalUrl: "/disclaimer",
          noIndex: false
        },
        blocks: [
          {
            id: "disc_notice",
            type: "notice",
            heading: "Owner & Legal Review Required",
            tone: "legal",
            text: "Draft Notice: Verify disclaimer scope and liability language with the Website Owner prior to publishing."
          },
          {
            id: "disc_nature",
            type: "paragraph",
            heading: "1. Independent Directory Scope",
            text: "LinkCloud operates strictly as an informational index of user-submitted community invite links. LinkCloud does not own, manage, or moderate conversations occurring inside external messaging groups."
          },
          {
            id: "disc_accuracy",
            type: "paragraph",
            heading: "2. Listing Availability & User Caution",
            text: "While Webmaster moderators review submissions and act on user reports, community administrators on external platforms may change invite links, group names, rules, or membership behavior at any time. Visitors should exercise caution before sharing personal details or joining external groups."
          },
          {
            id: "disc_trademarks",
            type: "paragraph",
            heading: "3. Non-Affiliation With Messaging Platforms",
            text: "LinkCloud is an independent directory and is not affiliated with, endorsed by, or sponsored by WhatsApp, Meta, Telegram, Discord, Google, or any other third-party platform referenced in listings."
          },
          {
            id: "disc_report",
            type: "link",
            heading: "4. Report Broken or Misleading Listings",
            text: "If you encounter a revoked invite link or misleading group entry, flag it via our Complaint portal or the listing Report action.",
            label: "Submit a Complaint",
            url: "/complaint"
          }
        ]
      };
  }
}
function buildDefaultStarterFaqs() {
  return [
    {
      question: "Do I need an account to browse public groups on LinkCloud?",
      answer: "No. Public visitors can browse approved communities, filter by category, platform, language, or location, and open group detail pages without signing in. An account is only required to submit a community listing, save favorites, or manage personal dashboard settings.",
      category: "Discovery",
      sortOrder: 1,
      enabled: true,
      status: "draft"
    },
    {
      question: "How do I register or sign in to my LinkCloud account?",
      answer: "Visit /register to create a member account or /login to sign in. Depending on active Webmaster settings, you can use a verified personal Gmail address with password, Google Sign-In, or Indian mobile OTP / password login.",
      category: "Account & Login",
      sortOrder: 2,
      enabled: true,
      status: "draft"
    },
    {
      question: "How do community submissions and Webmaster approvals work?",
      answer: "Signed-in users can submit a community at /submit when group submissions are enabled. Submissions enter a pending moderation queue for Webmaster review (unless auto-approval is turned on) before becoming publicly searchable.",
      category: "Submissions",
      sortOrder: 3,
      enabled: true,
      status: "draft"
    },
    {
      question: "How can I update my profile, change my email, or request account deletion?",
      answer: "Open /dashboard while signed in to update permitted profile fields, manage saved favorites, submit pending listing edits, initiate a verified Gmail change (confirmed by clicking the verification link sent to your new address), or submit an account deletion request.",
      category: "Account & Security",
      sortOrder: 4,
      enabled: true,
      status: "draft"
    },
    {
      question: "How do I report a broken invite link, spam group, or copyright concern?",
      answer: "Click the Report button on any community card or detail page to flag invalid links or abuse. For formal takedown notices, copyright claims, or urgent grievances, submit a report through /complaint to receive a Grievance Reference.",
      category: "Safety & Reporting",
      sortOrder: 5,
      enabled: true,
      status: "draft"
    },
    {
      question: "How do I contact the LinkCloud Webmaster support desk?",
      answer: "For general directory inquiries, listing questions, or account support, use the /contact page to reach the Webmaster inbox directly.",
      category: "Support",
      sortOrder: 6,
      enabled: true,
      status: "draft"
    }
  ];
}
function buildDefaultStarterHelpArticles() {
  return [
    {
      title: "Creating an Account & Signing In Safely",
      category: "Account & Access",
      content: "LinkCloud supports member sign-in via verified Gmail/password, Google Sign-In, and mobile OTP or password methods enabled in site settings.",
      steps: [
        "Open /register to create a new account or /login if you already have one.",
        "Complete email verification or OTP confirmation if prompted.",
        "Access /dashboard after signing in to manage submissions, favorites, and security."
      ],
      enabled: true,
      sortOrder: 1,
      status: "draft"
    },
    {
      title: "Searching & Filtering Public Communities",
      category: "Discovery",
      content: "Find active communities across supported messaging platforms using real-time search and taxonomy filters on /groups.",
      steps: [
        "Open /groups from the top navigation or homepage.",
        "Enter keywords or filter by category, messaging platform, language, state, district, or city.",
        "Open any community card to review tags, rules, and join status before visiting the external invite URL."
      ],
      enabled: true,
      sortOrder: 2,
      status: "draft"
    },
    {
      title: "Submitting & Managing Your Community Listing",
      category: "Submissions",
      content: "Community organizers can submit public group invite links for directory review when group submissions are enabled by the Webmaster.",
      steps: [
        "Sign in and navigate to /submit.",
        "Fill in group name, platform, category, location, tags, description, rules, and valid invite URL.",
        "Track approval status or edit pending/resubmittable listings inside Dashboard \u2192 My Groups."
      ],
      enabled: true,
      sortOrder: 3,
      status: "draft"
    },
    {
      title: "Updating Profile & Changing Your Account Email",
      category: "Dashboard & Security",
      content: "Manage personal settings, bookmarks, and verified email address changes directly from your user dashboard.",
      steps: [
        "Open /dashboard and choose Profile Settings or Account Security.",
        "For email changes, enter your new personal Gmail address and confirm your password.",
        "Open the verification link sent to your new Gmail inbox within 5 minutes, then refresh verification status if needed."
      ],
      enabled: true,
      sortOrder: 4,
      status: "draft"
    },
    {
      title: "Reporting Invalid Links & Filing Complaints",
      category: "Safety & Grievances",
      content: "Visitors can flag broken or policy-violating groups immediately or escalate urgent copyright and compliance requests.",
      steps: [
        "Use the Report option on a group card or detail page for invalid links, spam, or duplicate entries.",
        "Use /complaint for copyright takedown notices, abuse escalations, or legal requests to receive a Grievance Reference.",
        "Use /contact for general support questions with the Webmaster."
      ],
      enabled: true,
      sortOrder: 5,
      status: "draft"
    }
  ];
}
function normalizeQuestionKey(question) {
  return sanitizeCmsText(question, 300).toLowerCase().replace(/\s+/g, " ");
}
function validateFaqPayload(raw, existingFaqs, editingId) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "Malformed FAQ payload." };
  }
  const question = sanitizeCmsText(raw.question, 300);
  const answer = sanitizeCmsText(raw.answer, 4e3);
  const category = sanitizeCmsText(raw.category || "General", 80) || "General";
  const sortOrderRaw = Number(raw.sortOrder);
  const sortOrder = Number.isFinite(sortOrderRaw) ? Math.max(0, Math.min(9999, Math.floor(sortOrderRaw))) : existingFaqs.length + 1;
  const enabled = raw.enabled !== false;
  const status = raw.status === "draft" ? "draft" : "published";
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
      error: `Duplicate FAQ question already exists (ID: ${duplicate.id}).`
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
      status
    }
  };
}
function validateHelpArticlePayload(raw, existingCount = 0) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "Malformed Help Article payload." };
  }
  const title = sanitizeCmsText(raw.title, 180);
  const category = sanitizeCmsText(raw.category || "General", 80) || "General";
  const content = sanitizeCmsText(raw.content, 8e3);
  const icon = sanitizeCmsText(raw.icon || "", 60);
  const enabled = raw.enabled !== false;
  const status = raw.status === "draft" ? "draft" : "published";
  const sortOrderRaw = Number(raw.sortOrder);
  const sortOrder = Number.isFinite(sortOrderRaw) ? Math.max(0, Math.min(9999, Math.floor(sortOrderRaw))) : existingCount + 1;
  const viewsRaw = Number(raw.views);
  const views = Number.isFinite(viewsRaw) && viewsRaw >= 0 ? Math.floor(viewsRaw) : 0;
  if (title.length < 3) {
    return { valid: false, error: "Help article title must be at least 3 characters." };
  }
  if (content.length < 10) {
    return { valid: false, error: "Help article content must be at least 10 characters." };
  }
  let steps = [];
  if (Array.isArray(raw.steps)) {
    steps = raw.steps.map((s) => sanitizeCmsText(String(s || ""), 500)).filter((s) => s.length > 0).slice(0, 30);
  }
  return {
    valid: true,
    cleaned: {
      title,
      category,
      content,
      steps,
      enabled,
      sortOrder,
      status,
      views,
      ...icon ? { icon } : {}
    }
  };
}

// artifacts/linkcloud/src/lib/seo-builder.ts
var PRIVATE_DISALLOW_PATHS = [
  "/webmaster",
  "/webmaster/*",
  "/admin",
  "/admin/*",
  "/dashboard",
  "/dashboard/*",
  "/my-groups",
  "/profile",
  "/settings",
  "/submitted-groups",
  "/my-submitted-groups",
  "/my-profile",
  "/profile-settings",
  "/change-password",
  "/account-security",
  "/favorites",
  "/notifications",
  "/verify-email",
  "/acctmgmt",
  "/verify-handler",
  "/email-action",
  "/reset-password"
];
function slugifyCategory(text) {
  return (text || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function escapeXml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function resolveDynamicSeoOrigin(options) {
  return resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: options.canonicalUrl,
    envOrigin: options.envOrigin,
    requestUrl: options.requestUrl,
    hostHeader: options.hostHeader,
    forwardedProto: options.forwardedProto
  }) || OFFICIAL_CANONICAL_ORIGIN;
}
function toIsoDateOnly(val) {
  try {
    if (!val) return (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
    if (typeof val?.toDate === "function") {
      return val.toDate().toISOString().split("T")[0];
    }
    if (typeof val?.seconds === "number") {
      return new Date(val.seconds * 1e3).toISOString().split("T")[0];
    }
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      return d.toISOString().split("T")[0];
    }
  } catch {
  }
  return (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
}
function buildStaticRobotsResult(originOptions = {}) {
  const origin = resolveDynamicSeoOrigin(originOptions);
  return {
    txt: [
      "User-agent: *",
      "Allow: /",
      ...PRIVATE_DISALLOW_PATHS.map((p) => `Disallow: ${p}`),
      "",
      `Sitemap: ${origin}/sitemap.xml`,
      ""
    ].join("\n"),
    origin,
    indexingDisabled: false,
    settingsQueryFailed: false
  };
}
async function buildDynamicRobotsResult(_storage, originOptions) {
  return buildStaticRobotsResult(originOptions);
}
async function buildDynamicRobotsTxt(_storage, originOptions) {
  return buildStaticRobotsResult(originOptions).txt;
}
function isApprovedPublicActiveGroup(group, disabledStateSet, disabledDistrictSet, disabledCitySet) {
  if (!group || group.status !== "approved" || group.hidden === true) return false;
  if (typeof group.linkStatus === "string" && group.linkStatus.toLowerCase() === "inactive") {
    return false;
  }
  const st = typeof group.state === "string" ? group.state.trim().toLowerCase() : "";
  const dist = typeof group.district === "string" ? group.district.trim().toLowerCase() : "";
  const city = typeof group.city === "string" ? group.city.trim().toLowerCase() : "";
  if (st && disabledStateSet.has(st)) return false;
  if (dist && disabledDistrictSet.has(`${st}:${dist}`)) return false;
  if (city && disabledCitySet.has(`${st}:${city}`)) return false;
  return true;
}
function groupMatchesCategory(group, cat) {
  const targets = new Set(
    [cat.id, cat.slug, cat.name, slugifyCategory(cat.name || "")].filter((v) => typeof v === "string" && v.trim().length > 0).map((v) => v.trim().toLowerCase())
  );
  if (targets.size === 0) return false;
  const gCatId = String(group.categoryId || "").trim().toLowerCase();
  const gCatName = String(group.categoryName || "").trim().toLowerCase();
  const gCatSlug = slugifyCategory(gCatName);
  const gCategory = String(group.category || "").trim().toLowerCase();
  return Boolean(gCatId) && targets.has(gCatId) || Boolean(gCatName) && targets.has(gCatName) || Boolean(gCatSlug) && targets.has(gCatSlug) || Boolean(gCategory) && targets.has(gCategory);
}
async function buildDynamicSitemapResult(storage, originOptions) {
  const failedStages = [];
  let settings = null;
  try {
    settings = await storage.getDoc("settings/site");
  } catch (err) {
    failedStages.push("settings");
    console.warn("[SEO Sitemap] settings/site lookup failed:", err?.message || err);
  }
  const origin = resolveDynamicSeoOrigin({
    ...originOptions,
    canonicalUrl: settings?.canonicalUrl
  });
  if (failedStages.includes("settings")) {
    return {
      xml: "",
      indexingDisabled: false,
      origin,
      urlCount: 0,
      groupQueryFailed: false,
      queryFailed: true,
      failedStages
    };
  }
  if (settings?.allowIndexing === false || settings?.maintenanceMode === true) {
    return {
      xml: "",
      indexingDisabled: true,
      origin,
      urlCount: 0,
      groupQueryFailed: false,
      queryFailed: false,
      failedStages: []
    };
  }
  const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  const entries = [
    { loc: `${origin}/`, lastmod: today, changefreq: "daily", priority: "1.0" }
  ];
  const isDirectoryEnabled = settings?.publicDirectoryEnabled !== false && settings?.enableGroupDirectory !== false;
  const isContactEnabled = settings?.contactFormEnabled !== false && settings?.enableContactPage !== false;
  const isComplaintEnabled = settings?.complaintSystemEnabled !== false && settings?.enableComplaintPage !== false;
  if (isDirectoryEnabled) {
    entries.push({ loc: `${origin}/groups`, lastmod: today, changefreq: "daily", priority: "0.9" });
  }
  if (isContactEnabled) {
    entries.push({ loc: `${origin}/contact`, lastmod: today, changefreq: "monthly", priority: "0.6" });
  }
  if (isComplaintEnabled) {
    entries.push({ loc: `${origin}/complaint`, lastmod: today, changefreq: "monthly", priority: "0.5" });
  }
  const seenLocs = new Set(entries.map((e) => e.loc));
  try {
    const cmsPages = await storage.listCollection("cms_pages", 60);
    const publishedPages = cmsPages.filter((page) => {
      const slug = String(page.slug || page.id || "").trim();
      if (!slug) return false;
      if (page.status !== "published") return false;
      if (page.enabled === false) return false;
      if (page.publicVisible === false) return false;
      if (page.seo?.noIndex === true || page.robotsNoIndex === true) return false;
      return true;
    }).sort((a, b) => {
      const oa = typeof a.displayOrder === "number" ? a.displayOrder : CMS_PAGE_DEFAULT_ORDER[a.slug] ?? 99;
      const ob = typeof b.displayOrder === "number" ? b.displayOrder : CMS_PAGE_DEFAULT_ORDER[b.slug] ?? 99;
      return oa - ob;
    });
    for (const page of publishedPages) {
      const slug = String(page.slug || page.id).trim();
      const rawRoute = typeof page.route === "string" && page.route.startsWith("/") ? page.route : `/${slug}`;
      const loc = `${origin}${rawRoute}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      entries.push({
        loc,
        lastmod: toIsoDateOnly(page.lastPublishedAt || page.lastUpdated || page.updatedAt),
        changefreq: page.isLegalPage ? "monthly" : "weekly",
        priority: slug === "about" || slug === "faq" || slug === "help" ? "0.7" : "0.4"
      });
    }
  } catch (err) {
    failedStages.push("cms_pages");
    console.warn("[SEO Sitemap] cms_pages lookup failed:", err?.message || err);
  }
  let groupQueryFailed = false;
  if (isDirectoryEnabled) {
    const disabledStateSet = /* @__PURE__ */ new Set();
    const disabledDistrictSet = /* @__PURE__ */ new Set();
    const disabledCitySet = /* @__PURE__ */ new Set();
    let rawGroups = [];
    try {
      rawGroups = storage.queryApprovedGroups ? await storage.queryApprovedGroups() : await storage.listCollection("groups", 5e3);
    } catch (err) {
      groupQueryFailed = true;
      failedStages.push("groups");
      console.warn("[SEO Sitemap] Group query failed:", err?.message || err);
    }
    if (rawGroups.length > 0 && !groupQueryFailed) {
      try {
        let locData;
        if (storage.queryDisabledLocations) {
          locData = await storage.queryDisabledLocations();
        } else {
          const [states, districts, cities] = await Promise.all([
            storage.listCollection("states", 200),
            storage.listCollection("districts", 1500),
            storage.listCollection("cities", 3e3)
          ]);
          locData = { states, districts, cities };
        }
        for (const s of locData.states) {
          if ((s.enabled === false || s.status === "disabled") && s.name) {
            disabledStateSet.add(String(s.name).trim().toLowerCase());
          }
        }
        for (const d of locData.districts) {
          if ((d.enabled === false || d.status === "disabled") && d.name) {
            disabledDistrictSet.add(
              `${String(d.stateName || "").trim()}:${String(d.name).trim()}`.toLowerCase()
            );
          }
        }
        for (const c of locData.cities) {
          if ((c.enabled === false || c.status === "disabled") && c.name) {
            disabledCitySet.add(
              `${String(c.stateName || "").trim()}:${String(c.name).trim()}`.toLowerCase()
            );
          }
        }
      } catch (err) {
        failedStages.push("locations");
        console.warn("[SEO Sitemap] Location filter check failed:", err?.message || err);
      }
    }
    const indexableGroups = rawGroups.filter(
      (group) => isApprovedPublicActiveGroup(group, disabledStateSet, disabledDistrictSet, disabledCitySet)
    );
    if (!groupQueryFailed) {
      try {
        const categories = await storage.listCollection("categories", 200);
        for (const cat of categories) {
          if (cat.status === "disabled" || cat.enabled === false) continue;
          const key = String(cat.slug || cat.id || "").trim();
          if (!key) continue;
          const hasIndexableGroups = indexableGroups.some((g) => groupMatchesCategory(g, cat));
          if (!hasIndexableGroups) continue;
          const loc = `${origin}/groups?category=${encodeURIComponent(key)}`;
          if (seenLocs.has(loc)) continue;
          seenLocs.add(loc);
          entries.push({
            loc,
            lastmod: toIsoDateOnly(cat.updatedAt),
            changefreq: "weekly",
            priority: "0.8"
          });
        }
      } catch (err) {
        failedStages.push("categories");
        console.warn("[SEO Sitemap] Category lookup failed:", err?.message || err);
      }
      for (const group of indexableGroups) {
        const id = String(group.id || "").trim();
        if (!id) continue;
        const loc = `${origin}/groups/${encodeURIComponent(id)}`;
        if (seenLocs.has(loc)) continue;
        seenLocs.add(loc);
        entries.push({
          loc,
          lastmod: toIsoDateOnly(group.updatedAt || group.createdAt),
          changefreq: "weekly",
          priority: group.featured ? "0.8" : "0.7"
        });
      }
    }
  }
  const queryFailed = failedStages.length > 0;
  if (queryFailed) {
    return {
      xml: "",
      indexingDisabled: false,
      origin,
      urlCount: 0,
      groupQueryFailed,
      queryFailed: true,
      failedStages
    };
  }
  const cappedEntries = entries.slice(0, 5e4);
  const urlNodes = cappedEntries.map(
    (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
` + (entry.lastmod ? `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>
` : "") + (entry.changefreq ? `    <changefreq>${entry.changefreq}</changefreq>
` : "") + (entry.priority ? `    <priority>${entry.priority}</priority>
` : "") + `  </url>`
  ).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlNodes}
</urlset>
`;
  return {
    xml,
    indexingDisabled: false,
    origin,
    urlCount: cappedEntries.length,
    groupQueryFailed: false,
    queryFailed: false,
    failedStages: []
  };
}
async function buildDynamicSitemapXml(storage, originOptions) {
  const result = await buildDynamicSitemapResult(storage, originOptions);
  return result.xml;
}

// artifacts/linkcloud/firebase-applet-config.json
var firebase_applet_config_default = {
  apiKey: "AIzaSyDUsh9Q9XNmcRrrK1779uSnaMZ7Oi87qc0",
  authDomain: "linkcloud-5bb2f.firebaseapp.com",
  projectId: "linkcloud-5bb2f",
  storageBucket: "linkcloud-5bb2f.firebasestorage.app",
  messagingSenderId: "193107942566",
  appId: "1:193107942566:web:38b181294ea887b8406867",
  firestoreDatabaseId: "(default)"
};

// artifacts/linkcloud/src/server/seo-endpoints.ts
function parseRestFirestoreValue(valObj) {
  if (!valObj || typeof valObj !== "object") return void 0;
  if ("stringValue" in valObj) return valObj.stringValue;
  if ("integerValue" in valObj) return parseInt(valObj.integerValue, 10);
  if ("doubleValue" in valObj) return parseFloat(valObj.doubleValue);
  if ("booleanValue" in valObj) return valObj.booleanValue;
  if ("timestampValue" in valObj) return valObj.timestampValue;
  if ("nullValue" in valObj) return null;
  if ("mapValue" in valObj) return parseRestFirestoreFields(valObj.mapValue.fields);
  if ("arrayValue" in valObj) {
    const vals = Array.isArray(valObj.arrayValue?.values) ? valObj.arrayValue.values : [];
    return vals.map((item) => parseRestFirestoreValue(item));
  }
  return void 0;
}
function parseRestFirestoreFields(fields) {
  if (!fields) return {};
  const result = {};
  for (const [key, valObj] of Object.entries(fields)) {
    const converted = parseRestFirestoreValue(valObj);
    if (converted !== void 0) result[key] = converted;
  }
  return result;
}
async function runRestFieldQuery(base, collectionId, fieldPath, value, limit = 500) {
  const res = await fetch(`${base}:runQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: "EQUAL",
            value: typeof value === "boolean" ? { booleanValue: value } : { stringValue: value }
          }
        },
        limit
      }
    })
  });
  if (!res.ok) {
    throw new Error(`Firestore REST runQuery ${collectionId} failed: ${res.status}`);
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => r && r.document).map((r) => {
    const d = r.document;
    const id = d.name ? String(d.name).split("/").pop() || "" : "";
    return { id, ...parseRestFirestoreFields(d.fields) };
  });
}
async function runRestFieldQueryPaginated(base, collectionId, fieldPath, value, batchSize = 1e3, maxDocs = 45e3) {
  const collected = [];
  let cursorDocName = null;
  const filterVal = typeof value === "boolean" ? { booleanValue: value } : { stringValue: value };
  while (collected.length < maxDocs) {
    const pageLimit = Math.min(batchSize, maxDocs - collected.length);
    const structuredQuery = {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: "EQUAL",
          value: filterVal
        }
      },
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: pageLimit
    };
    if (cursorDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: cursorDocName }],
        before: false
      };
    }
    const res = await fetch(`${base}:runQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery })
    });
    if (!res.ok) {
      throw new Error(`Firestore REST paginated runQuery ${collectionId} failed: ${res.status}`);
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) break;
    const docs = rows.filter((r) => r && r.document);
    if (docs.length === 0) break;
    for (const r of docs) {
      const d = r.document;
      const id = d.name ? String(d.name).split("/").pop() || "" : "";
      collected.push({ id, ...parseRestFirestoreFields(d.fields) });
      cursorDocName = d.name || null;
    }
    if (docs.length < pageLimit || !cursorDocName) {
      break;
    }
  }
  return collected;
}
function mergeUniqueDocs(a, b) {
  const map = /* @__PURE__ */ new Map();
  for (const doc of [...a, ...b]) {
    if (doc?.id) map.set(doc.id, doc);
  }
  return Array.from(map.values());
}
function createRestFallbackStorage(projectId) {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  return {
    async getDoc(docPath) {
      const res = await fetch(`${base}/${docPath}`);
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`Firestore REST GET ${docPath} failed: ${res.status}`);
      }
      const data = await res.json();
      if (!data.fields) return null;
      const id = data.name ? String(data.name).split("/").pop() || "" : "";
      return { id, ...parseRestFirestoreFields(data.fields) };
    },
    async listCollection(collectionPath, limitCount = 500) {
      const collected = [];
      let pageToken = "";
      while (collected.length < limitCount) {
        const batch = Math.min(300, limitCount - collected.length);
        const qs = new URLSearchParams({ pageSize: String(batch) });
        if (pageToken) qs.set("pageToken", pageToken);
        const res = await fetch(`${base}/${collectionPath}?${qs.toString()}`);
        if (res.status === 404) return collected;
        if (!res.ok) {
          throw new Error(`Firestore REST LIST ${collectionPath} failed: ${res.status}`);
        }
        const data = await res.json();
        if (Array.isArray(data.documents) && data.documents.length > 0) {
          for (const d of data.documents) {
            const id = d.name ? String(d.name).split("/").pop() || "" : "";
            collected.push({ id, ...parseRestFirestoreFields(d.fields) });
          }
        }
        if (!data.nextPageToken || !Array.isArray(data.documents) || data.documents.length === 0) {
          break;
        }
        pageToken = data.nextPageToken;
      }
      return collected;
    },
    async queryApprovedGroups() {
      return runRestFieldQueryPaginated(base, "groups", "status", "approved", 1e3, 45e3);
    },
    async queryDisabledLocations() {
      const [s1, s2, d1, d2, c1, c2] = await Promise.all([
        runRestFieldQuery(base, "states", "enabled", false, 200),
        runRestFieldQuery(base, "states", "status", "disabled", 200),
        runRestFieldQuery(base, "districts", "enabled", false, 500),
        runRestFieldQuery(base, "districts", "status", "disabled", 500),
        runRestFieldQuery(base, "cities", "enabled", false, 500),
        runRestFieldQuery(base, "cities", "status", "disabled", 500)
      ]);
      return {
        states: mergeUniqueDocs(s1, s2),
        districts: mergeUniqueDocs(d1, d2),
        cities: mergeUniqueDocs(c1, c2)
      };
    }
  };
}
function createNodeSeoStorage() {
  const hasAdminCredentials = Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.K_SERVICE
  );
  const app = hasAdminCredentials ? getFirebaseAdminApp() : null;
  const firestore = app ? (0, import_firestore2.getFirestore)(app) : null;
  if (!firestore) {
    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || firebase_applet_config_default.projectId || "linkcloud-5bb2f";
    return createRestFallbackStorage(projectId);
  }
  const queryDisabled = async (col, lim) => {
    const [q1, q2] = await Promise.all([
      firestore.collection(col).where("enabled", "==", false).limit(lim).get(),
      firestore.collection(col).where("status", "==", "disabled").limit(lim).get()
    ]);
    const list1 = q1.docs.map((d) => ({ id: d.id, ...d.data() }));
    const list2 = q2.docs.map((d) => ({ id: d.id, ...d.data() }));
    return mergeUniqueDocs(list1, list2);
  };
  return {
    async getDoc(path) {
      const snap = await firestore.doc(path).get();
      return snap.exists ? { id: snap.id, ...snap.data() } : null;
    },
    async listCollection(collectionPath, limit = 500) {
      const snap = await firestore.collection(collectionPath).limit(limit).get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async queryApprovedGroups() {
      const collected = [];
      let lastId = null;
      const batchSize = 1e3;
      const maxDocs = 45e3;
      while (collected.length < maxDocs) {
        let q = firestore.collection("groups").where("status", "==", "approved").orderBy(import_firestore2.FieldPath.documentId()).limit(Math.min(batchSize, maxDocs - collected.length));
        if (lastId) {
          q = q.startAfter(lastId);
        }
        const snap = await q.get();
        if (snap.empty) break;
        for (const d of snap.docs) {
          collected.push({ id: d.id, ...d.data() });
          lastId = d.id;
        }
        if (snap.docs.length < batchSize) break;
      }
      return collected;
    },
    async queryDisabledLocations() {
      const [states, districts, cities] = await Promise.all([
        queryDisabled("states", 200),
        queryDisabled("districts", 500),
        queryDisabled("cities", 500)
      ]);
      return { states, districts, cities };
    }
  };
}
var SEO_CACHE_TTL_MS = 10 * 60 * 1e3;
var SEO_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var sitemapCache = /* @__PURE__ */ new Map();
var inflightSitemap = /* @__PURE__ */ new Map();
function invalidateNodeSeoCaches() {
  sitemapCache.clear();
  inflightSitemap.clear();
}
function resetNodeSeoCachesForTests() {
  invalidateNodeSeoCaches();
}
function isCompleteValidSitemapResult(result) {
  if (!result || result.queryFailed || result.groupQueryFailed) return false;
  if (result.indexingDisabled) return true;
  const trimmed = typeof result.xml === "string" ? result.xml.trim() : "";
  return trimmed.startsWith("<?xml") && trimmed.includes("<urlset") && trimmed.includes("</urlset>");
}
function readHeader(req, name) {
  const raw = req.headers[name];
  if (Array.isArray(raw)) return raw[0] || null;
  return raw || null;
}
async function handleDynamicRobotsRequest(req, res, _storageOverride) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Method Not Allowed");
    return;
  }
  const hostHeader = readHeader(req, "host");
  const envOrigin = process.env.APP_URL || process.env.VITE_APP_URL || null;
  const result = buildStaticRobotsResult({
    envOrigin,
    hostHeader,
    forwardedProto: readHeader(req, "x-forwarded-proto")
  });
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
  res.end(req.method === "HEAD" ? "" : result.txt);
}
async function handleDynamicSitemapRequest(req, res, storageOverride) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }
  const hostHeader = readHeader(req, "host");
  const envOrigin = process.env.APP_URL || process.env.VITE_APP_URL || null;
  const cacheKey = `${hostHeader || ""}|${envOrigin || ""}`;
  const now = Date.now();
  const cached = sitemapCache.get(cacheKey);
  let result;
  if (cached && cached.expiresAt > now) {
    result = cached.value;
  } else {
    let pending = inflightSitemap.get(cacheKey);
    if (!pending) {
      pending = buildDynamicSitemapResult(storageOverride || createNodeSeoStorage(), {
        envOrigin,
        hostHeader,
        forwardedProto: readHeader(req, "x-forwarded-proto")
      }).finally(() => {
        inflightSitemap.delete(cacheKey);
      });
      inflightSitemap.set(cacheKey, pending);
    }
    result = await pending;
    if (!isCompleteValidSitemapResult(result)) {
      if (cached && cached.staleUntil > now && isCompleteValidSitemapResult(cached.value)) {
        result = cached.value;
      } else {
        res.statusCode = 503;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Retry-After", "300");
        res.setHeader("Cache-Control", "no-store");
        res.end(req.method === "HEAD" ? "" : "Sitemap temporarily unavailable.");
        return;
      }
    } else {
      sitemapCache.set(cacheKey, {
        value: result,
        expiresAt: now + SEO_CACHE_TTL_MS,
        staleUntil: now + SEO_STALE_MAX_AGE_MS
      });
    }
  }
  if (result.indexingDisabled) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Cache-Control", "no-store");
    res.end(req.method === "HEAD" ? "" : "Sitemap unavailable while indexing is disabled.");
    return;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600, stale-while-revalidate=3600");
  res.end(req.method === "HEAD" ? "" : result.xml);
}

// artifacts/linkcloud/src/server/cms-api.ts
var import_firestore3 = require("firebase-admin/firestore");

// artifacts/linkcloud/src/server/cms-core.ts
function makeVersionId(version, prefix = "v") {
  return `${prefix}${version}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
function getLegacyTextForSlug(slug, siteSettings, staticPages) {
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
function buildLegacyArchiveSnapshot(slug, legacyText, nowIso) {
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
        text: legacyText.slice(0, 4e3)
      }
    ],
    seo: {
      seoTitle: `${slug.toUpperCase()} \u2014 LinkCloud`,
      seoDescription: "Preserved legacy static page record.",
      seoKeywords: slug,
      canonicalUrl: getCmsRouteForSlug(slug),
      noIndex: false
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
    updatedByEmail: "system@localhost.invalid"
  };
}
function blocksToPlainSummary(page) {
  const parts = [];
  if (page.description) parts.push(page.description);
  for (const blk of page.blocks || []) {
    if (blk.heading) parts.push(blk.heading);
    if (blk.text) parts.push(blk.text);
    if (blk.items?.length) parts.push(blk.items.join("\n"));
    if (blk.question || blk.answer) parts.push(`${blk.question || ""}
${blk.answer || ""}`);
    if (blk.steps?.length) {
      parts.push(blk.steps.map((s) => `${s.title}: ${s.description}`).join("\n"));
    }
    if (blk.contactEmail) {
      parts.push(`${blk.contactEmail}${blk.contactNote ? ` \u2014 ${blk.contactNote}` : ""}`);
    }
  }
  return parts.join("\n\n").slice(0, 12e3);
}
async function archiveLegacyIfNeeded(storage, slug, existingVersions, actor, nowIso) {
  const maxExisting = existingVersions.reduce((max, v) => {
    const n = typeof v.version === "number" ? v.version : 0;
    return n > max ? n : max;
  }, 0);
  if (existingVersions.length > 0) {
    return { archived: false, nextVersionStart: maxExisting + 1 };
  }
  const [siteSettings, staticPages] = await Promise.all([
    storage.getDoc("settings/site"),
    storage.getDoc("settings/staticPages")
  ]);
  const legacyText = getLegacyTextForSlug(slug, siteSettings, staticPages);
  if (!legacyText) {
    return { archived: false, nextVersionStart: 1 };
  }
  const versionId = makeVersionId(0, "vlegacy_");
  const legacyDoc = buildLegacyArchiveSnapshot(slug, legacyText, nowIso);
  const versionRecord = {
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
    createdAt: nowIso
  };
  await storage.setDoc(`cms_pages/${slug}/versions/${versionId}`, versionRecord, false);
  return { archived: true, nextVersionStart: 1 };
}
async function syncPublishedToLegacySettings(storage, page, nowIso) {
  const summary = blocksToPlainSummary(page);
  if (page.slug === "about") {
    await storage.setDoc(
      "settings/site",
      {
        aboutTitle: page.title,
        aboutDescription: page.description,
        aboutUsContent: summary,
        updatedAt: nowIso
      },
      true
    );
    return;
  }
  const siteFieldMap = {
    privacy: "privacyPolicyContent",
    terms: "termsContent",
    dmca: "dmcaContent",
    disclaimer: "disclaimerContent"
  };
  const staticFieldMap = {
    privacy: "privacy",
    terms: "terms",
    dmca: "dmca",
    disclaimer: "disclaimer"
  };
  const siteField = siteFieldMap[page.slug];
  const staticField = staticFieldMap[page.slug];
  if (siteField && staticField) {
    await Promise.all([
      storage.setDoc(
        "settings/site",
        {
          [siteField]: summary,
          updatedAt: nowIso
        },
        true
      ),
      storage.setDoc(
        "settings/staticPages",
        {
          [staticField]: summary,
          updatedAt: nowIso
        },
        true
      )
    ]);
  }
}
async function computePageOverview(storage, slug, siteSettings, staticPages) {
  const [draftRaw, publishedRaw, versionsRaw] = await Promise.all([
    storage.getDoc(`cms_drafts/${slug}`),
    storage.getDoc(`cms_pages/${slug}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 100)
  ]);
  const draft = draftRaw && draftRaw.slug === slug ? draftRaw : null;
  const published = publishedRaw && publishedRaw.slug === slug && publishedRaw.status === "published" ? publishedRaw : null;
  const legacyText = getLegacyTextForSlug(slug, siteSettings, staticPages);
  const legacyIncomplete = legacyText ? isIncompleteLegacyText(legacyText) : false;
  const activeDoc = published || draft;
  let health = "missing";
  let isIncompletePlaceholder = false;
  const warnings = [];
  if (published) {
    const check = validateAndNormalizeCmsPageInput(published, {
      requireSubstantiveBlocks: true
    });
    if (!check.valid) {
      health = "incomplete";
      isIncompletePlaceholder = true;
      warnings.push(check.error || "Published page failed structural validation.");
    } else {
      health = "published";
      warnings.push(...detectUnverifiedClaims(published));
    }
  } else if (draft) {
    const check = validateAndNormalizeCmsPageInput(draft, {
      requireSubstantiveBlocks: false
    });
    if (!check.valid) {
      health = "incomplete";
      isIncompletePlaceholder = true;
      warnings.push(check.error || "Draft failed validation.");
    } else {
      health = "draft";
      warnings.push(...detectUnverifiedClaims(draft));
    }
  } else if (legacyText) {
    health = "incomplete";
    isIncompletePlaceholder = legacyIncomplete;
    warnings.push(
      legacyIncomplete ? "Only an incomplete 1-line legacy placeholder exists in settings. Run Auto Seed preview or create a structured CMS draft." : "Legacy text exists in settings, but no structured CMS page has been created yet."
    );
  } else {
    health = "missing";
  }
  return {
    slug,
    route: getCmsRouteForSlug(slug),
    isLegalPage: isLegalCmsSlug(slug),
    health,
    hasDraft: Boolean(draft),
    hasPublished: Boolean(published),
    isIncompletePlaceholder,
    legacyPlaceholderFound: Boolean(legacyText),
    legacyTextPreview: legacyText ? legacyText.slice(0, 140) : null,
    draft,
    published,
    versionCount: activeDoc ? Math.max(versionsRaw.length, activeDoc.version || 0) : versionsRaw.length,
    warnings
  };
}
async function handlePublicGetCmsPage(storage, slugRaw, options) {
  if (options?.includeDrafts === "true" || options?.includeDrafts === true) {
    return {
      status: 403,
      body: {
        success: false,
        error: "Forbidden: Draft content cannot be requested on the public CMS endpoint."
      }
    };
  }
  const isExploreList = options?.list === "explore" || slugRaw === void 0 || slugRaw === null || String(slugRaw).trim() === "";
  if (isExploreList) {
    const docs = await Promise.all(
      CMS_PAGE_SLUGS.map((slug) => storage.getDoc(`cms_pages/${slug}`))
    );
    const pages = docs.filter(
      (doc) => Boolean(
        doc && doc.status === "published" && doc.enabled !== false && doc.publicVisible !== false
      )
    ).map((doc) => {
      const slug = doc.slug;
      return {
        slug,
        route: doc.route || getCmsRouteForSlug(slug),
        title: doc.title,
        subtitle: doc.subtitle || "",
        description: doc.description || "",
        status: "published",
        isLegalPage: Boolean(doc.isLegalPage),
        enabled: true,
        publicVisible: true,
        footerVisible: doc.footerVisible !== false,
        navVisible: doc.navVisible !== void 0 ? Boolean(doc.navVisible) : CMS_PAGE_DEFAULT_NAV_VISIBLE[slug],
        displayOrder: Number.isFinite(Number(doc.displayOrder)) ? Number(doc.displayOrder) : CMS_PAGE_DEFAULT_ORDER[slug],
        lastUpdated: doc.lastUpdated || doc.lastPublishedAt || doc.updatedAt,
        lastPublishedAt: doc.lastPublishedAt || doc.updatedAt,
        seo: doc.seo
      };
    }).sort((a, b) => a.displayOrder - b.displayOrder);
    return {
      status: 200,
      body: {
        success: true,
        pages
      }
    };
  }
  if (!isValidCmsSlug(slugRaw)) {
    return {
      status: 400,
      body: {
        success: false,
        error: `Invalid CMS page slug '${String(slugRaw || "")}'.`
      }
    };
  }
  const publishedDoc = await storage.getDoc(`cms_pages/${slugRaw}`);
  if (publishedDoc && publishedDoc.status === "published" && (publishedDoc.enabled === false || publishedDoc.publicVisible === false)) {
    return {
      status: 200,
      body: {
        success: true,
        published: false,
        disabled: true,
        page: null
      }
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
        page: null
      }
    };
  }
  const page = publishedDoc;
  return {
    status: 200,
    body: {
      success: true,
      published: true,
      disabled: false,
      page: {
        slug: page.slug,
        route: page.route || getCmsRouteForSlug(page.slug),
        title: page.title,
        subtitle: page.subtitle || "",
        description: page.description,
        blocks: Array.isArray(page.blocks) ? page.blocks : [],
        seo: page.seo,
        status: "published",
        isLegalPage: Boolean(page.isLegalPage),
        enabled: page.enabled !== false,
        publicVisible: page.publicVisible !== false,
        footerVisible: page.footerVisible !== false,
        navVisible: page.navVisible !== void 0 ? Boolean(page.navVisible) : CMS_PAGE_DEFAULT_NAV_VISIBLE[page.slug],
        displayOrder: Number.isFinite(Number(page.displayOrder)) ? Number(page.displayOrder) : CMS_PAGE_DEFAULT_ORDER[page.slug],
        lastUpdated: page.lastUpdated || page.lastPublishedAt || page.updatedAt,
        version: page.version,
        updatedAt: page.updatedAt,
        lastPublishedAt: page.lastPublishedAt || page.updatedAt
      }
    }
  };
}
async function handlePublicGetFaqs(storage) {
  const raw = await storage.listCollection("faqs", 500);
  const faqs = raw.filter((item) => item.enabled !== false && item.status !== "draft").sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0)).map((item) => ({
    id: item.id,
    question: item.question,
    answer: item.answer,
    category: item.category || "General",
    enabled: true,
    sortOrder: Number(item.sortOrder) || 0,
    status: item.status || "published"
  }));
  return {
    status: 200,
    body: {
      success: true,
      faqs
    }
  };
}
async function handlePublicGetHelpArticles(storage) {
  const raw = await storage.listCollection("help_articles", 500);
  const articles = raw.filter((item) => item.enabled !== false && item.status !== "draft").sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0)).map((item) => ({
    id: item.id,
    category: item.category || "General",
    title: item.title,
    content: item.content,
    steps: Array.isArray(item.steps) ? item.steps : [],
    enabled: true,
    sortOrder: Number(item.sortOrder) || 0,
    status: item.status || "published",
    views: Number(item.views) || 0,
    icon: item.icon || ""
  }));
  return {
    status: 200,
    body: {
      success: true,
      articles
    }
  };
}
async function handleAdminGetCmsPages(storage, slugRaw) {
  if (slugRaw !== void 0 && slugRaw !== null && slugRaw !== "") {
    if (!isValidCmsSlug(slugRaw)) {
      return {
        status: 400,
        body: { success: false, error: `Invalid CMS slug '${String(slugRaw)}'.` }
      };
    }
    const [siteSettings2, staticPages2] = await Promise.all([
      storage.getDoc("settings/site"),
      storage.getDoc("settings/staticPages")
    ]);
    const overview = await computePageOverview(storage, slugRaw, siteSettings2, staticPages2);
    return {
      status: 200,
      body: {
        success: true,
        page: overview,
        pages: [overview]
      }
    };
  }
  const [siteSettings, staticPages] = await Promise.all([
    storage.getDoc("settings/site"),
    storage.getDoc("settings/staticPages")
  ]);
  const pages = await Promise.all(
    CMS_PAGE_SLUGS.map(
      (slug) => computePageOverview(storage, slug, siteSettings, staticPages)
    )
  );
  return {
    status: 200,
    body: {
      success: true,
      pages,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    }
  };
}
async function handleAdminSaveCmsDraft(storage, actor, body) {
  const validation = validateAndNormalizeCmsPageInput(body, {
    requireSubstantiveBlocks: false
  });
  if (!validation.valid || !validation.normalized) {
    return {
      status: 400,
      body: {
        success: false,
        error: validation.error || "CMS validation failed.",
        fieldErrors: validation.fieldErrors || {}
      }
    };
  }
  const normalized = validation.normalized;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const [existingDraft, existingPublished, existingVersions] = await Promise.all([
    storage.getDoc(`cms_drafts/${normalized.slug}`),
    storage.getDoc(`cms_pages/${normalized.slug}`),
    storage.listCollection(`cms_pages/${normalized.slug}/versions`, 200)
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
  const draftDoc = {
    slug: normalized.slug,
    route: normalized.route,
    title: normalized.title,
    subtitle: normalized.subtitle,
    description: normalized.description,
    blocks: normalized.blocks,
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
    lastPublishedByUid: existingPublished?.lastPublishedByUid || existingDraft?.lastPublishedByUid || null,
    lastPublishedByEmail: existingPublished?.lastPublishedByEmail || existingDraft?.lastPublishedByEmail || null,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email
  };
  const versionId = makeVersionId(nextVersion);
  const versionRecord = {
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
    createdAt: nowIso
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
      timestamp: nowIso
    })
  ]);
  return {
    status: 200,
    body: {
      success: true,
      message: `Draft saved for ${normalized.route} (v${nextVersion}).`,
      draft: draftDoc,
      versionId,
      warnings: detectUnverifiedClaims(draftDoc)
    }
  };
}
async function handleAdminPublishCmsPage(storage, actor, body) {
  if (!body || typeof body !== "object" || !isValidCmsSlug(body.slug)) {
    return {
      status: 400,
      body: { success: false, error: "Valid CMS page slug is required to publish." }
    };
  }
  const slug = body.slug;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const [existingDraft, existingPublished, existingVersions] = await Promise.all([
    storage.getDoc(`cms_drafts/${slug}`),
    storage.getDoc(`cms_pages/${slug}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 200)
  ]);
  const sourcePayload = body.title && Array.isArray(body.blocks) ? body : existingDraft;
  if (!sourcePayload) {
    return {
      status: 404,
      body: {
        success: false,
        error: `No draft content found for '${slug}'. Save a draft before publishing.`
      }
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
        fieldErrors: validation.fieldErrors || {}
      }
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
  const nextVersion = Math.max(
    Number(existingDraft?.version) || 0,
    Number(existingPublished?.version) || 0,
    archiveRes.nextVersionStart - 1
  ) + 1;
  const publishedDoc = {
    slug: normalized.slug,
    route: normalized.route,
    title: normalized.title,
    subtitle: normalized.subtitle,
    description: normalized.description,
    blocks: normalized.blocks,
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
    updatedByEmail: actor.email
  };
  const versionId = makeVersionId(nextVersion);
  const versionRecord = {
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
    createdAt: nowIso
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
      timestamp: nowIso
    })
  ]);
  return {
    status: 200,
    body: {
      success: true,
      message: `Published ${publishedDoc.route} live (v${nextVersion}).`,
      page: publishedDoc,
      versionId,
      warnings: detectUnverifiedClaims(publishedDoc)
    }
  };
}
async function handleAdminUnpublishCmsPage(storage, actor, body) {
  if (!body || typeof body !== "object" || !isValidCmsSlug(body.slug)) {
    return {
      status: 400,
      body: { success: false, error: "Valid CMS page slug is required to unpublish." }
    };
  }
  const slug = body.slug;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const [existingDraft, existingPublished, existingVersions] = await Promise.all([
    storage.getDoc(`cms_drafts/${slug}`),
    storage.getDoc(`cms_pages/${slug}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 200)
  ]);
  const baseDoc = existingDraft || existingPublished;
  if (!baseDoc) {
    return {
      status: 404,
      body: { success: false, error: `CMS page '${slug}' does not exist.` }
    };
  }
  const maxVer = existingVersions.reduce(
    (m, v) => Math.max(m, Number(v.version) || 0),
    Number(baseDoc.version) || 0
  );
  const nextVersion = maxVer + 1;
  const updatedDraft = {
    ...baseDoc,
    slug,
    route: getCmsRouteForSlug(slug),
    status: "draft",
    lastUpdated: nowIso,
    version: nextVersion,
    updatedAt: nowIso,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email
  };
  const versionId = makeVersionId(nextVersion);
  const versionRecord = {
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
    createdAt: nowIso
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
      timestamp: nowIso
    })
  ]);
  return {
    status: 200,
    body: {
      success: true,
      message: `Unpublished ${updatedDraft.route}. Public projection removed; draft & version history preserved.`,
      draft: updatedDraft
    }
  };
}
async function handleAdminDeleteCmsPage(storage, actor, body) {
  const slug = body?.slug;
  if (!isValidCmsSlug(slug)) {
    return {
      status: 400,
      body: { success: false, error: "Valid CMS page slug is required to delete." }
    };
  }
  if (isProtectedCoreCmsSlug(slug)) {
    return {
      status: 403,
      body: {
        success: false,
        protected: true,
        error: `Core Explore & Legal page '${getCmsRouteForSlug(slug)}' is protected and cannot be deleted. Use Unpublish or toggle Public/Footer visibility instead.`
      }
    };
  }
  const [existingDraft, existingPublished, existingVersions] = await Promise.all([
    storage.getDoc(`cms_drafts/${slug}`),
    storage.getDoc(`cms_pages/${slug}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 200)
  ]);
  if (!existingDraft && !existingPublished) {
    return {
      status: 404,
      body: { success: false, error: `CMS page '${slug}' has no draft or published record.` }
    };
  }
  const isPublished = existingPublished?.status === "published";
  if (isPublished && body?.confirmDeletePublished !== true) {
    return {
      status: 409,
      body: {
        success: false,
        requiresConfirmation: true,
        error: "Cannot delete a currently published CMS page without explicit confirmation (confirmDeletePublished: true). Consider unpublishing first."
      }
    };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const baseDoc = existingDraft || existingPublished;
  const maxVer = existingVersions.reduce(
    (m, v) => Math.max(m, Number(v.version) || 0),
    Number(baseDoc.version) || 0
  );
  const archiveVer = maxVer + 1;
  const versionId = makeVersionId(archiveVer, "vdel_");
  const versionRecord = {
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
    createdAt: nowIso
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
      timestamp: nowIso
    })
  ]);
  return {
    status: 200,
    body: {
      success: true,
      message: `Deleted CMS page '${slug}'. A recoverable snapshot (v${archiveVer}) remains in version history.`,
      archivedVersionId: versionId
    }
  };
}
async function handleAdminGetCmsVersions(storage, slugRaw) {
  if (!isValidCmsSlug(slugRaw)) {
    return {
      status: 400,
      body: { success: false, error: `Invalid CMS slug '${String(slugRaw || "")}'.` }
    };
  }
  const rawVersions = await storage.listCollection(`cms_pages/${slugRaw}/versions`, 200);
  const versions = rawVersions.map((v) => ({ ...v, versionId: v.versionId || v.id })).sort((a, b) => {
    const vDiff = (Number(b.version) || 0) - (Number(a.version) || 0);
    if (vDiff !== 0) return vDiff;
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  });
  return {
    status: 200,
    body: {
      success: true,
      slug: slugRaw,
      versions
    }
  };
}
async function handleAdminRestoreCmsVersion(storage, actor, body) {
  const slug = body?.slug;
  const versionId = typeof body?.versionId === "string" ? body.versionId.trim() : "";
  if (!isValidCmsSlug(slug)) {
    return { status: 400, body: { success: false, error: "Valid CMS slug is required." } };
  }
  if (!versionId) {
    return { status: 400, body: { success: false, error: "versionId is required." } };
  }
  if (body?.confirmRestore !== true) {
    return {
      status: 400,
      body: {
        success: false,
        requiresConfirmation: true,
        error: "Explicit confirmation (confirmRestore: true) is required to restore a historical version."
      }
    };
  }
  const [targetVersion, existingVersions, existingPublished] = await Promise.all([
    storage.getDoc(`cms_pages/${slug}/versions/${versionId}`),
    storage.listCollection(`cms_pages/${slug}/versions`, 200),
    storage.getDoc(`cms_pages/${slug}`)
  ]);
  if (!targetVersion || !targetVersion.snapshot) {
    return {
      status: 404,
      body: { success: false, error: `Revision '${versionId}' not found for '${slug}'.` }
    };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const maxVer = existingVersions.reduce(
    (m, v) => Math.max(m, Number(v.version) || 0),
    0
  );
  const nextVersion = maxVer + 1;
  const snap = targetVersion.snapshot;
  const restoredDraft = {
    ...snap,
    slug,
    route: getCmsRouteForSlug(slug),
    status: existingPublished?.status === "published" ? "published" : "draft",
    enabled: snap.enabled !== false,
    publicVisible: snap.publicVisible !== false,
    footerVisible: snap.footerVisible !== false,
    navVisible: snap.navVisible !== void 0 ? Boolean(snap.navVisible) : CMS_PAGE_DEFAULT_NAV_VISIBLE[slug],
    displayOrder: Number.isFinite(Number(snap.displayOrder)) ? Number(snap.displayOrder) : CMS_PAGE_DEFAULT_ORDER[slug],
    lastUpdated: nowIso,
    version: nextVersion,
    updatedAt: nowIso,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
    lastPublishedAt: existingPublished?.lastPublishedAt || null,
    lastPublishedByUid: existingPublished?.lastPublishedByUid || null,
    lastPublishedByEmail: existingPublished?.lastPublishedByEmail || null
  };
  const newVersionId = makeVersionId(nextVersion);
  const newVersionRecord = {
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
    createdAt: nowIso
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
      timestamp: nowIso
    })
  ]);
  return {
    status: 200,
    body: {
      success: true,
      message: `Restored v${targetVersion.version} into draft v${nextVersion} for review.`,
      draft: restoredDraft,
      versionId: newVersionId
    }
  };
}
async function handleAdminCmsAutoSeed(storage, actor, body) {
  const dryRun = body?.dryRun !== false;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const [siteSettings, staticPages] = await Promise.all([
    storage.getDoc("settings/site"),
    storage.getDoc("settings/staticPages")
  ]);
  const supportEmail = siteSettings?.supportEmail || siteSettings?.officialContactEmail || siteSettings?.contactEmail || "";
  const plan = [];
  let createdCount = 0;
  let skippedCount = 0;
  let archivedLegacyCount = 0;
  for (const slug of CMS_PAGE_SLUGS) {
    const [existingDraft, existingPublished, existingVersions] = await Promise.all([
      storage.getDoc(`cms_drafts/${slug}`),
      storage.getDoc(`cms_pages/${slug}`),
      storage.listCollection(`cms_pages/${slug}/versions`, 50)
    ]);
    const legacyText = getLegacyTextForSlug(slug, siteSettings, staticPages);
    const hasExistingCms = Boolean(existingDraft || existingPublished);
    if (hasExistingCms) {
      skippedCount++;
      plan.push({
        slug,
        route: getCmsRouteForSlug(slug),
        action: "skip_existing",
        reason: existingPublished ? "Existing published CMS page preserved (never overwritten)." : "Existing CMS draft preserved (never overwritten).",
        legacyPlaceholderFound: Boolean(legacyText),
        willAutoPublish: false
      });
      continue;
    }
    plan.push({
      slug,
      route: getCmsRouteForSlug(slug),
      action: "create_draft",
      reason: isLegalCmsSlug(slug) ? "Missing CMS record; will create un-published legal draft (never auto-published)." : "Missing CMS record; will create structured draft for Webmaster review.",
      legacyPlaceholderFound: Boolean(legacyText),
      willAutoPublish: false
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
      templateDoc.status = "draft";
      const versionId = makeVersionId(templateDoc.version, "vseed_");
      const versionRecord = {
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
        createdAt: nowIso
      };
      await Promise.all([
        storage.setDoc(`cms_drafts/${slug}`, templateDoc, false),
        storage.setDoc(`cms_pages/${slug}/versions/${versionId}`, versionRecord, false)
      ]);
      createdCount++;
    }
  }
  let starterFaqsCreated = 0;
  let starterHelpArticlesCreated = 0;
  const [existingFaqs, existingHelpArticles] = await Promise.all([
    storage.listCollection("faqs", 5),
    storage.listCollection("help_articles", 5)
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
            updatedBy: actor.uid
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
            updatedBy: actor.uid
          },
          false
        );
      })
    );
    starterHelpArticlesCreated = starterArticles.length;
  }
  await storage.addAuditLog({
    action: dryRun ? "CMS Auto Seed Preview" : "CMS Auto Seed Executed",
    details: dryRun ? `Dry-run Auto Seed evaluated 7 CMS pages (${plan.filter((p) => p.action === "create_draft").length} eligible drafts, ${skippedCount} preserved)` : `Executed Auto Seed: created ${createdCount} missing page drafts, ${starterFaqsCreated} starter FAQ drafts, ${starterHelpArticlesCreated} starter Help drafts, preserved ${skippedCount} existing pages, archived ${archivedLegacyCount} legacy placeholders`,
    adminEmail: actor.email,
    adminUid: actor.uid,
    actorEmail: actor.email,
    actorUid: actor.uid,
    target: "cms_drafts",
    outcome: dryRun ? "dry_run" : "success",
    createdAt: nowIso,
    timestamp: nowIso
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
      timestamp: nowIso
    }
  };
}
async function handleAdminCmsRefresh(storage, actor) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const [siteSettings, staticPages, faqs, helpArticles] = await Promise.all([
    storage.getDoc("settings/site"),
    storage.getDoc("settings/staticPages"),
    storage.listCollection("faqs", 500),
    storage.listCollection("help_articles", 500)
  ]);
  const pages = await Promise.all(
    CMS_PAGE_SLUGS.map(
      (slug) => computePageOverview(storage, slug, siteSettings, staticPages)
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
    ).length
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
    timestamp: nowIso
  });
  return {
    status: 200,
    body: {
      success: true,
      pages,
      summary,
      timestamp: nowIso
    }
  };
}
async function handleAdminListFaqs(storage) {
  const raw = await storage.listCollection("faqs", 500);
  const faqs = raw.map((item) => ({
    ...item,
    id: item.id,
    enabled: item.enabled !== false,
    sortOrder: Number(item.sortOrder) || 0,
    status: item.status || "published"
  })).sort((a, b) => a.sortOrder - b.sortOrder);
  return { status: 200, body: { success: true, faqs } };
}
async function handleAdminCreateFaq(storage, actor, body) {
  const existingRaw = await storage.listCollection("faqs", 500);
  const existing = existingRaw.map((d) => d);
  const check = validateFaqPayload(body, existing);
  if (!check.valid || !check.cleaned) {
    return {
      status: check.isDuplicate ? 409 : 400,
      body: { success: false, error: check.error }
    };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const id = `faq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const faqDoc = {
    id,
    ...check.cleaned,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: actor.uid,
    updatedBy: actor.uid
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
      timestamp: nowIso
    })
  ]);
  return {
    status: 201,
    body: { success: true, id, faq: faqDoc, message: "FAQ created successfully." }
  };
}
async function handleAdminUpdateFaq(storage, actor, body) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  if (Array.isArray(body?.reorder)) {
    const updates = body.reorder.filter(
      (r) => typeof r?.id === "string" && Number.isFinite(Number(r?.sortOrder))
    );
    if (updates.length === 0) {
      return { status: 400, body: { success: false, error: "Valid reorder items required." } };
    }
    await Promise.all(
      updates.map(
        (u) => storage.setDoc(
          `faqs/${u.id}`,
          {
            sortOrder: Math.max(0, Math.floor(Number(u.sortOrder))),
            updatedAt: nowIso,
            updatedBy: actor.uid
          },
          true
        )
      )
    );
    await storage.addAuditLog({
      action: "FAQ Updated",
      details: `Reordered ${updates.length} FAQ items`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: "faqs",
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso
    });
    return { status: 200, body: { success: true, message: "FAQ order updated." } };
  }
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (!id) {
    return { status: 400, body: { success: false, error: "FAQ ID is required." } };
  }
  const existing = await storage.getDoc(`faqs/${id}`);
  if (!existing) {
    return { status: 404, body: { success: false, error: "FAQ item not found." } };
  }
  const mergedInput = {
    question: body.question !== void 0 ? body.question : existing.question,
    answer: body.answer !== void 0 ? body.answer : existing.answer,
    category: body.category !== void 0 ? body.category : existing.category,
    sortOrder: body.sortOrder !== void 0 ? body.sortOrder : existing.sortOrder,
    enabled: body.enabled !== void 0 ? body.enabled : existing.enabled,
    status: body.status !== void 0 ? body.status : existing.status
  };
  const allFaqs = await storage.listCollection("faqs", 500);
  const check = validateFaqPayload(mergedInput, allFaqs, id);
  if (!check.valid || !check.cleaned) {
    return {
      status: check.isDuplicate ? 409 : 400,
      body: { success: false, error: check.error }
    };
  }
  const updatedDoc = {
    ...check.cleaned,
    updatedAt: nowIso,
    updatedBy: actor.uid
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
      timestamp: nowIso
    })
  ]);
  return {
    status: 200,
    body: {
      success: true,
      faq: { id, ...updatedDoc },
      message: "FAQ updated successfully."
    }
  };
}
async function handleAdminDeleteFaq(storage, actor, idRaw) {
  const id = typeof idRaw === "string" ? idRaw.trim() : "";
  if (!id) {
    return { status: 400, body: { success: false, error: "FAQ ID is required." } };
  }
  const existing = await storage.getDoc(`faqs/${id}`);
  if (!existing) {
    return { status: 404, body: { success: false, error: "FAQ item not found." } };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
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
      timestamp: nowIso
    })
  ]);
  return { status: 200, body: { success: true, message: "FAQ deleted successfully." } };
}
async function handleAdminListHelpArticles(storage) {
  const raw = await storage.listCollection("help_articles", 500);
  const articles = raw.map((item) => ({
    ...item,
    id: item.id,
    steps: Array.isArray(item.steps) ? item.steps : [],
    enabled: item.enabled !== false,
    sortOrder: Number(item.sortOrder) || 0,
    status: item.status || "published"
  })).sort((a, b) => a.sortOrder - b.sortOrder);
  return { status: 200, body: { success: true, articles } };
}
async function handleAdminCreateHelpArticle(storage, actor, body) {
  const existing = await storage.listCollection("help_articles", 500);
  const check = validateHelpArticlePayload(body, existing.length);
  if (!check.valid || !check.cleaned) {
    return { status: 400, body: { success: false, error: check.error } };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const id = `help_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const docData = {
    id,
    ...check.cleaned,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: actor.uid,
    updatedBy: actor.uid
  };
  await Promise.all([
    storage.setDoc(`help_articles/${id}`, docData, false),
    storage.addAuditLog({
      action: "Help Article Created",
      details: `Created Help Article "${docData.title.slice(0, 80)}" [${docData.category}]`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `help_articles/${id}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso
    })
  ]);
  return {
    status: 201,
    body: {
      success: true,
      id,
      article: docData,
      message: "Help article created successfully."
    }
  };
}
async function handleAdminUpdateHelpArticle(storage, actor, body) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  if (Array.isArray(body?.reorder)) {
    const updates = body.reorder.filter(
      (r) => typeof r?.id === "string" && Number.isFinite(Number(r?.sortOrder))
    );
    if (updates.length === 0) {
      return { status: 400, body: { success: false, error: "Valid reorder items required." } };
    }
    await Promise.all(
      updates.map(
        (u) => storage.setDoc(
          `help_articles/${u.id}`,
          {
            sortOrder: Math.max(0, Math.floor(Number(u.sortOrder))),
            updatedAt: nowIso,
            updatedBy: actor.uid
          },
          true
        )
      )
    );
    await storage.addAuditLog({
      action: "Help Article Updated",
      details: `Reordered ${updates.length} Help Center articles`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: "help_articles",
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso
    });
    return { status: 200, body: { success: true, message: "Help article order updated." } };
  }
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (!id) {
    return { status: 400, body: { success: false, error: "Help Article ID is required." } };
  }
  const existing = await storage.getDoc(`help_articles/${id}`);
  if (!existing) {
    return { status: 404, body: { success: false, error: "Help article not found." } };
  }
  const mergedInput = {
    title: body.title !== void 0 ? body.title : existing.title,
    category: body.category !== void 0 ? body.category : existing.category,
    content: body.content !== void 0 ? body.content : existing.content,
    steps: body.steps !== void 0 ? body.steps : existing.steps,
    enabled: body.enabled !== void 0 ? body.enabled : existing.enabled,
    sortOrder: body.sortOrder !== void 0 ? body.sortOrder : existing.sortOrder,
    status: body.status !== void 0 ? body.status : existing.status,
    views: body.views !== void 0 ? body.views : existing.views,
    icon: body.icon !== void 0 ? body.icon : existing.icon
  };
  const check = validateHelpArticlePayload(mergedInput);
  if (!check.valid || !check.cleaned) {
    return { status: 400, body: { success: false, error: check.error } };
  }
  const updateDoc = {
    ...check.cleaned,
    updatedAt: nowIso,
    updatedBy: actor.uid
  };
  await Promise.all([
    storage.setDoc(`help_articles/${id}`, updateDoc, true),
    storage.addAuditLog({
      action: "Help Article Updated",
      details: `Updated Help Article "${updateDoc.title.slice(0, 80)}" (status: ${updateDoc.status}, enabled: ${updateDoc.enabled})`,
      adminEmail: actor.email,
      adminUid: actor.uid,
      actorEmail: actor.email,
      actorUid: actor.uid,
      target: `help_articles/${id}`,
      outcome: "success",
      createdAt: nowIso,
      timestamp: nowIso
    })
  ]);
  return {
    status: 200,
    body: {
      success: true,
      article: { id, ...updateDoc },
      message: "Help article updated successfully."
    }
  };
}
async function handleAdminDeleteHelpArticle(storage, actor, idRaw) {
  const id = typeof idRaw === "string" ? idRaw.trim() : "";
  if (!id) {
    return { status: 400, body: { success: false, error: "Help Article ID is required." } };
  }
  const existing = await storage.getDoc(`help_articles/${id}`);
  if (!existing) {
    return { status: 404, body: { success: false, error: "Help article not found." } };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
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
      timestamp: nowIso
    })
  ]);
  return {
    status: 200,
    body: { success: true, message: "Help article deleted successfully." }
  };
}

// artifacts/linkcloud/src/server/cms-api.ts
function sendJson(res, data, status = 200) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.end(JSON.stringify(data));
}
function sendCmsError(res, err, fallbackMessage) {
  const code = Number(err?.code);
  const msg = String(err?.message || err || "");
  const isQuota = code === 8 || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("Quota exceeded");
  if (isQuota) {
    return sendJson(
      res,
      {
        success: false,
        error: "Firestore daily quota exceeded. Daily quota resets tomorrow; please try again later or check your Firebase Spark/Blaze plan."
      },
      503
    );
  }
  return sendJson(res, { success: false, error: err?.message || fallbackMessage }, 500);
}
function parseBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve(null);
      }
    });
  });
}
function parseQuery(req) {
  const rawUrl = req.url || "/";
  const idx = rawUrl.indexOf("?");
  return new URLSearchParams(idx >= 0 ? rawUrl.slice(idx + 1) : "");
}
function createFirebaseAdminCmsAdapter() {
  const app = getFirebaseAdminApp();
  if (!app) return null;
  const firestore = (0, import_firestore3.getFirestore)(app);
  return {
    async getDoc(path) {
      const snap = await firestore.doc(path).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...snap.data() || {} };
    },
    async setDoc(path, data, merge = true) {
      if (merge) {
        await firestore.doc(path).set(data, { merge: true });
      } else {
        await firestore.doc(path).set(data);
      }
    },
    async deleteDoc(path) {
      await firestore.doc(path).delete();
    },
    async listCollection(collectionPath, limitCount = 200) {
      const snap = await firestore.collection(collectionPath).limit(limitCount).get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() || {} }));
    },
    async addAuditLog(entry) {
      await firestore.collection("audit_logs").add(entry);
    }
  };
}
function createCmsNodeHandlers(deps) {
  const resolveStorage = deps?.getStorage || createFirebaseAdminCmsAdapter;
  const verifyAuth = deps?.verifyWebmaster || verifyWebmasterToken;
  async function requireAdmin(req, res) {
    const authResult = await verifyAuth(req);
    if (!authResult.valid) {
      sendJson(
        res,
        { success: false, error: authResult.error || "Unauthorized" },
        authResult.statusCode || 401
      );
      return null;
    }
    const storage = resolveStorage();
    if (!storage) {
      sendJson(
        res,
        { success: false, error: "Firestore Admin service unavailable." },
        503
      );
      return null;
    }
    return {
      actor: {
        uid: authResult.uid || "webmaster",
        email: authResult.email || "webmaster@localhost.invalid"
      },
      storage
    };
  }
  return {
    async handlePublicCmsPagesGet(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const storage = resolveStorage();
      if (!storage) {
        return sendJson(res, { success: false, error: "CMS storage unavailable." }, 503);
      }
      try {
        const params = parseQuery(req);
        const result = await handlePublicGetCmsPage(storage, params.get("slug"), {
          includeDrafts: params.get("includeDrafts"),
          list: params.get("list")
        });
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "CMS read failed");
      }
    },
    async handlePublicFaqsGet(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const storage = resolveStorage();
      if (!storage) {
        return sendJson(res, { success: false, error: "FAQ storage unavailable." }, 503);
      }
      try {
        const result = await handlePublicGetFaqs(storage);
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to load FAQs");
      }
    },
    async handlePublicHelpArticlesGet(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const storage = resolveStorage();
      if (!storage) {
        return sendJson(res, { success: false, error: "Help storage unavailable." }, 503);
      }
      try {
        const result = await handlePublicGetHelpArticles(storage);
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to load Help Center articles");
      }
    },
    async handleAdminCmsPagesGet(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        const params = parseQuery(req);
        const result = await handleAdminGetCmsPages(ctx.storage, params.get("slug"));
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to load CMS pages");
      }
    },
    async handleAdminCmsDraftSave(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "PUT" && req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use PUT or POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req);
      if (!body) {
        return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
      }
      try {
        const result = await handleAdminSaveCmsDraft(ctx.storage, ctx.actor, body);
        if (result.status >= 200 && result.status < 300) invalidateNodeSeoCaches();
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to save draft");
      }
    },
    async handleAdminCmsPublish(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req);
      if (!body) {
        return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
      }
      try {
        const result = await handleAdminPublishCmsPage(ctx.storage, ctx.actor, body);
        if (result.status >= 200 && result.status < 300) invalidateNodeSeoCaches();
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to publish page");
      }
    },
    async handleAdminCmsUnpublish(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req);
      if (!body) {
        return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
      }
      try {
        const result = await handleAdminUnpublishCmsPage(ctx.storage, ctx.actor, body);
        if (result.status >= 200 && result.status < 300) invalidateNodeSeoCaches();
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to unpublish page");
      }
    },
    async handleAdminCmsDelete(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "DELETE" && req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use DELETE or POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const params = parseQuery(req);
      const body = await parseBody(req) || {};
      const slug = body.slug || params.get("slug");
      const confirmDeletePublished = body.confirmDeletePublished === true || params.get("confirmDeletePublished") === "true";
      try {
        const result = await handleAdminDeleteCmsPage(ctx.storage, ctx.actor, {
          slug,
          confirmDeletePublished
        });
        if (result.status >= 200 && result.status < 300) invalidateNodeSeoCaches();
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to delete page");
      }
    },
    async handleAdminCmsVersions(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        const params = parseQuery(req);
        const result = await handleAdminGetCmsVersions(ctx.storage, params.get("slug"));
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to load versions");
      }
    },
    async handleAdminCmsRestore(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req);
      if (!body) {
        return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
      }
      try {
        const result = await handleAdminRestoreCmsVersion(ctx.storage, ctx.actor, body);
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Failed to restore version");
      }
    },
    async handleAdminCmsSeed(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req) || {};
      try {
        const result = await handleAdminCmsAutoSeed(ctx.storage, ctx.actor, body);
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Auto Seed failed");
      }
    },
    async handleAdminCmsRefresh(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST" && req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST or GET." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        const result = await handleAdminCmsRefresh(ctx.storage, ctx.actor);
        return sendJson(res, result.body, result.status);
      } catch (err) {
        return sendCmsError(res, err, "Refresh failed");
      }
    },
    async handleAdminFaqs(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        if (req.method === "GET") {
          const result = await handleAdminListFaqs(ctx.storage);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "POST") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
          const result = await handleAdminCreateFaq(ctx.storage, ctx.actor, body);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "PUT" || req.method === "PATCH") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
          const result = await handleAdminUpdateFaq(ctx.storage, ctx.actor, body);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "DELETE") {
          const params = parseQuery(req);
          const body = await parseBody(req) || {};
          const id = params.get("id") || body.id;
          const result = await handleAdminDeleteFaq(ctx.storage, ctx.actor, id);
          return sendJson(res, result.body, result.status);
        }
        return sendJson(res, { success: false, error: "Method not allowed." }, 405);
      } catch (err) {
        return sendCmsError(res, err, "FAQ request failed");
      }
    },
    async handleAdminHelpArticles(req, res) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        if (req.method === "GET") {
          const result = await handleAdminListHelpArticles(ctx.storage);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "POST") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
          const result = await handleAdminCreateHelpArticle(ctx.storage, ctx.actor, body);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "PUT" || req.method === "PATCH") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
          const result = await handleAdminUpdateHelpArticle(ctx.storage, ctx.actor, body);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "DELETE") {
          const params = parseQuery(req);
          const body = await parseBody(req) || {};
          const id = params.get("id") || body.id;
          const result = await handleAdminDeleteHelpArticle(ctx.storage, ctx.actor, id);
          return sendJson(res, result.body, result.status);
        }
        return sendJson(res, { success: false, error: "Method not allowed." }, 405);
      } catch (err) {
        return sendCmsError(res, err, "Help article request failed");
      }
    }
  };
}
var defaultHandlers = createCmsNodeHandlers();
var handlePublicCmsPagesGetRequest = defaultHandlers.handlePublicCmsPagesGet;
var handlePublicFaqsGetRequest = defaultHandlers.handlePublicFaqsGet;
var handlePublicHelpArticlesGetRequest = defaultHandlers.handlePublicHelpArticlesGet;
var handleAdminCmsPagesGetRequest = defaultHandlers.handleAdminCmsPagesGet;
var handleAdminCmsDraftSaveRequest = defaultHandlers.handleAdminCmsDraftSave;
var handleAdminCmsPublishRequest = defaultHandlers.handleAdminCmsPublish;
var handleAdminCmsUnpublishRequest = defaultHandlers.handleAdminCmsUnpublish;
var handleAdminCmsDeleteRequest = defaultHandlers.handleAdminCmsDelete;
var handleAdminCmsVersionsRequest = defaultHandlers.handleAdminCmsVersions;
var handleAdminCmsRestoreRequest = defaultHandlers.handleAdminCmsRestore;
var handleAdminCmsSeedRequest = defaultHandlers.handleAdminCmsSeed;
var handleAdminCmsRefreshRequest = defaultHandlers.handleAdminCmsRefresh;
var handleAdminFaqsRequest = defaultHandlers.handleAdminFaqs;
var handleAdminHelpArticlesRequest = defaultHandlers.handleAdminHelpArticles;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildDynamicRobotsResult,
  buildDynamicRobotsTxt,
  buildDynamicSitemapResult,
  buildDynamicSitemapXml,
  buildStaticRobotsResult,
  createCmsNodeHandlers,
  createFirebaseAdminCmsAdapter,
  handleAdminCmsDeleteRequest,
  handleAdminCmsDraftSaveRequest,
  handleAdminCmsPagesGetRequest,
  handleAdminCmsPublishRequest,
  handleAdminCmsRefreshRequest,
  handleAdminCmsRestoreRequest,
  handleAdminCmsSeedRequest,
  handleAdminCmsUnpublishRequest,
  handleAdminCmsVersionsRequest,
  handleAdminFaqsRequest,
  handleAdminHelpArticlesRequest,
  handleDynamicRobotsRequest,
  handleDynamicSitemapRequest,
  handlePublicCmsPagesGetRequest,
  handlePublicFaqsGetRequest,
  handlePublicHelpArticlesGetRequest,
  invalidateNodeSeoCaches,
  isCompleteValidSitemapResult,
  resetNodeSeoCachesForTests,
  resolveDynamicSeoOrigin
});
