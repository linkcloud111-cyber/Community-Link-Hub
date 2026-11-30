import React, { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import type { LucideIcon } from "lucide-react";
import {
  ShieldCheck,
  LayoutGrid,
  Users,
  FolderTree,
  MapPin,
  ShieldAlert,
  MessageSquare,
  Bell,
  Settings,
  Loader2,
  X,
} from "lucide-react";
import { getAdminNavBadgeCounts } from "@/lib/firestore";
import { cn } from "@/lib/utils";

// ─── Shared Token Class Constants ─────────────────────────────────────────────

export const ADMIN_CONTAINER_CLASS = "max-w-7xl mx-auto px-4 sm:px-6 w-full";

export const ADMIN_CARD_CLASS =
  "rounded-xl border border-border bg-card shadow-sm p-5 sm:p-6";

export const ADMIN_CARD_COMPACT_CLASS =
  "rounded-xl border border-border bg-card shadow-sm p-4";

export const ADMIN_INPUT_CLASS =
  "w-full h-11 rounded-lg border border-border bg-background px-3 text-sm font-sans text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

export const ADMIN_INPUT_MONO_CLASS =
  "w-full h-11 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

export const ADMIN_TEXTAREA_CLASS =
  "w-full min-h-[96px] rounded-lg border border-border bg-background p-3 text-sm font-sans text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-y disabled:opacity-50 transition-colors";

export const ADMIN_TEXTAREA_MONO_CLASS =
  "w-full min-h-[140px] rounded-lg border border-border bg-background p-3 text-sm font-mono text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-y disabled:opacity-50 transition-colors";

export const ADMIN_SELECT_CLASS =
  "w-full h-11 rounded-lg border border-border bg-background px-3 text-sm font-sans text-foreground outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

export const ADMIN_LABEL_CLASS =
  "block text-xs font-semibold uppercase tracking-wide text-muted-foreground";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AdminNavStats {
  pendingGroups?: number;
  pendingReports?: number;
  unreadContacts?: number;
  pendingDeletions?: number;
}

export type AdminButtonVariant =
  | "primary"
  | "secondary"
  | "subtle"
  | "danger"
  | "danger-ghost"
  | "warning-ghost"
  | "success-ghost";

export type AdminButtonSize = "header" | "card" | "submit" | "sm" | "icon";

export interface AdminActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: AdminButtonVariant;
  size?: AdminButtonSize;
  icon?: LucideIcon;
  loading?: boolean;
}

const BUTTON_VARIANT_MAP: Record<AdminButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground border border-transparent hover:bg-primary/90",
  secondary:
    "bg-card text-foreground border border-border hover:bg-muted",
  subtle:
    "bg-muted text-foreground border border-border hover:bg-muted/80",
  danger:
    "bg-destructive text-destructive-foreground border border-transparent hover:bg-destructive/90",
  "danger-ghost":
    "bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive/20",
  "warning-ghost":
    "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 hover:bg-amber-500/20",
  "success-ghost":
    "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20",
};

const BUTTON_SIZE_MAP: Record<AdminButtonSize, string> = {
  header: "h-10 px-4",
  card: "h-10 px-4",
  submit: "w-full h-11 px-4",
  sm: "h-9 px-3",
  icon: "h-9 w-9 p-0",
};

export function adminButtonClasses(
  variant: AdminButtonVariant = "secondary",
  size: AdminButtonSize = "header",
  extra?: string
) {
  return cn(
    "text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer shrink-0",
    BUTTON_VARIANT_MAP[variant],
    BUTTON_SIZE_MAP[size],
    extra
  );
}

export function AdminActionButton({
  variant = "secondary",
  size = "header",
  icon: Icon,
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...rest
}: AdminActionButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={adminButtonClasses(variant, size, className)}
      {...rest}
    >
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
      ) : Icon ? (
        <Icon className="w-4 h-4 shrink-0" />
      ) : null}
      {children}
    </button>
  );
}

