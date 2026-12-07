import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  ADMIN_INPUT_MONO_CLASS,
  AdminActionButton,
  AdminBadge,
  AdminField,
  AdminModal,
} from "@/components/admin/AdminConsoleUI";
import {
  RESET_CONFIRMATION_PHRASE,
  RESET_GROUP_DEFINITIONS,
  SUBMISSION_MODE_OPT_IN_META,
  TIER3_EXCLUSION_SUMMARY,
  type ResetGroupId,
} from "@/lib/reset-manifest";

export interface SettingsResetApiResponse {
  success: boolean;
  idempotentReplay?: boolean;
  status?: "completed" | "partial_failure" | "failed" | "audit_failed";
  auditWritten?: boolean;
  operationId: string;
  auditId?: string;
  groupsRequested?: ResetGroupId[];
  includeSubmissionMode?: boolean;
  restoredKeys: string[];
  skippedKeys: string[];
  failedKeys: string[];
  verificationResult?: {
    passed: boolean;
    verifiedCount?: number;
    mismatchedKeys?: Array<{ key: string; expected: unknown; actual: unknown }>;
  };
  updatedAt?: string;
  message?: string;
  error?: string;
}

const COVERED_CONSOLE_TABS = [
  "Overview",
  "Groups",
  "Users",
  "Taxonomy",
  "Locations",
  "Reports & Links",
  "Inbox & Grievances",
  "Broadcasts",
  "Settings & SEO",
] as const;

