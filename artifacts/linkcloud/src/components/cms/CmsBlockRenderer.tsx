import { useMemo } from "react";
import { Link } from "wouter";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  HelpCircle,
  Info,
  Link2,
  Mail,
  MessageSquare,
  Scale,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import type { CmsSectionBlock } from "@/lib/types";
import { isSafeCmsUrl } from "@/lib/cms-schema";
import { buildCmsBlockAnchorsAndToc } from "@/lib/legal-content";

interface CmsBlockRendererProps {
  blocks: CmsSectionBlock[];
  compact?: boolean;
  /** Enables numbered section cards with copyable anchor links (used on legal pages & preview). */
  sectionCards?: boolean;
  /** When false, hides anchor copy buttons (e.g. compact preview). */
  showAnchorCopy?: boolean;
  lang?: "en" | "hi";
}

function copySectionLink(anchorId: string, lang: "en" | "hi") {
  if (typeof window === "undefined") return;
  const url = `${window.location.origin}${window.location.pathname}#${anchorId}`;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard
      .writeText(url)
      .then(() => {
        toast.success(lang === "hi" ? "सेक्शन लिंक कॉपी किया गया" : "Section link copied");
      })
      .catch(() => {
        toast.info(`#${anchorId}`);
      });
  } else {
    toast.info(`#${anchorId}`);
  }
}

/**
 * Pure React JSX block renderer for LinkCloud CMS content.
 * Strictly prohibits dangerouslySetInnerHTML / innerHTML and re-validates
 * every link href with isSafeCmsUrl before rendering anchor tags.
 * Uses the single-source buildCmsBlockAnchorsAndToc helper for stable unique anchor IDs.
 */