// ─── 1. AdminPageHeader ───────────────────────────────────────────────────────

export interface AdminPageHeaderProps {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  actions?: React.ReactNode;
}

export function AdminPageHeader({
  title,
  subtitle,
  icon: Icon,
  actions,
}: AdminPageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between pt-6 pb-5 sm:min-h-[112px]">
      <div className="min-w-0 space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
          <Icon className="w-5 h-5 text-primary shrink-0" />
          <span className="truncate sm:whitespace-normal">{title}</span>
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">{subtitle}</p>
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 sm:justify-end shrink-0">
          {actions}
        </div>
      ) : null}
    </header>
  );
}

// ─── 2. AdminTabBar (9 Locked Tabs in Exact Order) ─────────────────────────────

export function AdminTabBar({ stats: initialStats }: { stats?: AdminNavStats }) {
  const [location] = useLocation();
  const [stats, setStats] = useState<AdminNavStats | undefined>(initialStats);

  useEffect(() => {
    if (!initialStats) {
      getAdminNavBadgeCounts()
        .then((s) => {
          setStats({
            pendingGroups: s.pendingGroups,
            pendingReports: s.pendingReports,
            unreadContacts: s.unreadContacts,
            pendingDeletions: s.pendingDeletions,
          });
        })
        .catch(() => {});
    } else {
      setStats(initialStats);
    }
  }, [initialStats]);

  const navItems: Array<{
    href: string;
    label: string;
    icon: LucideIcon;
    count?: number;
    badgeTone?: "warning" | "danger" | "primary";
  }> = [
    { href: "/webmaster", label: "Overview", icon: ShieldCheck },
    {
      href: "/webmaster/groups",
      label: "Groups",
      icon: LayoutGrid,
      count: stats?.pendingGroups,
      badgeTone: "warning",
    },
    {
      href: "/webmaster/users",
      label: "Users",
      icon: Users,
      count: stats?.pendingDeletions,
      badgeTone: "danger",
    },
    { href: "/webmaster/categories", label: "Taxonomy", icon: FolderTree },
    { href: "/webmaster/locations", label: "Locations", icon: MapPin },
    {
      href: "/webmaster/reports",
      label: "Reports & Links",
      icon: ShieldAlert,
      count: stats?.pendingReports,
      badgeTone: "danger",
    },
    {
      href: "/webmaster/contacts",
      label: "Inbox & Grievances",
      icon: MessageSquare,
      count: stats?.unreadContacts,
      badgeTone: "primary",
    },
    { href: "/webmaster/notifications", label: "Broadcasts", icon: Bell },
    { href: "/webmaster/settings", label: "Settings & SEO", icon: Settings },
  ];

  return (
    <nav
      aria-label="Webmaster Console Tabs"
      className="flex flex-wrap gap-2 py-4 border-y border-border"
    >
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive =
          location === item.href ||
          (item.href === "/webmaster" &&
            (location === "/webmaster/dashboard" || location === "/webmaster")) ||
          (item.href !== "/webmaster" && location.startsWith(item.href));

        const inactiveBadgeClass =
          item.badgeTone === "danger"
            ? "bg-destructive/15 text-destructive"
            : item.badgeTone === "warning"
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
            : "bg-primary/15 text-primary";

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "h-10 px-3 rounded-lg text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors",
              isActive
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-muted"
            )}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{item.label}</span>
            {typeof item.count === "number" && item.count > 0 ? (
              <span
                className={cn(
                  "rounded-full min-w-5 h-5 px-1.5 text-[11px] font-semibold inline-flex items-center justify-center",
                  isActive ? "bg-white/20 text-white" : inactiveBadgeClass
                )}
              >
                {item.count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

// ─── 3. AdminShell ────────────────────────────────────────────────────────────

export interface AdminShellProps {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  actions?: React.ReactNode;
  navStats?: AdminNavStats;
  children: React.ReactNode;
}

export function AdminShell({
  title,
  subtitle,
  icon,
  actions,
  navStats,
  children,
}: AdminShellProps) {
  return (
    <div className="admin-console -mx-2 sm:-mx-6 lg:-mx-8 -my-3 sm:-my-8">
      <div className={ADMIN_CONTAINER_CLASS}>
        <AdminPageHeader
          title={title}
          subtitle={subtitle}
          icon={icon}
          actions={actions}
        />
        <AdminTabBar stats={navStats} />
        <div className="space-y-6 pt-6 pb-10">{children}</div>
      </div>
    </div>
  );
}

// ─── 4. AdminCard & AdminCardTitle ────────────────────────────────────────────

export function AdminCard({
  compact = false,
  className,
  children,
}: {
  compact?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        compact ? ADMIN_CARD_COMPACT_CLASS : ADMIN_CARD_CLASS,
        className
      )}
    >
      {children}
    </div>
  );
}

export function AdminCardTitle({
  icon: Icon,
  title,
  helper,
  right,
  className,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  helper?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "pb-4 mb-4 border-b border-border flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between",
        className
      )}
    >
      <div className="min-w-0 space-y-1">
        <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
          {Icon ? <Icon className="w-5 h-5 text-primary shrink-0" /> : null}
          <span>{title}</span>
        </h2>
        {helper ? (
          <p className="text-xs text-muted-foreground leading-relaxed">{helper}</p>
        ) : null}
      </div>
      {right ? <div className="flex flex-wrap items-center gap-2 shrink-0">{right}</div> : null}
    </div>
  );
}

