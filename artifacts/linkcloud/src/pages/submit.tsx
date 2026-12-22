import { useState, useEffect, useRef } from "react";
import { Link, useLocation as useWouterLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation } from "@/contexts/LocationContext";
import {
  createGroup,
  checkDuplicateGroup,
} from "@/lib/firestore";
import {
  parseAndValidateTags,
  getLiveTagStats,
  getGroupLimits,
  validateFullName,
  validateVisitorEmail,
  MAX_TAG_LENGTH,
} from "@/lib/group-validation";
import {
  deleteMediaFromCloudinary,
  uploadMediaToCloudinary,
  validateImageFile,
} from "@/lib/cloudinary";
import { getPlatformLinkHints, normalizePlatformKey, validateInviteLink } from "@/lib/utils";
import { formatLocation, isLocationOptionDisabled } from "@/lib/location-utils";
import { CityRequestInline } from "@/components/CityRequestInline";
import { GroupSubmissionPreviewModal } from "@/components/GroupSubmissionPreviewModal";
import { ModalShell } from "@/components/ui/modal-shell";
import { FullNameInput } from "@/components/ui/full-name-input";
import {
  clearSubmitDraft,
  loadSubmitDraft,
  saveSubmitDraft,
} from "@/lib/submit-draft";
import {
  SUBMISSION_AVAILABILITY_COPY,
  mapTurnstileWidgetError,
  normalizeTurnstileWidgetErrorCode,
  resolveSubmissionAvailability,
} from "@/lib/submission-availability";
import { usePageSEO } from "@/lib/page-meta";
import { toast } from "sonner";
import {
  Loader2,
  ArrowLeft,
  Send,
  CheckCircle2,
  Shield,
  Info,
  Eye,
  X,
  AlertCircle,
  CloudUpload,
  Check,
  Mail,
} from "lucide-react";
import { motion } from "framer-motion";
import { PlatformIcon } from "@/components/platform-icon";

const AGE_OPTIONS = ["All Ages", "13+", "16+", "18+", "21+"];

interface FormData {
  name: string;
  tagline: string;
  platform: string;
  categoryId: string;
  contentType: string;
  language: string;
  description: string;
  tagsInput: string;
  logoUrl: string;
  state: string;
  district: string;
  city: string;
  rules: string;
  minimumAge: string;
  joinUrl: string;
}