export default function CmsBlockRenderer({
  blocks,
  compact = false,
  sectionCards = false,
  showAnchorCopy = false,
  lang = "en",
}: CmsBlockRendererProps) {
  const { anchorIds } = useMemo(() => buildCmsBlockAnchorsAndToc(blocks), [blocks]);

  if (!Array.isArray(blocks) || blocks.length === 0) {
    return null;
  }

  let sectionNumber = 0;

  const renderAnchorButton = (anchorId: string, headingText: string) => {
    if (!showAnchorCopy || !anchorId) return null;
    return (
      <button
        type="button"
        onClick={() => copySectionLink(anchorId, lang)}
        aria-label={
          lang === "hi"
            ? `${headingText} का लिंक कॉपी करें`
            : `Copy link to section: ${headingText}`
        }
        className="lc-print-hide inline-flex items-center justify-center min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition shrink-0"
        title={lang === "hi" ? "लिंक कॉपी करें" : "Copy link"}
      >
        <Link2 className="w-3.5 h-3.5" />
      </button>
    );
  };

  const cardWrapClass = sectionCards
    ? "rounded-2xl border border-border/70 bg-background/60 p-4 sm:p-6 space-y-3 scroll-mt-24 transition-colors hover:border-border"
    : "space-y-2 scroll-mt-24";

  const renderSectionHeading = (headingText: string, anchorId: string, num?: number) => (
    <div className="flex items-start justify-between gap-2">
      <h2 className="text-base sm:text-lg font-bold text-foreground flex items-start gap-2.5 leading-snug">
        {sectionCards && typeof num === "number" && (
          <span
            aria-hidden="true"
            className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-primary/10 text-primary text-xs font-extrabold shrink-0 mt-0.5 tabular-nums"
          >
            {num}
          </span>
        )}
        <span>{headingText}</span>
      </h2>
      {renderAnchorButton(anchorId, headingText)}
    </div>
  );

  return (
    <div className={compact ? "space-y-4" : sectionCards ? "space-y-4 sm:space-y-5" : "space-y-6"}>
      {blocks.map((block, index) => {
        const anchorId = anchorIds[index] || block.id || `section-${index + 1}`;
        const key = `${anchorId}_${index}`;

        if (block.type === "heading") {
          const text = block.text || block.heading || "";
          if (block.level === 3) {
            return (
              <div key={key} id={anchorId} className="flex items-center justify-between gap-2 pt-2 scroll-mt-24">
                <h3 className="text-base sm:text-lg font-bold text-foreground">{text}</h3>
                {renderAnchorButton(anchorId, text)}
              </div>
            );
          }
          sectionNumber += 1;
          return (
            <div
              key={key}
              id={anchorId}
              className="flex items-center justify-between gap-2 pt-3 border-b border-border/60 pb-2 scroll-mt-24"
            >
              <h2 className="text-lg sm:text-xl font-extrabold text-foreground flex items-center gap-2.5">
                {sectionCards && (
                  <span
                    aria-hidden="true"
                    className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-primary/10 text-primary text-xs font-extrabold shrink-0 tabular-nums"
                  >
                    {sectionNumber}
                  </span>
                )}
                <span>{text}</span>
              </h2>
              {renderAnchorButton(anchorId, text)}
            </div>
          );
        }

        if (block.type === "paragraph") {
          const hasHeading = Boolean(block.heading?.trim());
          if (hasHeading) sectionNumber += 1;
          return (
            <section key={key} id={anchorId} className={cardWrapClass}>
              {hasHeading && renderSectionHeading(block.heading!.trim(), anchorId, sectionNumber)}
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                {block.text}
              </p>
            </section>
          );
        }

        if (block.type === "bullet_list") {
          const items = Array.isArray(block.items) ? block.items : [];
          const hasHeading = Boolean(block.heading?.trim());
          if (hasHeading) sectionNumber += 1;
          return (
            <section key={key} id={anchorId} className={cardWrapClass}>
              {hasHeading && renderSectionHeading(block.heading!.trim(), anchorId, sectionNumber)}
              <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {items.map((item, i) => (
                  <li key={`${key}_li_${i}`}>{item}</li>
                ))}
              </ul>
            </section>
          );
        }

        if (block.type === "numbered_list") {
          const items = Array.isArray(block.items) ? block.items : [];
          const hasHeading = Boolean(block.heading?.trim());
          if (hasHeading) sectionNumber += 1;
          return (
            <section key={key} id={anchorId} className={cardWrapClass}>
              {hasHeading && renderSectionHeading(block.heading!.trim(), anchorId, sectionNumber)}
              <ol className="list-decimal pl-5 space-y-1.5 text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {items.map((item, i) => (
                  <li key={`${key}_ol_${i}`}>{item}</li>
                ))}
              </ol>
            </section>
          );
        }

        if (block.type === "notice") {
          const tone = block.tone || "info";
          const toneStyles: Record<string, string> = {
            info: "bg-blue-500/10 border-blue-500/25 text-blue-700 dark:text-blue-300",
            warning:
              "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300",
            important:
              "bg-primary/10 border-primary/25 text-primary dark:text-primary",
            legal:
              "bg-destructive/10 border-destructive/25 text-destructive dark:text-red-300",
          };
          const ToneIcon =
            tone === "warning"
              ? AlertTriangle
              : tone === "legal"
              ? Scale
              : tone === "important"
              ? AlertCircle
              : Info;

          return (
            <div
              key={key}
              className={`rounded-2xl border p-4 sm:p-5 space-y-1.5 ${
                toneStyles[tone] || toneStyles.info
              }`}
            >
              {block.heading && (
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <ToneIcon className="w-4 h-4 shrink-0" />
                  <span>{block.heading}</span>
                </h3>
              )}
              <p className="text-xs sm:text-sm leading-relaxed text-foreground/90 whitespace-pre-line">
                {block.text}
              </p>
            </div>
          );
        }

        if (block.type === "link") {
          const url = typeof block.url === "string" ? block.url.trim() : "";
          const safe = isSafeCmsUrl(url, true);
          const isInternal = safe && url.startsWith("/");
          const hasHeading = Boolean(block.heading?.trim());
          if (hasHeading) sectionNumber += 1;
          return (
            <section key={key} id={anchorId} className={cardWrapClass}>
              {hasHeading && renderSectionHeading(block.heading!.trim(), anchorId, sectionNumber)}
              {block.text && (
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  {block.text}
                </p>
              )}
              {safe &&
                (isInternal ? (
                  <Link
                    href={url}
                    className="lc-print-hide inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition"
                  >
                    <span>{block.label || (lang === "hi" ? "लिंक खोलें" : "Open link")}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                ) : (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition"
                  >
                    <span>{block.label || (lang === "hi" ? "लिंक खोलें" : "Open link")}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ))}
            </section>
          );
        }

        if (block.type === "faq_item") {
          return (
            <div
              key={key}
              className="rounded-2xl border border-border/80 bg-muted/20 p-4 sm:p-5 space-y-2"
            >
              <h3 className="text-sm sm:text-base font-bold text-foreground flex items-start gap-2">
                <HelpCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>{block.question}</span>
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed pl-6 whitespace-pre-line">
                {block.answer}
              </p>
            </div>
          );
        }

        if (block.type === "steps") {
          const steps = Array.isArray(block.steps) ? block.steps : [];
          const hasHeading = Boolean(block.heading?.trim());
          if (hasHeading) sectionNumber += 1;
          return (
            <section key={key} id={anchorId} className={cardWrapClass}>
              {hasHeading && renderSectionHeading(block.heading!.trim(), anchorId, sectionNumber)}
              <div className="space-y-3">
                {steps.map((step, sIdx) => (
                  <div
                    key={`${key}_step_${sIdx}`}
                    className="flex items-start gap-3.5 rounded-xl border border-border/70 bg-muted/20 p-3.5 sm:p-4"
                  >
                    <span className="w-7 h-7 rounded-lg bg-primary/15 text-primary font-extrabold text-xs flex items-center justify-center shrink-0 tabular-nums">
                      {sIdx + 1}
                    </span>
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-xs sm:text-sm font-bold text-foreground">
                        {step.title}
                      </h3>
                      <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                        {step.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        }

        if (block.type === "contact_info") {
          const hasHeading = Boolean(block.heading?.trim());
          if (hasHeading) sectionNumber += 1;
          const hasEmail = Boolean(block.contactEmail && block.contactEmail.trim());
          return (
            <section key={key} id={anchorId} className={cardWrapClass}>
              {hasHeading && renderSectionHeading(block.heading!.trim(), anchorId, sectionNumber)}
              {hasEmail ? (
                <p className="text-xs sm:text-sm font-semibold text-foreground flex items-center gap-2 flex-wrap">
                  <Mail className="w-4 h-4 text-primary shrink-0" />
                  <span>{lang === "hi" ? "ईमेल" : "Email"}:</span>
                  <a
                    href={`mailto:${block.contactEmail!.trim()}`}
                    className="text-primary hover:underline font-mono break-all"
                  >
                    {block.contactEmail!.trim()}
                  </a>
                </p>
              ) : (
                <div className="flex flex-wrap gap-2.5 pt-1 lc-print-hide">
                  <Link
                    href="/contact"
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    {lang === "hi" ? "संपर्क पृष्ठ खोलें" : "Open Contact Page"}
                  </Link>
                  <Link
                    href="/complaint"
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-border bg-card text-foreground text-xs font-bold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {lang === "hi" ? "शिकायत डेस्क खोलें" : "Open Complaint Desk"}
                  </Link>
                </div>
              )}
              {block.contactNote && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {block.contactNote}
                </p>
              )}
            </section>
          );
        }

        return null;
      })}
    </div>
  );
}
