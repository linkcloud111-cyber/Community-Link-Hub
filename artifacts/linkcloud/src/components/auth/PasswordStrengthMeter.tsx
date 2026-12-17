import React from "react";
import { Check, Circle } from "lucide-react";
import { getPasswordStrength } from "@/lib/auth-policy";
import { cn } from "@/lib/utils";

export interface PasswordStrengthMeterProps {
  password: string;
  className?: string;
}

const WIDTH_BY_LEVEL: Record<0 | 1 | 2 | 3, string> = {
  0: "w-0",
  1: "w-1/3",
  2: "w-2/3",
  3: "w-full",
};

const COLOR_BY_LEVEL: Record<0 | 1 | 2 | 3, string> = {
  0: "bg-muted",
  1: "bg-red-500",
  2: "bg-amber-500",
  3: "bg-emerald-500",
};

const TEXT_BY_LEVEL: Record<0 | 1 | 2 | 3, string> = {
  0: "text-muted-foreground",
  1: "text-red-600 dark:text-red-400",
  2: "text-amber-600 dark:text-amber-400",
  3: "text-emerald-600 dark:text-emerald-400",
};

export function PasswordStrengthMeter({ password, className }: PasswordStrengthMeterProps) {
  const result = getPasswordStrength(password);

  return (
    <div className={cn("space-y-2", className)} aria-live="polite">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">
          Strength:{" "}
          <span className={cn("font-semibold", TEXT_BY_LEVEL[result.level])}>
            {result.label}
          </span>
        </span>
      </div>

      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Password strength"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={result.percent}
        aria-valuetext={result.label}
      >
        <div
          className={cn(
            "h-full rounded-full transition-all duration-200",
            WIDTH_BY_LEVEL[result.level],
            COLOR_BY_LEVEL[result.level]
          )}
        />
      </div>

      <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-3">
        {result.rules.map((rule) => (
          <li
            key={rule.id}
            className={cn(
              "flex items-center gap-1.5",
              rule.met
                ? "text-emerald-700 dark:text-emerald-300"
                : "text-muted-foreground"
            )}
          >
            {rule.met ? (
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Circle className="h-3 w-3 shrink-0 opacity-50" aria-hidden="true" />
            )}
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
