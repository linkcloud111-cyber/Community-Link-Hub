/**
 * Client-side draft persistence for the /submit form using sessionStorage.
 * Stores form content ONLY (never passwords, auth tokens, Turnstile tokens, or File objects).
 * Expires automatically after 24 hours and is cleared immediately after successful submission.
 */

export const SUBMIT_DRAFT_STORAGE_KEY = "lc_submit_draft_v1" as const;
export const SUBMIT_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export interface SubmitDraftPayload {
  form: {
    name?: string;
    tagline?: string;
    platform?: string;
    categoryId?: string;
    contentType?: string;
    language?: string;
    description?: string;
    tagsInput?: string;
    logoUrl?: string;
    state?: string;
    district?: string;
    city?: string;
    rules?: string;
    minimumAge?: string;
    joinUrl?: string;
  };
  submitterName?: string;
  submitterEmail?: string;
  termsAccepted?: boolean;
}

interface StoredSubmitDraft {
  v: 1;
  savedAt: number;
  data: SubmitDraftPayload;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function pickSafeFormFields(raw: unknown): SubmitDraftPayload["form"] {
  if (!raw || typeof raw !== "object") return {};
  const src = raw as Record<string, unknown>;
  const safe: SubmitDraftPayload["form"] = {};
  const keys = [
    "name",
    "tagline",
    "platform",
    "categoryId",
    "contentType",
    "language",
    "description",
    "tagsInput",
    "logoUrl",
    "state",
    "district",
    "city",
    "rules",
    "minimumAge",
    "joinUrl",
  ] as const;
  for (const k of keys) {
    if (typeof src[k] === "string") {
      safe[k] = (src[k] as string).slice(0, k === "description" || k === "rules" ? 4000 : 500);
    }
  }
  return safe;
}

export function saveSubmitDraft(
  payload: Partial<SubmitDraftPayload> & Record<string, unknown>,
  storage: StorageLike | null = getDefaultStorage(),
  nowMs: number = Date.now()
): boolean {
  if (!storage) return false;
  try {
    const clean: StoredSubmitDraft = {
      v: 1,
      savedAt: nowMs,
      data: {
        form: pickSafeFormFields(payload.form),
        ...(typeof payload.submitterName === "string"
          ? { submitterName: payload.submitterName.slice(0, 120) }
          : {}),
        ...(typeof payload.submitterEmail === "string"
          ? { submitterEmail: payload.submitterEmail.slice(0, 160) }
          : {}),
        ...(typeof payload.termsAccepted === "boolean"
          ? { termsAccepted: payload.termsAccepted }
          : {}),
      },
    };
    storage.setItem(SUBMIT_DRAFT_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function loadSubmitDraft(
  storage: StorageLike | null = getDefaultStorage(),
  nowMs: number = Date.now()
): SubmitDraftPayload | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SUBMIT_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSubmitDraft>;
    if (!parsed || parsed.v !== 1 || typeof parsed.savedAt !== "number" || !parsed.data) {
      storage.removeItem(SUBMIT_DRAFT_STORAGE_KEY);
      return null;
    }
    if (nowMs - parsed.savedAt > SUBMIT_DRAFT_TTL_MS || nowMs < parsed.savedAt - 60_000) {
      storage.removeItem(SUBMIT_DRAFT_STORAGE_KEY);
      return null;
    }
    return {
      form: pickSafeFormFields(parsed.data.form),
      submitterName:
        typeof parsed.data.submitterName === "string" ? parsed.data.submitterName : "",
      submitterEmail:
        typeof parsed.data.submitterEmail === "string" ? parsed.data.submitterEmail : "",
      termsAccepted: Boolean(parsed.data.termsAccepted),
    };
  } catch {
    try {
      storage.removeItem(SUBMIT_DRAFT_STORAGE_KEY);
    } catch {}
    return null;
  }
}

export function clearSubmitDraft(
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(SUBMIT_DRAFT_STORAGE_KEY);
  } catch {}
}
