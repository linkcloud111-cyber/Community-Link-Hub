/**
 * Client-Side Cloudinary Media Helper (₹0 Signed-Only Mode)
 * - ZERO Firebase Storage fallback.
 * - Requests short-lived SHA-1 upload signature from `/api/media/sign` (server-side secret).
 * - Uploads image directly Browser -> Cloudinary (zero bytes proxied through CF Worker).
 * - Supports ownership-checked deletion via `/api/media/delete`.
 */

import { auth } from "./firebase";

export type ClientMediaKind = "avatar" | "group_logo" | "site_asset";

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
export const MAX_AVATAR_SIZE_BYTES = 1 * 1024 * 1024; // 1 MB (per authoritative spec)
export const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_FILE_SIZE_BYTES = MAX_LOGO_SIZE_BYTES; // Default backwards-compatible constant (2 MB)

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  visitorTurnstileGrant?: string;
}

export interface UploadMediaOptions {
  kind?: ClientMediaKind;
  cloudinarySettings?: {
    enabled?: boolean;
    uploadsPaused?: boolean;
    uploadsPausedReason?: string;
    cloudName?: string;
    maxFileSizeMb?: number;
  } | null;
  turnstileToken?: string;
}

/**
 * Validates file format, corruption, and size strictly on the client before signing.
 */
export function validateImageFile(
  file: File | null | undefined,
  opts?: { maxBytes?: number; kind?: ClientMediaKind }
): { valid: boolean; error?: string } {
  if (!file) {
    return { valid: false, error: "No file provided." };
  }
  if (file.size === 0) {
    return { valid: false, error: "File appears to be corrupted or empty." };
  }
  const limit =
    opts?.maxBytes ??
    (opts?.kind === "avatar" ? MAX_AVATAR_SIZE_BYTES : MAX_FILE_SIZE_BYTES);
  if (file.size > limit) {
    const label = limit === MAX_AVATAR_SIZE_BYTES ? "1 MB" : `${Math.round((limit / (1024 * 1024)) * 10) / 10} MB`;
    return { valid: false, error: `File size exceeds the maximum limit of ${label}.` };
  }
  if (!ALLOWED_IMAGE_TYPES.includes((file.type || "").toLowerCase())) {
    return {
      valid: false,
      error: "Unsupported format. Only JPG, JPEG, PNG, and WEBP images are allowed.",
    };
  }
  return { valid: true };
}

export interface CloudinaryTransformOptions {
  width?: number;
  height?: number;
  mode?: "limit" | "fill" | "fit";
  quality?: string | number;
  format?: string;
}

const CLOUDINARY_TRANSFORM_SEG_RE =
  /^(?:[a-z]{1,3}_[^/]+)(?:,[a-z]{1,3}_[^/]+)*$/i;

function splitCloudinaryUploadUrl(url: string): {
  prefix: string;
  versionAndRest: string;
} | null {
  if (!url || typeof url !== "string" || !url.includes("cloudinary.com")) return null;
  const uploadIdx = url.indexOf("/upload/");
  if (uploadIdx === -1) return null;
  const prefix = url.slice(0, uploadIdx + 8);
  const tail = url.slice(uploadIdx + 8);
  const segments = tail.split("/").filter(Boolean);
  let start = 0;
  while (start < segments.length) {
    const seg = segments[start];
    if (/^v\d+$/.test(seg)) break;
    if (
      seg.includes(",") ||
      (CLOUDINARY_TRANSFORM_SEG_RE.test(seg) &&
        /^(c|w|h|q|f|g|e|l|u|o|r|a|b|t|dpr|ar|fl)_/.test(seg))
    ) {
      start++;
      continue;
    }
    break;
  }
  const versionAndRest = segments.slice(start).join("/");
  if (!versionAndRest) return null;
  return { prefix, versionAndRest };
}

/**
 * Transforms a Cloudinary delivery URL cleanly (replacing any previous delivery
 * transform segment while preserving stored originals and version tags).
 */
