import React, { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useScrollLock } from "@/lib/scroll-lock";

export interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  header?: React.ReactNode;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  maxWidthClass?: string;
  panelClassName?: string;
  bodyClassName?: string;
  headerClassName?: string;
  footerClassName?: string;
  backdropClassName?: string;
  closeLabel?: string;
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  rootClassName?: string;
  id?: string;
  dialogId?: string;
  /** Render via portal into document.body so ancestor z-index/transform cannot clip above-chrome dialogs. */
  portal?: boolean;
}

export function ModalShell({
  open,
  onClose,
  title,
  description,
  header,
  headerRight,
  footer,
  children,
  maxWidthClass = "max-w-xl",
  panelClassName,
  bodyClassName,
  headerClassName,
  footerClassName,
  backdropClassName,
  closeLabel = "Close dialog",
  closeDisabled = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  showCloseButton = true,
  ariaLabel,
  ariaLabelledBy,
  rootClassName,
  id,
  dialogId,
  portal = true,
}: ModalShellProps) {
  const generatedTitleId = useId();
  const titleId = ariaLabelledBy || (title ? generatedTitleId : undefined);

  useScrollLock(open);

  useEffect(() => {
    if (!open || !closeOnEscape) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !closeDisabled) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, closeOnEscape, closeDisabled, onClose]);

  if (!open) return null;

  const content = (
    <div
      id={id}
      className={cn(
        "fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 overflow-hidden overscroll-contain",
        rootClassName
      )}
    >
      <div
        aria-hidden="true"
        onClick={() => {
          if (closeOnBackdrop && !closeDisabled) onClose();
        }}
        className={cn(
          "fixed inset-0 bg-background/80 backdrop-blur-sm",
          backdropClassName
        )}
      />

      <div
        id={dialogId}
        role="dialog"
        aria-modal="true"
        aria-label={!titleId ? ariaLabel || "Dialog" : undefined}
        aria-labelledby={titleId}
        className={cn(
          "relative z-10 w-full flex flex-col overflow-hidden bg-card border border-border rounded-2xl sm:rounded-3xl shadow-2xl lc-modal-panel-h",
          maxWidthClass,
          panelClassName
        )}
      >
        {(header || title || showCloseButton) && (
          <div
            data-modal-header="true"
            className={cn(
              "shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-border",
              headerClassName
            )}
          >
            {header ? (
              <div className="min-w-0 flex-1">{header}</div>
            ) : (
              <div className="min-w-0 flex-1 space-y-1">
                {title ? (
                  <h2
                    id={titleId}
                    className="text-lg sm:text-xl font-bold text-foreground leading-tight"
                  >
                    {title}
                  </h2>
                ) : null}
                {description ? (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {description}
                  </p>
                ) : null}
              </div>
            )}

            <div className="flex items-center gap-2 shrink-0">
              {headerRight}
              {showCloseButton && (
                <button
                  type="button"
                  onClick={() => {
                    if (!closeDisabled) onClose();
                  }}
                  disabled={closeDisabled}
                  aria-label={closeLabel}
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>
        )}

        <div
          data-modal-body="true"
          className={cn(
            "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4",
            bodyClassName
          )}
        >
          {children}
        </div>

        {footer ? (
          <div
            data-modal-footer="true"
            className={cn(
              "shrink-0 px-5 py-3.5 border-t border-border bg-card",
              footerClassName
            )}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );

  if (portal && typeof document !== "undefined" && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}
