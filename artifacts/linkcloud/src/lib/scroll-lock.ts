import { useEffect } from "react";

/**
 * Single ref-counted body scroll-lock manager for LinkCloud.
 * Supports nested overlays (e.g., ConfirmDialog inside CmsPageEditorModal),
 * preserves prior inline styles, compensates for scrollbar width to prevent
 * horizontal layout shift, and resets cleanly on unmount or route navigation.
 */

let lockCount = 0;
let savedOverflow: string | null = null;
let savedPaddingRight: string | null = null;
let savedTouchAction: string | null = null;

export function getScrollLockCount(): number {
  return lockCount;
}

export function acquireScrollLock(): void {
  if (typeof document === "undefined" || typeof window === "undefined" || !document.body) {
    return;
  }
  if (lockCount === 0) {
    const body = document.body;
    savedOverflow = body.style.overflow;
    savedPaddingRight = body.style.paddingRight;
    savedTouchAction = body.style.touchAction ?? "";

    const scrollbarWidth = Math.max(
      0,
      window.innerWidth - (document.documentElement?.clientWidth ?? window.innerWidth)
    );
    if (scrollbarWidth > 0) {
      const computed =
        typeof window.getComputedStyle === "function"
          ? parseFloat(window.getComputedStyle(body).paddingRight || "0") || 0
          : parseFloat(savedPaddingRight || "0") || 0;
      body.style.paddingRight = `${computed + scrollbarWidth}px`;
    }

    body.style.overflow = "hidden";
    body.setAttribute("data-scroll-locked", "true");
  }
  lockCount += 1;
}

function restoreBodyStyles(): void {
  if (typeof document === "undefined" || !document.body) return;
  const body = document.body;
  body.style.overflow = savedOverflow ?? "";
  body.style.paddingRight = savedPaddingRight ?? "";
  if (savedTouchAction !== null && "touchAction" in body.style) {
    body.style.touchAction = savedTouchAction;
  }
  body.removeAttribute("data-scroll-locked");
  savedOverflow = null;
  savedPaddingRight = null;
  savedTouchAction = null;
}

export function releaseScrollLock(): void {
  if (lockCount <= 0) {
    lockCount = 0;
    return;
  }
  lockCount -= 1;
  if (lockCount === 0) {
    restoreBodyStyles();
  }
}

export function resetAllScrollLocks(): void {
  const hadLock = lockCount > 0;
  lockCount = 0;
  if (
    hadLock ||
    (typeof document !== "undefined" &&
      document.body &&
      document.body.getAttribute("data-scroll-locked") === "true")
  ) {
    restoreBodyStyles();
  }
}

export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    acquireScrollLock();
    return () => {
      releaseScrollLock();
    };
  }, [active]);
}
