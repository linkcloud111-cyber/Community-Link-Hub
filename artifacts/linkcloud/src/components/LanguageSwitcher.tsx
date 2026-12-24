import { Globe } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";

interface LanguageSwitcherProps {
  compact?: boolean;
  className?: string;
}

/**
 * Single authoritative Hindi / English language selector for visitors.
 * Preserves current route, scroll position, and entered form data.
 */
export function LanguageSwitcher({ compact = false, className = "" }: LanguageSwitcherProps) {
  const { lang, setLang } = useLanguage();

  return (
    <div
      role="group"
      aria-label="Language selection"
      className={`inline-flex items-center rounded-xl border border-border bg-muted/60 p-0.5 shrink-0 ${className}`}
    >
      {!compact && (
        <Globe
          className="w-3.5 h-3.5 text-muted-foreground ml-1.5 mr-1 shrink-0"
          aria-hidden="true"
        />
      )}
      <button
        type="button"
        onClick={() => setLang("hi")}
        aria-pressed={lang === "hi"}
        lang="hi"
        className={`px-2.5 min-h-[32px] sm:min-h-[30px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          lang === "hi"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        हिंदी
      </button>
      <button
        type="button"
        onClick={() => setLang("en")}
        aria-pressed={lang === "en"}
        lang="en"
        className={`px-2.5 min-h-[32px] sm:min-h-[30px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          lang === "en"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        EN
      </button>
    </div>
  );
}
