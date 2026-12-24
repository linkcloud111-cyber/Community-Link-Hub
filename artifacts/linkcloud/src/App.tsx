import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import { Toaster } from '@/components/ui/sonner';
import { UpdateAvailableBanner } from '@/components/UpdateAvailableBanner';
import { toast } from 'sonner';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { TaxonomyProvider } from '@/contexts/TaxonomyContext';
import { LocationProvider, useLocation as useAppLocation } from '@/contexts/LocationContext';
import { SiteSettingsProvider, useSiteSettings } from '@/contexts/SiteSettingsContext';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { logout } from '@/lib/auth';
import {
  auth,
  firebaseConfigError,
  isFirebaseConfigured,
  missingFirebaseEnvKeys,
} from '@/lib/firebase';
import { Loader2, AlertTriangle, RefreshCw, Wrench, ShieldAlert } from 'lucide-react';
import React, { lazy, Suspense, Component, type ReactNode } from 'react';

import AppChrome from '@/components/app-chrome';
import Footer from '@/components/footer';
import { useGlobalSEO } from '@/lib/page-meta';
import { resetAllScrollLocks } from '@/lib/scroll-lock';

// Core direct imports only for immediate landing & fallback; secondary routes are lazy-loaded to keep index <500 kB
import Home from '@/pages/home';
import NotFound from '@/pages/not-found';

// Helper for resilient lazy loading with auto-retry and stale-chunk reload recovery
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(() =>
    factory().catch((error) => {
      console.error('Dynamic import failed, retrying once...', error);
      return new Promise<{ default: T }>((resolve, reject) => {
        setTimeout(() => {
          factory()
            .then((mod) => {
              try {
                sessionStorage.removeItem('lc_chunk_reload_attempted');
              } catch {}
              resolve(mod);
            })
            .catch((retryError) => {
              const msg = String(retryError?.message || retryError || '');
              const isChunkError =
                msg.includes('Failed to fetch dynamically imported module') ||
                msg.includes('Importing a module script failed') ||
                msg.includes('Loading chunk');
              if (isChunkError && typeof window !== 'undefined') {
                try {
                  const alreadyReloaded = sessionStorage.getItem('lc_chunk_reload_attempted');
                  if (!alreadyReloaded) {
                    sessionStorage.setItem('lc_chunk_reload_attempted', '1');
                    window.location.reload();
                    return;
                  }
                } catch {}
              }
              reject(retryError);
            });
        }, 600);
      });
    })
  );
}

// Primary directory & authentication routes (lazy-loaded with retry)
const GroupsPage = lazyWithRetry(() => import('@/pages/groups'));
const DirectoryLanding = lazyWithRetry(() => import('@/pages/directory-landing'));
const GroupDetail = lazyWithRetry(() => import('@/pages/group-detail'));
const Login = lazyWithRetry(() => import('@/pages/login'));
const Register = lazyWithRetry(() => import('@/pages/register'));
const VerifyEmail = lazyWithRetry(() => import('@/pages/verify-email'));
const AcctMgmtPage = lazyWithRetry(() => import('@/pages/acctmgmt'));
const EmailActionPage = lazyWithRetry(() => import('@/pages/email-action'));
const VerifyHandlerPage = lazyWithRetry(() => import('@/pages/verify-handler'));
const Dashboard = lazyWithRetry(() => import('@/pages/dashboard'));

// User Dashboard secondary pages
const PublicSubmitPage = lazyWithRetry(() => import('@/pages/submit'));
const DashboardSubmit = lazyWithRetry(() => import('@/pages/dashboard-submit'));
const DashboardEdit = lazyWithRetry(() => import('@/pages/dashboard-edit'));

// Webmaster Admin Pages
const WebmasterLogin = lazyWithRetry(() => import('@/pages/webmaster-login'));
const AdminOverview = lazyWithRetry(() => import('@/pages/admin-overview'));
const AdminGroups = lazyWithRetry(() => import('@/pages/admin-groups'));
const AdminUsers = lazyWithRetry(() => import('@/pages/admin-users'));
const AdminCategories = lazyWithRetry(() => import('@/pages/admin-categories'));
const AdminLocations = lazyWithRetry(() => import('@/pages/admin-locations'));
const AdminReports = lazyWithRetry(() => import('@/pages/admin-reports'));
const AdminContacts = lazyWithRetry(() => import('@/pages/admin-contacts'));
const AdminNotifications = lazyWithRetry(() => import('@/pages/admin-notifications'));
const AdminSettings = lazyWithRetry(() => import('@/pages/admin-settings'));