export function getOptimizedCloudinaryUrl(
  url: string,
  width = 800,
  quality: string | number = "auto",
  options?: Omit<CloudinaryTransformOptions, "width" | "quality">
): string {
  if (!url || typeof url !== "string") return url;
  const parts = splitCloudinaryUploadUrl(url);
  if (!parts) return url;

  const mode = options?.mode || "limit";
  const format = options?.format || "auto";
  const safeW = Math.max(16, Math.round(width));
  const transforms = [`c_${mode}`, `w_${safeW}`];
  if (options?.height && options.height > 0) {
    transforms.push(`h_${Math.round(options.height)}`);
    if (mode === "fill") transforms.push("g_auto");
  }
  transforms.push(`q_${quality}`, `f_${format}`);
  return `${parts.prefix}${transforms.join(",")}/${parts.versionAndRest}`;
}

export interface ResponsiveCloudinaryImageProps {
  src: string;
  srcSet?: string;
  sizes?: string;
  width: number;
  height: number;
}

/**
 * Builds responsive `src`, `srcSet` (1x and 2x displayed dimensions), `sizes`,
 * `width`, and `height` for Cloudinary images using `c_fill`, `f_auto`, `q_auto`.
 * Non-Cloudinary URLs are returned unchanged with explicit dimensions.
 */
export function buildResponsiveCloudinaryImageProps(
  url: string,
  displayWidth: number,
  displayHeight = displayWidth,
  options?: { mode?: "fill" | "limit" | "fit"; sizes?: string }
): ResponsiveCloudinaryImageProps {
  const safeW = Math.max(16, Math.round(displayWidth));
  const safeH = Math.max(16, Math.round(displayHeight));
  const mode = options?.mode || "fill";
  const parts = splitCloudinaryUploadUrl(url);
  if (!parts) {
    return { src: url, width: safeW, height: safeH };
  }
  const url1x = getOptimizedCloudinaryUrl(url, safeW, "auto", {
    mode,
    height: mode === "fill" ? safeH : undefined,
  });
  const url2x = getOptimizedCloudinaryUrl(url, safeW * 2, "auto", {
    mode,
    height: mode === "fill" ? safeH * 2 : undefined,
  });
  return {
    src: url2x,
    srcSet: `${url1x} 1x, ${url2x} 2x`,
    sizes: options?.sizes || `${safeW}px`,
    width: safeW,
    height: safeH,
  };
}

/**
 * Extracts a managed Cloudinary public_id (e.g. `linkcloud/avatars/uid/avatar_...`) from a URL or ID.
 */
export function extractCloudinaryPublicId(urlOrId: string | undefined | null): string {
  if (!urlOrId || typeof urlOrId !== "string") return "";
  const raw = urlOrId.trim();
  if (!raw) return "";
  if (raw.startsWith("linkcloud/") && !raw.includes("://")) {
    return raw.replace(/\.[a-z0-9]+$/i, "");
  }
  if (!raw.includes("res.cloudinary.com")) return "";
  const marker = "/upload/";
  const idx = raw.indexOf(marker);
  if (idx === -1) return "";
  let tail = raw.slice(idx + marker.length);
  const qIdx = tail.indexOf("?");
  if (qIdx >= 0) tail = tail.slice(0, qIdx);
  const hashIdx = tail.indexOf("#");
  if (hashIdx >= 0) tail = tail.slice(0, hashIdx);

  const segments = tail.split("/").filter(Boolean);
  let start = 0;
  while (start < segments.length) {
    const seg = segments[start];
    if (/^v\d+$/.test(seg)) {
      start++;
      break;
    }
    if (seg.includes(",") || /^(c|w|h|q|f|g|e|l|u|o|r|a|b|t|dpr|ar|fl)_/.test(seg)) {
      start++;
      continue;
    }
    break;
  }
  const rest = segments.slice(start).join("/");
  if (!rest) return "";
  return decodeURIComponent(rest).replace(/\.[a-z0-9]{2,5}$/i, "");
}

/**
 * Signed direct upload to Cloudinary. Fails closed with a clear message if paused/disabled/unconfigured.
 * Returns `{ url, publicId, visitorTurnstileGrant? }`.
 */
