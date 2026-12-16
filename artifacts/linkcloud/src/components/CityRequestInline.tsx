import { useState } from "react";
import { auth } from "@/lib/firebase";
import { toast } from "sonner";
import { MapPinPlus, Loader2, CheckCircle2 } from "lucide-react";

interface CityRequestInlineProps {
  state: string;
  district: string;
  currentCity?: string;
  onApplyCity?: (cityName: string) => void;
}

/**
 * Single reusable "Can't find your city? Request city" control.
 * Submits custom city suggestions to POST /api/locations/request-city for Webmaster approval.
 */
export function CityRequestInline({
  state,
  district,
  currentCity = "",
  onApplyCity,
}: CityRequestInlineProps) {
  const [open, setOpen] = useState(false);
  const [cityName, setCityName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedNote, setSubmittedNote] = useState<string | null>(null);

  if (!state.trim() || !district.trim()) {
    return null;
  }

  const handleOpen = () => {
    setSubmittedNote(null);
    setCityName(currentCity.trim());
    setOpen(true);
  };

  const handleSubmit = async () => {
    const clean = cityName.replace(/\s+/g, " ").trim();
    if (clean.length < 2 || clean.length > 80) {
      toast.error("Please enter a city or town name (2–80 characters).");
      return;
    }
    setSubmitting(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (auth?.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => "");
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch("/api/locations/request-city", {
        method: "POST",
        headers,
        body: JSON.stringify({ state: state.trim(), district: district.trim(), cityName: clean }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.error || "Could not submit city request right now.");
      }
      const msg =
        payload?.message ||
        `"${clean}" (${district}, ${state}) has been submitted for Webmaster review.`;
      setSubmittedNote(msg);
      toast.success(payload?.duplicate ? "City already noted" : "City request submitted");
      onApplyCity?.(clean);
      setOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit city request.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedNote) {
    return (
      <p className="mt-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{submittedNote}</span>
      </p>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={handleOpen}
        className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
      >
        <MapPinPlus className="w-3.5 h-3.5 shrink-0" />
        <span>Can&apos;t find your city? Request city</span>
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-xl border border-border bg-muted/40 p-2.5 space-y-2">
      <p className="text-[11px] text-muted-foreground">
        Suggest a missing city/town under{" "}
        <strong className="text-foreground">
          {district}, {state}
        </strong>
        :
      </p>
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={cityName}
          onChange={(e) => setCityName(e.target.value)}
          maxLength={80}
          placeholder="Enter city / town name"
          aria-label="Requested city or town name"
          className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleSubmit()}
          className="h-9 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Send
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => setOpen(false)}
          className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