// Information Pages
const AboutPage = lazyWithRetry(() => import('@/pages/about'));
const FAQPage = lazyWithRetry(() => import('@/pages/faq'));
const HelpPage = lazyWithRetry(() => import('@/pages/help'));
const PrivacyPage = lazyWithRetry(() => import('@/pages/privacy'));
const TermsPage = lazyWithRetry(() => import('@/pages/terms'));
const DMCAPage = lazyWithRetry(() => import('@/pages/dmca'));
const ContactPage = lazyWithRetry(() => import('@/pages/contact'));
const ComplaintPage = lazyWithRetry(() => import('@/pages/complaint'));
const DisclaimerPage = lazyWithRetry(() => import('@/pages/disclaimer'));

// Error boundary to catch any runtime or chunk loading issues gracefully
class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Route caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
          <div className="w-14 h-14 rounded-2xl bg-rose-100 dark:bg-rose-950/60 flex items-center justify-center text-rose-600 mb-4 shadow-inner">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
            Something unexpected occurred
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mb-6">
            We encountered a temporary loading issue. Please reload the view to continue.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
              }}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-border bg-card text-foreground font-semibold hover:bg-muted transition"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.reload();
              }}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition shadow-sm"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Static route wrapper components to prevent component remounting loops in wouter
const CategoryLandingPage = () => <DirectoryLanding kind="category" />;
const PlatformLandingPage = () => <DirectoryLanding kind="platform" />;
const StateLandingPage = () => <DirectoryLanding kind="state" />;
const DistrictLandingPage = () => <DirectoryLanding kind="district" />;
const ProtectedDashboard = () => <ProtectedRoute component={Dashboard} allowBoth />;
const ProtectedDashboardSubmit = () => <ProtectedRoute component={DashboardSubmit} allowBoth />;
const ProtectedDashboardEdit = () => <ProtectedRoute component={DashboardEdit} allowBoth />;

const ProtectedWebmasterOverview = () => <ProtectedRoute component={AdminOverview} webmasterOnly />;
const ProtectedWebmasterGroups = () => <ProtectedRoute component={AdminGroups} webmasterOnly />;
const ProtectedWebmasterUsers = () => <ProtectedRoute component={AdminUsers} webmasterOnly />;
const ProtectedWebmasterCategories = () => <ProtectedRoute component={AdminCategories} webmasterOnly />;
const ProtectedWebmasterLocations = () => <ProtectedRoute component={AdminLocations} webmasterOnly />;
const ProtectedWebmasterReports = () => <ProtectedRoute component={AdminReports} webmasterOnly />;
const ProtectedWebmasterContacts = () => <ProtectedRoute component={AdminContacts} webmasterOnly />;
const ProtectedWebmasterNotifications = () => <ProtectedRoute component={AdminNotifications} webmasterOnly />;
const ProtectedWebmasterSettings = () => <ProtectedRoute component={AdminSettings} webmasterOnly />;
const ProtectedWebmasterSecurity = () => <ProtectedRoute component={AdminSettings} webmasterOnly />;
const ProtectedWebmasterChangePassword = () => <ProtectedRoute component={AdminSettings} webmasterOnly />;
const ProtectedWebmasterMyGroups = () => <ProtectedRoute component={Dashboard} webmasterOnly />;

const queryClient = new QueryClient();

