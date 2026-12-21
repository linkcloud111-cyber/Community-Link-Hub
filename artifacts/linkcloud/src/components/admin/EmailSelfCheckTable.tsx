import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Send, CheckCircle2, AlertTriangle, Info } from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_EMAIL_TEMPLATE_DEFS,
  type EmailTemplateKey,
} from "@/lib/email-design";
import {
  fetchAdminMailStatus,
  sendAdminTestEmail,
  type AdminMailStatusResponse,
} from "@/lib/firestore";
import {
  AdminActionButton,
  AdminBadge,
  AdminCard,
  AdminCardTitle,
} from "@/components/admin/AdminConsoleUI";
import type { MailLog } from "@/lib/types";

interface SelfCheckRow {
  key: string;
  name: string;
  providerKind: "firebase_native" | "custom";
  providerLabel: string;
  canSendTest: boolean;
  lastSentAt?: string | null;
  statusLabel: string;
  statusVariant: "success" | "warning" | "danger" | "neutral" | "primary";
  errorReason?: string;
}

const FIREBASE_NATIVE_ROWS: ReadonlyArray<{ key: string; name: string }> = [
  { key: "firebase_verify_email", name: "Email Verification Link" },
  { key: "firebase_password_reset", name: "Password Reset Link" },
];

function resolveLogTimestampMs(log: MailLog): number {
  const raw = (log as any)?.updatedAt ?? (log as any)?.sentAt ?? (log as any)?.createdAt;
  if (!raw) return 0;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof raw === "object" && typeof raw.toMillis === "function") {
    try {
      return raw.toMillis();
    } catch {
      return 0;
    }
  }
  return 0;
}

