import { useEffect, useRef, useState } from "react";
import { ShieldCheck, ShieldAlert, Loader2, RefreshCw, KeyRound, Play } from "lucide-react";
import { AdminBadge, AdminCard, AdminActionButton } from "@/components/admin/AdminConsoleUI";
import type { AdminReadinessReport } from "@/lib/readiness";
import {
  TURNSTILE_OUTCOME_KEYS,
  formatTurnstileOutcomeLabel,
  mapTurnstileWidgetErrorForWebmaster,
} from "@/lib/submission-availability";

interface TurnstileCheckPanelProps {
  readiness: AdminReadinessReport | null;
  getIdToken: () => Promise<string | null>;
  onDiagnosticsUpdated?: (diagnostics: AdminReadinessReport["turnstileDiagnostics"]) => void;
}

interface SecretCheckResult {
  status: string;
  secretAccepted?: boolean;
  message: string;
  errorCodes?: string[];
}

export function TurnstileCheckPanel({
  readiness,
  getIdToken,
  onDiagnosticsUpdated,
}: TurnstileCheckPanelProps) {
  const buildSiteKeySet = Boolean(
    typeof import.meta !== "undefined" &&
      String((import.meta as any).env?.VITE_TURNSTILE_SITE_KEY || "").trim()
  );
  const runtimeSiteKeySet = Boolean(readiness?.turnstile?.siteKeyConfigured);
  const runtimeSecretSet = Boolean(readiness?.turnstile?.secretKeyConfigured);

  const [secretChecking, setSecretChecking] = useState(false);
  const [secretResult, setSecretResult] = useState<SecretCheckResult | null>(null);

  const [widgetTestOpen, setWidgetTestOpen] = useState(false);
  const [widgetTestStatus, setWidgetTestStatus] = useState<
    "idle" | "loading" | "passed" | "error" | "expired"
  >("idle");
  const [widgetTestCode, setWidgetTestCode] = useState<string>("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!widgetTestOpen) return;
    let cancelled = false;

    const mount = async () => {
      setWidgetTestStatus("loading");
      setWidgetTestCode("");
      try {
        const res = await fetch("/api/groups/submit");
        const data = res.ok ? await res.json().catch(() => null) : null;
        const siteKey = String(
          data?.turnstileSiteKey || (import.meta as any)?.env?.VITE_TURNSTILE_SITE_KEY || ""
        ).trim();
        if (!siteKey) {
          if (!cancelled) {
            setWidgetTestStatus("error");
            setWidgetTestCode("missing_site_key");
          }
          return;
        }

        const render = () => {
          if (cancelled || !containerRef.current) return;
          const ts = (window as any).turnstile;
          if (!ts || typeof ts.render !== "function") return;
          if (widgetIdRef.current) {
            try {
              ts.remove(widgetIdRef.current);
            } catch {}
            widgetIdRef.current = null;
          }
          widgetIdRef.current = ts.render(containerRef.current, {
            sitekey: siteKey,
            callback: () => {
              // Never store or display the token value
              if (!cancelled) {
                setWidgetTestStatus("passed");
                setWidgetTestCode("");
              }
            },
            "expired-callback": () => {
              if (!cancelled) {
                setWidgetTestStatus("expired");
                setWidgetTestCode("timeout-or-duplicate");
              }
            },
            "error-callback": (code?: string | number) => {
              if (!cancelled) {
                setWidgetTestStatus("error");
                setWidgetTestCode(String(code || "widget_error"));
              }
            },
          });
        };

        if ((window as any).turnstile) {
          render();
        } else {
          const existing = document.querySelector<HTMLScriptElement>(
            'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
          );
          if (existing) {
            existing.addEventListener("load", render, { once: true });
            existing.addEventListener(
              "error",
              () => {
                if (!cancelled) {
                  setWidgetTestStatus("error");
                  setWidgetTestCode("script_blocked");
                }
              },
              { once: true }
            );
          } else {
            const script = document.createElement("script");
            script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
            script.async = true;
            script.defer = true;
            script.onload = render;
            script.onerror = () => {
              if (!cancelled) {
                setWidgetTestStatus("error");
                setWidgetTestCode("script_blocked");
              }
            };
            document.head.appendChild(script);
          }
        }
      } catch {
        if (!cancelled) {
          setWidgetTestStatus("error");
          setWidgetTestCode("script_blocked");
        }
      }
    };

    mount();
    return () => {
      cancelled = true;
      const ts = (window as any).turnstile;
      if (ts && widgetIdRef.current) {
        try {
          ts.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [widgetTestOpen]);

  const handleRunSecretCheck = async () => {
    setSecretChecking(true);
    setSecretResult(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setSecretResult({
          status: "auth_required",
          message: "Please sign in as Webmaster to run the Secret check.",
        });
        return;
      }
      const res = await fetch("/api/admin/turnstile/check-secret", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSecretResult({
          status: data?.status || "error",
          message: data?.error || data?.message || "Secret check request failed.",
        });
        return;
      }
      setSecretResult({
        status: data?.status || "unexpected",
        secretAccepted: Boolean(data?.secretAccepted),
        message: data?.message || "Secret check completed.",
        errorCodes: Array.isArray(data?.errorCodes) ? data.errorCodes : [],
      });
      if (data?.diagnostics && onDiagnosticsUpdated) {
        onDiagnosticsUpdated(data.diagnostics);
      }
    } catch {
      setSecretResult({
        status: "unreachable",
        message: "Unable to reach /api/admin/turnstile/check-secret.",
      });
    } finally {
      setSecretChecking(false);
    }
  };

  const diagCounts = readiness?.turnstileDiagnostics?.counts || {};
  const activeCounters = TURNSTILE_OUTCOME_KEYS.filter((k) => (diagCounts[k] || 0) > 0);

  return (
    <AdminCard className="p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">Turnstile check</h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            Boolean readiness, webmaster widget &amp; secret diagnostics, and sanitized 24-hour outcome counts. No secret or token is ever displayed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminActionButton
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              if (widgetTestOpen) {
                setWidgetTestOpen(false);
                setWidgetTestStatus("idle");
              } else {
                setWidgetTestOpen(true);
              }
            }}
          >
            <Play className="w-3.5 h-3.5" />
            {widgetTestOpen ? "Hide Widget test" : "Widget test"}
          </AdminActionButton>
          <AdminActionButton
            type="button"
            size="sm"
            variant="secondary"
            disabled={secretChecking}
            onClick={handleRunSecretCheck}
          >
            {secretChecking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <KeyRound className="w-3.5 h-3.5" />
            )}
            Secret check
          </AdminActionButton>
        </div>
      </div>

      {/* Exact variable names & boolean status */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        {[
          {
            name: "VITE_TURNSTILE_SITE_KEY",
            scope: "Build-time (Plain text)",
            ok: buildSiteKeySet,
          },
          {
            name: "TURNSTILE_SITE_KEY",
            scope: "Runtime (Plain text)",
            ok: runtimeSiteKeySet,
          },
          {
            name: "TURNSTILE_SECRET_KEY",
            scope: "Runtime (Secret)",
            ok: runtimeSecretSet,
          },
        ].map((item) => (
          <div
            key={item.name}
            className={`rounded-xl border p-3 flex items-start gap-2 ${
              item.ok
                ? "border-emerald-500/30 bg-emerald-500/5"
                : "border-rose-500/30 bg-rose-500/5"
            }`}
          >
            {item.ok ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 space-y-0.5">
              <p className="font-mono font-semibold text-foreground break-all">{item.name}</p>
              <p className="text-muted-foreground">{item.scope}</p>
              <AdminBadge variant={item.ok ? "success" : "danger"}>
                {item.ok ? "Present" : "Missing"}
              </AdminBadge>
            </div>
          </div>
        ))}
      </div>

      {/* Widget test box */}
      {widgetTestOpen && (
        <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">Widget test</span>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
              onClick={() => {
                setWidgetTestOpen(false);
                setTimeout(() => setWidgetTestOpen(true), 20);
              }}
            >
              <RefreshCw className="w-3 h-3" /> Reload widget
            </button>
          </div>
          <div ref={containerRef} className="min-h-[65px]" />
          {widgetTestStatus === "passed" && (
            <p className="text-emerald-700 dark:text-emerald-400 font-medium">
              Widget challenge succeeded (token received and discarded without displaying).
            </p>
          )}
          {widgetTestStatus === "expired" && (
            <p className="text-amber-700 dark:text-amber-400 font-medium">
              Widget token expired ({widgetTestCode}). Reload widget to retry.
            </p>
          )}
          {widgetTestStatus === "error" && (
            <p className="text-rose-700 dark:text-rose-400 font-medium leading-relaxed">
              {mapTurnstileWidgetErrorForWebmaster(widgetTestCode)}
            </p>
          )}
        </div>
      )}

      {/* Secret check result */}
      {secretResult && (
        <div
          role="status"
          className={`rounded-xl border p-3 text-xs ${
            secretResult.secretAccepted
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-200"
          }`}
        >
          <p className="font-semibold">
            Secret check: {secretResult.secretAccepted ? "Accepted" : secretResult.status}
          </p>
          <p className="mt-0.5 leading-relaxed">{secretResult.message}</p>
        </div>
      )}

      {/* Last 24h sanitized outcome counts */}
      <div className="space-y-1.5 text-xs">
        <p className="font-semibold text-foreground">Last 24h sanitized outcomes</p>
        {activeCounters.length === 0 ? (
          <p className="text-muted-foreground">No verification outcomes recorded in the last 24 hours.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {activeCounters.map((key) => (
              <span
                key={key}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-muted/40 font-mono"
              >
                <span>{formatTurnstileOutcomeLabel(key)}</span>
                <span className="font-bold text-foreground">× {diagCounts[key]}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </AdminCard>
  );
}
