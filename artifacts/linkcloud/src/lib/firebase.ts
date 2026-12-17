import { initializeApp, getApps, setLogLevel, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  initializeAuth,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  RecaptchaVerifier,
  type Auth,
} from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  setLogLevel as setFirestoreLogLevel,
  memoryLocalCache,
  memoryLruGarbageCollector,
  type Firestore,
} from "firebase/firestore";

// Suppress internal transport-level WebChannel reconnect warnings while preserving real error logging
setLogLevel("silent");
try {
  setFirestoreLogLevel("silent");
} catch {}

export interface ClientFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  messagingSenderId?: string;
  appId?: string;
}

declare global {
  interface Window {
    recaptchaVerifier?: RecaptchaVerifier;
    /** Local-only test hook (strictly ignored outside localhost / 127.0.0.1). */
    __LINKCLOUD_TEST_FIREBASE_CONFIG__?: Partial<ClientFirebaseConfig>;
  }
}

function isLocalLoopbackHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = String(window.location?.hostname || "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

function cleanEnvValue(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed === "undefined" ||
    trimmed === "null" ||
    trimmed.includes("YOUR_") ||
    trimmed.includes("REPLACE_ME") ||
    trimmed.includes("Dummy")
  ) {
    return "";
  }
  return trimmed;
}

export const REQUIRED_FIREBASE_ENV_KEYS = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
] as const;

function resolveFirebaseConfig(): {
  config: ClientFirebaseConfig | null;
  missingKeys: string[];
  source: "env" | "local-test" | "missing";
} {
  const testOverride =
    isLocalLoopbackHost() &&
    typeof window !== "undefined" &&
    window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ &&
    typeof window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ === "object"
      ? window.__LINKCLOUD_TEST_FIREBASE_CONFIG__
      : null;

  if (testOverride) {
    const apiKey = cleanEnvValue(testOverride.apiKey);
    const authDomain = cleanEnvValue(testOverride.authDomain);
    const projectId = cleanEnvValue(testOverride.projectId);
    if (apiKey.length >= 10 && authDomain && projectId) {
      return {
        config: {
          apiKey,
          authDomain,
          projectId,
          messagingSenderId: cleanEnvValue(testOverride.messagingSenderId) || undefined,
          appId: cleanEnvValue(testOverride.appId) || undefined,
        },
        missingKeys: [],
        source: "local-test",
      };
    }
  }

  const env = (import.meta as any).env || {};
  const apiKey = cleanEnvValue(env.VITE_FIREBASE_API_KEY);
  const authDomain = cleanEnvValue(env.VITE_FIREBASE_AUTH_DOMAIN);
  const projectId = cleanEnvValue(env.VITE_FIREBASE_PROJECT_ID);
  const messagingSenderId = cleanEnvValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID);
  const appId = cleanEnvValue(env.VITE_FIREBASE_APP_ID);

  const missingKeys: string[] = [];
  if (apiKey.length < 10) missingKeys.push("VITE_FIREBASE_API_KEY");
  if (!authDomain) missingKeys.push("VITE_FIREBASE_AUTH_DOMAIN");
  if (!projectId) missingKeys.push("VITE_FIREBASE_PROJECT_ID");

  if (missingKeys.length > 0) {
    return { config: null, missingKeys, source: "missing" };
  }

  // Firebase Storage is intentionally omitted (LinkCloud uses Cloudinary exclusively on Spark Rs 0 plan).
  return {
    config: {
      apiKey,
      authDomain,
      projectId,
      ...(messagingSenderId ? { messagingSenderId } : {}),
      ...(appId ? { appId } : {}),
    },
    missingKeys: [],
    source: "env",
  };
}

const resolved = resolveFirebaseConfig();

export const missingFirebaseEnvKeys: readonly string[] = resolved.missingKeys;
export const isFirebaseConfigured: boolean = resolved.config !== null;
export const firebaseConfigSource: "env" | "local-test" | "missing" = resolved.source;
export const firebaseConfigError: string | null = resolved.config
  ? null
  : `Missing required Firebase environment variables: ${resolved.missingKeys.join(", ")}. Set them in Cloudflare Pages environment settings and rebuild.`;

export function getConfiguredFirebaseAuthDomain(): string {
  return resolved.config?.authDomain || "";
}

let app: FirebaseApp = {} as FirebaseApp;
let auth: Auth = {} as Auth;
let db: Firestore = {} as Firestore;

if (!resolved.config) {
  console.error(`[Firebase] ${firebaseConfigError}`);
} else {
  const isNewApp = getApps().length === 0;
  try {
    app = isNewApp ? initializeApp(resolved.config) : getApps()[0];

    // Initialize Auth using localStorage & inMemory persistence explicitly (avoiding IndexedDB closing/hidden in iframe)
    if (isNewApp) {
      try {
        auth = initializeAuth(app, {
          persistence: [browserLocalPersistence, browserSessionPersistence, inMemoryPersistence],
          popupRedirectResolver: browserPopupRedirectResolver,
        });
      } catch {
        auth = getAuth(app);
      }
    } else {
      try {
        auth = getAuth(app);
      } catch {
        auth = initializeAuth(app, {
          persistence: [browserLocalPersistence, browserSessionPersistence, inMemoryPersistence],
          popupRedirectResolver: browserPopupRedirectResolver,
        });
      }
    }

    try {
      db = initializeFirestore(app, {
        localCache: memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() }),
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      });
    } catch {
      db = getFirestore(app);
    }
  } catch (err) {
    console.error("[Firebase] Initialization failed:", err);
    app = (getApps()[0] || {}) as FirebaseApp;
    try {
      auth = getAuth(app);
    } catch {
      auth = {} as Auth;
    }
    try {
      db = getFirestore(app);
    } catch {
      db = {} as Firestore;
    }
  }
}

export { app, auth, db };

// Google Authentication Provider
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: "select_account",
});

// Invisible reCAPTCHA (Phone OTP)
export const setupRecaptcha = (containerId: string) => {
  if (window.recaptchaVerifier) {
    return window.recaptchaVerifier;
  }

  if (!auth || typeof auth !== "object" || !("app" in auth)) {
    console.warn("reCAPTCHA creation skipped: Firebase Auth not fully configured.");
    return null;
  }

  window.recaptchaVerifier = new RecaptchaVerifier(auth, containerId, {
    size: "invisible",
    callback: () => {},
    "expired-callback": () => {},
  });

  return window.recaptchaVerifier;
};

export default app;