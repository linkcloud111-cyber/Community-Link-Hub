import { useState, useRef, useEffect } from "react";
import {
  X,
  User,
  Calendar,
  MapPin,
  Camera,
  Save,
  Loader2,
  Trash2,
  Upload,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import {
  formatFullName,
  validateFullName,
  validateDob,
  formatIndianMobileDisplay,
  validateProfileLocation,
  validateProfileDetails,
} from "@/lib/utils";
import { FullNameInput } from "@/components/ui/full-name-input";
import {
  deleteMediaFromCloudinary,
  uploadMediaToCloudinary,
  validateImageFile,
} from "@/lib/cloudinary";
import { isLocationOptionDisabled } from "@/lib/location-utils";
import { CityRequestInline } from "@/components/CityRequestInline";
import { useScrollLock } from "@/lib/scroll-lock";
import type { UserProfile } from "@/lib/types";

const makeAvatarSvg = (bg1: string, bg2: string, label: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#g)"/><text x="60" y="72" text-anchor="middle" font-family="system-ui,sans-serif" font-size="40" font-weight="700" fill="#ffffff">${label}</text></svg>`
  )}`;

const PRESET_AVATARS = [
  makeAvatarSvg("#7c3aed", "#4f46e5", "LC"),
  makeAvatarSvg("#0ea5e9", "#2563eb", "IN"),
  makeAvatarSvg("#10b981", "#059669", "CM"),
  makeAvatarSvg("#f59e0b", "#d97706", "MB"),
  makeAvatarSvg("#ec4899", "#db2777", "GR"),
  makeAvatarSvg("#6366f1", "#8b5cf6", "HUB"),
];

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  onSave: (data: Partial<UserProfile>) => Promise<void>;
  onOpenVerifyPhone?: () => void;
}

export function EditProfileModal({ isOpen, onClose, profile, onSave, onOpenVerifyPhone }: EditProfileModalProps) {
  const { states, getDistrictsForState, getCitiesForDistrict } = useAppLocation();
  const { settings } = useSiteSettings();
  useScrollLock(isOpen);

  // Form Fields
  const [fullName, setFullName] = useState("");
  const [dob, setDob] = useState("");
  const [photoURL, setPhotoURL] = useState("");
  const [avatarPublicId, setAvatarPublicId] = useState("");
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [pendingAvatarPreview, setPendingAvatarPreview] = useState("");
  const [selectedState, setSelectedState] = useState("");
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [bio, setBio] = useState("");

  // Touch / Interaction tracking
  const [nameTouched, setNameTouched] = useState(false);
  const [dobTouched, setDobTouched] = useState(false);
  const [stateTouched, setStateTouched] = useState(false);
  const [districtTouched, setDistrictTouched] = useState(false);
  const [cityTouched, setCityTouched] = useState(false);
  const [addressTouched, setAddressTouched] = useState(false);
  const [bioTouched, setBioTouched] = useState(false);
  const [photoTouched, setPhotoTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);

  // Sync state when modal opens or profile changes
  useEffect(() => {
    if (profile) {
      setFullName(formatFullName(profile.displayName || ""));
      setDob(profile.dob || "");
      setPhotoURL(profile.photoURL || "");
      setAvatarPublicId(profile.avatarPublicId || "");
      setPendingAvatarFile(null);
      setPendingAvatarPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });
      setSelectedState(profile.state || "");
      setSelectedDistrict(profile.district || "");
      setCity(profile.city || "");
      setAddress(profile.address || "");
      setBio(profile.bio || "");

      setNameTouched(false);
      setDobTouched(false);
      setStateTouched(false);
      setDistrictTouched(false);
      setCityTouched(false);
      setAddressTouched(false);
      setBioTouched(false);
      setPhotoTouched(false);
      setSubmitAttempted(false);
    }
  }, [profile, isOpen]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (pendingAvatarPreview) URL.revokeObjectURL(pendingAvatarPreview);
    };
  }, [pendingAvatarPreview]);

  if (!isOpen) return null;

  const currentDistricts = selectedState ? getDistrictsForState(selectedState, true) : [];
  const currentCities =
    selectedState && selectedDistrict
      ? getCitiesForDistrict(selectedState, selectedDistrict, true)
      : [];

  // ─── 1. Full Name Validation ──────────────────────────────────────────────
  const normalizedName = formatFullName(fullName.trim());
  const nameValidation = validateFullName(normalizedName);
  const isNameInteractive = nameTouched || submitAttempted;
  const nameState: "neutral" | "valid" | "invalid" = !fullName.trim()
    ? isNameInteractive
      ? "invalid"
      : "neutral"
    : nameValidation.valid
    ? "valid"
    : "invalid";
  const nameErrorMessage =
    nameState === "invalid"
      ? !fullName.trim()
        ? "Full name is required."
        : nameValidation.error || "Full Name must contain at least 2 letters."
      : null;

  // ─── 2. Date of Birth Validation (Age >= 18) ──────────────────────────────
  const dobValidation = validateDob(dob);
  const isDobInteractive = dobTouched || submitAttempted;
  const dobState: "neutral" | "valid" | "invalid" = !dob.trim()
    ? isDobInteractive
      ? "invalid"
      : "neutral"
    : dobValidation.valid
    ? "valid"
    : "invalid";
  const dobErrorMessage =
    dobState === "invalid"
      ? !dob.trim()
        ? "Date of birth is required."
        : dobValidation.error || "You must be at least 18 years old."
      : null;

  // ─── 3, 4, 5. Location Validation (State, District, City) ─────────────────
  const locationValidation = validateProfileLocation(selectedState, selectedDistrict, city);
  
  const isStateInteractive = stateTouched || submitAttempted;
  const stateState: "neutral" | "valid" | "invalid" = !selectedState.trim() || selectedState === "Select State"
    ? isStateInteractive
      ? "invalid"
      : "neutral"
    : "valid";
  const stateErrorMessage = stateState === "invalid" ? "State is required." : null;

  const isDistrictInteractive = districtTouched || submitAttempted;
  const districtState: "neutral" | "valid" | "invalid" =
    !selectedDistrict.trim() || selectedDistrict === "Select District"
      ? isDistrictInteractive
        ? "invalid"
        : "neutral"
      : "valid";
  const districtErrorMessage = districtState === "invalid" ? "District is required." : null;

  const isCityInteractive = cityTouched || submitAttempted;
  const cityState: "neutral" | "valid" | "invalid" = !city.trim()
    ? isCityInteractive
      ? "invalid"
      : "neutral"
    : city.trim().length >= 2
    ? "valid"
    : "invalid";
  const cityErrorMessage =
    cityState === "invalid"
      ? !city.trim()
        ? "City/Town is required."
        : "City/Town must be at least 2 characters."
      : null;

  // ─── 7, 8, 9. Details Validation (Address, Bio, Photo) ────────────────────
  const effectivePhotoPreview = pendingAvatarPreview || photoURL;
  const detailsValidation = validateProfileDetails(address, bio, effectivePhotoPreview);

  const isAddressInteractive = addressTouched || submitAttempted;
  const addressState: "neutral" | "valid" | "invalid" = !address.trim()
    ? isAddressInteractive
      ? "invalid"
      : "neutral"
    : address.trim().length >= 3
    ? "valid"
    : "invalid";
  const addressErrorMessage =
    addressState === "invalid"
      ? !address.trim()
        ? "Address/Area is required."
        : "Address/Area must be at least 3 characters."
      : null;

  const isBioInteractive = bioTouched || submitAttempted;
  const bioState: "neutral" | "valid" | "invalid" = !bio.trim()
    ? isBioInteractive
      ? "invalid"
      : "neutral"
    : bio.trim().length >= 5
    ? "valid"
    : "invalid";
  const bioErrorMessage =
    bioState === "invalid"
      ? !bio.trim()
        ? "Bio/About You is required."
        : "Bio/About You must be at least 5 characters."
      : null;

  const isPhotoInteractive = photoTouched || submitAttempted;
  const photoState: "neutral" | "valid" | "invalid" = !effectivePhotoPreview.trim()
    ? isPhotoInteractive
      ? "invalid"
      : "neutral"
    : "valid";
  const photoErrorMessage = photoState === "invalid" ? "Profile image is required." : null;

  // ─── Overall Form Validity ────────────────────────────────────────────────
  const isFormValid =
    nameValidation.valid &&
    dobValidation.valid &&
    locationValidation.valid &&
    detailsValidation.valid;

  const getFieldBorderClass = (state: "neutral" | "valid" | "invalid") => {
    if (state === "invalid") {
      return "border-rose-500 ring-1 ring-rose-500 bg-rose-50/20 dark:bg-rose-950/20 text-slate-900 dark:text-white";
    }
    if (state === "valid") {
      return "border-emerald-500 ring-1 ring-emerald-500 bg-emerald-50/10 dark:bg-emerald-950/10 text-slate-900 dark:text-white";
    }
    return "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white";
  };

  const clearPendingAvatar = () => {
    setPendingAvatarPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return "";
    });
    setPendingAvatarFile(null);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (settings?.cloudinarySettings?.uploadsPaused) {
      toast.error(
        settings.cloudinarySettings.uploadsPausedReason ||
          "Image uploads are temporarily paused to protect free-tier media quota."
      );
      return;
    }
    if (settings?.cloudinarySettings?.enabled === false) {
      toast.error("Image uploads are currently disabled by the Webmaster.");
      return;
    }

    const validation = validateImageFile(file, { kind: "avatar" });
    if (!validation.valid) {
      toast.error(validation.error || "Please choose a valid JPG, PNG, or WEBP image under 1 MB.");
      return;
    }

    setPhotoTouched(true);
    setPendingAvatarPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setPendingAvatarFile(file);
    toast.success("Photo selected. Click Save Changes to upload.");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || uploadingImage) return;
    if (settings?.profileEditingEnabled === false && profile?.role !== "webmaster") {
      toast.error("Profile editing is currently paused by the webmaster.");
      onClose();
      return;
    }

    setSubmitAttempted(true);
    setNameTouched(true);
    setDobTouched(true);
    setStateTouched(true);
    setDistrictTouched(true);
    setCityTouched(true);
    setAddressTouched(true);
    setBioTouched(true);
    setPhotoTouched(true);

    // 1. Full Name
    const cleanName = formatFullName(fullName.trim());
    const nameCheck = validateFullName(cleanName);
    if (!nameCheck.valid) {
      toast.error(nameCheck.error || "Full Name is required.");
      return;
    }

    // 2. Date of Birth
    const dobCheck = validateDob(dob.trim());
    if (!dobCheck.valid) {
      toast.error(dobCheck.error || "Date of birth is required.");
      return;
    }

    // 3, 4, 5. Location
    const locCheck = validateProfileLocation(selectedState, selectedDistrict, city);
    if (!locCheck.valid) {
      const firstLocErr = locCheck.errors.state || locCheck.errors.district || locCheck.errors.city;
      toast.error(firstLocErr || "Please complete all location fields.");
      return;
    }

    // 6, 7, 8. Details
    const detailsCheck = validateProfileDetails(address, bio, effectivePhotoPreview);
    if (!detailsCheck.valid) {
      const firstDetErr = detailsCheck.errors.address || detailsCheck.errors.bio || detailsCheck.errors.photoURL;
      toast.error(firstDetErr || "Please complete all profile details.");
      return;
    }

    setSaving(true);
    let newlyUploadedPublicId = "";
    const previousAvatarTarget = profile?.avatarPublicId || profile?.photoURL || "";
    try {
      let finalPhotoURL = photoURL.trim();
      let finalAvatarPublicId = avatarPublicId.trim();

      if (pendingAvatarFile) {
        setUploadingImage(true);
        try {
          const uploaded = await uploadMediaToCloudinary(pendingAvatarFile, {
            kind: "avatar",
            cloudinarySettings: settings?.cloudinarySettings,
          });
          finalPhotoURL = uploaded.url;
          finalAvatarPublicId = uploaded.publicId;
          newlyUploadedPublicId = uploaded.publicId;
        } finally {
          setUploadingImage(false);
        }
      }

      await onSave({
        displayName: cleanName,
        dob: dob.trim(),
        photoURL: finalPhotoURL,
        avatarPublicId: finalAvatarPublicId,
        state: selectedState.trim(),
        district: selectedDistrict.trim(),
        city: city.trim(),
        address: address.trim(),
        bio: bio.trim(),
      });

      const avatarChanged =
        Boolean(previousAvatarTarget) &&
        previousAvatarTarget !== finalAvatarPublicId &&
        previousAvatarTarget !== finalPhotoURL;
      if (avatarChanged) {
        void deleteMediaFromCloudinary(previousAvatarTarget);
      }

      clearPendingAvatar();
      toast.success("Profile updated successfully.");
      onClose();
    } catch (err: any) {
      if (newlyUploadedPublicId) {
        void deleteMediaFromCloudinary(newlyUploadedPublicId);
      }
      toast.error(err?.message || "Unable to update profile. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const todayIso = new Date().toISOString().split("T")[0];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 overflow-hidden overscroll-contain">
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        onClick={() => !saving && onClose()}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit User Profile"
        className="relative w-full max-w-2xl flex flex-col lc-modal-panel-h bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="shrink-0 p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-950 flex items-center justify-center text-purple-600 dark:text-purple-400">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Edit User Profile
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All 9 profile fields are required for a complete profile
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close edit profile modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition min-w-[36px] min-h-[36px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
          {/* 1. Avatar Section (Required) */}
          <div
            className={`p-4 rounded-xl border transition ${
              photoState === "invalid"
                ? "bg-rose-50/30 dark:bg-rose-950/20 border-rose-500"
                : photoState === "valid"
                ? "bg-emerald-50/20 dark:bg-emerald-950/10 border-emerald-500"
                : "bg-slate-50 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-700/60"
            } space-y-3`}
          >
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Profile Avatar <span className="text-rose-500">*</span>
              </label>
              {photoState === "valid" && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Avatar selected
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-4">
              <div
                className={`relative w-20 h-20 rounded-2xl bg-purple-100 dark:bg-purple-950/60 border-2 overflow-hidden flex items-center justify-center text-xl font-bold text-purple-700 dark:text-purple-300 flex-shrink-0 transition ${
                  photoState === "invalid"
                    ? "border-rose-500 ring-2 ring-rose-500/50"
                    : photoState === "valid"
                    ? "border-emerald-500"
                    : "border-purple-200 dark:border-purple-800"
                }`}
              >
                {uploadingImage ? (
                  <Loader2 className="w-6 h-6 animate-spin text-purple-600" />
                ) : effectivePhotoPreview ? (
                  <img src={effectivePhotoPreview} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  fullName.slice(0, 2).toUpperCase() || <Camera className="w-6 h-6 text-slate-400" />
                )}
              </div>

              <div className="space-y-2 flex-1 text-center sm:text-left">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleImageUpload}
                    accept="image/jpeg,image/jpg,image/png,image/webp"
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingImage || saving}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 transition shadow-sm min-h-[36px]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{pendingAvatarFile ? "Change Photo" : "Upload Image"}</span>
                  </button>

                  {effectivePhotoPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        clearPendingAvatar();
                        setPhotoURL("");
                        setAvatarPublicId("");
                        setPhotoTouched(true);
                      }}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 border border-rose-200 dark:border-rose-800 transition min-h-[36px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {pendingAvatarFile
                    ? `Selected: ${pendingAvatarFile.name} (${Math.round(pendingAvatarFile.size / 1024)} KB) — uploaded on Save.`
                    : "JPG, PNG, or WEBP • Max 1 MB (uploaded via signed Cloudinary)."}
                </p>

                <div className="flex items-center justify-center sm:justify-start gap-1.5">
                  <span className="text-[11px] text-slate-400">Or pick preset:</span>
                  {PRESET_AVATARS.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        clearPendingAvatar();
                        setPhotoURL(url);
                        setAvatarPublicId("");
                        setPhotoTouched(true);
                      }}
                      aria-label={`Select avatar preset ${idx + 1}`}
                      className="w-6 h-6 rounded-full overflow-hidden border border-slate-300 hover:scale-110 transition"
                    >
                      <img src={url} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {photoState === "invalid" && photoErrorMessage && (
              <p className="text-[11px] font-medium text-rose-500 mt-1 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{photoErrorMessage}</span>
              </p>
            )}
          </div>

          {/* 2 & 3. Full Name & Date of Birth */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Full Name */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-profile-full-name"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
              >
                Full Name <span className="text-rose-500">*</span>
              </label>
              <FullNameInput
                id="edit-profile-full-name"
                required
                value={fullName}
                onChange={(val) => {
                  setFullName(val);
                  setNameTouched(true);
                }}
                onBlur={() => setNameTouched(true)}
                placeholder="Enter your full name"
                error={nameState === "invalid" ? nameErrorMessage : null}
                showSuccessCheck={nameState === "valid"}
                showInlineError={false}
              />
              {nameState === "invalid" && nameErrorMessage && (
                <p className="text-[11px] font-medium text-rose-500 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{nameErrorMessage}</span>
                </p>
              )}
            </div>

            {/* Date of Birth */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Date of Birth (18+ Years) <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                <input
                  type="date"
                  required
                  value={dob}
                  max={todayIso}
                  onChange={(e) => {
                    setDob(e.target.value);
                    setDobTouched(true);
                  }}
                  onBlur={() => setDobTouched(true)}
                  aria-invalid={dobState === "invalid"}
                  className={`w-full pl-9 pr-9 py-2 rounded-xl text-sm border focus:ring-2 focus:ring-purple-600 focus:outline-none transition min-h-[44px] ${getFieldBorderClass(
                    dobState
                  )}`}
                />
                {dobState === "valid" && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-3 top-3 pointer-events-none" />
                )}
                {dobState === "invalid" && (
                  <AlertCircle className="w-4 h-4 text-rose-500 absolute right-3 top-3 pointer-events-none" />
                )}
              </div>
              {dobState === "invalid" && dobErrorMessage && (
                <p className="text-[11px] font-medium text-rose-500 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{dobErrorMessage}</span>
                </p>
              )}
            </div>
          </div>

          {/* 4. Indian Mobile Number (Read-only, changes require SMS OTP verification) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Mobile Number (+91)
              </label>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  profile?.phoneVerified
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                    : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                }`}
              >
                {profile?.phoneVerified ? "SMS Verified" : "Unverified"}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40">
              <div className="min-w-0">
                <p className="text-sm font-semibold font-mono text-slate-900 dark:text-white truncate">
                  {profile?.phone ? formatIndianMobileDisplay(profile.phone) : "No mobile number linked"}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mobile number changes require SMS OTP verification.
                </p>
              </div>
              {onOpenVerifyPhone && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenVerifyPhone();
                  }}
                  className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/70 dark:hover:bg-purple-900/70 border border-purple-200 dark:border-purple-800 transition shrink-0"
                >
                  Change / Verify via OTP
                </button>
              )}
            </div>
          </div>

          {/* 5, 6, 7. Location Fields: State, District, City */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* State */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                State <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <select
                  value={selectedState}
                  onChange={(e) => {
                    const newState = e.target.value;
                    setSelectedState(newState);
                    setSelectedDistrict("");
                    setCity("");
                    setStateTouched(true);
                    setDistrictTouched(false);
                    setCityTouched(false);
                  }}
                  onBlur={() => setStateTouched(true)}
                  aria-invalid={stateState === "invalid"}
                  className={`w-full px-3 pr-8 py-2 rounded-xl text-sm border focus:ring-2 focus:ring-purple-600 focus:outline-none min-h-[44px] transition ${getFieldBorderClass(
                    stateState
                  )}`}
                >
                  <option value="">Select State</option>
                  {states.map((st) => (
                    <option key={st.id} value={st.name}>
                      {isLocationOptionDisabled(st) ? `${st.name} (Disabled)` : st.name}
                    </option>
                  ))}
                </select>
                {stateState === "valid" && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-2.5 top-3 pointer-events-none" />
                )}
                {stateState === "invalid" && (
                  <AlertCircle className="w-4 h-4 text-rose-500 absolute right-2.5 top-3 pointer-events-none" />
                )}
              </div>
              {stateState === "invalid" && stateErrorMessage && (
                <p className="text-[11px] font-medium text-rose-500 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{stateErrorMessage}</span>
                </p>
              )}
            </div>

            {/* District */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                District <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <select
                  value={selectedDistrict}
                  onChange={(e) => {
                    setSelectedDistrict(e.target.value);
                    setCity("");
                    setDistrictTouched(true);
                    setCityTouched(false);
                  }}
                  onBlur={() => setDistrictTouched(true)}
                  disabled={!selectedState}
                  aria-invalid={districtState === "invalid"}
                  className={`w-full px-3 pr-8 py-2 rounded-xl text-sm border focus:ring-2 focus:ring-purple-600 focus:outline-none min-h-[44px] disabled:opacity-50 transition ${getFieldBorderClass(
                    districtState
                  )}`}
                >
                  <option value="">Select District</option>
                  {currentDistricts.map((d) => (
                    <option key={d.id} value={d.name}>
                      {isLocationOptionDisabled(d) ? `${d.name} (Disabled)` : d.name}
                    </option>
                  ))}
                </select>
                {districtState === "valid" && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-2.5 top-3 pointer-events-none" />
                )}
                {districtState === "invalid" && (
                  <AlertCircle className="w-4 h-4 text-rose-500 absolute right-2.5 top-3 pointer-events-none" />
                )}
              </div>
              {districtState === "invalid" && districtErrorMessage && (
                <p className="text-[11px] font-medium text-rose-500 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{districtErrorMessage}</span>
                </p>
              )}
            </div>

            {/* City / Town */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                City / Town <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                {currentCities.length > 0 ? (
                  <select
                    required
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      setCityTouched(true);
                    }}
                    onBlur={() => setCityTouched(true)}
                    disabled={!selectedState || !selectedDistrict}
                    aria-invalid={cityState === "invalid"}
                    className={`w-full px-3 pr-8 py-2 rounded-xl text-sm border focus:ring-2 focus:ring-purple-600 focus:outline-none min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed transition ${getFieldBorderClass(
                      cityState
                    )}`}
                  >
                    <option value="">
                      {selectedDistrict ? "Select City / Town" : "Select District First"}
                    </option>
                    {currentCities.map((c) => (
                      <option key={c.id} value={c.name}>
                        {isLocationOptionDisabled(c) ? `${c.name} (Disabled)` : c.name}
                      </option>
                    ))}
                    {city && !currentCities.some((c) => c.name === city) && (
                      <option value={city}>{city}</option>
                    )}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    disabled={!selectedState || !selectedDistrict}
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      setCityTouched(true);
                    }}
                    onBlur={() => setCityTouched(true)}
                    placeholder={selectedDistrict ? "e.g. Mumbai" : "Select District First"}
                    aria-invalid={cityState === "invalid"}
                    className={`w-full px-3 pr-8 py-2 rounded-xl text-sm border focus:ring-2 focus:ring-purple-600 focus:outline-none min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed transition ${getFieldBorderClass(
                      cityState
                    )}`}
                  />
                )}
                <CityRequestInline
                  state={selectedState}
                  district={selectedDistrict}
                  currentCity={city}
                  onApplyCity={(name) => {
                    setCity(name);
                    setCityTouched(true);
                  }}
                />
                {cityState === "valid" && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-2.5 top-3 pointer-events-none" />
                )}
                {cityState === "invalid" && (
                  <AlertCircle className="w-4 h-4 text-rose-500 absolute right-2.5 top-3 pointer-events-none" />
                )}
              </div>
              {cityState === "invalid" && cityErrorMessage && (
                <p className="text-[11px] font-medium text-rose-500 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{cityErrorMessage}</span>
                </p>
              )}
            </div>
          </div>

          {/* 8. Address / Area */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Address / Area <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              <input
                type="text"
                required
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setAddressTouched(true);
                }}
                onBlur={() => setAddressTouched(true)}
                placeholder="e.g. Sector 12, Andheri West"
                aria-invalid={addressState === "invalid"}
                className={`w-full pl-9 pr-9 py-2 rounded-xl text-sm border focus:ring-2 focus:ring-purple-600 focus:outline-none transition min-h-[44px] ${getFieldBorderClass(
                  addressState
                )}`}
              />
              {addressState === "valid" && (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-3 top-3 pointer-events-none" />
              )}
              {addressState === "invalid" && (
                <AlertCircle className="w-4 h-4 text-rose-500 absolute right-3 top-3 pointer-events-none" />
              )}
            </div>
            {addressState === "invalid" && addressErrorMessage && (
              <p className="text-[11px] font-medium text-rose-500 mt-1 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{addressErrorMessage}</span>
              </p>
            )}
          </div>

          {/* 9. Bio / About You */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Bio / About You <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <textarea
                rows={2}
                required
                value={bio}
                onChange={(e) => {
                  setBio(e.target.value);
                  setBioTouched(true);
                }}
                onBlur={() => setBioTouched(true)}
                placeholder="Tell other community members a bit about yourself..."
                aria-invalid={bioState === "invalid"}
                className={`w-full px-3.5 pr-8 py-2 rounded-xl text-sm border focus:ring-2 focus:ring-purple-600 focus:outline-none resize-none transition min-h-[64px] ${getFieldBorderClass(
                  bioState
                )}`}
              />
              {bioState === "valid" && (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-2.5 top-3 pointer-events-none" />
              )}
              {bioState === "invalid" && (
                <AlertCircle className="w-4 h-4 text-rose-500 absolute right-2.5 top-3 pointer-events-none" />
              )}
            </div>
            {bioState === "invalid" && bioErrorMessage && (
              <p className="text-[11px] font-medium text-rose-500 mt-1 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{bioErrorMessage}</span>
              </p>
            )}
          </div>

          {/* Modal Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={saving || uploadingImage || !isFormValid}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving Profile...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save Profile</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