// ─── 5. AdminStatCard ─────────────────────────────────────────────────────────

export function AdminStatCard({
  icon: Icon,
  label,
  value,
  tone = "default",
  highlight = false,
}: {
  icon: LucideIcon;
  label: string;
  value?: number | string;
  tone?: "default" | "primary" | "success" | "warning" | "danger";
  highlight?: boolean;
}) {
  const toneValueClass =
    tone === "success"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "warning"
      ? "text-amber-600 dark:text-amber-400"
      : tone === "danger"
      ? "text-destructive"
      : tone === "primary"
      ? "text-primary"
      : "text-foreground";

  const toneIconClass =
    tone === "success"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "warning"
      ? "text-amber-600 dark:text-amber-400"
      : tone === "danger"
      ? "text-destructive"
      : tone === "primary"
      ? "text-primary"
      : "text-muted-foreground";

  return (
    <div
      className={cn(
        "rounded-xl border bg-card shadow-sm p-4 h-full flex flex-col justify-between gap-2",
        highlight ? "border-amber-500/40" : "border-border"
      )}
    >
      <div className="flex items-center gap-2 text-muted-foreground min-w-0">
        <Icon className={cn("w-4 h-4 shrink-0", toneIconClass)} />
        <span className="text-xs font-semibold uppercase tracking-wide whitespace-nowrap truncate">
          {label}
        </span>
      </div>
      <p className={cn("text-2xl font-bold tracking-tight", toneValueClass)}>
        {value ?? 0}
      </p>
    </div>
  );
}

// ─── 6. AdminSubTabs & AdminFilterPills ───────────────────────────────────────

export interface AdminPillItem<T extends string = string> {
  key: T;
  label: string;
  count?: number;
  icon?: LucideIcon;
}

