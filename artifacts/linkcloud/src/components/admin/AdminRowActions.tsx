import React, { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Loader2, MoreVertical } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import type { AdminButtonVariant } from "@/components/admin/AdminConsoleUI";

export const MAX_PRIMARY_ACTIONS = 3;

export interface AdminRowActionItem {
  id: string;
  label: string;
  ariaLabel?: string;
  icon: LucideIcon;
  onClick: () => void;
  variant?: AdminButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  destructive?: boolean;
  confirmTitle?: string;
  confirmDescription?: string;
  confirmText?: string;
  showLabelOnPrimary?: boolean;
}

const PRIMARY_VARIANT_CLASS: Record<AdminButtonVariant, string> = {
  primary: "bg-primary text-primary-foreground border-transparent hover:bg-primary/90",
  secondary: "bg-card text-foreground border-border hover:bg-muted",
  subtle: "bg-muted text-foreground border-border hover:bg-muted/80",
  danger: "bg-destructive text-destructive-foreground border-transparent hover:bg-destructive/90",
  "danger-ghost": "bg-destructive/10 text-destructive border-destructive/20 hover:bg-destructive/20",
  "warning-ghost":
    "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20 hover:bg-amber-500/20",
  "success-ghost":
    "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20",
};

export interface AdminRowActionsProps {
  primary: ReadonlyArray<AdminRowActionItem>;
  more?: ReadonlyArray<AdminRowActionItem>;
  rowLabel?: string;
  className?: string;
}

/**
 * Shared row action bar for all Webmaster admin lists.
 * - Caps visible inline primary buttons to MAX_PRIMARY_ACTIONS (3)
 * - Moves overflow and secondary actions into a labeled "More" menu
 * - Enforces 44x44px minimum touch targets on every button & menu item
 * - Automatically confirms destructive actions via ConfirmDialog when configured
 */
export function AdminRowActions({
  primary,
  more = [],
  rowLabel,
  className,
}: AdminRowActionsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<AdminRowActionItem | null>(null);

  const visiblePrimary = primary.slice(0, MAX_PRIMARY_ACTIONS);
  const overflowItems = [...primary.slice(MAX_PRIMARY_ACTIONS), ...more];

  const triggerItem = (item: AdminRowActionItem) => {
    setMenuOpen(false);
    if (item.disabled || item.loading) return;
    if (item.confirmTitle) {
      setPendingConfirm(item);
      return;
    }
    item.onClick();
  };

  return (
    <>
      <div
        className={cn(
          "flex flex-wrap items-center gap-1.5 shrink-0 ml-auto max-w-full",
          className
        )}
      >
        {visiblePrimary.map((item) => {
          const Icon = item.icon;
          const variant = item.variant || "secondary";
          const ariaLabel = item.ariaLabel || (rowLabel ? `${item.label} ${rowLabel}` : item.label);
          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled || item.loading}
              onClick={() => triggerItem(item)}
              title={item.label}
              aria-label={ariaLabel}
              className={cn(
                "min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 disabled:pointer-events-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                item.showLabelOnPrimary ? "px-3" : "px-2.5",
                PRIMARY_VARIANT_CLASS[variant]
              )}
            >
              {item.loading ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Icon className="w-4 h-4 shrink-0" />
              )}
              {item.showLabelOnPrimary ? <span>{item.label}</span> : null}
            </button>
          );
        })}

        {overflowItems.length > 0 && (
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={rowLabel ? `More actions for ${rowLabel}` : "More actions"}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="min-h-[44px] min-w-[44px] px-2.5 inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <MoreVertical className="w-4 h-4 shrink-0" />
                <span>More</span>
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={6}
              className="w-56 max-w-[calc(100vw-2rem)] p-1.5 rounded-xl border border-border bg-card shadow-xl z-[65]"
            >
              <div role="menu" aria-label={rowLabel ? `Actions for ${rowLabel}` : "Row actions"} className="flex flex-col gap-0.5">
                {overflowItems.map((item) => {
                  const Icon = item.icon;
                  const isDanger = Boolean(item.destructive || item.variant === "danger" || item.variant === "danger-ghost");
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      disabled={item.disabled || item.loading}
                      onClick={() => triggerItem(item)}
                      aria-label={item.ariaLabel || item.label}
                      className={cn(
                        "min-h-[44px] w-full px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2.5 text-left transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isDanger
                          ? "text-destructive hover:bg-destructive/10"
                          : "text-foreground hover:bg-muted"
                      )}
                    >
                      {item.loading ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Icon className="w-4 h-4 shrink-0" />
                      )}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {pendingConfirm && (
        <ConfirmDialog
          open={Boolean(pendingConfirm)}
          onOpenChange={(open) => {
            if (!open) setPendingConfirm(null);
          }}
          title={pendingConfirm.confirmTitle || pendingConfirm.label}
          description={
            pendingConfirm.confirmDescription ||
            `Confirm "${pendingConfirm.label}"? This action may affect live directory data.`
          }
          confirmText={pendingConfirm.confirmText || pendingConfirm.label}
          cancelText="Cancel"
          variant={pendingConfirm.destructive ? "destructive" : "warning"}
          onConfirm={() => {
            const action = pendingConfirm;
            setPendingConfirm(null);
            action.onClick();
          }}
        />
      )}
    </>
  );
}
