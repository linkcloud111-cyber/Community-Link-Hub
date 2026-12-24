import React, { useEffect, useRef, useState } from "react";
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
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { getAdminNavBadgeCounts } from "@/lib/firestore";
import { formatIndianNumber } from "@/lib/format";
import { ADMIN_STATS_INVALIDATED_EVENT } from "@/lib/counting";
import { cn } from "@/lib/utils";
import { useScrollLock } from "@/lib/scroll-lock";
import { ModalShell } from "@/components/ui/modal-shell";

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
  sm: "h-10 px-3",
  icon: "h-11 w-11 p-0",
};

export function adminButtonClasses(
  variant: AdminButtonVariant = "secondary",
  size: AdminButtonSize = "header",
  extra?: string
) {
  return cn(
    "text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
          <Icon className="w-6 h-6 text-primary shrink-0" />
          <span className="break-words">{title}</span>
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

export type AdminTabId =
  | "overview"
  | "groups"
  | "users"
  | "categories"
  | "locations"
  | "reports"
  | "contacts"
  | "notifications"
  | "settings";

export function AdminTabBar({
  activeTab,
  stats: initialStats,
}: {
  activeTab?: AdminTabId;
  stats?: AdminNavStats;
}) {
  const [location] = useLocation();
  const [stats, setStats] = useState<AdminNavStats | undefined>(initialStats);
  const [showMobileStrip, setShowMobileStrip] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  useScrollLock(sheetOpen);

  const tabBarRef = useRef<HTMLDivElement>(null);
  const stripTriggerRef = useRef<HTMLButtonElement>(null);
  const sheetPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const refreshBadges = (forceRefresh: boolean) => {
      getAdminNavBadgeCounts(forceRefresh)
        .then((s) => {
          if (!active) return;
          setStats({
            pendingGroups: s.pendingGroups,
            pendingReports: s.pendingReports,
            unreadContacts: s.unreadContacts,
            pendingDeletions: s.pendingDeletions,
          });
        })
        .catch(() => {});
    };

    if (!initialStats) {
      refreshBadges(false);
    } else {
      setStats(initialStats);
    }

    const onInvalidated = () => refreshBadges(true);
    if (typeof window !== "undefined") {
      window.addEventListener(ADMIN_STATS_INVALIDATED_EVENT, onInvalidated);
    }
    return () => {
      active = false;
      if (typeof window !== "undefined") {
        window.removeEventListener(ADMIN_STATS_INVALIDATED_EVENT, onInvalidated);
      }
    };
  }, [initialStats]);

  // Measure tab bar height on md+ for sticky AdminTable offset
  useEffect(() => {
    const el = tabBarRef.current;
    if (!el || typeof document === "undefined") return;

    const updateTabBarHeight = () => {
      const isDesktop = window.innerWidth >= 768;
      const h = isDesktop ? Math.round(el.getBoundingClientRect().height) : 0;
      document.documentElement.style.setProperty("--admin-tabbar-h", `${h}px`);
    };

    updateTabBarHeight();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => updateTabBarHeight());
      observer.observe(el);
      window.addEventListener("resize", updateTabBarHeight);
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", updateTabBarHeight);
        document.documentElement.style.setProperty("--admin-tabbar-h", "0px");
      };
    }

    window.addEventListener("resize", updateTabBarHeight);
    return () => {
      window.removeEventListener("resize", updateTabBarHeight);
      document.documentElement.style.setProperty("--admin-tabbar-h", "0px");
    };
  }, []);

  // Mobile (<768px): observe when full tab bar scrolls above --chrome-h
  useEffect(() => {
    const el = tabBarRef.current;
    if (!el || typeof window === "undefined") return;

    const checkPosition = () => {
      if (window.innerWidth >= 768) {
        setShowMobileStrip(false);
        return;
      }
      const chromeStr = getComputedStyle(document.documentElement).getPropertyValue("--chrome-h").trim();
      const chromeH = parseFloat(chromeStr) || 64;
      const rect = el.getBoundingClientRect();
      setShowMobileStrip(rect.bottom <= chromeH + 2);
    };

    checkPosition();

    const chromeStr = getComputedStyle(document.documentElement).getPropertyValue("--chrome-h").trim();
    const chromeH = Math.round(parseFloat(chromeStr) || 64);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        () => checkPosition(),
        { rootMargin: `-${chromeH}px 0px 0px 0px`, threshold: [0, 0.05, 1] }
      );
      io.observe(el);
    }

    window.addEventListener("scroll", checkPosition, { passive: true });
    window.addEventListener("resize", checkPosition);
    return () => {
      io?.disconnect();
      window.removeEventListener("scroll", checkPosition);
      window.removeEventListener("resize", checkPosition);
    };
  }, []);

  // Bottom sheet Escape + focus trap + restore focus
  useEffect(() => {
    if (!sheetOpen) return;
    const panel = sheetPanelRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const getFocusable = () => {
      if (!panel) return [] as HTMLElement[];
      return Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
    };

    const focusables = getFocusable();
    if (focusables.length > 0) {
      focusables[0].focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setSheetOpen(false);
        return;
      }
      if (e.key === "Tab") {
        const items = getFocusable();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !panel?.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !panel?.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (stripTriggerRef.current && document.body.contains(stripTriggerRef.current)) {
        stripTriggerRef.current.focus();
      } else if (previouslyFocused && document.body.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [sheetOpen]);

  const navItems: Array<{
    id: AdminTabId;
    href: string;
    label: string;
    icon: LucideIcon;
    count?: number;
    badgeTone?: "warning" | "danger" | "primary";
  }> = [
    { id: "overview", href: "/webmaster", label: "Overview", icon: ShieldCheck },
    {
      id: "groups",
      href: "/webmaster/groups",
      label: "Groups",
      icon: LayoutGrid,
      count: stats?.pendingGroups,
      badgeTone: "warning",
    },
    {
      id: "users",
      href: "/webmaster/users",
      label: "Users",
      icon: Users,
      count: stats?.pendingDeletions,
      badgeTone: "danger",
    },
    { id: "categories", href: "/webmaster/categories", label: "Taxonomy", icon: FolderTree },
    { id: "locations", href: "/webmaster/locations", label: "Locations", icon: MapPin },
    {
      id: "reports",
      href: "/webmaster/reports",
      label: "Reports & Links",
      icon: ShieldAlert,
      count: stats?.pendingReports,
      badgeTone: "danger",
    },
    {
      id: "contacts",
      href: "/webmaster/contacts",
      label: "Inbox & Grievances",
      icon: MessageSquare,
      count: stats?.unreadContacts,
      badgeTone: "primary",
    },
    { id: "notifications", href: "/webmaster/notifications", label: "Broadcasts", icon: Bell },
    { id: "settings", href: "/webmaster/settings", label: "Settings & SEO", icon: Settings },
  ];

  const isItemActive = (item: (typeof navItems)[number]) =>
    activeTab
      ? item.id === activeTab
      : location === item.href ||
        (item.href === "/webmaster" &&
          (location === "/webmaster/dashboard" || location === "/webmaster")) ||
        (item.href !== "/webmaster" && location.startsWith(item.href));

  const activeItem = navItems.find(isItemActive) || navItems[0];
  const ActiveIcon = activeItem.icon;

  return (
    <>
      <nav
        ref={tabBarRef}
        aria-label="Webmaster Console Tabs"
        className="py-3 sm:py-4 border-y border-border md:sticky md:top-[var(--chrome-h,64px)] md:z-40 md:bg-background -mx-4 px-4 sm:-mx-6 sm:px-6"
      >
        {/* Mobile (<640px): 3x3 equal tile grid */}
        <div className="grid grid-cols-3 gap-2 sm:hidden">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = isItemActive(item);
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
                  "relative h-16 px-2 py-1.5 rounded-lg text-xs font-semibold flex flex-col items-center justify-center gap-1 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                )}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="leading-tight line-clamp-2 break-words">{item.label}</span>
                {typeof item.count === "number" && item.count > 0 ? (
                  <span
                    className={cn(
                      "absolute top-1.5 right-1.5 rounded-md min-w-4 h-4 px-1 text-[10px] font-bold inline-flex items-center justify-center tabular-nums",
                      isActive ? "bg-white/25 text-white" : inactiveBadgeClass
                    )}
                  >
                    {item.count}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>

        {/* Tablet & Desktop (>=640px): horizontal wrap pills */}
        <div className="hidden sm:flex sm:flex-wrap gap-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = isItemActive(item);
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
                  "h-10 px-3 rounded-lg text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                      "rounded-md min-w-5 h-5 px-1.5 text-xs font-semibold inline-flex items-center justify-center tabular-nums",
                      isActive ? "bg-white/20 text-white" : inactiveBadgeClass
                    )}
                  >
                    {item.count}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Mobile (<768px) Sticky Strip when tab grid scrolls out of view */}
      {showMobileStrip && (
        <div
          className="md:hidden sticky top-[var(--chrome-h,56px)] z-40 -mx-4 px-4 sm:-mx-6 sm:px-6 h-11 bg-background border-b border-border flex items-center justify-between shadow-sm"
        >
          <button
            ref={stripTriggerRef}
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-expanded={sheetOpen}
            aria-haspopup="dialog"
            className="w-full h-10 flex items-center justify-between gap-2 text-sm font-semibold text-foreground cursor-pointer rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <ActiveIcon className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">{activeItem.label}</span>
              {typeof activeItem.count === "number" && activeItem.count > 0 ? (
                <span className="rounded-md min-w-5 h-5 px-1.5 text-xs font-semibold inline-flex items-center justify-center bg-primary/15 text-primary tabular-nums">
                  {activeItem.count}
                </span>
              ) : null}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground shrink-0">
              <span>All tabs</span>
              <ChevronDown className="w-4 h-4" />
            </span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Sheet for quick tab switching */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-[60] md:hidden flex items-end justify-center bg-background/80 backdrop-blur-sm overflow-hidden overscroll-contain"
          onClick={() => setSheetOpen(false)}
        >
          <div
            ref={sheetPanelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Webmaster Console Sections"
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-2xl border-t border-border bg-card p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] shadow-xl space-y-4 lc-modal-sheet-h overflow-y-auto overscroll-contain"
          >
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <h2 className="text-sm font-semibold text-foreground">
                Webmaster Console Sections
              </h2>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close section switcher"
                className="h-10 w-10 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = isItemActive(item);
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
                    onClick={() => setSheetOpen(false)}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "relative h-16 px-2 py-1.5 rounded-lg text-xs font-semibold flex flex-col items-center justify-center gap-1 text-center transition-colors",
                      isActive
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "bg-background border border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="leading-tight line-clamp-2 break-words">{item.label}</span>
                    {typeof item.count === "number" && item.count > 0 ? (
                      <span
                        className={cn(
                          "absolute top-1.5 right-1.5 rounded-md min-w-4 h-4 px-1 text-[10px] font-bold inline-flex items-center justify-center tabular-nums",
                          isActive ? "bg-white/25 text-white" : inactiveBadgeClass
                        )}
                      >
                        {item.count}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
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
  loading = false,
  error = false,
  onRetry,
}: {
  icon: LucideIcon;
  label: string;
  value?: number | string | null;
  tone?: "default" | "primary" | "success" | "warning" | "danger";
  highlight?: boolean;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}) {
  const toneTileClass =
    tone === "success"
      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
      : tone === "warning"
      ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
      : tone === "danger"
      ? "bg-destructive/10 text-destructive"
      : tone === "primary"
      ? "bg-primary/10 text-primary"
      : "bg-muted text-muted-foreground";

  const hasValue = value !== undefined && value !== null;
  const formattedValue =
    typeof value === "number" ? formatIndianNumber(value) : value;

  return (
    <div
      className={cn(
        "rounded-xl border bg-card shadow-sm p-4 h-full flex flex-col justify-between gap-3",
        highlight ? "border-amber-500/40" : "border-border"
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
            toneTileClass
          )}
        >
          <Icon className="w-4 h-4 shrink-0" />
        </div>
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground leading-snug break-words">
          {label}
        </span>
      </div>

      {loading ? (
        <div
          className="h-8 w-20 rounded-md skeleton-shimmer"
          role="status"
          aria-label={`Loading ${label}`}
        />
      ) : error || !hasValue ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
            —
          </span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="text-xs font-semibold text-primary hover:underline cursor-pointer px-2 py-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : (
        <p className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
          {formattedValue}
        </p>
      )}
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
              "min-h-[40px] max-w-full px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 whitespace-normal sm:whitespace-nowrap text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                  "rounded-md min-w-5 h-5 px-1.5 text-xs font-semibold inline-flex items-center justify-center tabular-nums",
                  isActive
                    ? "bg-white/20 text-white"
                    : "bg-background text-foreground border border-border"
                )}
              >
                {formatIndianNumber(item.count)}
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
      <div
        className={cn(
          "w-14 h-14 rounded-full flex items-center justify-center shrink-0",
          tone === "danger"
            ? "bg-destructive/10 text-destructive"
            : "bg-muted text-muted-foreground"
        )}
      >
        <Icon className="w-6 h-6" />
      </div>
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
        "inline-flex items-center gap-1 h-6 px-2 rounded-md text-xs font-semibold uppercase tracking-wide whitespace-nowrap",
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
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      rootClassName="admin-console"
      maxWidthClass={maxWidthClass}
      panelClassName="rounded-xl sm:rounded-xl shadow-sm"
      headerClassName="px-5 py-4 sm:px-6"
      bodyClassName="p-5 sm:p-6 space-y-4"
      closeLabel="Close modal"
      headerRight={headerRight}
      title={
        <span className="text-base font-semibold text-foreground inline-flex items-center gap-2">
          {Icon ? <Icon className="w-5 h-5 text-primary shrink-0" /> : null}
          <span>{title}</span>
        </span>
      }
    >
      {children}
    </ModalShell>
  );
}

export function AdminLoadingBox({ label = "Loading..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="space-y-3 py-2"
    >
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-4 rounded-xl border border-border bg-card min-h-[72px]"
          aria-hidden="true"
        >
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center gap-2">
              <div className="h-5 w-16 rounded-md skeleton-shimmer" />
              <div className="h-5 w-20 rounded-md skeleton-shimmer" />
            </div>
            <div className="h-4 w-2/3 max-w-xs rounded-md skeleton-shimmer" />
            <div className="h-3 w-1/2 max-w-[200px] rounded-md skeleton-shimmer" />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="h-9 w-20 rounded-lg skeleton-shimmer" />
            <div className="h-9 w-9 rounded-lg skeleton-shimmer" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── 10. AdminTable (Reusable Frozen-Header / Sticky-First-Col Table) ─────────

export interface AdminTableColumn<T> {
  key: string;
  header: React.ReactNode;
  className?: string;
  render: (row: T, index: number) => React.ReactNode;
}

export function AdminTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  className,
}: {
  columns: ReadonlyArray<AdminTableColumn<T>>;
  rows: ReadonlyArray<T>;
  rowKey: (row: T, index: number) => string;
  caption?: string;
  className?: string;
}) {
  const [scrolledX, setScrolledX] = useState(false);

  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-card shadow-sm overflow-hidden",
        className
      )}
    >
      <div
        className="overflow-x-auto max-h-[70vh] overflow-y-auto"
        onScroll={(e) => {
          const next = e.currentTarget.scrollLeft > 0;
          if (next !== scrolledX) setScrolledX(next);
        }}
      >
        <table className="w-full border-collapse text-left text-sm">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead
            className="sticky top-0 z-20 bg-card border-b border-border"
            style={{ top: 0 }}
          >
            <tr>
              {columns.map((col, idx) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    "px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap bg-card",
                    idx === 0
                      ? cn(
                          "sticky left-0 z-30",
                          scrolledX
                            ? "shadow-[6px_0_12px_-4px_rgba(15,23,42,0.14)] dark:shadow-[6px_0_12px_-4px_rgba(0,0,0,0.45)]"
                            : ""
                        )
                      : "",
                    col.className
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row, rowIdx) => (
              <tr key={rowKey(row, rowIdx)} className="hover:bg-muted/40 transition-colors">
                {columns.map((col, colIdx) => (
                  <td
                    key={col.key}
                    className={cn(
                      "px-4 py-3 text-sm text-foreground align-middle",
                      colIdx === 0
                        ? cn(
                            "sticky left-0 z-10 bg-card font-medium",
                            scrolledX
                              ? "shadow-[6px_0_12px_-4px_rgba(15,23,42,0.14)] dark:shadow-[6px_0_12px_-4px_rgba(0,0,0,0.45)]"
                              : ""
                          )
                        : "",
                      col.className
                    )}
                  >
                    {col.render(row, rowIdx)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── 11. AdminPagination (Accessible Table/List Pagination Bar) ───────────────

export function AdminPagination({
  page,
  totalPages,
  totalItems,
  startItem,
  endItem,
  onPageChange,
  itemLabel = "records",
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  startItem: number;
  endItem: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
}) {
  if (totalItems <= 0) return null;
  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border text-xs text-muted-foreground"
    >
      <span className="tabular-nums">
        Showing <span className="font-semibold text-foreground">{formatIndianNumber(startItem)}</span>–
        <span className="font-semibold text-foreground">{formatIndianNumber(endItem)}</span> of{" "}
        <span className="font-semibold text-foreground">{formatIndianNumber(totalItems)}</span>{" "}
        {itemLabel}
      </span>
      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
            aria-label="Previous page"
            className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-border bg-background text-foreground font-medium hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Prev</span>
          </button>
          <span className="px-1.5 font-medium text-foreground tabular-nums">
            Page {formatIndianNumber(page)} of {formatIndianNumber(totalPages)}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            disabled={page >= totalPages}
            aria-label="Next page"
            className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-border bg-background text-foreground font-medium hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </nav>
  );
}
