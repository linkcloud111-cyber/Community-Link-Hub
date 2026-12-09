import { MapPin } from "lucide-react";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { formatPublicGroupLocation, type LocationFields } from "@/lib/location-utils";

interface GroupLocationLineProps {
  location: LocationFields;
  className?: string;
  iconClassName?: string;
  textClassName?: string;
}

export function GroupLocationLine({
  location,
  className = "text-xs text-muted-foreground mt-1 flex items-center gap-1 line-clamp-1",
  iconClassName = "w-3.5 h-3.5 flex-shrink-0 text-primary/70",
  textClassName = "truncate",
}: GroupLocationLineProps) {
  const { settings } = useSiteSettings();
  const { isStateEnabled, isDistrictEnabled, isCityEnabled } = useAppLocation();

  const text = formatPublicGroupLocation(location, settings, {
    isStateEnabled,
    isDistrictEnabled,
    isCityEnabled,
  });

  if (!text) return null;

  return (
    <p className={className}>
      <MapPin className={iconClassName} />
      <span className={textClassName}>{text}</span>
    </p>
  );
}
