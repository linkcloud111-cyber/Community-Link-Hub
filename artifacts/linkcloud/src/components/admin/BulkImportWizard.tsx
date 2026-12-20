import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import {
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  AdminActionButton,
  AdminBadge,
  AdminField,
  AdminModal,
} from "@/components/admin/AdminConsoleUI";
import {
  ALLOWED_MINIMUM_AGE_OPTIONS,
  BULK_IMPORT_FIELDS,
  BULK_IMPORT_LIMITS,
  XLSX_PENDING_MESSAGE,
  autoMapHeaders,
  buildHeaderOnlyCsvTemplate,
  type BulkImportFieldKey,
} from "@/lib/bulk-import-policy";
import {
  buildManualRow,
  parseTabularText,
  validateImportFileMeta,
} from "@/lib/bulk-import-parser";
import {
  validateBulkRowsBatch,
  type BulkBatchValidationPreview,
  type BulkRowValidationResult,
  type BulkValidationReferenceData,
} from "@/lib/bulk-import-validator";
import {
  downloadErrorReportCsv,
  loadBulkImportResumeState,
  postImportChunkWithBackoff,
  saveBulkImportResumeState,
  triggerCsvDownload,
  type BulkImportConfigSummary,
  type BulkImportResumeState,
  type ImportRowOutcome,
} from "@/lib/bulk-import-client";
import { computeInviteLinkHash, normalizeInviteLink } from "@/lib/link-index";
import type { Group } from "@/lib/types";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { getGroupLimits } from "@/lib/group-validation";

type WizardStep = "source" | "map" | "review" | "import" | "result";
type SourceMode = "csv" | "paste" | "manual";
type ReviewTab = "valid" | "invalid" | "duplicate";

export interface BulkImportWizardProps {
  open: boolean;
  onClose: () => void;
  existingGroups: Group[];
  config: BulkImportConfigSummary | null;
  onCompleted: () => void;
}

const EMPTY_MANUAL: Record<BulkImportFieldKey, string> = {
  name: "",
  tagline: "",
  platform: "",
  category: "",
  contentType: "",
  language: "",
  state: "",
  district: "",
  city: "",
  description: "",
  rules: "",
  minimumAge: "All Ages",
  tags: "",
  joinUrl: "",
  logoUrl: "",
};

function generateBatchId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `batch_${Date.now().toString(36)}_${rand}`;
}