export default function Submit() {
  usePageSEO({
    title: "Submit a Community",
    description: "Submit a public community invite link for moderation in the LinkCloud directory.",
    canonicalPath: "/submit",
    noIndex: true,
    noFollow: true,
  });
  const { user, profile, isWebmaster, loading: authLoading } = useAuth();
  const { settings } = useSiteSettings();
  const { mode: submissionMode, closedMessage, loading: modeLoading } = useSubmissionMode();
  const [, setWouterLocation] = useWouterLocation();
  const groupLimits = getGroupLimits(settings);
  const {
    activeCategories: categories,
    activePlatforms: platforms,
    activeContentTypes: contentTypes,
    activeLanguages: languages,
    loading: loadingCats,
  } = useTaxonomy();

  const { states, getDistrictsForState, getCitiesForDistrict } = useLocation();

  const [submitting, setSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState<"idle" | "checking" | "uploading" | "saving">("idle");
  const [logoUploading, setLogoUploading] = useState(false);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [sessionExpiredOpen, setSessionExpiredOpen] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const draftRestoredRef = useRef(false);

  // Visitor submission identity & anti-spam state (only active when mode === "public" & signed out)
  const [submitterName, setSubmitterName] = useState("");
  const [submitterEmail, setSubmitterEmail] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [turnstileConfig, setTurnstileConfig] = useState<{ enabled: boolean; siteKey: string }>({
    enabled: false,
    siteKey: String(import.meta.env.VITE_TURNSTILE_SITE_KEY || "").trim(),
  });
  const [turnstileStatus, setTurnstileStatus] = useState<
    "loading" | "ready" | "unavailable" | "error"
  >("loading");
  const [turnstileErrorCode, setTurnstileErrorCode] = useState<string>("");
  const [turnstileRetrySeq, setTurnstileRetrySeq] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingLogoPreview, setPendingLogoPreview] = useState<string>("");

  useEffect(() => {
    return () => {
      if (pendingLogoPreview) {
        URL.revokeObjectURL(pendingLogoPreview);
      }
    };
  }, [pendingLogoPreview]);

  const [form, setForm] = useState<FormData>({
    name: "",
    tagline: "",
    platform: "",
    categoryId: "",
    contentType: "",
    language: "",
    description: "",
    tagsInput: "",
    logoUrl: "",
    state: "",
    district: "",
    city: "",
    rules: "",
    minimumAge: "All Ages",
    joinUrl: "",
  });

  const districts = form.state ? getDistrictsForState(form.state, true) : [];
  const cities =
    form.state && form.district ? getCitiesForDistrict(form.state, form.district, true) : [];
  const activePlatform = platforms.find(
    (p) =>
      p.name.toLowerCase() === (form.platform || "").toLowerCase() ||
      normalizePlatformKey(p.name) === normalizePlatformKey(form.platform)
  );
  const linkHints = getPlatformLinkHints(
    form.platform,
    activePlatform?.helpText,
    activePlatform?.errorText
  );

  // Sync form defaults with active taxonomy items when loaded
  useEffect(() => {
    if (!form.categoryId && categories.length > 0) {
      setForm((f) => ({ ...f, categoryId: categories[0].id }));
    }
    if (!form.platform && platforms.length > 0) {
      setForm((f) => ({ ...f, platform: platforms[0].name }));
    }
    if (!form.contentType && contentTypes.length > 0) {
      setForm((f) => ({ ...f, contentType: contentTypes[0].name }));
    }
    if (!form.language && languages.length > 0) {
      setForm((f) => ({ ...f, language: languages[0].name }));
    }
  }, [categories, platforms, contentTypes, languages]);

  // Restore any saved draft from sessionStorage (24h TTL, form content only)
  useEffect(() => {
    if (draftRestoredRef.current || submitted) return;
    draftRestoredRef.current = true;
    const saved = loadSubmitDraft();
    if (!saved) return;
    setForm((prev) => ({ ...prev, ...saved.form }));
    if (saved.submitterName) setSubmitterName(saved.submitterName);
    if (saved.submitterEmail) setSubmitterEmail(saved.submitterEmail);
    if (saved.termsAccepted) setTermsAccepted(true);
    toast.info("Your saved submission draft has been restored.");
  }, [submitted]);

  const effectiveTurnstileReady =
    turnstileStatus === "ready" || turnstileStatus === "error"
      ? true
      : turnstileStatus === "loading"
      ? null
      : false;
  const submissionAvailability = resolveSubmissionAvailability(
    submissionMode,
    effectiveTurnstileReady
  );

  useEffect(() => {
    if (
      !authLoading &&
      !modeLoading &&
      submissionAvailability === "signin" &&
      !user &&
      !sessionExpiredOpen
    ) {
      const hasDraftContent = Boolean(
        form.name.trim() || form.description.trim() || form.joinUrl.trim()
      );
      if (hasDraftContent) {
        saveSubmitDraft({ form, submitterName, submitterEmail, termsAccepted });
      }
      setWouterLocation("/login?redirect=%2Fsubmit");
    }
  }, [
    authLoading,
    modeLoading,
    submissionAvailability,
    user,
    sessionExpiredOpen,
    form,
    submitterName,
    submitterEmail,
    termsAccepted,
    setWouterLocation,
  ]);

  const isVisitorFlow = submissionMode === "public" && !user;

  useEffect(() => {
    if (!isVisitorFlow) {
      setTurnstileStatus("ready");
      return;
    }
    let active = true;
    setTurnstileStatus("loading");
    fetch("/api/groups/submit")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const siteKey = String(
          data?.turnstileSiteKey || import.meta.env.VITE_TURNSTILE_SITE_KEY || ""
        ).trim();
        const enabled = Boolean(data?.turnstileEnabled && siteKey);
        setTurnstileConfig({ enabled, siteKey });
        setTurnstileStatus(enabled ? "ready" : "unavailable");
      })
      .catch(() => {
        if (active) {
          setTurnstileConfig((prev) => ({ ...prev, enabled: false }));
          setTurnstileStatus("unavailable");
        }
      });
    return () => {
      active = false;
    };
  }, [isVisitorFlow]);

  useEffect(() => {
    if (!isVisitorFlow || !turnstileConfig.enabled || !turnstileConfig.siteKey || submitted) {
      return;
    }

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !turnstileContainerRef.current) return;
      const ts = (window as any).turnstile;
      if (!ts || typeof ts.render !== "function") return;
      if (turnstileWidgetIdRef.current) {
        try {
          ts.remove(turnstileWidgetIdRef.current);
        } catch {}
        turnstileWidgetIdRef.current = null;
      }
      turnstileWidgetIdRef.current = ts.render(turnstileContainerRef.current, {
        sitekey: turnstileConfig.siteKey,
        callback: (token: string) => {
          setTurnstileToken(token || "");
          setTurnstileErrorCode("");
          setTurnstileStatus("ready");
        },
        "expired-callback": () => {
          setTurnstileToken("");
          setTurnstileErrorCode("expired");
          try {
            if (turnstileWidgetIdRef.current && typeof ts.reset === "function") {
              ts.reset(turnstileWidgetIdRef.current);
            }
          } catch {}
        },
        "error-callback": (code?: string | number) => {
          setTurnstileToken("");
          const rawCode = String(code || "widget_error");
          setTurnstileErrorCode(rawCode);
          setTurnstileStatus("error");
          const allowlisted = normalizeTurnstileWidgetErrorCode(code);
          if (allowlisted) {
            fetch("/api/telemetry/turnstile-error", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code: allowlisted }),
            }).catch(() => {});
          }
        },
      });
    };

    if ((window as any).turnstile) {
      renderWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
      );
      if (existingScript) {
        existingScript.addEventListener("load", renderWidget, { once: true });
        existingScript.addEventListener(
          "error",
          () => {
            if (!cancelled) {
              setTurnstileErrorCode("script_blocked");
              setTurnstileStatus("error");
            }
          },
          { once: true }
        );
      } else {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.onload = renderWidget;
        script.onerror = () => {
          if (!cancelled) {
            setTurnstileErrorCode("script_blocked");
            setTurnstileStatus("error");
          }
        };
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      const ts = (window as any).turnstile;
      if (ts && turnstileWidgetIdRef.current) {
        try {
          ts.remove(turnstileWidgetIdRef.current);
        } catch {}
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [isVisitorFlow, turnstileConfig.enabled, turnstileConfig.siteKey, submitted, turnstileRetrySeq]);

  const retryTurnstile = () => {
    setTurnstileToken("");
    setTurnstileErrorCode("");
    setTurnstileStatus("ready");
    setTurnstileRetrySeq((n) => n + 1);
  };

  const update = (key: keyof FormData, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  const clearPendingLogo = () => {
    if (pendingLogoPreview) {
      URL.revokeObjectURL(pendingLogoPreview);
    }
    setPendingLogoFile(null);
    setPendingLogoPreview("");
  };

  const handleLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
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
    const validation = validateImageFile(file, { kind: "group_logo" });
    if (!validation.valid) {
      toast.error(validation.error || "Invalid logo image file.");
      return;
    }
    if (pendingLogoPreview) {
      URL.revokeObjectURL(pendingLogoPreview);
    }
    const previewUrl = URL.createObjectURL(file);
    setPendingLogoFile(file);
    setPendingLogoPreview(previewUrl);
    update("logoUrl", "");
    toast.success("Logo selected. It will upload when you submit your community.");
  };

  const validate = (): string | null => {
    if (!user && submissionMode !== "public") {
      return "Please sign in to submit a community listing.";
    }
    if (!user && submissionMode === "public") {
      const nameCheck = validateFullName(submitterName);
      if (!nameCheck.valid) return nameCheck.error || "Please enter your valid Full Name.";
      const emailCheck = validateVisitorEmail(submitterEmail);
      if (!emailCheck.valid) return emailCheck.error || "Please enter a valid email address.";
    }
    if (!form.name.trim()) return "1. Group Name is required";
    if (form.name.trim().length < 3) return "Group Name must be at least 3 characters";
    if (form.name.trim().length > groupLimits.nameMaxLength) {
      return `Group Name must not exceed ${groupLimits.nameMaxLength} characters`;
    }
    if (form.tagline.trim().length > groupLimits.taglineMaxLength) {
      return `Short Tagline must not exceed ${groupLimits.taglineMaxLength} characters`;
    }
    if (!form.categoryId) return "3. Category is required";
    if (!form.description.trim()) return "6. Description is required";
    if (form.description.trim().length < groupLimits.descriptionMinLength) {
      return `Description must be at least ${groupLimits.descriptionMinLength} characters`;
    }
    if (form.description.trim().length > groupLimits.descriptionMaxLength) {
      return `Description must not exceed ${groupLimits.descriptionMaxLength} characters`;
    }
    const tagCheck = parseAndValidateTags(form.tagsInput, {
      required: true,
      maxTags: groupLimits.maxTags,
    });
    if (!tagCheck.valid) return tagCheck.error || "7. Enter valid comma-separated tags.";
    if (groupLimits.requireGroupLogo && !form.logoUrl.trim() && !pendingLogoFile) {
      return "8. Group Logo is required by Webmaster settings.";
    }
    if (!form.state) return "9. State is required";
    if (!form.district) return "10. District is required";
    if (!form.city.trim()) return "11. City is required";
    if (form.rules.trim().length > groupLimits.rulesMaxLength) {
      return `Rules must not exceed ${groupLimits.rulesMaxLength} characters`;
    }
    if (!form.joinUrl.trim()) return "14. Invite Link is required";
    const linkCheck = validateInviteLink(form.joinUrl, form.platform, activePlatform?.invitePattern);
    if (!linkCheck.valid) return linkCheck.error || linkHints.exampleError;
    if (!termsAccepted) return "15. Please confirm the Terms & Conditions checkbox";
    if (!user && submissionMode === "public") {
      if (!turnstileConfig.enabled || turnstileStatus === "unavailable" || turnstileStatus === "error") {
        return SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].serverErrorMessage;
      }
      if (!turnstileToken) {
        return "Please complete the verification check before submitting.";
      }
    }
    return null;
  };

  const handleOpenPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    const error = validate();
    if (error) {
      toast.error(error);
      return;
    }
    setCheckingDuplicates(true);
    try {
      const dup = await checkDuplicateGroup(form.name, form.joinUrl);
      if (dup.duplicateName) {
        toast.error("A community with this exact name already exists in LinkCloud.");
        return;
      }
      if (dup.duplicateUrl) {
        toast.error("This Invite Link has already been submitted to LinkCloud.");
        return;
      }
      setPreviewOpen(true);
    } finally {
      setCheckingDuplicates(false);
    }
  };

  const isAuthExpiryError = (err: any): boolean => {
    const code = String(err?.code || "").toLowerCase();
    const msg = String(err?.message || "").toLowerCase();
    const status = Number(err?.status || 0);
    return (
      status === 401 ||
      code.includes("unauthenticated") ||
      code.includes("auth/user-token-expired") ||
      code.includes("auth/id-token-expired") ||
      code.includes("auth/invalid-user-token") ||
      msg.includes("session expired") ||
      msg.includes("token expired") ||
      msg.includes("unauthenticated")
    );
  };

  const handleSessionExpired = () => {
    saveSubmitDraft({ form, submitterName, submitterEmail, termsAccepted });
    setPreviewOpen(false);
    setSessionExpiredOpen(true);
    setSubmitting(false);
    setSubmitStage("idle");
  };

  const handleFinalSubmit = async () => {
    if (!user && submissionMode !== "public") {
      handleSessionExpired();
      return;
    }
    const error = validate();
    if (error) {
      toast.error(error);
      return;
    }
    const tagCheck = parseAndValidateTags(form.tagsInput, {
      required: true,
      maxTags: groupLimits.maxTags,
    });
    if (!tagCheck.valid) {
      toast.error(tagCheck.error || "Please enter valid tags.");
      return;
    }

    setSubmitting(true);
    setSubmitStage("checking");
    let uploadedPublicId = "";
    try {
      // Check active auth session BEFORE any logo upload or slow network work
      if (user && typeof user.getIdToken === "function") {
        try {
          await user.getIdToken(true);
        } catch (tokenErr: any) {
          handleSessionExpired();
          return;
        }
      }

      let finalLogoUrl = form.logoUrl.trim();
      let visitorTurnstileGrant: string | undefined;

      if (pendingLogoFile) {
        setSubmitStage("uploading");
        setLogoUploading(true);
        try {
          const uploaded = await uploadMediaToCloudinary(pendingLogoFile, {
            kind: "group_logo",
            cloudinarySettings: settings?.cloudinarySettings,
            turnstileToken: !user ? turnstileToken : undefined,
          });
          finalLogoUrl = uploaded.url;
          uploadedPublicId = uploaded.publicId;
          visitorTurnstileGrant = uploaded.visitorTurnstileGrant;
        } finally {
          setLogoUploading(false);
        }
      }

      setSubmitStage("saving");
      const categoryName = categories.find((c) => c.id === form.categoryId)?.name || "";

      if (user) {
        await createGroup({
          name: form.name.trim(),
          tagline: form.tagline.trim(),
          platform: form.platform,
          categoryId: form.categoryId,
          categoryName,
          contentType: form.contentType,
          state: form.state,
          district: form.district,
          city: form.city.trim(),
          language: form.language,
          description: form.description.trim(),
          rules: form.rules.trim(),
          minimumAge: form.minimumAge || "All Ages",
          tags: tagCheck.tags,
          joinUrl: form.joinUrl.trim(),
          logoUrl: finalLogoUrl,
          ...(uploadedPublicId ? { logoPublicId: uploadedPublicId } : {}),
          submittedBy: user.uid,
          submittedByName: profile?.displayName || user.displayName || user.email || "User",
          submittedByEmail: user.email || "",
          status:
            isWebmaster || profile?.role === "webmaster" || groupLimits.autoApproveGroups
              ? "approved"
              : "pending",
          featured: false,
          trending: false,
        });
      } else {
        await createGroup({
          name: form.name.trim(),
          tagline: form.tagline.trim(),
          platform: form.platform,
          categoryId: form.categoryId,
          categoryName,
          contentType: form.contentType,
          state: form.state,
          district: form.district,
          city: form.city.trim(),
          language: form.language,
          description: form.description.trim(),
          rules: form.rules.trim(),
          minimumAge: form.minimumAge || "All Ages",
          tags: tagCheck.tags,
          joinUrl: form.joinUrl.trim(),
          logoUrl: finalLogoUrl,
          ...(uploadedPublicId ? { logoPublicId: uploadedPublicId } : {}),
          submitterName: validateFullName(submitterName).formatted,
          submitterEmail: validateVisitorEmail(submitterEmail).cleanEmail,
          visitorConsent: termsAccepted,
          website: honeypot,
          turnstileToken,
          ...(visitorTurnstileGrant ? { turnstileGrant: visitorTurnstileGrant } : {}),
        });
      }

      clearSubmitDraft();
      clearPendingLogo();
      setPreviewOpen(false);
      setSubmitted(true);
    } catch (err: any) {
      if (uploadedPublicId && user) {
        void deleteMediaFromCloudinary(uploadedPublicId);
      }
      if (isAuthExpiryError(err)) {
        handleSessionExpired();
        return;
      }
      console.error(err);
      if (err?.code === "VISITOR_VERIFICATION_UNAVAILABLE" || err?.status === 503) {
        setTurnstileStatus("unavailable");
        setPreviewOpen(false);
        toast.error(
          SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].serverErrorMessage
        );
      } else {
        toast.error(err.message || "Failed to submit. Please try again.");
      }
      if (!user && turnstileConfig.enabled && (window as any).turnstile && turnstileWidgetIdRef.current) {
        try {
          (window as any).turnstile.reset(turnstileWidgetIdRef.current);
          setTurnstileToken("");
        } catch {}
      }
    } finally {
      setSubmitting(false);
      setSubmitStage("idle");
    }
  };

  if (submitted) {
    const isAutoApproved = Boolean(
      user && (isWebmaster || profile?.role === "webmaster" || groupLimits.autoApproveGroups)
    );
    return (
      <div className="max-w-lg mx-auto text-center py-24 px-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          className="space-y-6"
        >
          <div className="w-24 h-24 bg-emerald-500/10 border-2 border-emerald-500/30 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-12 h-12 text-emerald-500" />
          </div>
          <h1 className="text-3xl font-bold">
            {isAutoApproved ? "Approved & Published!" : "Submitted for Review"}
          </h1>
          <p className="text-muted-foreground text-lg leading-relaxed">
            {isAutoApproved
              ? `Your community "${form.name}" has been auto-approved and is now live on LinkCloud.`
              : `Your community "${form.name}" has been submitted for review. Our team will review it within 24–48 hours${
                  !user ? " and notify you by email." : "."
                }`}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-4">
            <Link
              href="/"
              className="px-6 py-3 bg-primary text-primary-foreground font-semibold rounded-xl hover:bg-primary/90 transition-colors"
            >
              Browse Communities
            </Link>
            <button
              type="button"
              onClick={() => {
                setSubmitted(false);
                setTermsAccepted(false);
                setHoneypot("");
                setTurnstileToken("");
                setForm((f) => ({
                  ...f,
                  name: "",
                  tagline: "",
                  joinUrl: "",
                  description: "",
                  rules: "",
                  tagsInput: "",
                  state: "",
                  district: "",
                  city: "",
                  logoUrl: "",
                }));
              }}
              className="px-6 py-3 border border-border rounded-xl font-medium hover:bg-muted transition-colors"
            >
              Submit Another
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  // Wait for auth & settings settlement before evaluating mode redirects
  if (authLoading || modeLoading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const isAdminActor = Boolean(isWebmaster || profile?.role === "webmaster");

  // Closed Mode (Webmaster can always add groups)
  if (submissionAvailability === "closed" && !isAdminActor) {
    return (
      <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto border border-amber-500/20 shadow-lg">
          <Shield className="w-8 h-8" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">Submissions Currently Closed</h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {closedMessage ||
            "Community link submissions are currently paused by the webmaster for database review. Please check back later."}
        </p>
        <div className="pt-2">
          <Link
            href="/groups"
            className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition inline-block"
          >
            Browse Directory
          </Link>
        </div>
      </div>
    );
  }

  // Sign-In Required Mode: signed-out visitors redirect to /login?redirect=/submit
  if (submissionAvailability === "signin" && !user) {
    const signInCopy = SUBMISSION_AVAILABILITY_COPY.signin;
    return (
      <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto border border-primary/20 shadow-lg">
          <Shield className="w-8 h-8" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">{signInCopy.heading}</h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {signInCopy.message}
        </p>
        <div className="pt-2 flex items-center justify-center gap-3">
          <Link
            href="/login?redirect=%2Fsubmit"
            className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition inline-block shadow-sm"
          >
            {signInCopy.ctaLabel}
          </Link>
          <Link
            href="/register?redirect=%2Fsubmit"
            className="px-6 py-2.5 bg-muted text-foreground font-semibold text-sm rounded-xl hover:bg-muted/80 transition inline-block border border-border"
          >
            {signInCopy.secondaryCtaLabel}
          </Link>
        </div>
      </div>
    );
  }

  // Public-Unconfigured: only when server reports Turnstile keys are missing (never on temporary widget errors)
  if (
    isVisitorFlow &&
    (submissionAvailability === "public-unconfigured" ||
      turnstileStatus === "unavailable") &&
    turnstileStatus !== "loading"
  ) {
    const unconfCopy = SUBMISSION_AVAILABILITY_COPY["public-unconfigured"];
    return (
      <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto border border-primary/20 shadow-lg">
          <Shield className="w-8 h-8" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">{unconfCopy.heading}</h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {unconfCopy.message}
        </p>
        <div className="pt-2 flex items-center justify-center gap-3">
          <Link
            href="/login?redirect=%2Fsubmit"
            className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition inline-block shadow-sm"
          >
            Sign In
          </Link>
          <Link
            href="/register?redirect=%2Fsubmit"
            className="px-6 py-2.5 bg-muted text-foreground font-semibold text-sm rounded-xl hover:bg-muted/80 transition inline-block border border-border"
          >
            {unconfCopy.secondaryCtaLabel}
          </Link>
        </div>
      </div>
    );
  }

  const tagStats = getLiveTagStats(form.tagsInput, groupLimits.maxTags);
  const tagValidation = form.tagsInput.trim()
    ? parseAndValidateTags(form.tagsInput, { required: true, maxTags: groupLimits.maxTags })
    : null;

  const inputClass =
    "w-full px-4 py-3 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none transition-all placeholder:text-muted-foreground";
  const labelClass = "block text-sm font-semibold text-foreground mb-1.5";

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-20">
      {/* Header */}
      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-6 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight">Submit Your Community</h1>
        <p className="text-muted-foreground mt-2">
          Add your WhatsApp, Telegram, Discord, or other group to India's community
          directory.
        </p>
      </div>

      {/* Info banner */}
      <div className="flex items-start gap-3 p-4 bg-blue-500/10 border border-blue-500/20 rounded-2xl text-sm text-blue-700 dark:text-blue-400">
        <Info className="w-5 h-5 flex-shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold mb-1">Submission Guidelines</p>
          <ul className="space-y-1 text-xs list-disc list-inside text-blue-600 dark:text-blue-300">
            <li>Only Indian communities are accepted</li>
            <li>Provide an accurate, working invite link</li>
            <li>No adult, illegal, or spam content</li>
            <li>Each submission is reviewed within 24–48 hours</li>
          </ul>
        </div>
      </div>

      <form onSubmit={handleOpenPreview} className="space-y-8">
        {/* Invisible honeypot field against automated spam bots */}
        {isVisitorFlow && (
          <div className="sr-only" aria-hidden="true">
            <label htmlFor="lc-website-hp">Leave this field empty</label>
            <input
              id="lc-website-hp"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>
        )}

        {/* PUBLIC MODE CONTACT SECTION (visitor form or signed-in read-only prefill) */}
        {submissionMode === "public" && (
          <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-5">
            <div className="flex items-center justify-between border-b border-border/60 pb-4">
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-foreground uppercase tracking-wide">
                    SUBMITTER CONTACT DETAILS
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Your email is used only to contact you about this submission and is never shown publicly.
                  </p>
                </div>
              </div>
            </div>

            {user ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Your Name</label>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={profile?.displayName || user.displayName || "Registered Member"}
                    className={`${inputClass} opacity-75 cursor-not-allowed`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Email Address</label>
                  <input
                    type="email"
                    readOnly
                    disabled
                    value={profile?.email || user.email || ""}
                    className={`${inputClass} opacity-75 cursor-not-allowed`}
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Your Full Name *</label>
                  <FullNameInput
                    required
                    value={submitterName}
                    onChange={setSubmitterName}
                    placeholder="Enter your full name"
                    showSuccessCheck
                  />
                </div>
                <div>
                  <label className={labelClass}>Your Email Address *</label>
                  <input
                    required
                    type="email"
                    maxLength={150}
                    value={submitterEmail}
                    onChange={(e) => setSubmitterEmail(e.target.value)}
                    placeholder="Enter your email address"
                    autoComplete="email"
                    className={inputClass}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* SECTION 1: COMMUNITY INFORMATION */}
        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-border/60 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                01
              </span>
              <div>
                <h2 className="text-base font-extrabold text-foreground uppercase tracking-wide">
                  SECTION 1: COMMUNITY INFORMATION
                </h2>
                <p className="text-xs text-muted-foreground">Basic identifiers and classification</p>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            {/* FIELD 1: Group Name * */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className={labelClass}>1. Group Name *</label>
                <span className="text-xs font-semibold text-muted-foreground">
                  {form.name.length} / {groupLimits.nameMaxLength}
                </span>
              </div>
              <input
                required
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
                className={inputClass}
                placeholder="e.g. India Tech & Developers Club"
                maxLength={groupLimits.nameMaxLength}
              />
            </div>

            {/* Optional Tagline */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className={labelClass}>Short Tagline (Optional)</label>
                <span className="text-xs font-semibold text-muted-foreground">
                  {form.tagline.length} / {groupLimits.taglineMaxLength}
                </span>
              </div>
              <input
                value={form.tagline}
                onChange={(e) => update("tagline", e.target.value)}
                className={inputClass}
                placeholder="Concise one-line summary shown on directory cards"
                maxLength={groupLimits.taglineMaxLength}
              />
            </div>

            {/* FIELD 2: Platform * */}
            <div>
              <label className={labelClass}>2. Platform *</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 gap-2.5">
                {platforms.map((p) => {
                  const pName = p.name;
                  const isSelected = form.platform === pName;
                  return (
                    <button
                      type="button"
                      key={p.id || pName}
                      onClick={() => update("platform", pName)}
                      className={`p-3 rounded-2xl border text-left transition flex items-center gap-2.5 ${
                        isSelected
                          ? "bg-primary/10 border-primary text-foreground font-bold shadow-sm"
                          : "bg-background border-border hover:border-primary/50 text-muted-foreground"
                      }`}
                    >
                      <PlatformIcon platform={pName} className="w-5 h-5 flex-shrink-0" />
                      <span className="text-xs truncate">{pName}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-primary ml-auto" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              {/* FIELD 3: Category * */}
              <div>
                <label htmlFor="submit-category" className={labelClass}>3. Category *</label>
                {loadingCats ? (
                  <div className={`${inputClass} flex items-center gap-2 text-muted-foreground`}>
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading...
                  </div>
                ) : (
                  <select
                    id="submit-category"
                    required
                    value={form.categoryId}
                    onChange={(e) => update("categoryId", e.target.value)}
                    className={`${inputClass} cursor-pointer`}
                  >
                    <option value="">Select Category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* FIELD 4: Content Type * */}
              <div>
                <label htmlFor="submit-content-type" className={labelClass}>4. Content Type *</label>
                <select
                  id="submit-content-type"
                  required
                  value={form.contentType}
                  onChange={(e) => update("contentType", e.target.value)}
                  className={`${inputClass} cursor-pointer`}
                >
                  {contentTypes.map((ct) => (
                    <option key={ct.id || ct.name} value={ct.name}>
                      {ct.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* FIELD 5: Language * */}
              <div>
                <label htmlFor="submit-language" className={labelClass}>5. Language *</label>
                <select
                  id="submit-language"
                  required
                  value={form.language}
                  onChange={(e) => update("language", e.target.value)}
                  className={`${inputClass} cursor-pointer`}
                >
                  {languages.map((l) => (
                    <option key={l.id || l.name} value={l.name}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 2: COMMUNITY DETAILS */}
        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-border/60 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                02
              </span>
              <div>
                <h2 className="text-base font-extrabold text-foreground uppercase tracking-wide">
                  SECTION 2: COMMUNITY DETAILS
                </h2>
                <p className="text-xs text-muted-foreground">Description, search tags, and group logo</p>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            {/* FIELD 6: Description * */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className={labelClass}>6. Description *</label>
                <span
                  className={`text-xs font-bold ${
                    form.description.length > groupLimits.descriptionMaxLength
                      ? "text-destructive"
                      : form.description.length < groupLimits.descriptionMinLength
                      ? "text-amber-500"
                      : "text-muted-foreground"
                  }`}
                >
                  {form.description.length} / {groupLimits.descriptionMaxLength} Characters
                </span>
              </div>
              <textarea
                required
                rows={4}
                value={form.description}
                onChange={(e) => update("description", e.target.value)}
                maxLength={groupLimits.descriptionMaxLength}
                className={`${inputClass} resize-none`}
                placeholder="Describe what your community is about, rules, and benefits for new members..."
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                Minimum {groupLimits.descriptionMinLength} characters, Maximum {groupLimits.descriptionMaxLength} characters.
              </p>
            </div>

            {/* FIELD 7: Tags * */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className={labelClass}>7. Tags *</label>
                <span
                  className={`text-xs font-bold ${
                    tagStats.count > groupLimits.maxTags || (tagValidation && !tagValidation.valid)
                      ? "text-destructive"
                      : "text-muted-foreground"
                  }`}
                >
                  {tagStats.count} / {groupLimits.maxTags} Tags ({tagStats.remaining} remaining)
                </span>
              </div>
              <input
                required
                value={form.tagsInput}
                onChange={(e) => update("tagsInput", e.target.value)}
                className={`${inputClass} ${
                  tagValidation && !tagValidation.valid ? "border-destructive focus:ring-destructive" : ""
                }`}
                placeholder="jobs, electrician, whatsapp, cg, room rent"
              />
              {tagValidation && !tagValidation.valid ? (
                <p className="text-xs font-medium text-destructive mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {tagValidation.error}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground mt-1">
                  Up to {groupLimits.maxTags} comma-separated tags (max {MAX_TAG_LENGTH} characters per tag, no empty or duplicate tags).
                </p>
              )}
            </div>

            {/* FIELD 8: Group Logo */}
            <div>
              <label className={labelClass}>
                8. Group Logo {groupLimits.requireGroupLogo ? "*" : "(Optional)"}
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="url"
                  required={groupLimits.requireGroupLogo && !pendingLogoFile}
                  value={form.logoUrl}
                  onChange={(e) => {
                    if (e.target.value && pendingLogoFile) clearPendingLogo();
                    update("logoUrl", e.target.value);
                  }}
                  className={inputClass}
                  placeholder="https://yourdomain.com/logo.png"
                />
                <label className="px-4 py-3 bg-primary text-primary-foreground text-xs font-bold rounded-xl cursor-pointer hover:bg-primary/90 transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap flex-shrink-0 min-h-[44px]">
                  {logoUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
                  {logoUploading ? "Uploading..." : pendingLogoFile ? "Change Logo" : "Choose Logo"}
                  <input
                    type="file"
                    accept="image/jpeg,image/jpg,image/png,image/webp"
                    onChange={handleLogoFileUpload}
                    disabled={logoUploading || submitting}
                    className="hidden"
                  />
                </label>
              </div>
              {(pendingLogoPreview || form.logoUrl.trim()) && (
                <div className="mt-2.5 flex items-center gap-3 p-2.5 rounded-xl border border-border bg-muted/30">
                  <img
                    src={pendingLogoPreview || form.logoUrl.trim()}
                    alt="Selected group logo preview"
                    className="w-12 h-12 rounded-xl object-cover border border-border flex-shrink-0"
                  />
                  <div className="text-xs min-w-0 flex-1">
                    <p className="font-semibold text-foreground truncate">
                      {pendingLogoFile ? pendingLogoFile.name : "External logo URL preview"}
                    </p>
                    <p className="text-muted-foreground">
                      {pendingLogoFile
                        ? `${Math.round(pendingLogoFile.size / 1024)} KB • Uploads on final submit`
                        : "Ready for submission"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      clearPendingLogo();
                      update("logoUrl", "");
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/10 rounded-lg transition"
                  >
                    Remove
                  </button>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground mt-1">
                Paste an image URL or choose JPG/PNG/WEBP (max 2MB; uploaded securely via Cloudinary when you submit).{" "}
                {groupLimits.requireGroupLogo
                  ? "A group logo is required."
                  : `Otherwise, LinkCloud shows the official ${form.platform} icon.`}
              </p>
            </div>
          </div>
        </div>

        {/* SECTION 3: LOCATION */}
        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-border/60 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                03
              </span>
              <div>
                <h2 className="text-base font-extrabold text-foreground uppercase tracking-wide">
                  SECTION 3: LOCATION
                </h2>
                <p className="text-xs text-muted-foreground">Geographic location targeting in India</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {/* FIELD 9: State * */}
            <div>
              <label htmlFor="submit-state" className={labelClass}>9. State *</label>
              <select
                id="submit-state"
                required
                value={form.state}
                onChange={(e) => {
                  setForm((f) => ({ ...f, state: e.target.value, district: "", city: "" }));
                }}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="">Select State</option>
                {states.map((s) => (
                  <option key={s.id} value={s.name}>
                    {isLocationOptionDisabled(s) ? `${s.name} (Disabled)` : s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* FIELD 10: District * */}
            <div>
              <label htmlFor="submit-district" className={labelClass}>10. District *</label>
              <select
                id="submit-district"
                required
                value={form.district}
                onChange={(e) => setForm((f) => ({ ...f, district: e.target.value, city: "" }))}
                disabled={!form.state || districts.length === 0}
                className={`${inputClass} cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                <option value="">{form.state ? "Select District" : "Select State First"}</option>
                {districts.map((d) => (
                  <option key={d.id} value={d.name}>
                    {isLocationOptionDisabled(d) ? `${d.name} (Disabled)` : d.name}
                  </option>
                ))}
              </select>
            </div>

            {/* FIELD 11: City * */}
            <div>
              <label htmlFor="submit-city" className={labelClass}>11. City *</label>
              {cities.length > 0 ? (
                <select
                  id="submit-city"
                  required
                  value={form.city}
                  disabled={!form.state || !form.district}
                  onChange={(e) => update("city", e.target.value)}
                  className={`${inputClass} cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  <option value="">{form.district ? "Select City" : "Select District First"}</option>
                  {cities.map((c) => (
                    <option key={c.id} value={c.name}>
                      {isLocationOptionDisabled(c) ? `${c.name} (Disabled)` : c.name}
                    </option>
                  ))}
                  {form.city && !cities.some((c) => c.name === form.city) && (
                    <option value={form.city}>{form.city}</option>
                  )}
                </select>
              ) : (
                <input
                  id="submit-city"
                  required
                  disabled={!form.state || !form.district}
                  value={form.city}
                  onChange={(e) => update("city", e.target.value)}
                  className={`${inputClass} disabled:opacity-50 disabled:cursor-not-allowed`}
                  placeholder={form.district ? "e.g. Mumbai, Bengaluru, Jaipur" : "Select District First"}
                />
              )}
              <CityRequestInline
                state={form.state}
                district={form.district}
                currentCity={form.city}
                onApplyCity={(name) => update("city", name)}
              />
            </div>
          </div>
        </div>

        {/* SECTION 4: ADDITIONAL INFORMATION */}
        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-border/60 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                04
              </span>
              <div>
                <h2 className="text-base font-extrabold text-foreground uppercase tracking-wide">
                  SECTION 4: ADDITIONAL INFORMATION
                </h2>
                <p className="text-xs text-muted-foreground">Community guidelines and membership prerequisites</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {/* FIELD 12: Rules (Optional) */}
            <div className="sm:col-span-2">
              <div className="flex justify-between items-center mb-1.5">
                <label className={labelClass}>12. Rules (Optional)</label>
                <span className="text-xs font-semibold text-muted-foreground">
                  {form.rules.length} / {groupLimits.rulesMaxLength}
                </span>
              </div>
              <textarea
                rows={3}
                value={form.rules}
                onChange={(e) => update("rules", e.target.value)}
                maxLength={groupLimits.rulesMaxLength}
                className={`${inputClass} resize-none`}
                placeholder={`No Spam\nRespect Members\nHindi/English Only`}
              />
            </div>

            {/* FIELD 13: Minimum Age (Optional) */}
            <div>
              <label htmlFor="submit-minimum-age" className={labelClass}>13. Minimum Age (Optional)</label>
              <select
                id="submit-minimum-age"
                value={form.minimumAge}
                onChange={(e) => update("minimumAge", e.target.value)}
                className={`${inputClass} cursor-pointer`}
              >
                {AGE_OPTIONS.map((age) => (
                  <option key={age} value={age}>
                    {age}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* SECTION 5: COMMUNITY LINK */}
        <div className="bg-card border border-primary/30 bg-primary/5 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-primary/20 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center">
                05
              </span>
              <div>
                <h2 className="text-base font-extrabold text-foreground uppercase tracking-wide">
                  SECTION 5: COMMUNITY LINK
                </h2>
                <p className="text-xs text-muted-foreground">Official URL with smart validation</p>
              </div>
            </div>
          </div>

          {/* FIELD 14: Invite Link * */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className={labelClass}>14. Invite Link * ({form.platform})</label>
              <span className="text-[10px] text-primary font-bold flex items-center gap-1">
                <PlatformIcon platform={form.platform} className="w-3.5 h-3.5" /> Smart Link Validation
              </span>
            </div>

            <input
              required
              type="url"
              value={form.joinUrl}
              onChange={(e) => update("joinUrl", e.target.value)}
              placeholder={linkHints.placeholder}
              className={inputClass}
            />
            <p className="text-xs text-muted-foreground">
              {linkHints.hint}
            </p>
          </div>
        </div>

        {/* SECTION 6: CONFIRMATION */}
        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-border/60 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                06
              </span>
              <div>
                <h2 className="text-base font-extrabold text-foreground uppercase tracking-wide">
                  SECTION 6: CONFIRMATION
                </h2>
                <p className="text-xs text-muted-foreground">Required owner verification & guidelines agreement</p>
              </div>
            </div>
          </div>

          {/* FIELD 15: Terms & Conditions * */}
          <div className="p-5 bg-muted/30 border border-border rounded-2xl space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                required
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                className="w-4 h-4 rounded text-primary focus:ring-primary mt-0.5 cursor-pointer accent-primary"
              />
              <div className="space-y-1.5 text-xs text-foreground font-medium leading-relaxed">
                <p className="font-bold text-sm text-foreground">15. Terms & Conditions *</p>
                <p className="text-muted-foreground font-medium">I confirm that:</p>
                <ul className="list-disc list-inside space-y-1 text-muted-foreground pl-1">
                  <li>I own or have permission to submit this community.</li>
                  <li>The invite link is valid.</li>
                  <li>The submitted information is accurate.</li>
                  <li>
                    I agree to the{" "}
                    <Link href="/terms" className="underline font-semibold text-primary hover:text-primary/80">
                      LinkCloud Terms
                    </Link>
                    ,{" "}
                    <Link href="/privacy" className="underline font-semibold text-primary hover:text-primary/80">
                      Privacy Policy
                    </Link>{" "}
                    and Community Guidelines.
                  </li>
                </ul>
              </div>
            </label>
          </div>

          {isVisitorFlow && turnstileConfig.enabled && turnstileStatus !== "unavailable" && (
            <div className="space-y-2 pt-1">
              <p className="text-xs font-semibold text-foreground">Verification Check *</p>
              <div ref={turnstileContainerRef} className="min-h-[65px]" />
              {turnstileErrorCode === "expired" && turnstileStatus !== "error" && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {mapTurnstileWidgetError("expired")}
                </p>
              )}
              {turnstileStatus === "error" && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2"
                >
                  <p className="text-foreground leading-relaxed">
                    {mapTurnstileWidgetError(turnstileErrorCode)}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={retryTurnstile}
                      className="px-3 py-1.5 rounded-lg bg-background border border-border font-semibold text-foreground hover:bg-muted transition"
                    >
                      Retry verification
                    </button>
                    <Link
                      href="/login?redirect=%2Fsubmit"
                      className="underline font-semibold text-primary"
                    >
                      Sign in to submit
                    </Link>
                  </div>
                </div>
              )}
            </div>
          )}
          {isVisitorFlow && (!turnstileConfig.enabled || turnstileStatus === "unavailable") && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
              <span className="text-foreground">
                {SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].message}
              </span>
              <Link
                href="/login?redirect=%2Fsubmit"
                className="px-3.5 py-2 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition whitespace-nowrap"
              >
                Sign In
              </Link>
            </div>
          )}
        </div>

        {/* SECTION 7: ACTIONS */}
        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-border/60 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary font-bold text-xs flex items-center justify-center">
                07
              </span>
              <div>
                <h2 className="text-base font-extrabold text-foreground uppercase tracking-wide">
                  SECTION 7: ACTIONS
                </h2>
                <p className="text-xs text-muted-foreground">Preview details & final submission</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
            <p className="text-xs text-muted-foreground">
              Review your community details before sending for review.
            </p>

            <button
              type="submit"
              disabled={
                !termsAccepted ||
                checkingDuplicates ||
                logoUploading ||
                (isVisitorFlow && (!turnstileConfig.enabled || turnstileStatus === "unavailable" || turnstileStatus === "error"))
              }
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-8 py-3.5 bg-primary text-primary-foreground font-extrabold rounded-2xl hover:bg-primary/90 transition shadow-lg shadow-primary/20 disabled:opacity-50"
            >
              {checkingDuplicates ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
              {" "}Preview &amp; Confirm Submission
            </button>
          </div>
        </div>

        <p className="text-xs text-muted-foreground flex items-center gap-2 justify-center pt-2">
          <Shield className="w-3.5 h-3.5" />
          All submissions are reviewed by our team before going live.
        </p>
      </form>

      <GroupSubmissionPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        onConfirmSubmit={handleFinalSubmit}
        submitting={submitting}
        submitStage={submitStage}
        termsAccepted={termsAccepted}
        onTermsChange={setTermsAccepted}
        name={form.name}
        tagline={form.tagline}
        platform={form.platform}
        categoryName={categories.find((c) => c.id === form.categoryId)?.name}
        contentType={form.contentType}
        description={form.description}
        rules={form.rules}
        locationLabel={formatLocation(
          { city: form.city, district: form.district, state: form.state },
          { fallback: "All India" }
        )}
        language={form.language}
        minimumAge={form.minimumAge}
        joinUrl={form.joinUrl}
        logoSrc={pendingLogoPreview || form.logoUrl}
        subtitle="Please verify your community information before final submission."
        submitLabel="Submit for review"
      />

      <ModalShell
        open={sessionExpiredOpen}
        onClose={() => setSessionExpiredOpen(false)}
        closeLabel="Close session expired dialog"
        maxWidthClass="max-w-md"
        title="Sign in to finish submitting"
        description="Your session expired, so we saved your form draft in this browser tab. Sign back in to restore your details and submit for review."
        bodyClassName="p-5 text-xs text-muted-foreground leading-relaxed"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setSessionExpiredOpen(false)}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-muted text-foreground text-xs font-semibold hover:bg-muted/80 transition"
            >
              Keep Editing Draft
            </button>
            <Link
              href="/login?redirect=%2Fsubmit"
              className="min-h-[40px] px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition inline-flex items-center"
            >
              Sign In &amp; Resume
            </Link>
          </div>
        }
      >
        <p>
          Draft content is kept safely in temporary tab storage for up to 24 hours and is automatically cleared after your community is submitted for review.
        </p>
      </ModalShell>
    </div>
  );
}
