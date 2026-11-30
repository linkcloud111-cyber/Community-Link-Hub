import { useState, useEffect } from "react";
import { Link } from "wouter";
import { getAdminStats } from "@/lib/firestore";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  AdminActionButton,
  AdminCard,
  AdminCardTitle,
  AdminStatCard,
  AdminBadge,
  AdminEmptyState,
  AdminLoadingBox,
} from "@/components/admin/AdminConsoleUI";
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

  const loadStats = () => {
    setLoading(true);
    setError(null);
    getAdminStats()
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
    loadStats();
  }, []);

  const chartData = stats?.topPlatforms
    ? stats.topPlatforms.map(([name, value]: [string, number]) => ({
        name: name.split(" ")[0],
        fullName: name,
        value,
      }))
    : [];

  return (
    <AdminShell
      title="Webmaster Overview"
      subtitle="Platform health metrics, moderation queues, and directory insights."
      icon={ShieldCheck}
      activeTab="overview"
      actions={
        <AdminActionButton
          variant="secondary"
          icon={RefreshCw}
          onClick={loadStats}
          loading={loading}
        >
          Refresh Data
        </AdminActionButton>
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
            <AdminActionButton variant="secondary" size="sm" icon={RefreshCw} onClick={loadStats}>
              Retry Sync
            </AdminActionButton>
          </div>
        </AdminCard>
      ) : null}

      {loading && !stats ? (
        <AdminCard>
          <AdminLoadingBox label="Loading overview metrics..." />
        </AdminCard>
      ) : (
        <>
          {/* Section 1: Platform KPIs */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Platform KPIs
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <AdminStatCard icon={Eye} label="Total Visitors" value={stats?.totalVisitors} tone="primary" />
              <AdminStatCard icon={Users} label="Registered Users" value={stats?.totalUsers} tone="success" />
              <AdminStatCard icon={LayoutGrid} label="Total Groups" value={stats?.totalGroups} />
              <AdminStatCard
                icon={Clock}
                label="Pending Review"
                value={stats?.pendingGroups}
                tone="warning"
                highlight={stats?.pendingGroups > 0}
              />
              <AdminStatCard icon={CheckCircle2} label="Approved Groups" value={stats?.approvedGroups} tone="success" />
              <AdminStatCard icon={XCircle} label="Rejected Groups" value={stats?.rejectedGroups} tone="danger" />
              <AdminStatCard icon={Star} label="Featured Groups" value={stats?.featuredGroups} tone="warning" />
              <AdminStatCard icon={EyeOff} label="Hidden Groups" value={stats?.hiddenGroups} />
              <AdminStatCard icon={LinkIcon} label="Active Links" value={stats?.activeLinks} tone="success" />
              <AdminStatCard icon={AlertTriangle} label="Inactive Links" value={stats?.inactiveLinks} tone="danger" />
              <AdminStatCard icon={Heart} label="Total Favorites" value={stats?.totalFavorites} />
              <AdminStatCard icon={TrendingUp} label="Total Joins" value={stats?.totalJoins} tone="primary" />
            </div>
          </section>

          {/* Section 2: Taxonomy & Locations */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Taxonomy &amp; Locations
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <AdminStatCard icon={LayoutGrid} label="Categories" value={stats?.totalCategories} />
              <AdminStatCard icon={Share2} label="Platforms" value={stats?.totalPlatforms} />
              <AdminStatCard icon={Globe} label="Languages" value={stats?.totalLanguages} />
              <AdminStatCard icon={MapPin} label="States" value={stats?.totalStates} />
              <AdminStatCard icon={MapPin} label="Districts" value={stats?.totalDistricts} />
              <AdminStatCard icon={MapPin} label="Cities" value={stats?.totalCities} />
            </div>
          </section>

          {/* Action Required Queue Cards */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Link
              href="/webmaster/groups"
              className="rounded-xl border border-border bg-card shadow-sm p-5 hover:border-primary/40 transition-colors flex items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <AdminBadge variant="warning">Action Required</AdminBadge>
                <h3 className="text-base font-semibold text-foreground pt-1">Pending Group Approvals</h3>
                <p className="text-xs text-muted-foreground">
                  {stats?.pendingGroups || 0} groups waiting in queue
                </p>
              </div>
              <div className="w-10 h-10 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold text-lg flex items-center justify-center shrink-0">
                {stats?.pendingGroups || 0}
              </div>
            </Link>

            <Link
              href="/webmaster/reports"
              className="rounded-xl border border-border bg-card shadow-sm p-5 hover:border-primary/40 transition-colors flex items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <AdminBadge variant="danger">Moderation Queue</AdminBadge>
                <h3 className="text-base font-semibold text-foreground pt-1">Pending Abuse Reports</h3>
                <p className="text-xs text-muted-foreground">
                  {stats?.pendingReports || 0} unreviewed community reports
                </p>
              </div>
              <div className="w-10 h-10 rounded-lg bg-destructive/10 text-destructive font-bold text-lg flex items-center justify-center shrink-0">
                {stats?.pendingReports || 0}
              </div>
            </Link>

            <Link
              href="/webmaster/contacts"
              className="rounded-xl border border-border bg-card shadow-sm p-5 hover:border-primary/40 transition-colors flex items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <AdminBadge variant="primary">Site Inbox</AdminBadge>
                <h3 className="text-base font-semibold text-foreground pt-1">Unread Contact Messages</h3>
                <p className="text-xs text-muted-foreground">
                  {stats?.unreadContacts || 0} unread webmaster messages
                </p>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary font-bold text-lg flex items-center justify-center shrink-0">
                {stats?.unreadContacts || 0}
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
                right={<AdminBadge variant="neutral">{stats?.totalGroups || 0} total groups</AdminBadge>}
              />

              {chartData.length === 0 ? (
                <AdminEmptyState icon={Share2} message="No platform analytics available yet." />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} allowDecimals={false} />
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

              <div className="space-y-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                    Top States
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {stats?.topStates?.slice(0, 5).map(([state, count]: [string, number]) => (
                      <span
                        key={state}
                        className="px-2.5 py-1 rounded-lg bg-muted text-foreground text-xs font-medium border border-border"
                      >
                        {state || "All India"} ({count})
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
                        className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-medium border border-primary/20"
                      >
                        {cat} ({count})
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
                        className="px-2.5 py-1 rounded-lg bg-muted text-foreground text-xs font-medium border border-border"
                      >
                        {lang} ({count})
                      </span>
                    ))}
                  </div>
                </div>
              </div>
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
              {!stats?.mostViewedGroups?.length ? (
                <AdminEmptyState icon={Flame} message="No viewed group records available yet." />
              ) : (
                <div className="divide-y divide-border">
                  {stats.mostViewedGroups.map((group: any) => (
                    <div key={group.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{group.name}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {group.platform} • {group.categoryName}
                        </p>
                      </div>
                      <AdminBadge variant="neutral">{group.viewsCount || 0} views</AdminBadge>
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
              {!stats?.mostJoinedGroups?.length ? (
                <AdminEmptyState icon={TrendingUp} message="No join activity recorded yet." />
              ) : (
                <div className="divide-y divide-border">
                  {stats.mostJoinedGroups.map((group: any) => (
                    <div key={group.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{group.name}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {group.platform} • {group.categoryName}
                        </p>
                      </div>
                      <AdminBadge variant="success">{group.joinCount || 0} joins</AdminBadge>
                    </div>
                  ))}
                </div>
              )}
            </AdminCard>
          </div>
        </>
      )}
    </AdminShell>
  );
}
