/**
 * Single source of truth for LinkCloud HTTP security headers, cache policies,
 * and Content-Security-Policy-Report-Only directives.
 *
 * Used by both Cloudflare Pages edge middleware (`functions/_middleware.ts`)
 * and the `_headers` generator/sync script (`scripts/sync-headers.cjs`).
 *
 * CSP Policy: Shipped strictly as `Content-Security-Policy-Report-Only` so
 * live traffic can be audited before considering enforcement.
 *
 * HSTS Note: Do NOT claim HSTS preloading here; `pages.dev` is already an
 * HTTPS-preloaded TLD managed by Cloudflare/Google.
 */

export const CONTENT_SECURITY_POLICY_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://challenges.cloudflare.com https://www.google.com https://www.gstatic.com https://www.recaptcha.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://res.cloudinary.com https://lh3.googleusercontent.com https://*.googleusercontent.com https://www.gstatic.com https://www.google.com",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.cloudinary.com https://res.cloudinary.com https://challenges.cloudflare.com https://www.google.com https://www.recaptcha.net https://fonts.googleapis.com https://fonts.gstatic.com",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://challenges.cloudflare.com https://www.google.com https://www.recaptcha.net",
  "worker-src 'self' blob:",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

export const BASE_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  // Keeps Google Sign-In popup communication working while isolating cross-origin openers
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Content-Security-Policy-Report-Only": CONTENT_SECURITY_POLICY_REPORT_ONLY,
});

export function buildDocumentSecurityHeaders(options?: {
  sensitiveReferrer?: boolean;
}): Record<string, string> {
  return {
    ...BASE_SECURITY_HEADERS,
    ...(options?.sensitiveReferrer ? { "Referrer-Policy": "no-referrer" } : {}),
  };
}

export const STATIC_HEADERS_RULES: ReadonlyArray<{
  path: string;
  headers: ReadonlyArray< readonly [string, string] >;
}> = [
  {
    path: "/",
    headers: [
      ["Cache-Control", "no-cache, must-revalidate"],
      ["X-Content-Type-Options", "nosniff"],
      ["X-Frame-Options", "SAMEORIGIN"],
      ["Referrer-Policy", "strict-origin-when-cross-origin"],
      ["Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()"],
      ["Cross-Origin-Opener-Policy", "same-origin-allow-popups"],
      ["Content-Security-Policy-Report-Only", CONTENT_SECURITY_POLICY_REPORT_ONLY],
    ],
  },
  {
    path: "/index.html",
    headers: [
      ["Cache-Control", "no-cache, must-revalidate"],
      ["X-Content-Type-Options", "nosniff"],
      ["X-Frame-Options", "SAMEORIGIN"],
      ["Referrer-Policy", "strict-origin-when-cross-origin"],
      ["Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()"],
      ["Cross-Origin-Opener-Policy", "same-origin-allow-popups"],
      ["Content-Security-Policy-Report-Only", CONTENT_SECURITY_POLICY_REPORT_ONLY],
    ],
  },
  {
    path: "/acctmgmt",
    headers: [
      ["Cache-Control", "no-store"],
      ["Referrer-Policy", "no-referrer"],
      ["X-Content-Type-Options", "nosniff"],
      ["X-Frame-Options", "SAMEORIGIN"],
    ],
  },
  {
    path: "/version.json",
    headers: [
      ["Cache-Control", "no-store"],
      ["X-Content-Type-Options", "nosniff"],
    ],
  },
  {
    path: "/llms.txt",
    headers: [
      ["Content-Type", "text/plain; charset=utf-8"],
      ["Cache-Control", "public, max-age=3600, stale-while-revalidate=86400"],
      ["X-Content-Type-Options", "nosniff"],
    ],
  },
  {
    path: "/assets/*",
    headers: [
      ["Cache-Control", "public, max-age=31536000, immutable"],
      ["X-Content-Type-Options", "nosniff"],
    ],
  },
  {
    path: "/google5e0c132c682138aa.html",
    headers: [
      ["Cache-Control", "no-cache, must-revalidate"],
      ["X-Content-Type-Options", "nosniff"],
    ],
  },
  {
    path: "/google5e0c132c682138aa",
    headers: [
      ["Cache-Control", "no-cache, must-revalidate"],
      ["X-Content-Type-Options", "nosniff"],
    ],
  },
];

export function renderCloudflareHeadersFile(): string {
  return (
    STATIC_HEADERS_RULES.map((rule) => {
      const lines = rule.headers.map(([k, v]) => `  ${k}: ${v}`);
      return `${rule.path}\n${lines.join("\n")}`;
    }).join("\n\n") + "\n"
  );
}