function createOperationId(): string {
  return `op_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getDefaultGroupSelection(): Record<ResetGroupId, boolean> {
  return Object.fromEntries(
    RESET_GROUP_DEFINITIONS.map((g) => [g.id, g.defaultSelected])
  ) as Record<ResetGroupId, boolean>;
}

export function RestoreDefaultSettingsDialog({
  open,
  onClose,
  getIdToken,
  onCompleted,
}: {
  open: boolean;
  onClose: () => void;
  getIdToken: () => Promise<string>;
  onCompleted: (result: SettingsResetApiResponse) => Promise<void> | void;
}) {
  const [selectedGroups, setSelectedGroups] = useState<Record<ResetGroupId, boolean>>(
    getDefaultGroupSelection
  );
  const [includeSubmissionMode, setIncludeSubmissionMode] = useState(false);
  const [confirmationPhrase, setConfirmationPhrase] = useState("");
  const [operationId, setOperationId] = useState<string>(createOperationId);
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<{
    message: string;
    failedKeys?: string[];
  } | null>(null);

  const submitLockRef = useRef(false);

  useEffect(() => {
    if (open) {
      setSelectedGroups(getDefaultGroupSelection());
      setIncludeSubmissionMode(false);
      setConfirmationPhrase("");
      setOperationId(createOperationId());
      setErrorState(null);
      setSubmitting(false);
      submitLockRef.current = false;
    }
  }, [open]);

  const activeGroupIds = (Object.keys(selectedGroups) as ResetGroupId[]).filter(
    (k) => selectedGroups[k]
  );
  const hasAnySelection = activeGroupIds.length > 0 || includeSubmissionMode;
  const phraseMatches = confirmationPhrase === RESET_CONFIRMATION_PHRASE;
  const canConfirm = hasAnySelection && phraseMatches && !submitting;

  const handleToggleGroup = (groupId: ResetGroupId) => {
    if (submitting) return;
    setSelectedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
    // Selection changed before retry -> issue a fresh operationId unless already identical
    setOperationId(createOperationId());
    setErrorState(null);
  };

  const handleToggleSubmissionMode = () => {
    if (submitting) return;
    setIncludeSubmissionMode((v) => !v);
    setOperationId(createOperationId());
    setErrorState(null);
  };

  const handleExecuteReset = async () => {
    if (!canConfirm || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setErrorState(null);

    try {
      const idToken = await getIdToken();
      const res = await fetch("/api/admin/settings/reset", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          groups: activeGroupIds,
          includeSubmissionMode,
          confirmationPhrase,
          operationId,
        }),
      });

      const payload = (await res.json().catch(() => null)) as SettingsResetApiResponse | null;
      if (!res.ok || !payload || !payload.success) {
        setErrorState({
          message:
            payload?.error ||
            `Failed to restore default settings (${res.status || "network error"}).`,
          failedKeys: Array.isArray(payload?.failedKeys) ? payload.failedKeys : [],
        });
        return;
      }

      await onCompleted(payload);
      onClose();
    } catch (err: any) {
      setErrorState({
        message: err?.message || "Network error while restoring default settings.",
      });
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AdminModal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title="Restore all Webmaster settings to default?"
      icon={RotateCcw}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-foreground space-y-2">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">
                Settings-only factory reset across all 9 Webmaster Console tabs
              </p>
              <p className="text-muted-foreground leading-relaxed">
                This updates only allowlisted configuration fields in{" "}
                <code className="font-mono text-foreground">settings/site</code> and
                browser UI theme preference. Zero collections are deleted, and no
                user, community, ownership, CMS page, contact detail, blocked email,
                or log record is overwritten.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {COVERED_CONSOLE_TABS.map((tabName) => (
              <AdminBadge key={tabName} variant="neutral">
                {tabName}
              </AdminBadge>
            ))}
          </div>
        </div>

        {/* Tier 2 Standard Selectable Setting Groups (Checked by Default) */}
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Resettable Website Configuration Groups (Tier 2)
          </p>
          <div className="space-y-2">
            {RESET_GROUP_DEFINITIONS.filter((g) => g.defaultSelected).map((group) => {
              const checked = selectedGroups[group.id];
              return (
                <label
                  key={group.id}
                  className={`flex items-start gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                    checked
                      ? "border-primary/40 bg-primary/5"
                      : "border-border bg-background hover:bg-muted/40"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={submitting}
                    onChange={() => handleToggleGroup(group.id)}
                    className="mt-0.5 w-4 h-4 accent-primary shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-semibold text-foreground">
                      {group.label}
                    </p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {group.description}
                    </p>
                    {group.warning && (
                      <p className="text-xs font-medium text-amber-700 dark:text-amber-400 leading-relaxed">
                        {group.warning}
                      </p>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* Optional Opt-In Groups (Unchecked by Default) */}
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Optional Opt-In Changes (Unchecked by Default)
          </p>
          <div className="space-y-2">
            {RESET_GROUP_DEFINITIONS.filter((g) => !g.defaultSelected).map((group) => {
              const checked = selectedGroups[group.id];
              return (
                <label
                  key={group.id}
                  className={`flex items-start gap-3 p-3.5 rounded-xl border transition-colors cursor-pointer ${
                    checked
                      ? "border-amber-500/50 bg-amber-500/10"
                      : "border-border bg-muted/20 hover:bg-muted/35"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={submitting}
                    onChange={() => handleToggleGroup(group.id)}
                    className="mt-0.5 w-4 h-4 accent-primary shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {group.label}
                      </span>
                      <AdminBadge variant="warning">Optional Opt-In</AdminBadge>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {group.description}
                    </p>
                    {group.warning && (
                      <p className="text-xs font-medium text-amber-700 dark:text-amber-400 leading-relaxed">
                        {group.warning}
                      </p>
                    )}
                  </div>
                </label>
              );
            })}

            <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-1.5">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSubmissionMode}
                  disabled={submitting}
                  onChange={handleToggleSubmissionMode}
                  className="mt-0.5 w-4 h-4 accent-primary shrink-0 cursor-pointer"
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {SUBMISSION_MODE_OPT_IN_META.label}
                    </span>
                    <AdminBadge variant="warning">Optional Opt-In</AdminBadge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {SUBMISSION_MODE_OPT_IN_META.warning}
                  </p>
                </div>
              </label>
            </div>
          </div>
        </div>

        {/* Explicit Protection / Exclusion List */}
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-2">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Protected &amp; Excluded Data (Never Modified or Deleted)
          </p>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {TIER3_EXCLUSION_SUMMARY.map((item) => (
              <li key={item.category} className="leading-relaxed">
                <strong className="text-foreground">{item.category}:</strong>{" "}
                {item.details}
              </li>
            ))}
          </ul>
        </div>

        {/* Typed Phrase Verification */}
        <AdminField
          label={
            <>
              Type{" "}
              <code className="font-mono text-destructive">
                {RESET_CONFIRMATION_PHRASE}
              </code>{" "}
              to confirm
            </>
          }
          rightLabel={
            phraseMatches ? (
              <AdminBadge variant="success">
                <CheckCircle2 className="w-3 h-3" /> Matched
              </AdminBadge>
            ) : null
          }
          helper={`Operation ID: ${operationId}`}
        >
          <input
            type="text"
            value={confirmationPhrase}
            disabled={submitting}
            onChange={(e) => setConfirmationPhrase(e.target.value)}
            placeholder={RESET_CONFIRMATION_PHRASE}
            aria-label="Confirmation phrase"
            autoComplete="off"
            spellCheck={false}
            className={ADMIN_INPUT_MONO_CLASS}
          />
        </AdminField>

        {/* Error / Retry Banner */}
        {errorState && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive space-y-1.5"
          >
            <p className="font-semibold flex items-center gap-1.5">
              <XCircle className="w-4 h-4 shrink-0" />
              {errorState.message}
            </p>
            {errorState.failedKeys && errorState.failedKeys.length > 0 && (
              <p className="font-mono text-[11px] break-all">
                Failed keys: {errorState.failedKeys.join(", ")}
              </p>
            )}
            <p className="text-muted-foreground">
              Retry will safely reuse Operation ID{" "}
              <code className="font-mono text-foreground">{operationId}</code> so
              already completed steps are never duplicated.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
          <AdminActionButton
            variant="secondary"
            size="card"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[44px]"
          >
            Cancel
          </AdminActionButton>
          <AdminActionButton
            variant="danger"
            size="card"
            icon={RotateCcw}
            loading={submitting}
            disabled={!canConfirm}
            onClick={handleExecuteReset}
            className="min-h-[44px]"
          >
            {submitting
              ? "Restoring Defaults..."
              : errorState
              ? "Retry Restore Defaults"
              : "Confirm Restore Defaults"}
          </AdminActionButton>
        </div>
      </div>
    </AdminModal>
  );
}
