import { useState } from "react";
import { Database, Play, Trash2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { auth } from "@/lib/firebase";
import {
  DEFAULT_RETENTION_MAX_DELETES_PER_RUN,
  DEFAULT_RETENTION_POLICY,
  NEVER_AUTO_DELETE_COLLECTIONS,
  normalizeRetentionPolicy,
  type RetentionPolicyKey,
  type RetentionPolicyMap,
} from "@/lib/retention-policy";
import {
  AdminActionButton,
  AdminBadge,
  AdminCard,
  AdminCardTitle,
  ADMIN_INPUT_CLASS,
} from "@/components/admin/AdminConsoleUI";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface DataRetentionPanelProps {
  policy?: Partial<Record<RetentionPolicyKey, Partial<{ enabled: boolean; days: number }>>>;
  onChangePolicy?: (next: RetentionPolicyMap) => void;
}

export function DataRetentionPanel({ policy, onChangePolicy }: DataRetentionPanelProps) {
  const [localPolicy, setLocalPolicy] = useState<RetentionPolicyMap>(() =>
    normalizeRetentionPolicy(policy)
  );
  const [preview, setPreview] = useState<any | null>(null);
  const [running, setRunning] = useState(false);
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);

  const effectivePolicy = onChangePolicy ? normalizeRetentionPolicy(policy) : localPolicy;

  const updateRule = (key: RetentionPolicyKey, patch: Partial<{ enabled: boolean; days: number }>) => {
    const next = normalizeRetentionPolicy({
      ...effectivePolicy,
      [key]: { ...effectivePolicy[key], ...patch },
    });
    setLocalPolicy(next);
    onChangePolicy?.(next);
    setPreview(null);
  };

  const runRetention = async (dryRun: boolean) => {
    const user = auth.currentUser;
    if (!user) {
      toast.error("Please sign in as Webmaster to run data retention.");
      return;
    }
    setRunning(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/retention/run", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          dryRun,
          maxDeletes: DEFAULT_RETENTION_MAX_DELETES_PER_RUN,
          policy: effectivePolicy,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Retention run failed.");
      }
      setPreview(data);
      if (dryRun) {
        toast.info(
          `Preview ready: ${data.totalEligible} record(s) eligible (${data.skippedLegalHold} skipped due to legal hold).`
        );
      } else {
        toast.success(
          `Deleted ${data.totalDeleted} expired record(s). Remaining: ${data.remainingEligible}.`
        );
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to execute data retention.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <AdminCard className="space-y-4">
      <AdminCardTitle
        icon={Database}
        title="Data Retention & Storage Hygiene"
        helper={`Batched oldest-first cleanup (max ${DEFAULT_RETENTION_MAX_DELETES_PER_RUN} deletes/run). Skips legal-hold documents and records counts only in audit logs.`}
        right={<AdminBadge variant="success">Spark-Safe</AdminBadge>}
      />

      <div className="rounded-xl border border-border bg-muted/30 p-3 flex items-start gap-2.5 text-xs text-muted-foreground">
        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <p>
          <strong className="text-foreground">Never auto-deleted:</strong>{" "}
          {NEVER_AUTO_DELETE_COLLECTIONS.join(", ")}.
        </p>
      </div>

      <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
        {(Object.keys(DEFAULT_RETENTION_POLICY) as RetentionPolicyKey[]).map((key) => {
          const rule = effectivePolicy[key];
          return (
            <div
              key={key}
              className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card"
            >
              <label className="flex items-center gap-3 min-w-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => updateRule(key, { enabled: e.target.checked })}
                  className="w-4 h-4 accent-primary rounded cursor-pointer shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{rule.label}</p>
                  <p className="text-xs font-mono text-muted-foreground">{rule.collection}</p>
                </div>
              </label>

              <div className="flex items-center gap-2 shrink-0">
                <label className="text-xs text-muted-foreground" htmlFor={`ret-days-${key}`}>
                  Days
                </label>
                <input
                  id={`ret-days-${key}`}
                  type="number"
                  min={rule.minDays}
                  max={rule.maxDays}
                  disabled={!rule.enabled}
                  value={rule.days}
                  onChange={(e) => updateRule(key, { days: Number(e.target.value) })}
                  className={`${ADMIN_INPUT_CLASS} w-24 h-10`}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2">
        <AdminActionButton
          type="button"
          variant="secondary"
          icon={Play}
          loading={running}
          onClick={() => void runRetention(true)}
        >
          Dry-Run Preview
        </AdminActionButton>
        <AdminActionButton
          type="button"
          variant="danger-ghost"
          icon={Trash2}
          disabled={running || !preview || !preview.dryRun || preview.totalEligible <= 0}
          onClick={() => setConfirmApplyOpen(true)}
        >
          Apply Cleanup
        </AdminActionButton>
      </div>

      {preview && (
        <div className="rounded-xl border border-border bg-muted/20 p-3.5 text-xs space-y-1">
          <p className="font-semibold text-foreground">
            {preview.dryRun ? "Dry-Run Summary (0 writes performed)" : "Cleanup Complete"}
          </p>
          <p className="text-muted-foreground">
            Eligible: {preview.totalEligible} • Deleted: {preview.totalDeleted} • Skipped (legal hold):{" "}
            {preview.skippedLegalHold}
          </p>
        </div>
      )}

      <ConfirmDialog
        open={confirmApplyOpen}
        onOpenChange={setConfirmApplyOpen}
        title="Apply Data Retention Cleanup?"
        description={`This will permanently delete up to ${Math.min(
          preview?.totalEligible || 0,
          DEFAULT_RETENTION_MAX_DELETES_PER_RUN
        )} expired operational records (oldest first), skipping legal-hold documents.`}
        confirmText="Delete Expired Records"
        cancelText="Cancel"
        variant="destructive"
        onConfirm={() => {
          setConfirmApplyOpen(false);
          void runRetention(false);
        }}
      />
    </AdminCard>
  );
}
