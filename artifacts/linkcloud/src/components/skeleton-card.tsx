export default function SkeletonCard() {
  return (
    <div
      className="rounded-2xl border border-border bg-card overflow-hidden flex flex-col h-full shadow-sm"
      aria-hidden="true"
    >
      <div className="p-5 flex-1 flex flex-col gap-3">
        {/* Header row: logo + badges */}
        <div className="flex items-start justify-between gap-3">
          <div className="w-14 h-14 rounded-2xl skeleton-shimmer flex-shrink-0" />
          <div className="flex flex-col items-end gap-1.5">
            <div className="h-5 w-16 skeleton-shimmer rounded-md" />
            <div className="h-5 w-20 skeleton-shimmer rounded-md" />
          </div>
        </div>
        {/* Title and subtitle */}
        <div className="space-y-1.5">
          <div className="h-4 w-3/4 skeleton-shimmer rounded-lg" />
          <div className="h-3 w-1/2 skeleton-shimmer rounded-lg" />
        </div>
        {/* Description lines */}
        <div className="space-y-1.5">
          <div className="h-3 w-full skeleton-shimmer rounded-lg" />
          <div className="h-3 w-4/5 skeleton-shimmer rounded-lg" />
        </div>
        {/* Tag chips */}
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <div className="h-6 w-20 skeleton-shimmer rounded-md" />
          <div className="h-6 w-14 skeleton-shimmer rounded-md" />
          <div className="h-6 w-16 skeleton-shimmer rounded-md" />
        </div>
      </div>
      {/* Bottom bar */}
      <div className="px-5 pb-4 pt-3 border-t border-border flex items-center justify-between gap-3">
        <div className="h-4 w-20 skeleton-shimmer rounded-lg" />
        <div className="h-10 w-24 skeleton-shimmer rounded-xl" />
      </div>
    </div>
  );
}
