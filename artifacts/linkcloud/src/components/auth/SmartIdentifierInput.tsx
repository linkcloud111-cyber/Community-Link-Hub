import React from "react";
import { getSmartIdentifierMeta, type SmartIdentifierMeta } from "@/lib/auth-policy";
import { cn } from "@/lib/utils";

export interface SmartIdentifierInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (nextValue: string, meta: SmartIdentifierMeta) => void;
  onBlur?: () => void;
  placeholder?: string;
  helperText?: string;
  error?: string | null;
  disabled?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  allowUsername?: boolean;
  className?: string;
  inputClassName?: string;
}

export function SmartIdentifierInput({
  id,
  label,
  value,
  onChange,
  onBlur,
  placeholder,
  helperText,
  error,
  disabled = false,
  required = false,
  autoFocus = false,
  autoComplete = "username",
  allowUsername = true,
  className,
  inputClassName,
}: SmartIdentifierInputProps) {
  const meta = getSmartIdentifierMeta(value);
  const displayValue = meta.showIndiaPrefix ? meta.normalizedDigits : value;

  const badgeText = (() => {
    if (meta.mode === "empty") return "";
    if (!allowUsername && meta.mode === "username") return "Gmail mode";
    return meta.badge;
  })();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const nextMeta = getSmartIdentifierMeta(raw);
    if (nextMeta.showIndiaPrefix) {
      onChange(nextMeta.normalizedDigits, nextMeta);
    } else {
      onChange(raw, nextMeta);
    }
  };

  const defaultPlaceholder = allowUsername
    ? "username, you@gmail.com, or 9876543210"
    : "you@gmail.com or 9876543210";

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="block text-sm font-medium text-foreground"
        >
          {label}
          {required && <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>}
        </label>
        {badgeText && (
          <span
            data-testid={`${id}-mode-badge`}
            aria-live="polite"
            className={cn(
              "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
              meta.mode === "mobile"
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : meta.mode === "email"
                ? "bg-blue-500/10 text-blue-700 dark:text-blue-300"
                : "bg-slate-500/10 text-slate-700 dark:text-slate-300"
            )}
          >
            {badgeText}
          </span>
        )}
      </div>

      <div
        className={cn(
          "flex min-h-[44px] w-full items-center overflow-hidden rounded-lg border bg-background transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1",
          error
            ? "border-destructive focus-within:ring-destructive/40"
            : "border-input",
          disabled && "cursor-not-allowed opacity-60"
        )}
      >
        {meta.showIndiaPrefix && (
          <span
            className="flex h-full shrink-0 items-center border-r border-input bg-muted/60 px-3 text-sm font-medium text-muted-foreground select-none"
            aria-hidden="true"
          >
            +91
          </span>
        )}
        <input
          id={id}
          name={id}
          type="text"
          value={displayValue}
          onChange={handleChange}
          onBlur={onBlur}
          placeholder={placeholder ?? defaultPlaceholder}
          disabled={disabled}
          required={required}
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode={meta.showIndiaPrefix ? "numeric" : "text"}
          maxLength={meta.showIndiaPrefix ? 10 : 120}
          aria-invalid={Boolean(error)}
          aria-describedby={
            error ? `${id}-error` : helperText ? `${id}-help` : undefined
          }
          className={cn(
            "min-h-[44px] w-full bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none",
            inputClassName
          )}
        />
      </div>

      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