function formatSentTime(raw: unknown): string {
  if (!raw) return "—";
  const ms =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
      ? Date.parse(raw)
      : typeof (raw as any)?.toMillis === "function"
      ? (raw as any).toMillis()
      : NaN;
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  return new Date(ms).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mapMailStatusBadge(rawStatus?: string): {
  label: string;
  variant: SelfCheckRow["statusVariant"];
} {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (!s) return { label: "Not sent yet", variant: "neutral" };
  if (s === "delivered") return { label: "delivered", variant: "success" };
  if (s === "accepted" || s === "sent") return { label: "accepted", variant: "primary" };
  if (s === "bounced" || s === "blocked") return { label: "bounced", variant: "danger" };
  if (s === "failed") return { label: "failed", variant: "danger" };
  if (s === "skipped_blocked") return { label: "provider_blocked", variant: "danger" };
  if (s.startsWith("skipped") || s === "disabled") return { label: "skipped", variant: "warning" };
  return { label: s, variant: "neutral" };
}

/**
 * Email self-check table mounted inside Settings > Email.
 * Reads recent mail logs via `/api/admin/mail/status` and shows per-template provider,
 * last sent time, status (`accepted`, `delivered`, `bounced`, `failed`, `skipped`),
 * latest error reason, and a per-row "Send test" button (strictly to the signed-in webmaster).
 */
export function EmailSelfCheckTable() {
  const [status, setStatus] = useState<AdminMailStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sendingKey, setSendingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchAdminMailStatus();
      setStatus(data);
    } catch (err: any) {
      setError(err?.message || "Unable to load mail status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo<SelfCheckRow[]>(() => {
    const logs = Array.isArray(status?.recentLogs) ? status!.recentLogs : [];
    const latestByTemplate = new Map<string, MailLog>();
    for (const log of logs) {
      const key = String(
        (log as any)?.templateKey || (log as any)?.type || (log as any)?.emailType || ""
      )
        .trim()
        .toLowerCase();
      if (!key) continue;
      const prev = latestByTemplate.get(key);
      if (!prev || resolveLogTimestampMs(log) > resolveLogTimestampMs(prev)) {
        latestByTemplate.set(key, log);
      }
    }

    const nativeRows: SelfCheckRow[] = FIREBASE_NATIVE_ROWS.map((item) => ({
      key: item.key,
      name: item.name,
      providerKind: "firebase_native",
      providerLabel: "Firebase native",
      canSendTest: false,
      lastSentAt: null,
      statusLabel: "sent by Firebase, status not visible here",
      statusVariant: "neutral",
      errorReason: "",
    }));

    const customRows: SelfCheckRow[] = DEFAULT_EMAIL_TEMPLATE_DEFS.map((tpl) => {
      const log = latestByTemplate.get(tpl.key.toLowerCase());
      const badge = mapMailStatusBadge((log as any)?.status);
      const rawProvider = String((log as any)?.provider || "").trim();
      const providerLabel = rawProvider
        ? `Custom (${rawProvider})`
        : "Custom relay";
      return {
        key: tpl.key,
        name: tpl.name,
        providerKind: "custom",
        providerLabel,
        canSendTest: true,
        lastSentAt: formatSentTime((log as any)?.updatedAt ?? (log as any)?.sentAt ?? (log as any)?.createdAt),
        statusLabel: badge.label,
        statusVariant: badge.variant,
        errorReason: String((log as any)?.error || (log as any)?.errorMessage || "").trim(),
      };
    });

    return [...nativeRows, ...customRows];
  }, [status]);

  const handleSendTest = async (templateKey: EmailTemplateKey) => {
    setSendingKey(templateKey);
    try {
      const res = await sendAdminTestEmail(templateKey);
      if (res.success) {
        toast.success(`Test email sent to your address (${res.dailySent}/${res.dailyLimit} today).`);
      } else {
        toast.error(res.error || "Test email could not be sent.");
      }
      await load();
    } catch (err: any) {
      toast.error(err?.message || "Test email failed.");
    } finally {
      setSendingKey(null);
    }
  };

  return (
    <AdminCard className="space-y-4">
      <AdminCardTitle
        icon={CheckCircle2}
        title="Email self-check"
        helper="Per-template delivery visibility across Firebase-native authentication emails and custom relay templates."
        right={
          <AdminActionButton
            variant="subtle"
            size="sm"
            icon={RefreshCw}
            loading={loading}
            onClick={() => void load()}
          >
            Refresh
          </AdminActionButton>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground flex items-start gap-2">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
        <span>
          Firebase-native emails (verification &amp; password reset) are <strong>sent by Firebase, status not visible here</strong>. Custom test sends go strictly to your own signed-in webmaster address (daily limit: {status?.testEmailsToday ?? 0}/{status?.testEmailsDailyLimit ?? 3}).
        </span>
      </div>

      <div className="overflow-x-auto -mx-2 px-2">
        <table className="w-full text-left border-collapse text-xs min-w-[680px]">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="py-2.5 pr-3 font-semibold">Template</th>
              <th className="py-2.5 px-3 font-semibold">Provider</th>
              <th className="py-2.5 px-3 font-semibold">Last Sent</th>
              <th className="py-2.5 px-3 font-semibold">Status</th>
              <th className="py-2.5 px-3 font-semibold">Latest Error</th>
              <th className="py-2.5 pl-3 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {rows.map((row) => (
              <tr key={row.key} className="align-middle hover:bg-muted/20">
                <td className="py-3 pr-3 font-semibold text-foreground">
                  {row.name}
                  <div className="text-[11px] font-mono font-normal text-muted-foreground">
                    {row.key}
                  </div>
                </td>
                <td className="py-3 px-3 text-muted-foreground whitespace-nowrap">
                  {row.providerLabel}
                </td>
                <td className="py-3 px-3 text-muted-foreground whitespace-nowrap tabular-nums">
                  {row.providerKind === "firebase_native" ? "—" : row.lastSentAt || "—"}
                </td>
                <td className="py-3 px-3">
                  <AdminBadge variant={row.statusVariant}>
                    {row.statusLabel}
                  </AdminBadge>
                </td>
                <td className="py-3 px-3 text-muted-foreground max-w-[200px] truncate" title={row.errorReason}>
                  {row.errorReason || "—"}
                </td>
                <td className="py-3 pl-3 text-right whitespace-nowrap">
                  {row.canSendTest ? (
                    <AdminActionButton
                      variant="subtle"
                      size="sm"
                      icon={Send}
                      loading={sendingKey === row.key}
                      disabled={sendingKey !== null}
                      onClick={() => void handleSendTest(row.key as EmailTemplateKey)}
                    >
                      Send test
                    </AdminActionButton>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Managed by Firebase</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminCard>
  );
}