export function AdminSubTabs<T extends string>({
  items,
  activeKey,
  onSelect,
  className,
}: {
  items: ReadonlyArray<AdminPillItem<NoInfer<T>>>;
  activeKey: T;
  onSelect: (key: NoInfer<T>) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.key === activeKey;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelect(item.key)}
            className={cn(
              "h-9 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer",
              isActive
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground hover:bg-muted/80"
            )}
          >
            {Icon ? <Icon className="w-4 h-4 shrink-0" /> : null}
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span
                className={cn(
                  "rounded-full min-w-5 h-5 px-1.5 text-[11px] font-semibold inline-flex items-center justify-center",
                  isActive
                    ? "bg-white/20 text-white"
                    : "bg-background text-foreground border border-border"
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export const AdminFilterPills = AdminSubTabs;

// ─── 7. AdminRow ──────────────────────────────────────────────────────────────

export function AdminRow({
  highlighted = false,
  dimmed = false,
  className,
  children,
}: {
  highlighted?: boolean;
  dimmed?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3 sm:p-4 rounded-xl border bg-card min-h-[72px] transition-colors",
        highlighted
          ? "border-primary/40 bg-primary/5"
          : "border-border hover:border-border/80",
        dimmed ? "opacity-60" : "",
        className
      )}
    >
      {children}
    </div>
  );
}

// ─── 8. AdminEmptyState ───────────────────────────────────────────────────────

export function AdminEmptyState({
  icon: Icon,
  message,
  helper,
  action,
  tone = "default",
  className,
}: {
  icon: LucideIcon;
  message: string;
  helper?: string;
  action?: React.ReactNode;
  tone?: "default" | "danger";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "min-h-[200px] flex flex-col items-center justify-center text-center gap-3 p-6 rounded-xl border border-dashed",
        tone === "danger"
          ? "border-destructive/30 bg-destructive/5"
          : "border-border bg-muted/20",
        className
      )}
    >
      <Icon
        className={cn(
          "w-8 h-8",
          tone === "danger" ? "text-destructive" : "text-muted-foreground/50"
        )}
      />
      <div className="space-y-1 max-w-md">
        <p className="text-sm font-medium text-foreground">{message}</p>
        {helper ? <p className="text-xs text-muted-foreground">{helper}</p> : null}
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}

// ─── 9. AdminField & AdminBadge & AdminModal ──────────────────────────────────

export function AdminField({
  label,
  rightLabel,
  helper,
  children,
  className,
}: {
  label: React.ReactNode;
  rightLabel?: React.ReactNode;
  helper?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <label className={ADMIN_LABEL_CLASS}>{label}</label>
        {rightLabel}
      </div>
      {children}
      {helper ? (
        <p className="text-xs text-muted-foreground leading-relaxed">{helper}</p>
      ) : null}
    </div>
  );
}

export type AdminBadgeVariant =
  | "neutral"
  | "primary"
  | "success"
  | "warning"
  | "danger";

const BADGE_CLASSES: Record<AdminBadgeVariant, string> = {
  neutral: "bg-muted text-muted-foreground border border-border",
  primary: "bg-primary/10 text-primary border border-primary/20",
  success:
    "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20",
  warning:
    "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20",
  danger: "bg-destructive/10 text-destructive border border-destructive/20",
};

export function AdminBadge({
  variant = "neutral",
  className,
  children,
}: {
  variant?: AdminBadgeVariant;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap",
        BADGE_CLASSES[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

export function AdminModal({
  open,
  onClose,
  title,
  icon: Icon,
  maxWidthClass = "max-w-lg",
  headerRight,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  icon?: LucideIcon;
  maxWidthClass?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="admin-console fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className={cn(
          "bg-card border border-border rounded-xl p-5 sm:p-6 w-full space-y-4 shadow-sm max-h-[90vh] overflow-y-auto",
          maxWidthClass
        )}
      >
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-border">
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            {Icon ? <Icon className="w-5 h-5 text-primary shrink-0" /> : null}
            <span>{title}</span>
          </h2>
          <div className="flex items-center gap-2 shrink-0">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function AdminLoadingBox({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="min-h-[200px] flex flex-col items-center justify-center gap-3 py-12 text-sm text-muted-foreground">
      <Loader2 className="w-6 h-6 animate-spin text-primary" />
      <span>{label}</span>
    </div>
  );
}
