/**
 * Single shared theme toggle button used across Navbar (desktop & mobile)
 * and Member Dashboard MobileTopNav (H1).
 *
 * Rules:
 * - Never emits a toast on mount or on live settings updates.
 * - Emits `toast.info("Theme is fixed by the site admin")` ONLY when the user
 *   explicitly taps the toggle while live/edge settings confirm `locked === true`.
 * - Marks itself `aria-disabled="true"` with the exact honest label when locked
 *   (keeping the element focusable/tappable so assistive tech and tap feedback work).
 */

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { THEME_LOCKED_LABEL } from "@/lib/theme-policy";

interface ThemeToggleButtonProps {
  className?: string;
  moonClassName?: string;
  sunClassName?: string;
  id?: string;
}

export function ThemeToggleButton({
  className = "min-h-10 min-w-10 flex items-center justify-center rounded-full hover:bg-muted/50 text-muted-foreground hover:text-foreground transition-colors",
  moonClassName = "w-4 h-4 text-primary",
  sunClassName = "w-4 h-4 text-amber-500",
  id,
}: ThemeToggleButtonProps) {
  const {
    effectiveTheme,
    isThemeLockedByAdmin,
    isThemePolicyConfirmed,
    toggleUserTheme,
  } = useSiteSettings();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isConfirmedLocked = isThemeLockedByAdmin && isThemePolicyConfirmed;
  const label = isConfirmedLocked
    ? THEME_LOCKED_LABEL
    : effectiveTheme === "dark"
    ? "Switch to light mode"
    : "Switch to dark mode";

  const handleClick = () => {
    if (isConfirmedLocked) {
      toast.info(THEME_LOCKED_LABEL);
      return;
    }
    if (isThemeLockedByAdmin) {
      // Unconfirmed cached lock while live settings are still resolving:
      // avoid emitting a premature locked toast and avoid overriding before live policy arrives.
      return;
    }
    toggleUserTheme();
  };

  return (
    <button
      id={id}
      type="button"
      data-theme-toggle="true"
      data-theme-locked={isConfirmedLocked ? "true" : "false"}
      onClick={handleClick}
      aria-disabled={isConfirmedLocked ? "true" : undefined}
      aria-pressed={!isConfirmedLocked ? effectiveTheme === "dark" : undefined}
      aria-label={label}
      title={label}
      className={`${className} ${
        isConfirmedLocked ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
      } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      {mounted && effectiveTheme === "dark" ? (
        <Moon className={moonClassName} aria-hidden="true" />
      ) : (
        <Sun className={sunClassName} aria-hidden="true" />
      )}
    </button>
  );
}
