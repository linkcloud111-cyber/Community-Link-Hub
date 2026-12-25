import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Info,
  Save,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import type { CmsPageAdminOverview } from "@/lib/types";
import {
  DEFAULT_LEGAL_OWNER_FACTS,
  isPlaceholderOrLegacyEmail,
  LEGAL_TOKEN_LABELS,
  type LegalOwnerFactPageSlug,
  type LegalOwnerFacts,
} from "@/lib/legal-content";
import { CMS_PAGE_LABELS } from "@/lib/cms-schema";
import { adminFetchLegalOwnerFacts, adminSaveLegalOwnerFacts } from "@/lib/cms-client";
import {
  AdminActionButton,
  AdminBadge,
  AdminCard,
  AdminCardTitle,
  AdminLoadingBox,
} from "@/components/admin/AdminConsoleUI";

interface LegalOwnerFactsPanelProps {
  user: User | null;
  legalPages: CmsPageAdminOverview[];
  onSaved?: () => Promise<void> | void;
}

const LEGAL_DATE_FIELDS: { slug: LegalOwnerFactPageSlug; label: string }[] = [
  { slug: "privacy", label: "Privacy Policy" },
  { slug: "terms", label: "Terms & Conditions" },
  { slug: "dmca", label: "DMCA & Copyright" },
  { slug: "disclaimer", label: "Legal Disclaimer" },
];

