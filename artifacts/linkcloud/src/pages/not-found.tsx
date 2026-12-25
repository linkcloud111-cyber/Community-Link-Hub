import { Link } from "wouter";
import { AlertCircle, ArrowLeft, Compass, Home } from "lucide-react";
import { usePageSEO } from "@/lib/page-meta";
import { useLanguage } from "@/contexts/LanguageContext";

export default function NotFound() {
  const { t, isHi } = useLanguage();

  usePageSEO({
    title: t("404 Page Not Found", "404 पृष्ठ नहीं मिला"),
    description: t(
      "The requested page could not be found.",
      "आप जो पृष्ठ खोज रहे हैं वह उपलब्ध नहीं है।"
    ),
    noIndex: true,
  });

  return (
    <div className={`min-h-[75vh] w-full flex items-center justify-center bg-background text-foreground px-4 py-12 ${isHi ? "lc-devanagari" : ""}`}>
      <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-8 sm:p-10 text-center shadow-lg space-y-6">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center">
          <AlertCircle className="h-7 w-7" />
        </div>

        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full bg-muted text-muted-foreground text-xs font-bold tracking-wider uppercase">
            {t("Error 404", "त्रुटि 404")}
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
            {t("Page Not Found", "पृष्ठ नहीं मिला")}
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
            {t(
              "The page you are looking for may have been moved, unpublished, or does not exist.",
              "आप जिस पृष्ठ को खोज रहे हैं वह हटा दिया गया हो सकता है, अभी प्रकाशित नहीं है, या मौजूद नहीं है।"
            )}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:opacity-90 transition shadow-sm"
          >
            <Home className="w-4 h-4" />
            <span>{t("Back to Home", "होम पर लौटें")}</span>
          </Link>
          <Link
            href="/groups"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-sm font-semibold transition"
          >
            <Compass className="w-4 h-4" />
            <span>{t("Explore Communities", "कम्युनिटी देखें")}</span>
          </Link>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium text-muted-foreground hover:text-foreground transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t("Go Back", "वापस जाएँ")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
