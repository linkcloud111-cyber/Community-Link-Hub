import { useState, useEffect } from "react";
import { Link } from "wouter";
import {
  getAdminStats,
  runAdminCountersRecount,
  type AdminCountersRecountResponse,
} from "@/lib/firestore";
import { formatCountLabel, formatIndianNumber } from "@/lib/format";
import {
  ADMIN_STATS_INVALIDATED_EVENT,
  RECOUNT_CONFIRMATION_PHRASE,
} from "@/lib/counting";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  ADMIN_INPUT_MONO_CLASS,
  AdminActionButton,
  AdminCard,
  AdminCardTitle,
  AdminField,
  AdminModal,
  AdminStatCard,
  AdminBadge,
  AdminEmptyState,
} from "@/components/admin/AdminConsoleUI";
import { toast } from "sonner";
import {
  Users,
  LayoutGrid,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  MessageSquare,
  TrendingUp,
  Eye,
  Star,
  MapPin,
  Globe,
  Share2,
  Heart,
  Clock,
  Link as LinkIcon,
  EyeOff,
  Flame,
  RefreshCw,
  Calculator,
} from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { getPlatformVisual } from "@/lib/taxonomy-visuals";

const PLATFORM_COLORS: Record<string, string> = {
  WhatsApp: getPlatformVisual("WhatsApp").color,
  Telegram: getPlatformVisual("Telegram").color,
  Discord: getPlatformVisual("Discord").color,
  "Facebook Groups": getPlatformVisual("Facebook Groups").color,
  "Instagram Broadcast": getPlatformVisual("Instagram Broadcast").color,
  "X Communities": getPlatformVisual("X Communities").color,
  "LinkedIn Groups": getPlatformVisual("LinkedIn Groups").color,
  "YouTube Channels": getPlatformVisual("YouTube Channels").color,
  Reddit: getPlatformVisual("Reddit").color,
};

