import React, { useLayoutEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, User } from "lucide-react";
import {
  cn,
  finalizeFullNameInput,
  normalizeFullNameInput,
  validateFullName,
} from "@/lib/utils";

export interface FullNameInputProps {
  value: string | undefined | null;
  onChange: (value: string) => void;
  onBlur?: () => void;
  id?: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  maxLength?: number;
  error?: string | null;
  showInlineError?: boolean;
  showSuccessCheck?: boolean;
  showIcon?: boolean;
  tone?: "default" | "danger" | "admin";
  className?: string;
  inputClassName?: string;
  autoComplete?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

export function FullNameInput({
  value,
  onChange,
  onBlur,
  id,
  name,
  placeholder = "Enter your full name",
  required = false,
  disabled = false,
  maxLength = 100,
  error,
  showInlineError = true,
  showSuccessCheck = false,
  showIcon = true,
  tone = "default",
  className,
  inputClassName,
  autoComplete = "name",
  "aria-label": ariaLabel = "Full Name",
  "data-testid": dataTestId,
}: FullNameInputProps) {
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const isComposingRef = useRef(false);

  const currentValue = String(value ?? "");
  const validation = validateFullName(currentValue);

  let derivedError: string | null = null;
  if (error !== undefined) {
    derivedError = error;
  } else if (touched) {
    if (!currentValue.trim() && required) {
      derivedError = "Full Name is required.";
    } else if (currentValue.trim().length > 0 && !validation.valid) {
      derivedError = validation.error || "Enter a valid full name.";
    }
  }

  const isInvalid = Boolean(derivedError);
  const isValid = !isInvalid && validation.valid;

  useLayoutEffect(() => {
    if (
      pendingCaretRef.current !== null &&
      inputRef.current &&
      typeof document !== "undefined" &&
      document.activeElement === inputRef.current
    ) {
      const pos = Math.min(pendingCaretRef.current, inputRef.current.value.length);
      try {
        inputRef.current.setSelectionRange(pos, pos);
      } catch {
        // Ignore selection range errors on unsupported input types
      }
      pendingCaretRef.current = null;
    }
  });

  const emitNormalizedWithCaret = (raw: string, rawCaret: number | null) => {
    if (rawCaret !== null) {
      const beforeCaretNormalized = normalizeFullNameInput(raw.slice(0, rawCaret));
      pendingCaretRef.current = Math.min(beforeCaretNormalized.length, maxLength);
    } else {
      pendingCaretRef.current = null;
    }
    const normalized = normalizeFullNameInput(raw).slice(0, maxLength);
    onChange(normalized);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (isComposingRef.current) {
      pendingCaretRef.current = null;
      onChange(raw.slice(0, maxLength));
      return;
    }
    emitNormalizedWithCaret(raw, e.target.selectionStart);
  };

  const handleCompositionStart = () => {
    isComposingRef.current = true;
  };

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>) => {
    isComposingRef.current = false;
    emitNormalizedWithCaret(e.currentTarget.value, e.currentTarget.selectionStart);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setTouched(true);
    const trimmed = finalizeFullNameInput(e.target.value).slice(0, maxLength);
    if (trimmed !== currentValue) {
      onChange(trimmed);
    }
    onBlur?.();
  };

  const ringClass =
    tone === "danger"
      ? "focus:ring-destructive focus:border-destructive"
      : "focus:ring-primary focus:border-primary";

  const borderClass = isInvalid
    ? "border-destructive ring-1 ring-destructive/40"
    : showSuccessCheck && isValid && (touched || currentValue.trim().length >= 2)
    ? "border-emerald-500 ring-1 ring-emerald-500/30"
    : "border-border";

  const radiusClass = tone === "admin" ? "rounded-lg" : "rounded-xl";
  const heightClass = tone === "admin" ? "min-h-[42px]" : "min-h-[46px]";

  return (
    <div className={cn("space-y-1", className)}>
      <div className="relative flex items-center">
        {showIcon && (
          <User
            aria-hidden="true"
            className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none shrink-0"
          />
        )}
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          autoComplete={autoComplete}
          autoCapitalize="characters"
          spellCheck={false}
          required={required}
          disabled={disabled}
          maxLength={maxLength}
          aria-label={ariaLabel}
          aria-invalid={isInvalid}
          data-testid={dataTestId}
          value={currentValue}
          onChange={handleChange}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          onBlur={handleBlur}
          placeholder={placeholder}
          className={cn(
            "w-full border bg-background/80 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 transition uppercase",
            radiusClass,
            heightClass,
            showIcon ? "pl-10" : "pl-3.5",
            isInvalid || (showSuccessCheck && isValid) ? "pr-9" : "pr-3.5",
            borderClass,
            !isInvalid && ringClass,
            disabled && "opacity-60 cursor-not-allowed",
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

      {showInlineError && derivedError && (
        <p className="text-xs text-destructive font-medium flex items-center gap-1.5 px-0.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{derivedError}</span>
        </p>
      )}
    </div>
  );
}