function BlockedAccountScreen({
  restriction,
  onLogout,
}: {
  restriction: { status: "suspended" | "banned" | "deleted" | "locked"; reason: string; suspendedUntil?: string | number | null };
  onLogout: () => void;
}) {
  const { settings } = useSiteSettings();
  const appealEmail =
    (settings?.showSupportEmail !== false && settings?.supportEmail?.trim()) ||
    (settings?.showContactEmail !== false && settings?.officialContactEmail?.trim()) ||
    "";

  const statusLabel =
    restriction.status === "banned"
      ? "Permanently Banned"
      : restriction.status === "suspended"
      ? "Account Suspended"
      : restriction.status === "locked"
      ? "Account Temporarily Locked"
      : "Account Deleted";

  const untilLabel = restriction.suspendedUntil
    ? (() => {
        try {
          const d = new Date(restriction.suspendedUntil);
          return Number.isNaN(d.getTime()) ? String(restriction.suspendedUntil) : d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
        } catch {
          return String(restriction.suspendedUntil);
        }
      })()
    : "Indefinite";

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-rose-500/30 bg-card p-6 sm:p-8 shadow-xl space-y-5 text-center">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center border border-rose-500/20">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <div className="space-y-1.5">
          <span className="inline-block px-3 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider bg-rose-500/10 text-rose-600 dark:text-rose-400">
            {statusLabel}
          </span>
          <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">
            Access Restricted
          </h1>
        </div>
        <div className="rounded-xl bg-muted/40 border border-border p-4 text-left space-y-2.5 text-sm">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
              Reason
            </span>
            <p className="text-foreground font-medium mt-0.5">{restriction.reason}</p>
          </div>
          {restriction.status !== "deleted" && (
            <div className="pt-2 border-t border-border/60 flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-semibold uppercase tracking-wider">Effective Until</span>
              <span className="font-mono font-semibold text-foreground">{untilLabel}</span>
            </div>
          )}
          {appealEmail && (
            <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground font-semibold uppercase tracking-wider">Appeal Contact</span>
              <a href={`mailto:${appealEmail}`} className="font-semibold text-primary hover:underline truncate">
                {appealEmail}
              </a>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[44px] rounded-xl bg-foreground text-background font-semibold text-sm hover:opacity-90 transition cursor-pointer"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
}

const ProtectedRoute = ({
  component: Component,
  webmasterOnly = false,
  allowBoth = false,
}: {
  component: React.ComponentType;
  webmasterOnly?: boolean;
  allowBoth?: boolean;
}) => {
  const { user, profile, isWebmaster, loading, restrictedAccount, clearRestrictedAccount, logout: contextLogout, isSessionHandoff } = useAuth();
  const [, setLocation] = useLocation();

  const activeAuthUser = user || auth.currentUser;
  const isGoogleAccount = Boolean(
    activeAuthUser?.providerData?.some((p) => p.providerId === "google.com")
  );
  const isPhoneOtpAccount = Boolean(
    !activeAuthUser?.email &&
      !profile?.email &&
      (profile?.phoneVerified || activeAuthUser?.phoneNumber)
  );

  const isEmailVerified = Boolean(
    user?.emailVerified ||
    auth.currentUser?.emailVerified ||
    profile?.emailVerified ||
    isGoogleAccount ||
    isPhoneOtpAccount ||
    isWebmaster ||
    isSessionHandoff
  );

  const profileRestricted =
    profile && (profile.status === "suspended" || profile.status === "banned" || profile.status === "deleted" || profile.suspended || profile.banned)
      ? {
          status: (profile.status === "banned" || profile.banned ? "banned" : profile.status === "deleted" ? "deleted" : "suspended") as "suspended" | "banned" | "deleted",
          reason: profile.moderationReason || profile.suspensionReason || profile.banReason || "Your account has been restricted by the Webmaster.",
          suspendedUntil: profile.suspendedUntil ? String(profile.suspendedUntil) : null,
        }
      : null;

  const activeRestriction = restrictedAccount || profileRestricted;

  React.useEffect(() => {
    if (!loading && !isSessionHandoff && !activeRestriction) {
      if (!user && !auth.currentUser) {
        if (webmasterOnly) {
          setLocation('/webmaster/login');
        } else {
          setLocation('/login');
        }
      } else if (webmasterOnly && !isWebmaster) {
        if (profile) {
          setLocation('/login');
        }
      } else if (!webmasterOnly && !allowBoth && isWebmaster) {
        setLocation('/webmaster/dashboard');
      } else if (!isEmailVerified && !isWebmaster) {
        setLocation('/verify-email');
      }
    }
  }, [user, profile, isWebmaster, loading, activeRestriction, isSessionHandoff, webmasterOnly, allowBoth, isEmailVerified, setLocation]);

  if (loading || isSessionHandoff) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (activeRestriction) {
    return (
      <BlockedAccountScreen
        restriction={activeRestriction}
        onLogout={() => {
          clearRestrictedAccount();
          void contextLogout().finally(() => {
            setLocation(webmasterOnly ? '/webmaster/login' : '/login');
          });
        }}
      />
    );
  }

  if ((!user && !auth.currentUser) || (!isEmailVerified && !isWebmaster)) return null;
  if (webmasterOnly && !isWebmaster) return null;
  if (!webmasterOnly && !allowBoth && isWebmaster) return null;

  return <Component />;
};

const ADMIN_SHELL_PATHS = new Set([
  '/webmaster',
  '/webmaster/dashboard',
  '/webmaster/groups',
  '/webmaster/submissions',
  '/webmaster/users',
  '/webmaster/categories',
  '/webmaster/taxonomy',
  '/webmaster/locations',
  '/webmaster/reports',
  '/webmaster/links',
  '/webmaster/contacts',
  '/webmaster/complaints',
  '/webmaster/grievances',
  '/webmaster/notifications',
  '/webmaster/settings',
  '/webmaster/announcements',
  '/webmaster/security',
  '/webmaster/change-password',
  '/webmaster/my-groups',
  '/admin',
  '/admin/dashboard',
  '/admin/groups',
  '/admin/users',
  '/admin/categories',
  '/admin/locations',
  '/admin/reports',
  '/admin/contacts',
  '/admin/notifications',
  '/admin/settings',
  '/admin/security',
]);

function Router() {
  useGlobalSEO();
  const [location] = useLocation();
  const { settings } = useSiteSettings();
  const { isWebmaster } = useAuth();
  const { ensureDistrictsAndCitiesLoaded } = useAppLocation();

  const normalizedLocation = location.length > 1 ? location.replace(/\/+$/, '') : location;

  React.useEffect(() => {
    resetAllScrollLocks();
    if (normalizedLocation !== '/') {
      void ensureDistrictsAndCitiesLoaded();
    }
  }, [normalizedLocation, ensureDistrictsAndCitiesLoaded]);
  const isAdminShellRoute = ADMIN_SHELL_PATHS.has(normalizedLocation);

  const isMaintenanceBypassRoute =
    location === '/webmaster/login' ||
    location.startsWith('/webmaster') ||
    location.startsWith('/admin') ||
    location === '/acctmgmt' ||
    location === '/verify-handler' ||
    location === '/email-action';

  const showGlobalMaintenance = Boolean(
    settings?.maintenanceMode && !isWebmaster && !isMaintenanceBypassRoute
  );

  const routeContent = showGlobalMaintenance ? (
    <div className="min-h-[70vh] flex flex-col items-center justify-center text-center p-6 space-y-6">
      <div className="w-20 h-20 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center border border-amber-500/20 shadow-xl">
        <Wrench className="w-10 h-10 animate-bounce motion-reduce:animate-none" />
      </div>
      <div className="max-w-md space-y-2">
        <h1 className="text-3xl font-extrabold text-foreground">Under Maintenance</h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {settings?.maintenanceMessage?.trim() ||
            "LinkCloud is currently undergoing scheduled system upgrades and database optimization. We will be back online shortly!"}
        </p>
      </div>
      <div className="pt-4 flex items-center gap-2 text-xs font-mono text-muted-foreground bg-muted/30 px-4 py-2 rounded-xl border border-border">
        <ShieldAlert className="w-4 h-4 text-amber-500" /> Directory access is temporarily paused during maintenance
      </div>
    </div>
  ) : (
    <RouteErrorBoundary key={normalizedLocation}>
      <Suspense
        fallback={
          <div className="min-h-[50vh] flex items-center justify-center">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        }
      >
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/groups" component={GroupsPage} />
          <Route path="/category/:slug" component={CategoryLandingPage} />
          <Route path="/platform/:slug" component={PlatformLandingPage} />
          <Route path="/state/:slug" component={StateLandingPage} />
          <Route path="/district/:slug" component={DistrictLandingPage} />
          <Route path="/groups/:id" component={GroupDetail} />
          <Route path="/login" component={Login} />
          <Route path="/register" component={Register} />
          <Route path="/verify-email" component={VerifyEmail} />
          <Route path="/acctmgmt" component={AcctMgmtPage} />
          <Route path="/email-action" component={EmailActionPage} />
          <Route path="/verify-handler" component={VerifyHandlerPage} />
          
          <Route path="/about" component={AboutPage} />
          <Route path="/faq" component={FAQPage} />
          <Route path="/help" component={HelpPage} />
          <Route path="/privacy" component={PrivacyPage} />
          <Route path="/terms" component={TermsPage} />
          <Route path="/dmca" component={DMCAPage} />
          <Route path="/disclaimer" component={DisclaimerPage} />
          <Route path="/contact" component={ContactPage} />
          <Route path="/complaint" component={ComplaintPage} />

          <Route path="/submit" component={PublicSubmitPage} />
          <Route path="/dashboard" component={ProtectedDashboard} />
          <Route path="/dashboard/groups" component={ProtectedDashboard} />
          <Route path="/dashboard/saved" component={ProtectedDashboard} />
          <Route path="/dashboard/profile" component={ProtectedDashboard} />
          <Route path="/dashboard/settings" component={ProtectedDashboard} />
          <Route path="/dashboard/security" component={ProtectedDashboard} />
          <Route path="/dashboard/notifications" component={ProtectedDashboard} />
          <Route path="/dashboard/messages" component={ProtectedDashboard} />
          <Route path="/dashboard/activity" component={ProtectedDashboard} />
          <Route path="/dashboard/help" component={ProtectedDashboard} />
          <Route path="/dashboard/complaint" component={ProtectedDashboard} />
          <Route path="/my-groups" component={ProtectedDashboard} />
          <Route path="/profile" component={ProtectedDashboard} />
          <Route path="/settings" component={ProtectedDashboard} />
          <Route path="/submitted-groups" component={ProtectedDashboard} />
          <Route path="/my-submitted-groups" component={ProtectedDashboard} />
          <Route path="/my-profile" component={ProtectedDashboard} />
          <Route path="/profile-settings" component={ProtectedDashboard} />
          <Route path="/change-password" component={ProtectedDashboard} />
          <Route path="/account-security" component={ProtectedDashboard} />
          <Route path="/favorites" component={ProtectedDashboard} />
          <Route path="/notifications" component={ProtectedDashboard} />
          <Route path="/dashboard/submit" component={ProtectedDashboardSubmit} />
          <Route path="/dashboard/edit/:id" component={ProtectedDashboardEdit} />
          
          {/* Single Webmaster Protected Routes */}
          <Route path="/webmaster/login" component={WebmasterLogin} />
          <Route path="/webmaster" component={ProtectedWebmasterOverview} />
          <Route path="/webmaster/dashboard" component={ProtectedWebmasterOverview} />
          <Route path="/webmaster/groups" component={ProtectedWebmasterGroups} />
          <Route path="/webmaster/submissions" component={ProtectedWebmasterGroups} />
          <Route path="/webmaster/users" component={ProtectedWebmasterUsers} />
          <Route path="/webmaster/categories" component={ProtectedWebmasterCategories} />
          <Route path="/webmaster/taxonomy" component={ProtectedWebmasterCategories} />
          <Route path="/webmaster/locations" component={ProtectedWebmasterLocations} />
          <Route path="/webmaster/reports" component={ProtectedWebmasterReports} />
          <Route path="/webmaster/links" component={ProtectedWebmasterReports} />
          <Route path="/webmaster/contacts" component={ProtectedWebmasterContacts} />
          <Route path="/webmaster/complaints" component={ProtectedWebmasterContacts} />
          <Route path="/webmaster/grievances" component={ProtectedWebmasterContacts} />
          <Route path="/webmaster/notifications" component={ProtectedWebmasterNotifications} />
          <Route path="/webmaster/settings" component={ProtectedWebmasterSettings} />
          <Route path="/webmaster/announcements" component={ProtectedWebmasterSettings} />
          <Route path="/webmaster/security" component={ProtectedWebmasterSecurity} />
          <Route path="/webmaster/change-password" component={ProtectedWebmasterChangePassword} />
          <Route path="/webmaster/my-groups" component={ProtectedWebmasterMyGroups} />
          
          {/* Legacy Admin Aliases (Webmaster Protected) */}
          <Route path="/admin" component={ProtectedWebmasterOverview} />
          <Route path="/admin/dashboard" component={ProtectedWebmasterOverview} />
          <Route path="/admin/groups" component={ProtectedWebmasterGroups} />
          <Route path="/admin/users" component={ProtectedWebmasterUsers} />
          <Route path="/admin/categories" component={ProtectedWebmasterCategories} />
          <Route path="/admin/locations" component={ProtectedWebmasterLocations} />
          <Route path="/admin/reports" component={ProtectedWebmasterReports} />
          <Route path="/admin/contacts" component={ProtectedWebmasterContacts} />
          <Route path="/admin/notifications" component={ProtectedWebmasterNotifications} />
          <Route path="/admin/settings" component={ProtectedWebmasterSettings} />
          <Route path="/admin/security" component={ProtectedWebmasterSecurity} />
          
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </RouteErrorBoundary>
  );

  return (
    <div className="flex flex-col min-h-screen bg-background relative overflow-x-clip text-foreground">
      {/* Abstract Background Elements */}
      <div className="fixed inset-0 z-[-1] pointer-events-none">
        <div className="absolute top-0 left-1/4 w-[500px] h-[500px] bg-primary/20 rounded-full blur-[120px] mix-blend-screen opacity-50 dark:opacity-20 animate-pulse motion-reduce:animate-none duration-[10s]" />
        <div className="absolute bottom-0 right-1/4 w-[600px] h-[600px] bg-blue-500/20 rounded-full blur-[150px] mix-blend-screen opacity-50 dark:opacity-20" />
      </div>

      {isAdminShellRoute ? (
        <div className="flex-1 flex flex-col min-w-0">
          {routeContent}
        </div>
      ) : (
        <>
          <AppChrome />
          <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 py-3 sm:py-8 min-w-0 outline-none">
            {routeContent}
          </main>
          <Footer />
        </>
      )}
    </div>
  );
}

function ThemedApp() {
  const { effectiveTheme } = useSiteSettings();
  return (
    <LanguageProvider>
      <AuthProvider>
        <TaxonomyProvider>
          <LocationProvider>
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
              <Router />
            </WouterRouter>
            <Toaster theme={effectiveTheme} />
            <UpdateAvailableBanner />
          </LocationProvider>
        </TaxonomyProvider>
      </AuthProvider>
    </LanguageProvider>
  );
}

function MissingFirebaseConfigScreen() {
  return (
    <div
      role="alert"
      className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground p-6 text-center"
    >
      <div className="max-w-lg w-full rounded-2xl border border-border bg-card p-8 shadow-lg space-y-5">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center">
          <AlertTriangle className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight">Configuration Required</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {firebaseConfigError ||
              'Firebase client configuration is missing. Configure the required environment variables and rebuild before serving this site.'}
          </p>
        </div>
        {missingFirebaseEnvKeys.length > 0 && (
          <div className="rounded-xl border border-border bg-muted/40 p-4 text-left space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Missing variable names
            </p>
            <ul className="font-mono text-xs text-foreground space-y-1">
              {missingFirebaseEnvKeys.map((key) => (
                <li key={key}>{key}</li>
              ))}
            </ul>
          </div>
        )}
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition"
        >
          <RefreshCw className="w-4 h-4" />
          Reload Page
        </button>
      </div>
    </div>
  );
}

function App() {
  if (!isFirebaseConfigured) {
    return <MissingFirebaseConfigScreen />;
  }
  return (
    <QueryClientProvider client={queryClient}>
      <SiteSettingsProvider>
        <ThemedApp />
      </SiteSettingsProvider>
    </QueryClientProvider>
  );
}

export default App;
