import { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Trash2,
  Webhook,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteAdminMailSuppression,
  fetchAdminMailStatus,
  fetchAdminMailSuppressions,
  type AdminMailStatusResponse,
} from "@/lib/firestore";
import {
  MAILJET_DELIVERED_LABEL,
  WEBHOOK_ENDPOINTS,
} from "@/lib/mail-webhook-core";
import type { AdminReadinessReport } from "@/lib/readiness";
import { OFFICIAL_CANONICAL_ORIGIN } from "@/lib/settings-validation";
import type {
  MailSuppressionRecord,
  MailWebhookProvider,
  ProviderWebhookCounts24h,
  ProviderWebhookStatus,
} from "@/lib/types";
import {
  AdminActionButton,
  AdminBadge,
  AdminCard,
  AdminCardTitle,
  AdminEmptyState,
  AdminLoadingBox,
  AdminRow,
  type AdminBadgeVariant,
} from "@/components/admin/AdminConsoleUI";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

const EMPTY_COUNTS_24H: ProviderWebhookCounts24h = {
  accepted: 0,
  delivered: 0,
  delayed: 0,
  bounced: 0,
  blocked: 0,
  failed: 0,
  complained: 0,
  unsubscribed: 0,
  open: 0,
  click: 0,
  ignored: 0,
  orphan: 0,
  total: 0,
};

const COUNT_FIELDS: ReadonlyArray<{
  key: keyof ProviderWebhookCounts24h;
  label: string;
}> = [
  { key: "accepted", label: "Accepted" },
  { key: "delivered", label: "Delivered" },
  { key: "delayed", label: "Delayed" },
  { key: "bounced", label: "Bounced" },
  { key: "blocked", label: "Blocked" },
  { key: "failed", label: "Failed" },
  { key: "complained", label: "Complained" },
  { key: "unsubscribed", label: "Unsubscribed" },
  { key: "open", label: "Open" },
  { key: "click", label: "Click" },
  { key: "ignored", label: "Ignored" },
  { key: "orphan", label: "Orphan" },
];

const PROVIDER_META: ReadonlyArray<{
  id: MailWebhookProvider;
  label: string;
  envVarName: string;
  endpointPath: string;
  note: string;
}> = [
  {
    id: "resend",
    label: "Resend",
    envVarName: "RESEND_WEBHOOK_SECRET",
    endpointPath: WEBHOOK_ENDPOINTS.resend,
    note: "Verified on raw request bytes via Svix HMAC-SHA256 signatures within a 5-minute replay window.",
  },
  {
    id: "mailjet",
    label: "Mailjet",
    envVarName: "MAILJET_WEBHOOK_SECRET",
    endpointPath: WEBHOOK_ENDPOINTS.mailjet,
    note: `Mailjet "sent" maps to delivered ("${MAILJET_DELIVERED_LABEL}"). Open and click events increment counters only; keep open and click tracking off for security emails.`,
  },
];

