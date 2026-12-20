import { useEffect, useState } from "react";
import { Download, History, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
  ADMIN_INPUT_CLASS,
  ADMIN_INPUT_MONO_CLASS,
  AdminActionButton,
  AdminBadge,
  AdminField,
  AdminModal,
} from "@/components/admin/AdminConsoleUI";
import {
  ROLLBACK_BATCH_CONFIRMATION_PHRASE,
  BULK_IMPORT_LIMITS,
} from "@/lib/bulk-import-policy";
import {
  runBatchRollback,
  triggerCsvDownload,
  updateBulkImportConfig,
  type BulkImportConfigSummary,
  type ImportBatchSummary,
} from "@/lib/bulk-import-client";

export interface ImportHistoryModalProps {
  open: boolean;
  onClose: () => void;
  batches: ImportBatchSummary[];
  config: BulkImportConfigSummary | null;
  onUpdated: () => void;
}

export default function ImportHistoryModal({
  open,
  onClose,
  batches,
  config,
  onUpdated,
}: ImportHistoryModalProps) {
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [budgetDraft, setBudgetDraft] = useState(String(BULK_IMPORT_LIMITS.defaultDailyWriteBudget));
  const [savingCfg, setSavingCfg] = useState(false);

  const [rollbackBatchId, setRollbackBatchId] = useState<string | null>(null);
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [rollbackPhrase, setRollbackPhrase] = useState("");
  const [rollbackPreview, setRollbackPreview] = useState<{
    eligibleCount: number;
    ineligibleCount: number;
    eligible: Array<{ groupId: string; name: string; platform: string; status: string }>;
    ineligible: Array<{ groupId: string; name: string; reason: string }>;
    csvPreview: string;
  } | null>(null);

  useEffect(() => {
    if (config) {
      setEnabledDraft(config.enabled);
      setBudgetDraft(String(config.dailyWriteBudget));
    }
  }, [config]);

  const handleSaveConfig = async () => {
    const parsedBudget = Number(budgetDraft);
    if (!Number.isFinite(parsedBudget) || parsedBudget < 100 || parsedBudget > BULK_IMPORT_LIMITS.sparkDailyWriteLimit) {
      toast.error(`Daily budget must be between 100 and ${BULK_IMPORT_LIMITS.sparkDailyWriteLimit}.`);
      return;
    }
    setSavingCfg(true);
    try {
      await updateBulkImportConfig({
        enabled: enabledDraft,
        dailyWriteBudget: Math.floor(parsedBudget),
      });
      toast.success("Bulk import safeguard settings saved.");
      onUpdated();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save settings.");
    } finally {
      setSavingCfg(false);
    }
  };

  const handlePreviewRollback = async (batchId: string) => {
    setRollbackBatchId(batchId);
    setRollbackPhrase("");
    setRollbackPreview(null);
    setRollbackBusy(true);
    try {
      const res = await runBatchRollback({ batchId, mode: "dry-run" });
      setRollbackPreview({
        eligibleCount: Number(res.eligibleCount || 0),
        ineligibleCount: Number(res.ineligibleCount || 0),
        eligible: Array.isArray(res.eligible) ? res.eligible : [],
        ineligible: Array.isArray(res.ineligible) ? res.ineligible : [],
        csvPreview: String(res.csvPreview || ""),
      });
    } catch (err: any) {
      toast.error(err?.message || "Failed to preview rollback.");
    } finally {
      setRollbackBusy(false);
    }
  };

  const handleApplyRollback = async () => {
    if (!rollbackBatchId) return;
    setRollbackBusy(true);
    try {
      const res = await runBatchRollback({
        batchId: rollbackBatchId,
        mode: "apply",
        confirmationPhrase: rollbackPhrase.trim(),
      });
      toast.success(
        `Rolled back ${res.deletedCount} eligible group(s); preserved ${res.ineligibleCount} ineligible.`
      );
      setRollbackBatchId(null);
      setRollbackPreview(null);
      setRollbackPhrase("");
      onUpdated();
    } catch (err: any) {
      toast.error(err?.message || "Rollback failed.");
    } finally {
      setRollbackBusy(false);
    }
  };

  return (
    <AdminModal
      open={open}
      onClose={() => {
        if (!rollbackBusy && !savingCfg) onClose();
      }}
      title="Import History & Safeguards"
      icon={History}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Safeguards panel */}
        <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-foreground">Bulk Import Controls</p>
            {config?.killedByEnv && (
              <AdminBadge variant="danger">Environment Kill Switch Active</AdminBadge>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <label className="flex items-center gap-2 cursor-pointer text-foreground font-medium pb-2">
              <input
                type="checkbox"
                checked={enabledDraft}
                onChange={(e) => setEnabledDraft(e.target.checked)}
                className="accent-primary w-4 h-4"
              />
              Enable Bulk Import
            </label>
            <AdminField
              label={`Daily Write Budget (max ${BULK_IMPORT_LIMITS.sparkDailyWriteLimit.toLocaleString()})`}
            >
              <input
                type="number"
                min={100}
                max={BULK_IMPORT_LIMITS.sparkDailyWriteLimit}
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                className={ADMIN_INPUT_CLASS}
              />
            </AdminField>
            <AdminActionButton
              variant="secondary"
              size="sm"
              loading={savingCfg}
              onClick={handleSaveConfig}
            >
              Save Controls
            </AdminActionButton>
          </div>
          {config && (
            <p className="text-muted-foreground">
              Used today: <strong>{config.writesUsedToday}</strong> writes. Firebase Spark shares{" "}
              <strong>{config.sparkDailyWriteLimit.toLocaleString()}</strong> writes/day across the entire site.
            </p>
          )}
        </div>

        {/* Batch list */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-foreground">Recent Import Batches ({batches.length})</p>
          {batches.length === 0 ? (
            <p className="text-xs text-muted-foreground border border-border rounded-lg p-4 text-center">
              No bulk import batches recorded yet.
            </p>
          ) : (
            <div className="border border-border rounded-lg divide-y divide-border max-h-64 overflow-y-auto">
              {batches.map((b) => (
                <div key={b.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground truncate">{b.fileName}</span>
                      <AdminBadge
                        variant={
                          b.status === "completed"
                            ? "success"
                            : b.status === "rolled_back"
                            ? "neutral"
                            : "warning"
                        }
                      >
                        {b.status}
                      </AdminBadge>
                    </div>
                    <p className="font-mono text-muted-foreground">{b.id}</p>
                    <p className="text-muted-foreground">
                      Created: {b.counts?.created || 0} • Duplicates: {b.counts?.duplicates || 0} • Failed:{" "}
                      {b.counts?.failed || 0} • Rolled back: {b.counts?.rolledBack || 0}
                    </p>
                  </div>
                  <AdminActionButton
                    variant="secondary"
                    size="sm"
                    icon={RotateCcw}
                    onClick={() => handlePreviewRollback(b.id)}
                  >
                    Rollback Preview
                  </AdminActionButton>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Rollback dry-run preview */}
        {rollbackBatchId && (
          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-foreground">
                Rollback Dry-Run: <span className="font-mono">{rollbackBatchId}</span>
              </p>
              {rollbackPreview?.csvPreview && rollbackPreview.eligibleCount > 0 && (
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  icon={Download}
                  onClick={() =>
                    triggerCsvDownload(
                      `rollback_preview_${rollbackBatchId}.csv`,
                      rollbackPreview.csvPreview
                    )
                  }
                >
                  Download CSV of Rows to Delete
                </AdminActionButton>
              )}
            </div>

            {rollbackBusy && !rollbackPreview ? (
              <p className="text-muted-foreground">Checking eligibility...</p>
            ) : rollbackPreview ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded border border-border bg-background p-2">
                    <span className="text-muted-foreground block">Eligible to delete</span>
                    <strong className="text-base text-foreground">{rollbackPreview.eligibleCount}</strong>
                  </div>
                  <div className="rounded border border-border bg-background p-2">
                    <span className="text-muted-foreground block">Protected / Ineligible</span>
                    <strong className="text-base text-foreground">{rollbackPreview.ineligibleCount}</strong>
                  </div>
                </div>

                {rollbackPreview.ineligible.length > 0 && (
                  <div className="max-h-32 overflow-y-auto border border-border rounded bg-background p-2 space-y-1">
                    {rollbackPreview.ineligible.slice(0, 50).map((item) => (
                      <p key={item.groupId} className="text-muted-foreground">
                        <strong className="text-foreground">{item.name}</strong>: {item.reason}
                      </p>
                    ))}
                  </div>
                )}

                {rollbackPreview.eligibleCount > 0 && (
                  <div className="space-y-2 border-t border-border pt-2">
                    <AdminField
                      label={`Type "${ROLLBACK_BATCH_CONFIRMATION_PHRASE}" to permanently delete eligible unedited groups`}
                    >
                      <input
                        type="text"
                        value={rollbackPhrase}
                        onChange={(e) => setRollbackPhrase(e.target.value)}
                        placeholder={ROLLBACK_BATCH_CONFIRMATION_PHRASE}
                        className={ADMIN_INPUT_MONO_CLASS}
                      />
                    </AdminField>
                    <div className="flex justify-end gap-2">
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setRollbackBatchId(null);
                          setRollbackPreview(null);
                        }}
                      >
                        Cancel
                      </AdminActionButton>
                      <AdminActionButton
                        variant="danger"
                        size="sm"
                        loading={rollbackBusy}
                        disabled={rollbackPhrase.trim() !== ROLLBACK_BATCH_CONFIRMATION_PHRASE}
                        onClick={handleApplyRollback}
                      >
                        Apply Rollback
                      </AdminActionButton>
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-border">
          <AdminActionButton variant="secondary" onClick={onClose}>
            Close
          </AdminActionButton>
        </div>
      </div>
    </AdminModal>
  );
}