export default function LegalOwnerFactsPanel({
  user,
  legalPages,
  onSaved,
}: LegalOwnerFactsPanelProps) {
  const [facts, setFacts] = useState<LegalOwnerFacts>(DEFAULT_LEGAL_OWNER_FACTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    adminFetchLegalOwnerFacts(user)
      .then((data) => {
        if (!active) return;
        setFacts({
          ...DEFAULT_LEGAL_OWNER_FACTS,
          ...(data || {}),
          effectiveDates: {
            ...DEFAULT_LEGAL_OWNER_FACTS.effectiveDates,
            ...(data?.effectiveDates || {}),
          },
        });
      })
      .catch((err: any) => {
        if (!active) return;
        setLoadError(err?.message || "Failed to load Legal Owner Facts.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const emailInvalidOrLegacy =
    Boolean(facts.legalContactEmail.trim()) &&
    isPlaceholderOrLegacyEmail(facts.legalContactEmail);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (facts.contactEmailConfirmed && isPlaceholderOrLegacyEmail(facts.legalContactEmail)) {
      toast.error(
        "Enter a real, active monitored email (not a placeholder or @linkcloud.in address) before marking it confirmed."
      );
      return;
    }
    setSaving(true);
    try {
      const res = await adminSaveLegalOwnerFacts(user, facts);
      if (res?.ownerFacts) {
        setFacts({
          ...DEFAULT_LEGAL_OWNER_FACTS,
          ...res.ownerFacts,
          effectiveDates: {
            ...DEFAULT_LEGAL_OWNER_FACTS.effectiveDates,
            ...(res.ownerFacts.effectiveDates || {}),
          },
        });
      }
      toast.success(
        res?.message ||
          "Legal Owner Facts saved. Unconfirmed or blank fields stay safely omitted on public pages."
      );
      await onSaved?.();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save Legal Owner Facts.");
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "w-full px-3 py-2 bg-background border border-border rounded-xl text-xs outline-none focus:ring-2 focus:ring-primary";

  return (
    <div className="space-y-5">
      {/* W2: Single-Source Owner Facts Form */}
      <AdminCard className="space-y-4">
        <AdminCardTitle
          icon={FileCheck2}
          title="Owner Facts (Single Source for Legal Pages)"
          helper="Stored privately in settings/legal_owner_facts. Confirmed facts automatically fill matching tokens across Privacy, Terms, DMCA, and Disclaimer (EN & HI). Unset or unconfirmed facts are safely omitted from public output."
          className="mb-0"
        />

        {loading ? (
          <AdminLoadingBox label="Loading Legal Owner Facts..." />
        ) : loadError ? (
          <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Operator / Entity Name
                </label>
                <input
                  value={facts.operatorName}
                  onChange={(e) => setFacts({ ...facts, operatorName: e.target.value })}
                  placeholder="Leave blank if not yet confirmed"
                  maxLength={160}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Legal Contact Email
                </label>
                <input
                  type="email"
                  value={facts.legalContactEmail}
                  onChange={(e) =>
                    setFacts({
                      ...facts,
                      legalContactEmail: e.target.value,
                      contactEmailConfirmed: e.target.value.trim()
                        ? facts.contactEmailConfirmed
                        : false,
                    })
                  }
                  placeholder="Enter a real monitored email address"
                  maxLength={160}
                  className={inputClass}
                />
                {emailInvalidOrLegacy && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Placeholder or legacy @linkcloud.in domain detected. This email cannot be marked confirmed.
                  </p>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-border bg-muted/20 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={facts.contactEmailConfirmed}
                    disabled={!facts.legalContactEmail.trim() || emailInvalidOrLegacy}
                    onChange={(e) =>
                      setFacts({ ...facts, contactEmailConfirmed: e.target.checked })
                    }
                    className="w-4 h-4 mt-0.5 accent-primary"
                  />
                  <span className="text-xs text-foreground leading-relaxed">
                    <strong>Confirm Legal Contact Email is active and monitored.</strong>{" "}
                    <span className="text-muted-foreground">
                      When unchecked, public legal pages hide the email address and direct visitors to{" "}
                      <code className="font-mono text-foreground">/contact</code> and{" "}
                      <code className="font-mono text-foreground">/complaint</code> instead.
                    </span>
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Grievance Contact (Optional)
                </label>
                <input
                  value={facts.grievanceContact}
                  onChange={(e) => setFacts({ ...facts, grievanceContact: e.target.value })}
                  placeholder="Name/desk or leave blank"
                  maxLength={240}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Governing Court / Jurisdiction
                </label>
                <input
                  value={facts.jurisdiction}
                  onChange={(e) => setFacts({ ...facts, jurisdiction: e.target.value })}
                  placeholder="e.g., confirmed city/state/court"
                  maxLength={240}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Minimum Age Requirement
                </label>
                <input
                  value={facts.minimumAge}
                  onChange={(e) => setFacts({ ...facts, minimumAge: e.target.value })}
                  placeholder="Leave blank if undecided"
                  maxLength={160}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Breach Notification Policy
                </label>
                <input
                  value={facts.breachNotification}
                  onChange={(e) => setFacts({ ...facts, breachNotification: e.target.value })}
                  placeholder="Describe verified incident notice commitment"
                  maxLength={400}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/15 p-3.5 space-y-2.5">
              <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-primary" />
                Effective Dates (Optional — Set Only Upon Owner Approval)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {LEGAL_DATE_FIELDS.map((field) => (
                  <div key={field.slug}>
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      {field.label}
                    </label>
                    <input
                      type="date"
                      value={facts.effectiveDates[field.slug] || ""}
                      onChange={(e) =>
                        setFacts({
                          ...facts,
                          effectiveDates: {
                            ...facts.effectiveDates,
                            [field.slug]: e.target.value ? e.target.value : null,
                          },
                        })
                      }
                      className={inputClass}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-muted-foreground">
                {facts.updatedAt
                  ? `Last updated ${new Date(facts.updatedAt).toLocaleString()}${
                      facts.updatedByEmail ? ` by ${facts.updatedByEmail}` : ""
                    }`
                  : "Not saved yet — defaults remain empty until Owner enters verified facts."}
              </p>
              <AdminActionButton type="submit" variant="primary" size="sm" icon={Save} loading={saving}>
                Save Owner Facts
              </AdminActionButton>
            </div>
          </form>
        )}
      </AdminCard>

      {/* W7: Shared Read-Only Live Content Health Inspector */}
      <AdminCard className="space-y-4">
        <AdminCardTitle
          icon={ShieldCheck}
          title="Live Content Health (Read-Only)"
          helper="Computed by the same sanitizer & health inspector that serves public pages. Raw stored Firestore copies are never mutated here."
          className="mb-0"
        />

        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 text-muted-foreground border-b border-border">
              <tr>
                <th className="py-2.5 px-3 font-semibold">Legal Page</th>
                <th className="py-2.5 px-3 font-semibold">Versions</th>
                <th className="py-2.5 px-3 font-semibold">Stored Live Copy</th>
                <th className="py-2.5 px-3 font-semibold">Public API Output</th>
                <th className="py-2.5 px-3 font-semibold">EN / HI TOC</th>
                <th className="py-2.5 px-3 font-semibold">Missing Owner Facts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {legalPages.map((pg) => {
                const h = pg.liveHealth;
                const liveHasNotice = Boolean(h?.liveHasInternalNotice);
                const publicClean = h ? h.publicOutputCleanAfterSanitizer : true;
                const missingFacts = h?.missingOwnerFacts || [];
                return (
                  <tr key={pg.slug} className="align-top hover:bg-muted/15">
                    <td className="py-3 px-3">
                      <div className="font-semibold text-foreground">{CMS_PAGE_LABELS[pg.slug]}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">{pg.route}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div>Live: {h?.liveVersion != null ? `v${h.liveVersion}` : "—"}</div>
                      <div className="text-muted-foreground">
                        Draft: {h?.draftVersion != null ? `v${h.draftVersion}` : "—"}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      {!pg.hasPublished ? (
                        <AdminBadge variant="neutral">Not published</AdminBadge>
                      ) : liveHasNotice ? (
                        <div className="space-y-1">
                          <AdminBadge variant="warning">
                            <AlertTriangle className="w-3 h-3" /> Contains draft notice
                          </AdminBadge>
                          {h && h.matchedInternalPhrasesLive.length > 0 && (
                            <p className="text-[11px] text-muted-foreground max-w-[200px] leading-snug">
                              {h.matchedInternalPhrasesLive.slice(0, 3).join(", ")}
                            </p>
                          )}
                        </div>
                      ) : (
                        <AdminBadge variant="success">
                          <CheckCircle2 className="w-3 h-3" /> Clean
                        </AdminBadge>
                      )}
                      {h?.hasPlaceholderOrLegacyContact && (
                        <div className="mt-1">
                          <AdminBadge variant="danger">
                            <ShieldAlert className="w-3 h-3" /> Placeholder contact
                          </AdminBadge>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {!pg.hasPublished ? (
                        <span className="text-muted-foreground">N/A</span>
                      ) : publicClean ? (
                        <AdminBadge variant="success">
                          <CheckCircle2 className="w-3 h-3" /> Sanitized clean
                        </AdminBadge>
                      ) : (
                        <AdminBadge variant="danger">
                          Residual: {h?.residualPhrasesAfterSanitizer.slice(0, 2).join(", ")}
                        </AdminBadge>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div>
                        EN: {h?.headingCountEn ?? 0} / {h?.tocCountEn ?? 0}
                      </div>
                      <div
                        className={
                          h?.hasHindiCopy
                            ? h.hindiCompleteMatch
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-amber-600 dark:text-amber-400"
                            : "text-muted-foreground"
                        }
                      >
                        HI: {h?.hasHindiCopy ? `${h.headingCountHi} / ${h.tocCountHi}` : "Missing"}
                      </div>
                      {h?.hasTranslationGaps && (
                        <div className="mt-1 space-y-0.5 text-[10px] text-amber-700 dark:text-amber-400 whitespace-normal max-w-[170px]">
                          {(h.missingEnFields || []).length > 0 && (
                            <div>Missing EN: {h.missingEnFields!.join(", ")}</div>
                          )}
                          {(h.missingHiFields || []).length > 0 && (
                            <div>Missing HI: {h.missingHiFields!.join(", ")}</div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {missingFacts.length === 0 ? (
                        <AdminBadge variant="success">All resolved</AdminBadge>
                      ) : (
                        <div className="flex flex-wrap gap-1 max-w-[240px]">
                          {missingFacts.map((k) => (
                            <span
                              key={k}
                              className="inline-block px-1.5 py-0.5 rounded bg-muted border border-border text-[10px] text-muted-foreground"
                            >
                              {LEGAL_TOKEN_LABELS[k]}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </AdminCard>
    </div>
  );
}
