import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Phone } from "lucide-react";
import {
  cleanMobileInput,
  cn,
  extract10DigitMobile,
  formatIndianMobileDisplay,
} from "@/lib/utils";

export const INDIAN_MOBILE_10_REGEX = /^[6-9]\d{9}$/;

export interface PhoneInputMeta {
  raw10: string;
  valid: boolean;
  e164: string;
  display: string;
}

export interface PhoneInputProps {
  value: string | undefined | null;
  onChange: (e164Value: string, meta: PhoneInputMeta) => void;
  onBlur?: () => void;
  id?: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string | null;
  showInlineError?: boolean;
  showSuccessCheck?: boolean;
  showFormattedHint?: boolean;
  tone?: "default" | "danger" | "admin";
  className?: string;
  inputClassName?: string;
  autoComplete?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

function buildMeta(raw10: string): PhoneInputMeta {
  const valid = INDIAN_MOBILE_10_REGEX.test(raw10);
  return {
    raw10,
    valid,
    e164: raw10 ? `+91${raw10}` : "",
    display: raw10.length === 10 ? formatIndianMobileDisplay(raw10) : "",
  };
}

export function PhoneInput({
  value,
  onChange,
  onBlur,
  id,
  name,
  placeholder = "Enter 10-digit mobile number",
  required = false,
  disabled = false,
  error,
  showInlineError = true,
  showSuccessCheck = false,
  showFormattedHint = false,
  tone = "default",
  className,
  inputClassName,
  autoComplete = "tel-national",
  "aria-label": ariaLabel = "Indian mobile number (+91)",
  "data-testid": dataTestId,
}: PhoneInputProps) {
  const [touched, setTouched] = useState(false);

  const raw10 = extract10DigitMobile(value);
  const meta = buildMeta(raw10);

  let derivedError: string | null = null;
  if (error !== undefined) {
    derivedError = error;
  } else if (touched) {
    if (!raw10 && required) {
      derivedError = "Mobile number is required.";
    } else if (raw10.length > 0 && !meta.valid) {
      derivedError =
        raw10.length < 10
          ? "Enter full 10-digit Indian mobile number."
          : "Mobile number must start with digits 6-9.";
    }
  }

  const isInvalid = Boolean(derivedError);
  const isValid = !isInvalid && meta.valid;

  const emitCleaned = (candidate: string) => {
    const cleaned10 = cleanMobileInput(candidate);
    const nextMeta = buildMeta(cleaned10);
    onChange(nextMeta.e164, nextMeta);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    emitCleaned(e.target.value);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData("text");
    if (typeof pasted === "string" && pasted.length > 0) {
      e.preventDefault();
      emitCleaned(pasted);
    }
  };

  const handleBlur = () => {
    setTouched(true);
    onBlur?.();
  };

  const ringClass =
    tone === "danger"
      ? "focus-within:ring-destructive focus-within:border-destructive"
      : "focus-within:ring-primary focus-within:border-primary";

  const wrapperBorderClass = isInvalid
    ? "border-destructive ring-1 ring-destructive/40"
    : showSuccessCheck && isValid && (touched || raw10.length === 10)
    ? "border-emerald-500 ring-1 ring-emerald-500/30"
    : "border-border";

  const wrapperRadiusClass = tone === "admin" ? "rounded-lg" : "rounded-xl";
  const heightClass = tone === "admin" ? "min-h-[42px]" : "min-h-[46px]";

  return (
    <div className={cn("space-y-1", className)}>
      <div
        className={cn(
          "flex items-stretch overflow-hidden border bg-background/80 transition focus-within:ring-2",
          wrapperRadiusClass,
          heightClass,
          wrapperBorderClass,
          !isInvalid && ringClass,
          disabled && "opacity-60 cursor-not-allowed"
        )}
      >
        {/* Fixed non-editable +91 country code prefix chip */}
        <span
          aria-hidden="true"
          className="inline-flex items-center gap-1.5 px-3 bg-muted/60 border-r border-border text-xs font-semibold text-foreground select-none pointer-events-none shrink-0"
        >
          <Phone className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span>+91</span>
        </span>

        <div className="relative flex-1 flex items-center min-w-0">
          <input
            id={id}
            name={name}
            type="tel"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={autoComplete}
            data-lpignore="true"
            data-1p-ignore="true"
            data-testid={dataTestId}
            aria-label={ariaLabel}
            aria-invalid={isInvalid}
            required={required}
            disabled={disabled}
            value={raw10}
            onChange={handleChange}
            onPaste={handlePaste}
            onBlur={handleBlur}
            placeholder={placeholder}
            className={cn(
              "w-full h-full px-3 py-2.5 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none tabular-nums",
              (isInvalid || (showSuccessCheck && isValid)) && "pr-9",
              inputClassName
            )}
          />

          {showSuccessCheck && isValid && (
            <CheckCircle2
              aria-hidden="true"
              className="w-4 h-4 text-emerald-500 absolute right-3 pointer-events-none shrink-0"
            />
          )}
          {isInvalid && !showSuccessCheck && (
            <AlertCircle
              aria-hidden="true"
              className="w-4 h-4 text-destructive absolute right-3 pointer-events-none shrink-0"
            />
          )}
        </div>
      </div>

      {showInlineError && derivedError && (
        <p className="text-xs text-destructive font-medium flex items-center gap-1.5 px-0.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{derivedError}</span>
        </p>
      )}

      {showFormattedHint && !derivedError && meta.display && (
        <p className="text-[11px] text-muted-foreground font-mono px-0.5">
          Display: {meta.display}
        </p>
      )}
    </div>
  );
}
