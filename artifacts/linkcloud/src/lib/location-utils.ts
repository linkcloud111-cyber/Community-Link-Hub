import type { FilterSettings, LocationCity, LocationDistrict, LocationState, SiteSettings } from "./types";

export interface LocationFields {
  city?: string | null;
  district?: string | null;
  state?: string | null;
  country?: string | null;
}

export interface LocationVisibilityFlags {
  showGroupLocation?: boolean;
  filterSettings?: Partial<FilterSettings> | null;
  /** Respect disabled status from LocationContext when formatting for public visitors. */
  isStateEnabled?: (stateName: string) => boolean;
  isDistrictEnabled?: (stateName: string, districtName: string) => boolean;
  isCityEnabled?: (stateName: string, districtName: string | undefined, cityName: string) => boolean;
  /** Disabled label mode defaults to true for public display, false for admin/owner views. */
  maskDisabledLocations?: boolean;
}

export interface FormatLocationOptions extends LocationVisibilityFlags {
  includeCountry?: boolean;
  countryFallback?: string;
  fallback?: string;
}

function cleanLocationPart(value?: string | null): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Resolves visible location components after applying:
 * 1) Global `showGroupLocation` privacy toggle
 * 2) Public directory location filter switches (`stateFilterEnabled`, `districtFilterEnabled`, `cityFilterEnabled`)
 * 3) Disabled taxonomy hierarchy cascade (`state -> district -> city`)
 */
export function resolveVisibleLocationParts(
  fields: LocationFields | null | undefined,
  options: LocationVisibilityFlags = {}
): { city: string; district: string; state: string; country: string } {
  if (!fields || options.showGroupLocation === false) {
    return { city: "", district: "", state: "", country: "" };
  }

  let state = cleanLocationPart(fields.state);
  let district = cleanLocationPart(fields.district);
  let city = cleanLocationPart(fields.city);
  const country = cleanLocationPart(fields.country);

  const fs = options.filterSettings;
  if (fs) {
    if (fs.stateFilterEnabled === false) state = "";
    if (fs.districtFilterEnabled === false) district = "";
    if (fs.cityFilterEnabled === false) city = "";
  }

  if (options.maskDisabledLocations) {
    const rawState = cleanLocationPart(fields.state);
    const rawDistrict = cleanLocationPart(fields.district);
    const rawCity = cleanLocationPart(fields.city);

    const stateOk = !rawState || (options.isStateEnabled ? options.isStateEnabled(rawState) : true);
    if (!stateOk) {
      return { city: "", district: "", state: "", country: "" };
    }

    const districtOk =
      !rawDistrict ||
      (options.isDistrictEnabled ? options.isDistrictEnabled(rawState, rawDistrict) : true);
    if (!districtOk) {
      district = "";
      city = "";
    }

    const cityOk =
      !rawCity ||
      (options.isCityEnabled ? options.isCityEnabled(rawState, rawDistrict, rawCity) : true);
    if (!cityOk) {
      city = "";
    }
  }

  return { city, district, state, country };
}

/**
 * Canonical single formatter for all Group, User, Submit Preview, and Admin location strings.
 */
export function formatLocation(
  fields: LocationFields | null | undefined,
  options: FormatLocationOptions = {}
): string {
  const { city, district, state, country } = resolveVisibleLocationParts(fields, options);
  const parts = [city, district, state].filter(Boolean);

  if (options.includeCountry) {
    const resolvedCountry = country || options.countryFallback || "";
    if (resolvedCountry) {
      parts.push(resolvedCountry);
    }
  }

  if (parts.length === 0) {
    return options.fallback ?? "";
  }
  return parts.join(", ");
}

/**
 * Convenience helper for public cards, detail views, and SEO subtitles.
 */
export function formatPublicGroupLocation(
  fields: LocationFields | null | undefined,
  settings?: Pick<SiteSettings, "showGroupLocation" | "filterSettings"> | null,
  taxonomyChecks?: Pick<
    LocationVisibilityFlags,
    "isStateEnabled" | "isDistrictEnabled" | "isCityEnabled"
  >
): string {
  return formatLocation(fields, {
    showGroupLocation: settings?.showGroupLocation !== false,
    filterSettings: settings?.filterSettings,
    maskDisabledLocations: Boolean(taxonomyChecks),
    ...taxonomyChecks,
  });
}

export function computeDirectoryAvailableLocations(params: {
  isStateFilterEnabled: boolean;
  isDistrictFilterEnabled: boolean;
  selectedState: string;
  selectedDistrict: string;
  activeDistricts: LocationDistrict[];
  activeCities: LocationCity[];
  getDistrictsForState: (stateName: string, includeDisabled?: boolean) => LocationDistrict[];
  getCitiesForDistrict: (
    stateName: string,
    districtName?: string,
    includeDisabled?: boolean
  ) => LocationCity[];
  isStateEnabled: (stateName: string) => boolean;
  isDistrictEnabled: (stateName: string, districtName: string) => boolean;
}): {
  districts: LocationDistrict[];
  cities: LocationCity[];
  districtDisabled: boolean;
  cityDisabled: boolean;
} {
  const {
    isStateFilterEnabled,
    isDistrictFilterEnabled,
    selectedState,
    selectedDistrict,
    activeDistricts,
    activeCities,
    getDistrictsForState,
    getCitiesForDistrict,
    isStateEnabled,
    isDistrictEnabled,
  } = params;

  if (isStateFilterEnabled) {
    const stateChosen = Boolean(selectedState);
    const districts = stateChosen ? getDistrictsForState(selectedState, false) : [];
    const cities = stateChosen
      ? getCitiesForDistrict(selectedState, isDistrictFilterEnabled ? selectedDistrict : "", false).filter(
          (c) => !c.districtName || isDistrictEnabled(selectedState, c.districtName)
        )
      : [];
    return {
      districts,
      cities,
      districtDisabled: !stateChosen,
      cityDisabled: !stateChosen,
    };
  }

  // When State filter is OFF, never deadlock District or City dropdowns:
  // list all active Districts/Cities whose parent State (and District) remain enabled.
  const districts = activeDistricts.filter((d) => isStateEnabled(d.stateName));
  const normDistrict = (selectedDistrict || "").trim().toLowerCase();
  const cities = activeCities.filter((c) => {
    if (!isStateEnabled(c.stateName)) return false;
    if (c.districtName && !isDistrictEnabled(c.stateName, c.districtName)) return false;
    if (isDistrictFilterEnabled && normDistrict) {
      return (c.districtName || "").trim().toLowerCase() === normDistrict;
    }
    return true;
  });

  return {
    districts,
    cities,
    districtDisabled: false,
    cityDisabled: false,
  };
}

export function isLocationOptionDisabled(
  item?: Pick<LocationState | LocationDistrict | LocationCity, "enabled" | "status"> | null
): boolean {
  if (!item) return false;
  return item.enabled === false || item.status === "disabled";
}
