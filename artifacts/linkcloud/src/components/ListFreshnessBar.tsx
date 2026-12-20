import { RefreshCw } from "lucide-react";

export interface ListFreshnessBarProps {
  lastUpdatedAt: number | null;
  refreshing?: boolean;
  onRefresh: () => void;
  label?: string;
  className?: string;
}

function formatLastUpdated(ts: number | null): string {
  if (!ts) return "Not refreshed yet";
  try {
    return new Date(ts).toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "Just now";
  }
}

export function ListFreshnessBar({
  lastUpdatedAt,
  refreshing = false,
  onRefresh,
  label = "Last updated",
  className = "",
}: ListFreshnessBarProps) {
  return (
    <div
      className={`inline-flex items-center gap-2 text-xs text-muted-foreground ${className}`}
    >
      <span aria-live="polite" className="tabular-nums whitespace-nowrap">
        {label}: <strong className="text-foreground font-semibold">{formatLastUpdated(lastUpdatedAt)}</strong>
      </span>
      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        aria-label="Refresh list"
        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg border border-border bg-background hover:bg-muted text-foreground font-semibold text-xs transition disabled:opacity-50"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
        <span>Refresh</span>
      </button>
    </div>
  );
}