export async function uploadMediaToCloudinary(
  file: File,
  options: UploadMediaOptions = {}
): Promise<CloudinaryUploadResult> {
  const kind: ClientMediaKind = options.kind || "group_logo";
  const cs = options.cloudinarySettings;

  if (cs?.uploadsPaused === true) {
    throw new Error(
      cs.uploadsPausedReason ||
        "Image uploads are temporarily paused to protect free-tier media quota."
    );
  }
  if (cs?.enabled === false) {
    throw new Error("Image uploads are currently disabled by the Webmaster.");
  }

  const configuredMaxBytes =
    kind === "avatar"
      ? MAX_AVATAR_SIZE_BYTES
      : cs?.maxFileSizeMb && cs.maxFileSizeMb > 0 && cs.maxFileSizeMb <= 2
        ? Math.round(cs.maxFileSizeMb * 1024 * 1024)
        : MAX_LOGO_SIZE_BYTES;

  const validation = validateImageFile(file, { kind, maxBytes: configuredMaxBytes });
  if (!validation.valid) {
    throw new Error(validation.error || "Invalid image file.");
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const currentUser = auth?.currentUser;
  if (currentUser && typeof currentUser.getIdToken === "function") {
    const token = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }

  const signRes = await fetch("/api/media/sign", {
    method: "POST",
    headers,
    body: JSON.stringify({
      kind,
      contentType: file.type,
      fileSize: file.size,
      ...(options.turnstileToken ? { turnstileToken: options.turnstileToken } : {}),
    }),
  });

  const signData: any = await signRes.json().catch(() => ({}));
  if (!signRes.ok || !signData?.signature || !signData?.cloudName || !signData?.apiKey) {
    const err = new Error(
      signData?.error || "Image upload is temporarily unavailable. Please try again later."
    ) as Error & { code?: string; status?: number };
    err.code = signData?.code;
    err.status = signRes.status;
    throw err;
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", String(signData.apiKey));
  formData.append("timestamp", String(signData.timestamp));
  formData.append("signature", String(signData.signature));
  formData.append("folder", String(signData.folder));
  formData.append("public_id", String(signData.publicId));
  if (signData.allowedFormats) {
    formData.append("allowed_formats", String(signData.allowedFormats));
  }

  const uploadRes = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(String(signData.cloudName))}/image/upload`,
    {
      method: "POST",
      body: formData,
    }
  );

  const uploadData: any = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok || !uploadData?.secure_url) {
    throw new Error(
      uploadData?.error?.message || "Cloudinary rejected the upload. Please try a different image."
    );
  }

  const publicId = String(uploadData.public_id || signData.fullPublicId || "");
  return {
    url: getOptimizedCloudinaryUrl(String(uploadData.secure_url), kind === "avatar" ? 512 : 800),
    publicId,
    ...(signData.visitorTurnstileGrant
      ? { visitorTurnstileGrant: String(signData.visitorTurnstileGrant) }
      : {}),
  };
}

/**
 * Compatibility wrapper returning the optimized image URL string.
 */
export async function uploadToCloudinary(
  file: File,
  optionsOrUnusedPreset?: UploadMediaOptions | string,
  customCloudName?: string,
  enabled = true
): Promise<string> {
  if (optionsOrUnusedPreset && typeof optionsOrUnusedPreset === "object") {
    const res = await uploadMediaToCloudinary(file, optionsOrUnusedPreset);
    return res.url;
  }
  const res = await uploadMediaToCloudinary(file, {
    kind: "group_logo",
    cloudinarySettings: { enabled, cloudName: customCloudName },
  });
  return res.url;
}

/**
 * Best-effort server-verified deletion of a managed Cloudinary asset (old avatar/logo on replace/remove/delete).
 * Never throws on non-managed external URLs.
 */
export async function deleteMediaFromCloudinary(
  publicIdOrUrl: string | undefined | null,
  opts?: { groupId?: string }
): Promise<{ ok: boolean; skipped?: boolean; result?: string }> {
  const publicId = extractCloudinaryPublicId(publicIdOrUrl);
  if (!publicId || !publicId.startsWith("linkcloud/")) {
    return { ok: true, skipped: true };
  }
  const currentUser = auth?.currentUser;
  if (!currentUser || typeof currentUser.getIdToken !== "function") {
    return { ok: false, skipped: true };
  }
  try {
    const token = await currentUser.getIdToken();
    const res = await fetch("/api/media/delete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        publicId,
        ...(opts?.groupId ? { groupId: opts.groupId } : {}),
      }),
    });
    const data: any = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.success !== false, skipped: data?.skipped, result: data?.result };
  } catch {
    return { ok: false };
  }
}
