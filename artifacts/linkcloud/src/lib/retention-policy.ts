/**
 * Single source of truth for LinkCloud Data Retention policy defaults,
 * protected collections, and legacy collection aliases.
 */

export const DEFAULT_RETENTION_MAX_DELETES_PER_RUN = 500;

export const NEVER_AUTO_DELETE_COLLECTIONS: ReadonlyArray<string> = [
  "groups",
  "groupOwnership",
  "users",
  "categories",
  "platforms",
  "contentTypes",
  "languages",
  "locations",
  "states",
  "districts",
  "cities",
  "settings",
  "cms_pages",
  "faqs",
  "help_articles",
  "accountUidRegistry",
  "deletedAccounts",
  "webmaster",
];

export const LEGACY_COLLECTION_ALIASES: Record<string, ReadonlyArray<string>> = {
  audit_logs: ["auditLogs"],
  auth_event_logs: ["auth_logs"],
  emailChangeRequests: ["emailChanges", "email_history"],
};

export interface RetentionRuleConfig {
  collection: string;
  label: string;
  enabled: boolean;
  days: number;
  filterReadOnly?: boolean;
  filterUnreadOnly?: boolean;
  filterResolvedOnly?: boolean;
  minDays: number;
  maxDays: number;
}

export type RetentionPolicyKey =
  | "rateLimits"
  | "telemetryRaw"
  | "authEventLogs"
  | "mailEvents"
  | "mailLogs"
  | "readNotifications"
  | "unreadNotifications"
  | "resolvedCityRequests"
  | "auditLogs"
  | "resolvedContacts"
  | "resolvedComplaints"
  | "resolvedReports";

export type RetentionPolicyMap = Record<RetentionPolicyKey, RetentionRuleConfig>;

export const DEFAULT_RETENTION_POLICY: RetentionPolicyMap = {
  rateLimits: {
    collection: "submissionRateLimits",
    label: "Rate-limit & throttle buckets",
    enabled: true,
    days: 2,
    minDays: 1,
    maxDays: 30,
  },
  telemetryRaw: {
    collection: "telemetry_raw",
    label: "Raw telemetry events",
    enabled: true,
    days: 30,
    minDays: 7,
    maxDays: 180,
  },
  authEventLogs: {
    collection: "auth_event_logs",
    label: "Auth & sign-in activity logs",
    enabled: true,
    days: 30,
    minDays: 7,
    maxDays: 365,
  },
  mailEvents: {
    collection: "mail_events",
    label: "Webhook mail events",
    enabled: true,
    days: 30,
    minDays: 7,
    maxDays: 180,
  },
  mailLogs: {
    collection: "mail_logs",
    label: "Transactional mail logs",
    enabled: true,
    days: 90,
    minDays: 30,
    maxDays: 365,
  },
  readNotifications: {
    collection: "notifications",
    label: "Read notifications",
    enabled: true,
    days: 30,
    filterReadOnly: true,
    minDays: 7,
    maxDays: 365,
  },
  unreadNotifications: {
    collection: "notifications",
    label: "Unread notifications",
    enabled: true,
    days: 90,
    filterUnreadOnly: true,
    minDays: 30,
    maxDays: 365,
  },
  resolvedCityRequests: {
    collection: "customCityRequests",
    label: "Resolved custom-city requests",
    enabled: true,
    days: 90,
    filterResolvedOnly: true,
    minDays: 30,
    maxDays: 365,
  },
  auditLogs: {
    collection: "audit_logs",
    label: "Admin audit logs",
    enabled: true,
    days: 180,
    minDays: 90,
    maxDays: 1095,
  },
  resolvedContacts: {
    collection: "contactMessages",
    label: "Resolved contact messages",
    enabled: false,
    days: 180,
    filterResolvedOnly: true,
    minDays: 30,
    maxDays: 1095,
  },
  resolvedComplaints: {
    collection: "complaints",
    label: "Resolved complaints & grievances",
    enabled: false,
    days: 180,
    filterResolvedOnly: true,
    minDays: 30,
    maxDays: 1095,
  },
  resolvedReports: {
    collection: "reports",
    label: "Resolved group reports",
    enabled: false,
    days: 180,
    filterResolvedOnly: true,
    minDays: 30,
    maxDays: 1095,
  },
};

export function normalizeRetentionPolicy(
  raw?: Partial<Record<RetentionPolicyKey, Partial<{ enabled: boolean; days: number }>>> | null
): RetentionPolicyMap {
  const out = {} as RetentionPolicyMap;
  for (const key of Object.keys(DEFAULT_RETENTION_POLICY) as RetentionPolicyKey[]) {
    const base = DEFAULT_RETENTION_POLICY[key];
    const incoming = raw && typeof raw === "object" ? raw[key] : undefined;
    const enabled =
      typeof incoming?.enabled === "boolean" ? incoming.enabled : base.enabled;
    const rawDays = Number(incoming?.days);
    const days = Number.isFinite(rawDays)
      ? Math.min(Math.max(Math.round(rawDays), base.minDays), base.maxDays)
      : base.days;
    out[key] = { ...base, enabled, days };
  }
  return out;
}