export default function BulkImportWizard({
  open,
  onClose,
  existingGroups,
  config,
  onCompleted,
}: BulkImportWizardProps) {
  const { settings } = useSiteSettings();
  const groupLimits = getGroupLimits(settings);
  const {
    activeCategories,
    activePlatforms,
    activeContentTypes,
    activeLanguages,
  } = useTaxonomy();
  const { states, districts, cities } = useAppLocation();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pauseRequestedRef = useRef(false);

  const [step, setStep] = useState<WizardStep>("source");
  const [sourceMode, setSourceMode] = useState<SourceMode>("csv");
  const [showGuide, setShowGuide] = useState(false);

  const [fileName, setFileName] = useState("import.csv");
  const [pasteText, setPasteText] = useState("");
  const [manualForm, setManualForm] = useState<Record<BulkImportFieldKey, string>>({ ...EMPTY_MANUAL });
  const [sourceError, setSourceError] = useState("");

  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, string>>>([]);
  const [mapping, setMapping] = useState<Record<string, BulkImportFieldKey | "">>({});

  const [reviewTab, setReviewTab] = useState<ReviewTab>("valid");
  const [validating, setValidating] = useState(false);
  const [preview, setPreview] = useState<BulkBatchValidationPreview | null>(null);
  const [mappedRows, setMappedRows] = useState<Array<Record<string, any>>>([]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState<Record<string, string>>({});

  const [resumeCandidate, setResumeCandidate] = useState<BulkImportResumeState | null>(() =>
    loadBulkImportResumeState()
  );
  const [runningImport, setRunningImport] = useState(false);
  const [paused, setPaused] = useState(false);
  const [retryNotice, setRetryNotice] = useState("");
  const [batchId, setBatchId] = useState("");
  const [chunkProgress, setChunkProgress] = useState({ current: 0, total: 0 });
  const [outcomes, setOutcomes] = useState<ImportRowOutcome[]>([]);
  const [counts, setCounts] = useState({ created: 0, duplicates: 0, failed: 0 });

  const refData = useMemo<BulkValidationReferenceData>(() => {
    return {
      categories: activeCategories.map((c) => ({
        id: c.id,
        name: c.name,
        slug: (c as any).slug,
        enabled: c.enabled !== false,
      })),
      platforms: activePlatforms.map((p) => ({
        id: p.id,
        name: p.name,
        slug: (p as any).slug,
        enabled: p.enabled !== false,
        status: (p as any).status || "active",
        invitePattern: p.invitePattern,
      })),
      contentTypes: activeContentTypes.map((c) => ({
        id: c.id,
        name: c.name,
        enabled: c.enabled !== false,
        status: (c as any).status || "active",
      })),
      languages: activeLanguages.map((l) => ({
        id: l.id,
        name: l.name,
        enabled: l.enabled !== false,
        status: (l as any).status || "active",
      })),
      states: states.map((s) => ({
        id: s.id,
        name: s.name,
        enabled: (s as any).enabled !== false,
        status: (s as any).status || "active",
      })),
      districts: districts.map((d) => ({
        id: d.id,
        name: d.name,
        stateName: d.stateName,
        enabled: (d as any).enabled !== false,
        status: (d as any).status || "active",
      })),
      cities: cities.map((c) => ({
        id: c.id,
        name: c.name,
        stateName: c.stateName,
        districtName: c.districtName,
        enabled: (c as any).enabled !== false,
        status: (c as any).status || "active",
      })),
      limits: groupLimits,
    };
  }, [activeCategories, activePlatforms, activeContentTypes, activeLanguages, states, districts, cities, groupLimits]);

  const computeExistingLinkHashes = async (): Promise<Set<string>> => {
    const set = new Set<string>();
    for (const g of existingGroups) {
      if (!g.joinUrl) continue;
      const norm = normalizeInviteLink(g.joinUrl);
      if (norm) {
        const hash = await computeInviteLinkHash(norm);
        if (hash) set.add(hash);
      }
    }
    return set;
  };

  const runPreviewValidation = async (rowsToCheck: Array<Record<string, any>>) => {
    setValidating(true);
    try {
      const existingHashes = await computeExistingLinkHashes();
      const res = await validateBulkRowsBatch(rowsToCheck, refData, existingHashes);
      setPreview(res);
      setMappedRows(rowsToCheck);
      if (res.validRows.length === 0 && res.invalidRows.length > 0) {
        setReviewTab("invalid");
      } else if (res.validRows.length === 0 && res.duplicateRows.length > 0) {
        setReviewTab("duplicate");
      } else {
        setReviewTab("valid");
      }
      setStep("review");
    } catch (err: any) {
      toast.error(err?.message || "Failed to validate rows.");
    } finally {
      setValidating(false);
    }
  };

  const handleDownloadTemplate = () => {
    const tpl = buildHeaderOnlyCsvTemplate();
    triggerCsvDownload("linkcloud_group_import_template.csv", tpl);
    toast.success("Downloaded header-only CSV template.");
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setSourceError("");
    const file = e.target.files?.[0];
    if (!file) return;
    const metaCheck = validateImportFileMeta(file.name, file.size);
    if (!metaCheck.ok) {
      setSourceError(metaCheck.error);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseTabularText(text);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setSourceError("File contains no data rows to import.");
        return;
      }
      setFileName(file.name);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setMapping(autoMapHeaders(parsed.headers));
      setStep("map");
    } catch (err: any) {
      setSourceError(err?.message || "Could not read CSV file.");
    }
  };

  const handleParsePaste = () => {
    setSourceError("");
    if (!pasteText.trim()) {
      setSourceError("Paste rows from Excel, Google Sheets, or CSV before continuing.");
      return;
    }
    const parsed = parseTabularText(pasteText);
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      setSourceError("No data rows detected. Include a header row followed by at least one group row.");
      return;
    }
    if (parsed.warnings.length > 0) {
      toast.info(parsed.warnings.join(" "));
    }
    setFileName("pasted_rows.tsv");
    setHeaders(parsed.headers);
    setRawRows(parsed.rows);
    setMapping(autoMapHeaders(parsed.headers));
    setStep("map");
  };

  const handleAddManualRow = async () => {
    setSourceError("");
    const row = buildManualRow(manualForm);
    setFileName("manual_entry.csv");
    setSourceMode("manual");
    await runPreviewValidation([row]);
  };

  const handleApplyMapping = async () => {
    const mappedKeys = new Set(Object.values(mapping).filter(Boolean));
    const missingRequired = BULK_IMPORT_FIELDS.filter(
      (f) => f.required && !mappedKeys.has(f.key)
    ).map((f) => f.label);

    if (missingRequired.length > 0) {
      toast.error(`Map required columns first: ${missingRequired.join(", ")}`);
      return;
    }

    const transformed = rawRows.map((raw) => {
      const out: Record<string, any> = {};
      for (const [srcCol, targetField] of Object.entries(mapping)) {
        if (!targetField) continue;
        out[targetField] = raw[srcCol] ?? "";
      }
      return out;
    });
    await runPreviewValidation(transformed);
  };

  const handleRemoveRow = async (rowNumber: number) => {
    const nextRows = mappedRows.filter((_, idx) => idx + 1 !== rowNumber);
    await runPreviewValidation(nextRows);
  };

  const handleStartEditRow = (row: BulkRowValidationResult) => {
    setEditingIndex(row.rowNumber - 1);
    const src = mappedRows[row.rowNumber - 1] || {};
    const draft: Record<string, string> = {};
    for (const f of BULK_IMPORT_FIELDS) {
      draft[f.key] = String(src[f.key] ?? "");
    }
    setEditingDraft(draft);
  };

  const handleSaveEditRow = async () => {
    if (editingIndex === null) return;
    const nextRows = mappedRows.map((r, idx) =>
      idx === editingIndex ? { ...editingDraft } : r
    );
    setEditingIndex(null);
    await runPreviewValidation(nextRows);
  };

  const executeChunkLoop = async (state: BulkImportResumeState) => {
    pauseRequestedRef.current = false;
    setRunningImport(true);
    setPaused(false);
    setRetryNotice("");
    setBatchId(state.batchId);
    setChunkProgress({ current: state.nextChunkIndex, total: state.totalChunks });
    setOutcomes(state.outcomes);
    setCounts(state.counts);
    setStep("import");

    let current = { ...state };
    const chunkSize = BULK_IMPORT_LIMITS.chunkSize;

    for (let c = current.nextChunkIndex; c < current.totalChunks; c++) {
      if (pauseRequestedRef.current) {
        current = { ...current, nextChunkIndex: c, paused: true, updatedAt: new Date().toISOString() };
        saveBulkImportResumeState(current);
        setPaused(true);
        setRunningImport(false);
        setResumeCandidate(current);
        toast.info("Import paused. You can resume now or after reloading.");
        return;
      }

      const slice = current.rows.slice(c * chunkSize, (c + 1) * chunkSize);
      const isFinalChunk = c === current.totalChunks - 1;

      const res = await postImportChunkWithBackoff(
        {
          batchId: current.batchId,
          fileName: current.fileName,
          sourceType: current.sourceType,
          chunkIndex: c,
          totalRows: current.rows.length,
          isFinalChunk,
          rows: slice,
        },
        (attempt, delayMs) => {
          setRetryNotice(
            `Server temporarily busy (503). Retrying chunk ${c + 1}/${current.totalChunks} (attempt ${attempt}) in ${Math.round(delayMs / 1000)}s...`
          );
        }
      );
      setRetryNotice("");

      if (!res.ok) {
        current = { ...current, nextChunkIndex: c, paused: true, updatedAt: new Date().toISOString() };
        saveBulkImportResumeState(current);
        setResumeCandidate(current);
        setPaused(true);
        setRunningImport(false);
        toast.error(res.data?.error || `Chunk ${c + 1} failed.`);
        return;
      }

      const newOutcomes: ImportRowOutcome[] = Array.isArray(res.data?.outcomes) ? res.data.outcomes : [];
      const cCounts = res.data?.counts || { created: 0, duplicates: 0, failed: 0 };
      current = {
        ...current,
        nextChunkIndex: c + 1,
        outcomes: [...current.outcomes, ...newOutcomes],
        counts: {
          created: current.counts.created + Number(cCounts.created || 0),
          duplicates: current.counts.duplicates + Number(cCounts.duplicates || 0),
          failed: current.counts.failed + Number(cCounts.failed || 0),
        },
        paused: false,
        updatedAt: new Date().toISOString(),
      };
      saveBulkImportResumeState(current);
      setOutcomes(current.outcomes);
      setCounts(current.counts);
      setChunkProgress({ current: c + 1, total: current.totalChunks });
    }

    saveBulkImportResumeState(null);
    setResumeCandidate(null);
    setRunningImport(false);
    setPaused(false);
    setStep("result");
    onCompleted();
    toast.success(`Import finished: ${current.counts.created} created as pending.`);
  };

  const handleStartImport = async () => {
    if (!preview || preview.validRows.length === 0) {
      toast.error("No valid rows ready to import.");
      return;
    }
    const rowsForServer = preview.validRows.map((v) => ({
      ...(v.raw || {}),
      __rowNumber: v.rowNumber,
    }));
    const totalChunks = Math.ceil(rowsForServer.length / BULK_IMPORT_LIMITS.chunkSize);
    const initial: BulkImportResumeState = {
      batchId: generateBatchId(),
      fileName,
      sourceType: sourceMode,
      rows: rowsForServer,
      nextChunkIndex: 0,
      totalChunks,
      outcomes: [],
      counts: { created: 0, duplicates: 0, failed: 0 },
      paused: false,
      updatedAt: new Date().toISOString(),
    };
    saveBulkImportResumeState(initial);
    await executeChunkLoop(initial);
  };

  const handleRetryFailedTransient = async () => {
    const stored = loadBulkImportResumeState();
    if (stored) {
      await executeChunkLoop(stored);
    }
  };

  const handleDownloadReviewErrors = () => {
    if (!preview) return;
    const rows = [
      ...preview.invalidRows.map((r) => ({
        rowNumber: r.rowNumber,
        status: "invalid",
        name: r.raw?.name || "",
        joinUrl: r.raw?.joinUrl || "",
        reason: r.errors.join(" "),
      })),
      ...preview.duplicateRows.map((r) => ({
        rowNumber: r.rowNumber,
        status: "duplicate",
        name: r.raw?.name || "",
        joinUrl: r.raw?.joinUrl || "",
        reason: r.duplicateReason,
      })),
    ];
    downloadErrorReportCsv("bulk_import_review_issues.csv", rows);
  };

  const handleDownloadOutcomeErrors = () => {
    const issues = outcomes
      .filter((o) => o.status !== "created")
      .map((o) => ({
        rowNumber: o.rowNumber,
        status: o.status,
        reason: o.reason || "Skipped",
      }));
    downloadErrorReportCsv(`${batchId || "import"}_errors.csv`, issues);
  };

  const handleResetWizard = () => {
    setStep("source");
    setSourceError("");
    setHeaders([]);
    setRawRows([]);
    setMapping({});
    setPreview(null);
    setMappedRows([]);
    setEditingIndex(null);
    setOutcomes([]);
    setCounts({ created: 0, duplicates: 0, failed: 0 });
    setChunkProgress({ current: 0, total: 0 });
    setPaused(false);
    setRetryNotice("");
  };

  const handleSafeClose = () => {
    if (runningImport) {
      toast.info("Pause or wait for the current chunk to finish before closing.");
      return;
    }
    onClose();
  };

  const progressPct =
    chunkProgress.total > 0
      ? Math.round((chunkProgress.current / chunkProgress.total) * 100)
      : 0;

  return (
    <AdminModal
      open={open}
      onClose={handleSafeClose}
      title="Bulk Group Import"
      icon={UploadCloud}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Stepper indicator */}
        <nav aria-label="Import wizard steps" className="flex flex-wrap items-center gap-2 text-xs">
          {(["source", "map", "review", "import", "result"] as WizardStep[]).map((s, idx) => {
            const labels: Record<WizardStep, string> = {
              source: "1. Source",
              map: "2. Map Columns",
              review: "3. Review",
              import: "4. Import",
              result: "5. Summary",
            };
            const active = step === s;
            return (
              <span
                key={s}
                className={`px-2.5 py-1 rounded-md border font-medium ${
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-muted/40 text-muted-foreground"
                }`}
                aria-current={active ? "step" : undefined}
              >
                {labels[s]}
              </span>
            );
          })}
        </nav>

        {/* Spark budget & kill switch notice */}
        {config && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground">
              Daily import writes: <strong className="text-foreground">{config.writesUsedToday}</strong> /{" "}
              <strong className="text-foreground">{config.dailyWriteBudget}</strong> (Firebase Spark shares ~
              {config.sparkDailyWriteLimit.toLocaleString()} writes/day with the entire site).
            </span>
            {!config.enabled && (
              <AdminBadge variant="danger">
                {config.killedByEnv ? "Disabled by env" : "Paused in settings"}
              </AdminBadge>
            )}
          </div>
        )}

        {/* Resume banner if interrupted batch exists in sessionStorage */}
        {step === "source" && resumeCandidate && (
          <div className="rounded-lg border border-border bg-primary/5 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-foreground">
                Interrupted import found: {resumeCandidate.fileName}
              </p>
              <p className="text-muted-foreground">
                Completed {resumeCandidate.nextChunkIndex} of {resumeCandidate.totalChunks} chunks (
                {resumeCandidate.counts.created} created so far).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <AdminActionButton
                variant="primary"
                size="sm"
                icon={Play}
                onClick={handleRetryFailedTransient}
              >
                Resume Import
              </AdminActionButton>
              <AdminActionButton
                variant="subtle"
                size="sm"
                onClick={() => {
                  saveBulkImportResumeState(null);
                  setResumeCandidate(null);
                }}
              >
                Discard
              </AdminActionButton>
            </div>
          </div>
        )}

        {/* STEP 1: SOURCE */}
        {step === "source" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Import source modes">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === "csv"}
                  onClick={() => {
                    setSourceMode("csv");
                    setSourceError("");
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    sourceMode === "csv"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  }`}
                >
                  CSV Upload
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === "paste"}
                  onClick={() => {
                    setSourceMode("paste");
                    setSourceError("");
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    sourceMode === "paste"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  }`}
                >
                  Excel / Sheets Paste
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === "manual"}
                  onClick={() => {
                    setSourceMode("manual");
                    setSourceError("");
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    sourceMode === "manual"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  }`}
                >
                  Manual Single Row
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  icon={Download}
                  onClick={handleDownloadTemplate}
                >
                  Header-Only CSV Template
                </AdminActionButton>
                <AdminActionButton
                  variant="subtle"
                  size="sm"
                  icon={HelpCircle}
                  onClick={() => setShowGuide((prev) => !prev)}
                >
                  {showGuide ? "Hide Field Guide" : "Field Guide"}
                </AdminActionButton>
              </div>
            </div>

            {showGuide && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs space-y-3 max-h-60 overflow-y-auto">
                <p className="font-semibold text-foreground">
                  Imported listings are always saved as <span className="font-mono">pending</span> with no owner account, email, consent, or verification flags.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {BULK_IMPORT_FIELDS.map((f) => (
                    <div key={f.key} className="rounded border border-border bg-background p-2">
                      <p className="font-semibold text-foreground">
                        {f.label} <span className="font-mono text-muted-foreground">({f.key})</span>{" "}
                        {f.required && <span className="text-destructive">*</span>}
                      </p>
                      <p className="text-muted-foreground">{f.description}</p>
                    </div>
                  ))}
                </div>
                <div className="space-y-1 text-muted-foreground">
                  <p>
                    <strong className="text-foreground">Live Platforms:</strong>{" "}
                    {activePlatforms.map((p) => p.name).join(", ") || "None"}
                  </p>
                  <p>
                    <strong className="text-foreground">Live Categories:</strong>{" "}
                    {activeCategories.map((c) => c.name).join(", ") || "None"}
                  </p>
                  <p>
                    <strong className="text-foreground">Minimum Age:</strong>{" "}
                    {ALLOWED_MINIMUM_AGE_OPTIONS.join(", ")}
                  </p>
                </div>
              </div>
            )}

            {sourceMode === "csv" && (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center space-y-3">
                <FileSpreadsheet className="w-8 h-8 mx-auto text-primary" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    Upload a UTF-8 CSV file (max 5 MB, up to {BULK_IMPORT_LIMITS.maxRows.toLocaleString()} rows)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Supports commas, semicolons, tabs, quoted multiline descriptions, BOM, and Hindi/Unicode text.
                  </p>
                  <p className="text-xs text-muted-foreground font-medium">
                    Note: {XLSX_PENDING_MESSAGE}
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt,.xlsx,.xlsm"
                  aria-label="Upload CSV file for bulk import"
                  onChange={handleFileChange}
                  className="block mx-auto text-xs text-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-border file:bg-background file:text-xs file:font-semibold file:cursor-pointer"
                />
              </div>
            )}

            {sourceMode === "paste" && (
              <div className="space-y-3">
                <AdminField
                  label="Paste rows from Excel or Google Sheets (with header row)"
                  helper="Tab-separated or comma-separated text supported. Maximum 2,000 rows."
                >
                  <textarea
                    rows={8}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="name	platform	category	state	district	city	description	tags	joinUrl"
                    aria-label="Paste tabular group rows"
                    className={ADMIN_TEXTAREA_CLASS}
                  />
                </AdminField>
                <div className="flex justify-end">
                  <AdminActionButton variant="primary" onClick={handleParsePaste}>
                    Parse &amp; Map Columns
                  </AdminActionButton>
                </div>
              </div>
            )}

            {sourceMode === "manual" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {BULK_IMPORT_FIELDS.map((f) => (
                    <AdminField
                      key={f.key}
                      label={`${f.label}${f.required ? " *" : ""}`}
                      className={f.key === "description" || f.key === "rules" ? "sm:col-span-2" : ""}
                    >
                      {f.key === "description" || f.key === "rules" ? (
                        <textarea
                          rows={2}
                          value={manualForm[f.key]}
                          onChange={(e) =>
                            setManualForm((prev) => ({ ...prev, [f.key]: e.target.value }))
                          }
                          className={ADMIN_TEXTAREA_CLASS}
                        />
                      ) : f.key === "minimumAge" ? (
                        <select
                          value={manualForm.minimumAge}
                          onChange={(e) =>
                            setManualForm((prev) => ({ ...prev, minimumAge: e.target.value }))
                          }
                          className={ADMIN_SELECT_CLASS}
                        >
                          {ALLOWED_MINIMUM_AGE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={manualForm[f.key]}
                          onChange={(e) =>
                            setManualForm((prev) => ({ ...prev, [f.key]: e.target.value }))
                          }
                          className={ADMIN_INPUT_CLASS}
                        />
                      )}
                    </AdminField>
                  ))}
                </div>
                <div className="flex justify-end">
                  <AdminActionButton
                    variant="primary"
                    loading={validating}
                    onClick={handleAddManualRow}
                  >
                    Validate Row
                  </AdminActionButton>
                </div>
              </div>
            )}

            {sourceError && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{sourceError}</span>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: MAP */}
        {step === "map" && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Detected <strong>{headers.length}</strong> column(s) and <strong>{rawRows.length}</strong> row(s) from{" "}
              <span className="font-mono text-foreground">{fileName}</span>. Confirm how each column maps to LinkCloud fields.
            </p>
            <div className="max-h-80 overflow-y-auto border border-border rounded-lg divide-y divide-border">
              {headers.map((header) => (
                <div
                  key={header}
                  className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">{header}</p>
                    <p className="text-muted-foreground truncate">
                      Sample: {rawRows[0]?.[header] || "(empty)"}
                    </p>
                  </div>
                  <select
                    aria-label={`Map column ${header}`}
                    value={mapping[header] || ""}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [header]: e.target.value as BulkImportFieldKey | "",
                      }))
                    }
                    className={`${ADMIN_SELECT_CLASS} sm:w-56`}
                  >
                    <option value="">-- Ignore column --</option>
                    {BULK_IMPORT_FIELDS.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                        {f.required ? " *" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <AdminActionButton variant="secondary" onClick={() => setStep("source")}>
                Back
              </AdminActionButton>
              <AdminActionButton variant="primary" loading={validating} onClick={handleApplyMapping}>
                Validate Rows
              </AdminActionButton>
            </div>
          </div>
        )}

        {/* STEP 3: REVIEW */}
        {step === "review" && preview && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Validation preview buckets">
                <button
                  type="button"
                  role="tab"
                  aria-selected={reviewTab === "valid"}
                  onClick={() => setReviewTab("valid")}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    reviewTab === "valid"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground"
                  }`}
                >
                  Valid ({preview.validRows.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={reviewTab === "invalid"}
                  onClick={() => setReviewTab("invalid")}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    reviewTab === "invalid"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground"
                  }`}
                >
                  Invalid ({preview.invalidRows.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={reviewTab === "duplicate"}
                  onClick={() => setReviewTab("duplicate")}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    reviewTab === "duplicate"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground"
                  }`}
                >
                  Duplicates ({preview.duplicateRows.length})
                </button>
              </div>
              {(preview.invalidRows.length > 0 || preview.duplicateRows.length > 0) && (
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  icon={Download}
                  onClick={handleDownloadReviewErrors}
                >
                  Download Issues CSV
                </AdminActionButton>
              )}
            </div>

            {editingIndex !== null && (
              <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-3">
                <p className="text-xs font-semibold text-foreground">
                  Editing Row #{editingIndex + 1}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {BULK_IMPORT_FIELDS.map((f) => (
                    <AdminField key={f.key} label={f.label}>
                      <input
                        type="text"
                        value={editingDraft[f.key] ?? ""}
                        onChange={(e) =>
                          setEditingDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
                        }
                        className={ADMIN_INPUT_CLASS}
                      />
                    </AdminField>
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  <AdminActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditingIndex(null)}
                  >
                    Cancel Edit
                  </AdminActionButton>
                  <AdminActionButton
                    variant="primary"
                    size="sm"
                    loading={validating}
                    onClick={handleSaveEditRow}
                  >
                    Save &amp; Re-validate
                  </AdminActionButton>
                </div>
              </div>
            )}

            <div className="max-h-72 overflow-y-auto border border-border rounded-lg divide-y divide-border text-xs">
              {(reviewTab === "valid"
                ? preview.validRows
                : reviewTab === "invalid"
                ? preview.invalidRows
                : preview.duplicateRows
              ).length === 0 ? (
                <p className="p-4 text-center text-muted-foreground">No rows in this tab.</p>
              ) : (
                (reviewTab === "valid"
                  ? preview.validRows
                  : reviewTab === "invalid"
                  ? preview.invalidRows
                  : preview.duplicateRows
                )
                  .slice(0, 150)
                  .map((row) => (
                    <div key={row.rowNumber} className="p-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-muted-foreground">#{row.rowNumber}</span>
                          <span className="font-semibold text-foreground truncate">
                            {row.data?.name || row.raw?.name || "(untitled)"}
                          </span>
                          {row.isCustomCity && <AdminBadge variant="warning">Custom City</AdminBadge>}
                        </div>
                        <p className="text-muted-foreground truncate">
                          {row.raw?.platform} • {row.raw?.category} • {row.raw?.city}, {row.raw?.state}
                        </p>
                        {row.errors.length > 0 && (
                          <p className="text-destructive">{row.errors.join(" ")}</p>
                        )}
                        {"duplicateReason" in row && (row as any).duplicateReason && (
                          <p className="text-muted-foreground">{(row as any).duplicateReason}</p>
                        )}
                        {row.warnings.length > 0 && (
                          <p className="text-muted-foreground">{row.warnings.join(" ")}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <AdminActionButton
                          variant="secondary"
                          size="sm"
                          onClick={() => handleStartEditRow(row)}
                        >
                          Edit
                        </AdminActionButton>
                        <AdminActionButton
                          variant="danger-ghost"
                          size="sm"
                          icon={Trash2}
                          onClick={() => handleRemoveRow(row.rowNumber)}
                        >
                          Remove
                        </AdminActionButton>
                      </div>
                    </div>
                  ))
              )}
            </div>

            <div className="flex flex-wrap justify-between gap-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => setStep(sourceMode === "manual" ? "source" : "map")}
              >
                Back
              </AdminActionButton>
              <AdminActionButton
                variant="primary"
                disabled={preview.validRows.length === 0 || config?.enabled === false}
                onClick={handleStartImport}
              >
                Import {preview.validRows.length} Valid Row{preview.validRows.length === 1 ? "" : "s"} as Pending
              </AdminActionButton>
            </div>
          </div>
        )}

        {/* STEP 4: IMPORT PROGRESS */}
        {step === "import" && (
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span>
                  Chunk {chunkProgress.current} / {chunkProgress.total} ({BULK_IMPORT_LIMITS.chunkSize} rows/chunk, concurrency 1)
                </span>
                <span>{progressPct}%</span>
              </div>
              <div
                className="w-full h-2.5 rounded-full bg-muted overflow-hidden"
                role="progressbar"
                aria-valuenow={progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {retryNotice && (
              <div className="rounded-lg border border-border bg-muted/40 p-2.5 text-xs text-muted-foreground">
                {retryNotice}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-lg border border-border p-2.5">
                <span className="block text-muted-foreground">Created</span>
                <strong className="text-base text-foreground">{counts.created}</strong>
              </div>
              <div className="rounded-lg border border-border p-2.5">
                <span className="block text-muted-foreground">Duplicates</span>
                <strong className="text-base text-foreground">{counts.duplicates}</strong>
              </div>
              <div className="rounded-lg border border-border p-2.5">
                <span className="block text-muted-foreground">Failed</span>
                <strong className="text-base text-destructive">{counts.failed}</strong>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {runningImport && (
                <AdminActionButton
                  variant="secondary"
                  icon={Pause}
                  onClick={() => {
                    pauseRequestedRef.current = true;
                  }}
                >
                  Pause After Chunk
                </AdminActionButton>
              )}
              {paused && (
                <AdminActionButton
                  variant="primary"
                  icon={Play}
                  onClick={handleRetryFailedTransient}
                >
                  Resume Import
                </AdminActionButton>
              )}
            </div>
          </div>
        )}

        {/* STEP 5: RESULT */}
        {step === "result" && (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/30 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-primary shrink-0" />
              <div className="space-y-1 text-xs">
                <p className="text-sm font-semibold text-foreground">
                  Import Complete — Batch <span className="font-mono">{batchId}</span>
                </p>
                <p className="text-muted-foreground">
                  Created <strong>{counts.created}</strong> pending listing(s), skipped{" "}
                  <strong>{counts.duplicates}</strong> duplicate/blocked link(s), and rejected{" "}
                  <strong>{counts.failed}</strong> invalid row(s).
                </p>
              </div>
            </div>

            {outcomes.some((o) => o.status !== "created") && (
              <div className="flex justify-start">
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  icon={Download}
                  onClick={handleDownloadOutcomeErrors}
                >
                  Download Formula-Safe Error Report CSV
                </AdminActionButton>
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-border">
              <AdminActionButton variant="secondary" icon={RotateCcw} onClick={handleResetWizard}>
                Start Another Import
              </AdminActionButton>
              <AdminActionButton variant="primary" onClick={handleSafeClose}>
                Done
              </AdminActionButton>
            </div>
          </div>
        )}
      </div>
    </AdminModal>
  );
}
