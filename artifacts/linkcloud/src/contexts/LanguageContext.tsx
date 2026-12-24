import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type VisitorLanguage = "en" | "hi";

export const VISITOR_LANG_STORAGE_KEY = "lc_visitor_lang";

interface LanguageContextValue {
  lang: VisitorLanguage;
  isHi: boolean;
  setLang: (next: VisitorLanguage) => void;
  toggleLang: () => void;
  /**
   * Returns natural localized copy for the active visitor language.
   * Never exposes raw translation keys.
   */
  t: (en: string, hi: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  isHi: false,
  setLang: () => {},
  toggleLang: () => {},
  t: (en) => en,
});

function readStoredLanguage(): VisitorLanguage {
  if (typeof window === "undefined") return "en";
  try {
    const raw = window.localStorage.getItem(VISITOR_LANG_STORAGE_KEY);
    if (raw === "hi" || raw === "en") return raw;
  } catch {
    // ignore storage access errors in private browsing
  }
  return "en";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<VisitorLanguage>(() => readStoredLanguage());

  const setLang = useCallback((next: VisitorLanguage) => {
    const safe: VisitorLanguage = next === "hi" ? "hi" : "en";
    setLangState(safe);
    try {
      window.localStorage.setItem(VISITOR_LANG_STORAGE_KEY, safe);
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === "hi" ? "en" : "hi");
  }, [lang, setLang]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = lang;
    document.documentElement.classList.toggle("lc-lang-hi", lang === "hi");
  }, [lang]);

  // Sync across open tabs
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === VISITOR_LANG_STORAGE_KEY && (e.newValue === "hi" || e.newValue === "en")) {
        setLangState(e.newValue);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      isHi: lang === "hi",
      setLang,
      toggleLang,
      t: (en, hi) => (lang === "hi" ? hi : en),
    }),
    [lang, setLang, toggleLang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
