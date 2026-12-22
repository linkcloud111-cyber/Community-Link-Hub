# LinkCloud Project History Brief

> **Source Note:** This document records the project brief supplied by the owner at the start of Prompt L (checkpointed locally; `.git` is unavailable in this sandbox snapshot, so no git commits are claimed). See `docs/PROJECT_RECONCILIATION.md` for line-by-line verification against the actual repository.

## Overview
- **Product:** LinkCloud — an Indian public community-link directory (WhatsApp, Telegram, and other platforms).
- **Stack:** React, Vite, TypeScript, Firebase Auth & Cloud Firestore (Spark free plan), Cloudflare Pages & Functions, Cloudinary (free tier), Mailjet or Resend.
- **Canonical Live Host:** `https://community-link-hub.pages.dev`
- **Custom Domain:** None active. `linkcloud.in` is inactive and must never be treated as canonical.
- **Budget:** ₹0 — no paid services, no billing, no paid fallbacks.
- **Admin Model:** One Webmaster is the administrator.

## Owner-Mandated Product & Security Rules
- No demo, fake, or hardcoded data.
- One concept = one module, one name, one key.
- Firebase-native email verification and password reset emails remain unchanged.
- Exactly one transactional email provider (`resend`, `mailjet`, or `off`) with no automatic fallback.
- Submission modes: `closed`, `signin`, `public` with fail-closed Cloudflare Turnstile verification.
- Submitted and imported groups remain `pending` until Webmaster approval.
- Location switches and the `State -> District -> City` chain with a custom-city approval queue.
- Account identifiers: Gmail, `+91` mobile, auto-generated username, and Account ID (`accountUid`).
- Ownership details remain strictly Webmaster-only.

## Reported Prior Local Deliverables (Subject to Verification in `PROJECT_RECONCILIATION.md`)
- Console refactor, audit/fix packs, settings reset, media CRUD with signed Cloudinary uploads.
- Account system parity and email design system.
- `provider_blocked` handling and email webhooks.
- SEO program (`sitemap.xml`, `robots.txt`, edge shell, directory hubs, structured data, verification files & meta tag, `llms.txt`, security headers).
- Counting module, data retention engine, bulk import (CSV and paste; `.xlsx` pending owner dependency approval).
- Default Hindi FAQ seeding, theme policy, selected vs. effective submission mode with Turnstile check panel.
- Universal Help Center (24 bilingual default articles, RBAC, chunked bulk actions with idempotent audit logs and retry/resume).

## Open / External Blockers (Owner-Only)
1. **Cloudflare Turnstile widget error `110200`** — production hostname must be added in Cloudflare Turnstile Hostname Management.
2. **Mailjet support ticket `4390104`** — external provider block status.
3. **Google Search Console** — homepage crawled but not indexed with few approved groups.
4. **Legal pages** — drafts require owner and qualified Indian legal counsel review (no invented entities, officers, emails, jurisdictions, or effective dates).
5. **Legal contact email** — legacy domain inbox may be inactive.
6. **`.xlsx` bulk import** — pending owner approval for any spreadsheet parser dependency.
7. **Live migrations & authenticated E2E testing** — ownership, recount, notification dedup, username backfill, retention, and authenticated flows have not been live-tested from this local sandbox.