function formatWebhookTimestamp(raw: string | null | undefined): string {
  if (!raw) return "No events received yet";
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return raw;
  return new Date(ms).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getSuppressionReasonMeta(reason: MailSuppressionRecord["reason"]): {
  label: string;
  scopeLabel: string;
  variant: AdminBadgeVariant;
} {
  if (reason === "hard_bounce") {
    return {
      label: "Hard bounce",
      scopeLabel: "All mail skipped",
      variant: "danger",
    };
  }
  if (reason === "complaint") {
    return {
      label: "Complaint",
      scopeLabel: "Optional only",
      variant: "warning",
    };
  }
  return {
    label: "Unsubscribe",
    scopeLabel: "Optional only",
    variant: "warning",
  };
}

export function MailWebhooksStatusCard({
  readinessEmail,
}: {
  readinessEmail?: AdminReadinessReport["email"] | null;
}) {
  const [statusData, setStatusData] = useState<AdminMailStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedProvider, setCopiedProvider] = useState<MailWebhookProvider | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminMailStatus();
      setStatusData(data);
    } catch (err: any) {
      setError(err?.message || "Failed to load webhook status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleCopyEndpoint = async (provider: MailWebhookProvider, fullUrl: string) => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedProvider(provider);
      toast.success("Webhook endpoint URL copied to clipboard.");
      window.setTimeout(() => {
        setCopiedProvider((prev) => (prev === provider ? null : prev));
      }, 2000);
    } catch {
      toast.error("Unable to copy URL. Select and copy it manually.");
    }
  };

  return (
    <AdminCard className="space-y-4">
      <AdminCardTitle
        icon={Webhook}
        title="Delivery Webhooks (Resend & Mailjet)"
        helper="Live webhook verification status, last received event, and rolling 24-hour counts from server-only delivery records. Signing secrets live strictly in Cloudflare server environment variables."
        right={
          <AdminActionButton
            type="button"
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            loading={loading}
            onClick={() => void loadStatus()}
          >
            Refresh
          </AdminActionButton>
        }
      />

      {error && !statusData ? (
        <AdminEmptyState
          icon={ShieldAlert}
          tone="danger"
          message={error}
          helper="Webhook counts are loaded from the authenticated Webmaster status API."
          action={
            <AdminActionButton
              type="button"
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              onClick={() => void loadStatus()}
            >
              Try Again
            </AdminActionButton>
          }
        />
      ) : loading && !statusData ? (
        <AdminLoadingBox label="Loading webhook status..." />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {PROVIDER_META.map((meta) => {
              const live: ProviderWebhookStatus | undefined = statusData?.webhooks?.[meta.id];
              const fallbackConfigured =
                meta.id === "resend"
                  ? readinessEmail?.resendWebhookSecretConfigured
                  : readinessEmail?.mailjetWebhookSecretConfigured;
              const secretConfigured = Boolean(live?.secretConfigured ?? fallbackConfigured ?? false);
              const counts = live?.counts24h ?? EMPTY_COUNTS_24H;
              const fullUrl = `${OFFICIAL_CANONICAL_ORIGIN}${live?.endpointPath || meta.endpointPath}`;

              return (
                <div
                  key={meta.id}
                  className="rounded-xl border border-border bg-muted/20 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-foreground">{meta.label} Webhook</h4>
                      <p className="text-xs font-mono text-muted-foreground mt-0.5">
                        {meta.envVarName}
                      </p>
                    </div>
                    <AdminBadge variant={secretConfigured ? "success" : "warning"}>
                      {secretConfigured ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          Secret configured
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3 h-3" />
                          Secret missing
                        </>
                      )}
                    </AdminBadge>
                  </div>

                  <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
                    <code className="text-xs font-mono text-foreground truncate flex-1 select-all">
                      {fullUrl}
                    </code>
                    <AdminActionButton
                      type="button"
                      variant="subtle"
                      size="icon"
                      icon={copiedProvider === meta.id ? Check : Copy}
                      onClick={() => void handleCopyEndpoint(meta.id, fullUrl)}
                      title={`Copy ${meta.label} webhook URL`}
                      aria-label={`Copy ${meta.label} webhook URL`}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs rounded-lg border border-border/70 bg-card px-3 py-2">
                    <div className="min-w-0">
                      <span className="text-muted-foreground">Last event: </span>
                      <span className="font-mono text-foreground">
                        {formatWebhookTimestamp(live?.lastEventAt)}
                      </span>
                    </div>
                    {live?.lastEventType ? (
                      <AdminBadge variant="primary">{live.lastEventType}</AdminBadge>
                    ) : (
                      <AdminBadge variant="neutral">None yet</AdminBadge>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold uppercase tracking-wide text-muted-foreground">
                        Last 24 Hours
                      </span>
                      <span className="font-mono text-foreground">
                        Total: {counts.total}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {COUNT_FIELDS.map((field) => {
                        const val = Number(counts[field.key] || 0);
                        return (
                          <div
                            key={field.key}
                            className="rounded-lg border border-border bg-card px-2.5 py-1.5"
                          >
                            <p className="text-[11px] text-muted-foreground truncate">
                              {field.label}
                            </p>
                            <p className="text-sm font-mono font-bold text-foreground">
                              {val}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground leading-relaxed">{meta.note}</p>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-border bg-muted/30 p-3 flex items-start gap-2.5 text-xs text-muted-foreground">
            <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Configure provider dashboards with the canonical endpoints above. The legacy route{" "}
              <code className="font-mono text-foreground">{WEBHOOK_ENDPOINTS.alias}</code> remains
              active only as a backward-compatible alias routing to the same verifier. Webhook
              endpoints reject non-POST methods, emit no CORS headers, and never touch Firebase
              Authentication&apos;s native verification or password-reset emails.
            </p>
          </div>
        </div>
      )}
    </AdminCard>
  );
}

export function MailSuppressionsCard() {
  const [suppressions, setSuppressions] = useState<MailSuppressionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<MailSuppressionRecord | null>(null);
  const [removingHash, setRemovingHash] = useState<string | null>(null);

  const loadSuppressions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminMailSuppressions();
      setSuppressions(list);
    } catch (err: any) {
      setError(err?.message || "Failed to load email suppressions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSuppressions();
  }, [loadSuppressions]);

  const handleConfirmRemoval = async () => {
    if (!pendingRemoval) return;
    const targetHash = pendingRemoval.emailHash;
    setRemovingHash(targetHash);
    try {
      await deleteAdminMailSuppression(targetHash);
      setSuppressions((prev) => prev.filter((item) => item.emailHash !== targetHash));
      toast.success("Suppression entry removed and recorded in the audit log.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove suppression entry.");
    } finally {
      setRemovingHash(null);
    }
  };

  return (
    <>
      <AdminCard className="space-y-4">
        <AdminCardTitle
          icon={ShieldBan}
          title="Email Suppression List"
          helper="Server-only records keyed by SHA-256 recipient hash (raw email addresses are never stored). Hard bounces suppress all transactional mail; complaints and unsubscribes suppress optional templates only."
          right={
            <div className="flex items-center gap-2">
              <AdminBadge variant="neutral">{suppressions.length}</AdminBadge>
              <AdminActionButton
                type="button"
                variant="secondary"
                size="sm"
                icon={RefreshCw}
                loading={loading}
                onClick={() => void loadSuppressions()}
              >
                Refresh
              </AdminActionButton>
            </div>
          }
        />

        {error && suppressions.length === 0 ? (
          <AdminEmptyState
            icon={ShieldAlert}
            tone="danger"
            message={error}
            action={
              <AdminActionButton
                type="button"
                variant="secondary"
                size="sm"
                icon={RefreshCw}
                onClick={() => void loadSuppressions()}
              >
                Try Again
              </AdminActionButton>
            }
          />
        ) : loading ? (
          <AdminLoadingBox label="Loading suppression list..." />
        ) : suppressions.length === 0 ? (
          <AdminEmptyState
            icon={ShieldCheck}
            message="No suppressed recipient addresses."
            helper="Hard bounces, spam complaints, and unsubscribes reported by Resend or Mailjet appear here automatically."
          />
        ) : (
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {suppressions.map((entry) => {
              const reasonMeta = getSuppressionReasonMeta(entry.reason);
              return (
                <AdminRow key={entry.emailHash}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-mono font-semibold text-foreground">
                        {entry.emailMasked || "Masked recipient"}
                      </span>
                      <AdminBadge variant={reasonMeta.variant}>{reasonMeta.label}</AdminBadge>
                      <AdminBadge variant="neutral">{reasonMeta.scopeLabel}</AdminBadge>
                      <AdminBadge variant="primary">{entry.provider}</AdminBadge>
                    </div>
                    <p className="text-xs text-muted-foreground break-words">
                      <span className="font-mono">Hash: {entry.emailHash.slice(0, 16)}…</span>
                      {entry.sanitizedDetail ? ` • ${entry.sanitizedDetail}` : ""}
                      {entry.updatedAt
                        ? ` • Updated ${formatWebhookTimestamp(entry.updatedAt)}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ml-auto">
                    <AdminActionButton
                      type="button"
                      variant="danger-ghost"
                      size="sm"
                      icon={Trash2}
                      loading={removingHash === entry.emailHash}
                      disabled={Boolean(removingHash)}
                      onClick={() => setPendingRemoval(entry)}
                    >
                      Remove
                    </AdminActionButton>
                  </div>
                </AdminRow>
              );
            })}
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Removing an entry takes effect immediately for future sends and writes a{" "}
          <code className="font-mono text-foreground">MAIL_SUPPRESSION_REMOVED</code> record to{" "}
          <code className="font-mono text-foreground">audit_logs</code>.
        </p>
      </AdminCard>

      <ConfirmDialog
        open={Boolean(pendingRemoval)}
        onOpenChange={(open) => {
          if (!open && !removingHash) {
            setPendingRemoval(null);
          }
        }}
        title="Remove Email Suppression?"
        description={
          pendingRemoval
            ? `Allow future transactional emails to ${pendingRemoval.emailMasked || "this hashed address"} (${pendingRemoval.reason.replace("_", " ")})? This removal is recorded in the audit log.`
            : ""
        }
        confirmText="Remove Entry"
        cancelText="Cancel"
        variant="warning"
        loading={Boolean(removingHash)}
        onConfirm={handleConfirmRemoval}
      />
    </>
  );
}
