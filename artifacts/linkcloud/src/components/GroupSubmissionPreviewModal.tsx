import { CheckCircle2, Eye, Loader2 } from "lucide-react";
import { ModalShell } from "@/components/ui/modal-shell";
import { PlatformIcon } from "@/components/platform-icon";
import type { Platform } from "@/lib/types";

export interface GroupSubmissionPreviewModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmSubmit: () => void;
  submitting: boolean;
  termsAccepted: boolean;
  onTermsChange: (checked: boolean) => void;
  name: string;
  tagline?: string;
  platform: Platform;
  categoryName?: string;
  contentType: string;
  description: string;
  rules?: string;
  locationLabel: string;
  language: string;
  minimumAge: string;
  joinUrl: string;
  logoSrc?: string;
  subtitle?: string;
  submitLabel?: string;
  submitStage?: "idle" | "checking" | "uploading" | "saving";
  progressLabel?: string;
}

export function GroupSubmissionPreviewModal({
  open,
  onClose,
  onConfirmSubmit,
  submitting,
  termsAccepted,
  onTermsChange,
  name,
  tagline,
  platform,
  categoryName,
  contentType,
  description,
  rules,
  locationLabel,
  language,
  minimumAge,
  joinUrl,
  logoSrc,
  subtitle = "Please verify your community information before final submission.",
  submitLabel = "Submit for review",
  submitStage = "idle",
  progressLabel,
}: GroupSubmissionPreviewModalProps) {
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      closeDisabled={submitting}
      closeLabel="Close Review Submission modal"
      maxWidthClass="max-w-xl"
      title={
        <span className="inline-flex items-center gap-2 font-extrabold">
          <Eye className="w-5 h-5 text-primary shrink-0" />
          <span>Review Submission</span>
        </span>
      }
      description={subtitle}
      bodyClassName="space-y-4 p-4 sm:p-6"
      footerClassName="p-4 sm:px-6 sm:py-4 bg-muted/20"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[44px] px-5 py-2.5 bg-muted hover:bg-muted/80 text-foreground font-bold text-xs rounded-xl transition disabled:opacity-50"
          >
            Back to Edit
          </button>

          <button
            type="button"
            disabled={!termsAccepted || submitting}
            onClick={onConfirmSubmit}
            className="min-h-[44px] px-6 py-2.5 bg-primary text-primary-foreground font-extrabold text-xs rounded-xl hover:bg-primary/90 transition shadow-lg shadow-primary/20 flex items-center gap-2 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />{" "}
                {progressLabel ||
                  (submitStage === "checking"
                    ? "Checking account & details..."
                    : submitStage === "uploading"
                    ? "Uploading logo..."
                    : submitStage === "saving"
                    ? "Saving for review..."
                    : "Submitting...")}
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" /> {submitLabel}
              </>
            )}
          </button>
        </div>
      }
    >
      {/* PREVIEW CARD */}
      <div className="p-4 sm:p-5 bg-background border border-border rounded-2xl space-y-4 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-muted border border-border overflow-hidden flex-shrink-0 flex items-center justify-center font-bold text-xl uppercase text-muted-foreground">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt={`${name || "Community"} logo`}
                width={64}
                height={64}
                className="w-full h-full object-cover"
              />
            ) : (
              <PlatformIcon platform={platform} className="w-8 h-8" />
            )}
          </div>

          <div className="space-y-1 min-w-0 flex-1">
            <h3 className="font-extrabold text-base sm:text-lg text-foreground break-words">
              {name}
            </h3>
            {tagline && (
              <p className="text-xs text-muted-foreground break-words">{tagline}</p>
            )}
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <span className="font-bold flex items-center gap-1 text-primary">
                <PlatformIcon platform={platform} className="w-3.5 h-3.5" /> {platform}
              </span>
              {categoryName ? (
                <>
                  <span>•</span>
                  <span className="text-muted-foreground">{categoryName}</span>
                </>
              ) : null}
              <span>•</span>
              <span className="text-muted-foreground">{contentType}</span>
            </div>
          </div>
        </div>

        <div className="p-3 bg-muted/40 rounded-xl space-y-2 text-xs">
          <p className="text-muted-foreground leading-relaxed whitespace-pre-line break-words">
            {description}
          </p>
          {rules && (
            <p className="text-muted-foreground pt-1.5 border-t border-border/40 whitespace-pre-line break-words">
              <strong>Rules:</strong> {rules}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="p-2.5 bg-muted/20 rounded-xl">
            <span className="text-muted-foreground block text-[10px] uppercase font-bold">
              Location
            </span>
            <span className="font-bold text-foreground break-words">{locationLabel}</span>
          </div>

          <div className="p-2.5 bg-muted/20 rounded-xl">
            <span className="text-muted-foreground block text-[10px] uppercase font-bold">
              Language &amp; Age
            </span>
            <span className="font-bold text-foreground">
              {language} • {minimumAge}
            </span>
          </div>
        </div>

        <div className="p-2.5 bg-muted/20 rounded-xl text-xs break-all">
          <span className="text-muted-foreground block text-[10px] uppercase font-bold">
            Invite Link
          </span>
          <span className="font-mono text-primary font-bold">{joinUrl}</span>
        </div>
      </div>

      {/* REQUIRED TERMS CHECKBOX */}
      <div className="p-4 bg-muted/30 border border-border rounded-2xl">
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => onTermsChange(e.target.checked)}
            className="w-4 h-4 rounded text-primary focus:ring-primary mt-0.5 cursor-pointer accent-primary shrink-0"
          />
          <span className="text-xs text-foreground font-medium leading-normal">
            I confirm that I own this community <strong>OR</strong> I have permission to submit
            this invite link to LinkCloud.
          </span>
        </label>
      </div>
      {/* SUBMISSION PROGRESS STEPS (visible while submitting) */}
      {submitting && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 bg-primary/5 border border-primary/20 rounded-2xl text-xs space-y-2"
        >
          {[
            { id: "checking", label: "Checking account & details" },
            { id: "uploading", label: "Uploading logo (if selected)" },
            { id: "saving", label: "Saving community for review" },
          ].map((step) => {
            const order = ["checking", "uploading", "saving"];
            const currentIdx = order.indexOf(submitStage);
            const stepIdx = order.indexOf(step.id);
            const isDone = currentIdx > stepIdx;
            const isActive = currentIdx === stepIdx || (currentIdx === -1 && stepIdx === 0);
            return (
              <div key={step.id} className="flex items-center gap-2">
                {isDone ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : isActive ? (
                  <Loader2 className="w-3.5 h-3.5 text-primary animate-spin shrink-0" />
                ) : (
                  <span className="w-3.5 h-3.5 rounded-full border border-border shrink-0" />
                )}
                <span
                  className={
                    isDone
                      ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                      : isActive
                      ? "text-foreground font-semibold"
                      : "text-muted-foreground"
                  }
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
}