export default function AdminOverview() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [recountOpen, setRecountOpen] = useState(false);
  const [recountBusy, setRecountBusy] = useState(false);
  const [recountPhrase, setRecountPhrase] = useState("");
  const [recountResult, setRecountResult] = useState<AdminCountersRecountResponse | null>(null);

  const loadStats = (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    getAdminStats(forceRefresh)
      .then((data) => {
        setStats(data);
      })
      .catch((err) => {
        console.error("[Admin Overview] Failed to load stats:", err);
        setError(err?.message || "Unable to load live metrics from Firestore right now.");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadStats(false);
    const onInvalidated = () => loadStats(true);
    if (typeof window !== "undefined") {
      window.addEventListener(ADMIN_STATS_INVALIDATED_EVENT, onInvalidated);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener(ADMIN_STATS_INVALIDATED_EVENT, onInvalidated);
      }
    };
  }, []);

  const handleRunRecount = async (mode: "dry-run" | "apply") => {
    setRecountBusy(true);
    try {
      const res = await runAdminCountersRecount({
        mode,
        ...(mode === "apply" ? { confirmationPhrase: recountPhrase.trim() } : {}),
      });
      setRecountResult(res);
      if (!res.success) {
        toast.error(res.error || "Counter recount failed.");
      } else if (mode === "dry-run") {
        toast.success(
          `Dry run complete: ${formatIndianNumber(res.totalDrifted || 0)} drifted counter document(s).`
        );
      } else {
        toast.success(
          `Recount applied: updated ${formatIndianNumber(res.updatedCount || 0)} counter document(s).`
        );
        setRecountPhrase("");
        loadStats(true);
      }
    } catch (err: any) {
      toast.error(err?.message || "Counter recount request failed.");
    } finally {
      setRecountBusy(false);
    }
  };

  const isInitialLoading = loading && !stats;
  const hasStatsError = Boolean(error && !stats);
  const handleRetry = () => loadStats(true);

  const chartData = stats?.topPlatforms
    ? stats.topPlatforms.map(([name, value]: [string, number]) => ({
        name: name.split(" ")[0],
        fullName: name,
        value,
      }))
    : [];

  return (
    <AdminShell
      title="Webmaster Console Dashboard"
      subtitle="Full platform authority over users, groups, taxonomy, locations and site health."
      icon={ShieldCheck}
      activeTab="overview"
      actions={
        <>
          <span className="pointer-events-none select-none inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-xs font-semibold whitespace-nowrap">
            <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
            <span>Live Firestore Sync</span>
          </span>
          <AdminActionButton
            variant="secondary"
            icon={Calculator}
            onClick={() => {
              setRecountOpen(true);
              setRecountResult(null);
              setRecountPhrase("");
            }}
          >
            Recount Counters
          </AdminActionButton>
          <AdminActionButton
            variant="secondary"
            icon={RefreshCw}
            onClick={() => loadStats(true)}
            loading={loading}
          >
            Refresh Data
          </AdminActionButton>
        </>
      }
      navStats={stats}
    >
      {error ? (
        <AdminCard compact>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm text-destructive font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <AdminActionButton variant="secondary" size="sm" icon={RefreshCw} onClick={handleRetry}>
              Retry
            </AdminActionButton>
          </div>
        </AdminCard>
      ) : null}

      {/* Section 1: Platform KPIs */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Platform KPIs
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          <AdminStatCard
            icon={Eye}
            label="Visits"
            value={stats?.totalVisitors}
            tone="primary"
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={Users}
            label="Users"
            value={stats?.totalUsers}
            tone="success"
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={LayoutGrid}
            label="Total Groups"
            value={stats?.totalGroups}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={Clock}
            label="Pending"
            value={stats?.pendingGroups}
            tone="warning"
            highlight={(stats?.pendingGroups ?? 0) > 0}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={CheckCircle2}
            label="Approved"
            value={stats?.approvedGroups}
            tone="success"
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={XCircle}
            label="Rejected"
            value={stats?.rejectedGroups}
            tone="danger"
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={Star}
            label="Featured"
            value={stats?.featuredGroups}
            tone="warning"
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={EyeOff}
            label="Hidden"
            value={stats?.hiddenGroups}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={LinkIcon}
            label="Active Links"
            value={stats?.activeLinks}
            tone="success"
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={AlertTriangle}
            label="Inactive Links"
            value={stats?.inactiveLinks}
            tone="danger"
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={Heart}
            label="Favorites"
            value={stats?.totalFavorites}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={TrendingUp}
            label="Joins"
            value={stats?.totalJoins}
            tone="primary"
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
        </div>
      </section>

      {/* Section 2: Taxonomy & Locations */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Taxonomy &amp; Locations
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          <AdminStatCard
            icon={LayoutGrid}
            label="Categories"
            value={stats?.totalCategories}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={Share2}
            label="Platforms"
            value={stats?.totalPlatforms}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={Globe}
            label="Languages"
            value={stats?.totalLanguages}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={MapPin}
            label="States"
            value={stats?.totalStates}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={MapPin}
            label="Districts"
            value={stats?.totalDistricts}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
          <AdminStatCard
            icon={MapPin}
            label="Cities"
            value={stats?.totalCities}
            loading={isInitialLoading}
            error={hasStatsError}
            onRetry={handleRetry}
          />
        </div>
      </section>

      {/* Action Required Queue Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link
          href="/webmaster/groups"
          className="h-full rounded-xl border border-border border-l-[3px] border-l-amber-500 bg-card shadow-sm p-5 hover:border-primary/40 transition-colors flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="space-y-1.5 min-w-0">
            <AdminBadge variant="warning">Action Required</AdminBadge>
            <h3 className="text-base font-semibold text-foreground">Pending Group Approvals</h3>
            <p className="text-xs text-muted-foreground tabular-nums">
              {isInitialLoading
                ? "Loading queue..."
                : `${formatCountLabel(stats?.pendingGroups ?? 0, "group")} waiting in queue`}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 font-bold text-lg flex items-center justify-center shrink-0 tabular-nums">
            {isInitialLoading ? "—" : formatIndianNumber(stats?.pendingGroups ?? 0)}
          </div>
        </Link>

        <Link
          href="/webmaster/reports"
          className="h-full rounded-xl border border-border border-l-[3px] border-l-destructive bg-card shadow-sm p-5 hover:border-primary/40 transition-colors flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="space-y-1.5 min-w-0">
            <AdminBadge variant="danger">Moderation Queue</AdminBadge>
            <h3 className="text-base font-semibold text-foreground">Pending Abuse Reports</h3>
            <p className="text-xs text-muted-foreground tabular-nums">
              {isInitialLoading
                ? "Loading queue..."
                : `${formatCountLabel(stats?.pendingReports ?? 0, "unreviewed report")}`}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-destructive/10 text-destructive font-bold text-lg flex items-center justify-center shrink-0 tabular-nums">
            {isInitialLoading ? "—" : formatIndianNumber(stats?.pendingReports ?? 0)}
          </div>
        </Link>

        <Link
          href="/webmaster/contacts"
          className="h-full rounded-xl border border-border border-l-[3px] border-l-primary bg-card shadow-sm p-5 hover:border-primary/40 transition-colors flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="space-y-1.5 min-w-0">
            <AdminBadge variant="primary">Site Inbox</AdminBadge>
            <h3 className="text-base font-semibold text-foreground">Unread Contact Messages</h3>
            <p className="text-xs text-muted-foreground tabular-nums">
              {isInitialLoading
                ? "Loading inbox..."
                : `${formatCountLabel(stats?.unreadContacts ?? 0, "unread message")}`}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary font-bold text-lg flex items-center justify-center shrink-0 tabular-nums">
            {isInitialLoading ? "—" : formatIndianNumber(stats?.unreadContacts ?? 0)}
          </div>
        </Link>
      </section>

      {/* Platform Distribution & Geographic Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <AdminCard className="lg:col-span-2">
          <AdminCardTitle
            icon={Share2}
            title="Platform Distribution"
            helper="Community count breakdown across active messaging platforms."
            right={
              <AdminBadge variant="neutral" className="tabular-nums">
                {isInitialLoading ? "—" : formatCountLabel(stats?.totalGroups ?? 0, "total group")}
              </AdminBadge>
            }
          />

          {isInitialLoading ? (
            <div className="h-64 rounded-lg skeleton-shimmer" aria-hidden="true" />
          ) : chartData.length === 0 ? (
            <AdminEmptyState icon={Share2} message="No platform analytics available yet." />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: "rgba(128,128,128,0.08)" }}
                    labelFormatter={(label, payload) => payload?.[0]?.payload?.fullName || String(label)}
                    contentStyle={{
                      backgroundColor: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={40}>
                    {chartData.map((entry: any, index: number) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={PLATFORM_COLORS[entry.fullName] ?? PLATFORM_COLORS[entry.name] ?? "hsl(var(--primary))"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </AdminCard>

        <AdminCard>
          <AdminCardTitle
            icon={MapPin}
            title="Geographic Breakdown"
            helper="Top states, categories, and languages by group volume."
          />

          {isInitialLoading ? (
            <div className="space-y-4" aria-hidden="true">
              <div className="h-16 rounded-lg skeleton-shimmer" />
              <div className="h-16 rounded-lg skeleton-shimmer" />
              <div className="h-16 rounded-lg skeleton-shimmer" />
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                  Top States
                </p>
                <div className="flex flex-wrap gap-2">
                  {stats?.topStates?.slice(0, 5).map(([state, count]: [string, number]) => (
                    <span
                      key={state}
                      className="px-2.5 py-1 rounded-lg bg-muted text-foreground text-xs font-medium border border-border tabular-nums"
                    >
                      {state || "All India"} ({formatIndianNumber(count)})
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-border">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                  Top Categories
                </p>
                <div className="flex flex-wrap gap-2">
                  {stats?.topCategories?.slice(0, 5).map(([cat, count]: [string, number]) => (
                    <span
                      key={cat}
                      className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-medium border border-primary/20 tabular-nums"
                    >
                      {cat} ({formatIndianNumber(count)})
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-border">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                  Top Languages
                </p>
                <div className="flex flex-wrap gap-2">
                  {stats?.topLanguages?.slice(0, 5).map(([lang, count]: [string, number]) => (
                    <span
                      key={lang}
                      className="px-2.5 py-1 rounded-lg bg-muted text-foreground text-xs font-medium border border-border tabular-nums"
                    >
                      {lang} ({formatIndianNumber(count)})
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </AdminCard>
      </div>

      {/* Most Viewed & Most Joined Groups */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <AdminCard>
          <AdminCardTitle
            icon={Flame}
            title="Most Viewed Groups"
            helper="Top performing directory listings ranked by total views."
          />
          {isInitialLoading ? (
            <div className="space-y-3" aria-hidden="true">
              <div className="h-14 rounded-lg skeleton-shimmer" />
              <div className="h-14 rounded-lg skeleton-shimmer" />
              <div className="h-14 rounded-lg skeleton-shimmer" />
            </div>
          ) : !stats?.mostViewedGroups?.length ? (
            <AdminEmptyState icon={Flame} message="No viewed group records available yet." />
          ) : (
            <div className="divide-y divide-border">
              {stats.mostViewedGroups.map((group: any) => (
                <div key={group.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground line-clamp-2">{group.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {group.platform} • {group.categoryName}
                    </p>
                  </div>
                  <AdminBadge variant="neutral" className="tabular-nums shrink-0">
                    {formatCountLabel(group.viewsCount || 0, "view")}
                  </AdminBadge>
                </div>
              ))}
            </div>
          )}
        </AdminCard>

        <AdminCard>
          <AdminCardTitle
            icon={TrendingUp}
            title="Most Joined Groups"
            helper="Communities generating the highest invite clicks."
          />
          {isInitialLoading ? (
            <div className="space-y-3" aria-hidden="true">
              <div className="h-14 rounded-lg skeleton-shimmer" />
              <div className="h-14 rounded-lg skeleton-shimmer" />
              <div className="h-14 rounded-lg skeleton-shimmer" />
            </div>
          ) : !stats?.mostJoinedGroups?.length ? (
            <AdminEmptyState icon={TrendingUp} message="No joins recorded yet." />
          ) : (
            <div className="divide-y divide-border">
              {stats.mostJoinedGroups.map((group: any) => (
                <div key={group.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground line-clamp-2">{group.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {group.platform} • {group.categoryName}
                    </p>
                  </div>
                  <AdminBadge variant="neutral" className="tabular-nums shrink-0">
                    {formatCountLabel(group.joinCount || 0, "join")}
                  </AdminBadge>
                </div>
              ))}
            </div>
          )}
        </AdminCard>
      </div>

      <AdminModal
        open={recountOpen}
        onClose={() => {
          if (!recountBusy) setRecountOpen(false);
        }}
        title="Recount Directory Counters"
        icon={Calculator}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Compare stored <span className="font-mono text-foreground">groupCount</span> values across
            categories, platforms, locations, users, and the summary counter against actual group
            documents. Always run a dry run first; dry runs make zero database writes.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <AdminActionButton
              variant="secondary"
              loading={recountBusy}
              onClick={() => handleRunRecount("dry-run")}
            >
              Run Dry Run
            </AdminActionButton>
          </div>

          {recountResult && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-2">
              {recountResult.error ? (
                <p className="text-destructive font-medium">{recountResult.error}</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-muted-foreground block text-xs">Groups Scanned</span>
                      <span className="font-semibold tabular-nums">
                        {formatIndianNumber(recountResult.scannedGroups || 0)}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-xs">Drifted Docs</span>
                      <span className="font-semibold tabular-nums">
                        {formatIndianNumber(recountResult.totalDrifted || 0)}
                      </span>
                    </div>
                    {recountResult.mode === "apply" && (
                      <div>
                        <span className="text-muted-foreground block text-xs">Updated / Failed</span>
                        <span className="font-semibold tabular-nums">
                          {formatIndianNumber(recountResult.updatedCount || 0)} /{" "}
                          {formatIndianNumber(recountResult.failedCount || 0)}
                        </span>
                      </div>
                    )}
                  </div>
                  {recountResult.countsByCollection &&
                    Object.values(recountResult.countsByCollection).some((c) => c > 0) && (
                      <div className="pt-2 border-t border-border flex flex-wrap gap-1.5 text-xs font-mono">
                        {Object.entries(recountResult.countsByCollection)
                          .filter(([, count]) => count > 0)
                          .map(([col, count]) => (
                            <span
                              key={col}
                              className="rounded bg-background border border-border px-1.5 py-0.5"
                            >
                              {col}: {formatIndianNumber(count)}
                            </span>
                          ))}
                      </div>
                    )}
                  {recountResult.truncated && (
                    <p className="text-xs text-muted-foreground">
                      Scan limit reached. Review the summary before applying.
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {recountResult?.success &&
            recountResult.mode === "dry-run" &&
            (recountResult.totalDrifted || 0) > 0 && (
              <div className="space-y-2 border-t border-border pt-3">
                <AdminField label={`Type "${RECOUNT_CONFIRMATION_PHRASE}" to apply`}>
                  <input
                    type="text"
                    value={recountPhrase}
                    onChange={(e) => setRecountPhrase(e.target.value)}
                    placeholder={RECOUNT_CONFIRMATION_PHRASE}
                    className={ADMIN_INPUT_MONO_CLASS}
                    disabled={recountBusy}
                  />
                </AdminField>
                <AdminActionButton
                  variant="primary"
                  loading={recountBusy}
                  disabled={recountPhrase.trim() !== RECOUNT_CONFIRMATION_PHRASE}
                  onClick={() => handleRunRecount("apply")}
                >
                  Apply Recount
                </AdminActionButton>
              </div>
            )}
        </div>
      </AdminModal>
    </AdminShell>
  );
}
