import React, {useCallback, useEffect, useState} from 'react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import {api} from '../../lib/api';
import {consoleAuth} from '../../lib/firebase';
import {isPreviewDevEnvironment} from '../../lib/previewEnv';
import type {ConsoleCounts, HealthStatusResponse} from '../../types/console';

const ADMIN_EMAIL = 'ankit.iitv@gmail.com';

export interface ConsoleAuthState {
  user: User | null;
  authReady: boolean;
  hasRole: boolean;
  canAccess: boolean;
  isDev: boolean;
}

export function useConsoleAuth(): ConsoleAuthState {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [hasRole, setHasRole] = useState(false);
  const isDev = isPreviewDevEnvironment();

  const checkClaims = useCallback(async (u: User | null) => {
    if (!u) {
      setHasRole(false);
      return;
    }
    try {
      const tokenRes = await u.getIdTokenResult();
      const claims = tokenRes.claims;
      let authorized =
        claims.role === 'admin' ||
        claims.role === 'guide' ||
        claims.admin === true ||
        claims.guide === true ||
        (u.email === ADMIN_EMAIL && u.emailVerified);

      if (!authorized) {
        try {
          const meRes = await fetch('/api/console/data/me', {
            headers: {Authorization: `Bearer ${tokenRes.token}`},
          });
          if (meRes.ok) {
            const me = (await meRes.json()) as {role?: string};
            if (me.role === 'owner' || me.role === 'astrologer' || me.role === 'analyst') {
              authorized = true;
            }
          }
        } catch {
          // Ignore network error
        }
      }

      if (!authorized) {
        try {
          const sync = await api.syncAuthRole(tokenRes.token);
          if (sync.refreshTokenRequired) {
            await u.getIdToken(true);
          }
          if (sync.isAdmin || sync.isGuide) {
            authorized = true;
          }
        } catch {
          // Non-admin user or offline
        }
      }

      setHasRole(authorized);
    } catch {
      setHasRole(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(consoleAuth, async (u) => {
      setUser(u);
      await checkClaims(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, [checkClaims]);

  return {
    user,
    authReady,
    hasRole,
    canAccess: hasRole || isDev,
    isDev,
  };
}

function usePublishedStorageWarning(): HealthStatusResponse | null {
  const [warningHealth, setWarningHealth] = useState<HealthStatusResponse | null>(null);
  const isDev = isPreviewDevEnvironment();

  useEffect(() => {
    if (isDev) return;
    let active = true;
    api
      .getHealth()
      .then((res) => {
        if (!active) return;
        if (res.storageMode === 'memory') {
          setWarningHealth(res);
        } else {
          setWarningHealth(null);
        }
      })
      .catch(() => {
        // Ignore transient health fetch error
      });
    return () => {
      active = false;
    };
  }, [isDev]);

  return warningHealth;
}

const StoragePersistenceWarningBanner: React.FC<{health: HealthStatusResponse | null}> = ({
  health,
}) => {
  if (!health || health.storageMode !== 'memory') return null;
  return (
    <div
      role="alert"
      className="bg-red-700 text-white px-5 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-2 border-b border-red-900"
    >
      <div>
        <span className="font-bold uppercase tracking-wider mr-2">Persistence Alert</span>
        Server storageMode is <code className="bg-red-900/60 px-1.5 py-0.5 rounded">memory</code>{' '}
        on this published host. Writes to Firestore database{' '}
        <code className="bg-red-900/60 px-1.5 py-0.5 rounded">{health.database}</code> are failing
        and will not persist. Grant <code className="bg-red-900/60 px-1.5 py-0.5 rounded">roles/datastore.user</code>{' '}
        to the Cloud Run service account.
      </div>
    </div>
  );
};

export type ConsoleNavKey =
  | 'home'
  | 'data'
  | 'insights'
  | 'testers'
  | 'review'
  | 'calls'
  | 'whatsapp'
  | 'clients'
  | 'learning'
  | 'rules'
  | 'safety'
  | 'dashboard'
  | 'content'
  | 'design';

interface NavItem {
  key: ConsoleNavKey;
  label: string;
  href: string;
  badgeKey?: keyof ConsoleCounts;
}

const NAV_ITEMS: NavItem[] = [
  {key: 'home', label: 'Console Home', href: '/console'},
  {key: 'data', label: 'Data Console', href: '/console/data'},
  {key: 'insights', label: 'Testing Insights', href: '/console/insights'},
  {key: 'testers', label: 'Beta testers', href: '/console/testers'},
  {key: 'review', label: 'Review queue', href: '/console/review', badgeKey: 'inReviewPacks'},
  {key: 'calls', label: 'Calls', href: '/console/calls', badgeKey: 'callsNeedingScheduling'},
  {key: 'clients', label: 'Clients', href: '/console/clients'},
  {key: 'learning', label: 'Learning loop', href: '/console/learning'},
  {key: 'rules', label: 'Rules Studio', href: '/console/rules'},
  {key: 'safety', label: 'Safety lab', href: '/console/safety'},
  {key: 'dashboard', label: 'Dashboard', href: '/console/dashboard'},
  {key: 'content', label: 'Content', href: '/admin/content'},
  {key: 'design', label: 'Design system', href: '/design-system'},
];

interface ConsoleLayoutProps {
  activeNav: ConsoleNavKey;
  title: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  children: (ctx: {
    user: User | null;
    counts: ConsoleCounts;
    refreshCounts: () => Promise<void>;
  }) => React.ReactNode;
}

const EMPTY_COUNTS: ConsoleCounts = {
  inReviewPacks: 0,
  callsNeedingScheduling: 0,
  pendingWhatsapp: 0,
};

export const ConsoleLayout: React.FC<ConsoleLayoutProps> = ({
  activeNav,
  title,
  subtitle,
  headerRight,
  children,
}) => {
  const {user, authReady, canAccess, isDev, hasRole} = useConsoleAuth();
  const [counts, setCounts] = useState<ConsoleCounts>(EMPTY_COUNTS);
  const storageWarning = usePublishedStorageWarning();

  const refreshCounts = useCallback(async () => {
    if (!canAccess) return;
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await api.consoleGetCounts(idToken);
      setCounts(res.counts);
    } catch {
      // Non-blocking badge refresh
    }
  }, [canAccess, user]);

  useEffect(() => {
    if (authReady && canAccess) {
      void refreshCounts();
    }
  }, [authReady, canAccess, refreshCounts]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center text-[#5A5248] text-sm">
        Loading Divyantar console…
      </div>
    );
  }

  if (!canAccess) {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E7DEC8] rounded-2xl p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#9A6E32] mb-2">
            Divyantar Ops Console
          </p>
          <h1 className="text-xl font-semibold text-[#1B1917] mb-2">Guide or admin access required</h1>
          <p className="text-sm text-[#6B6258] mb-5">
            Sign in with a guide or admin account to view the operations console.
          </p>
          <a
            href="/"
            className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#1B1917] text-white text-sm font-medium"
          >
            Return to app
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#1B1917] flex flex-col lg:flex-row">
      {/* Left Navigation Sidebar */}
      <aside className="w-full lg:w-64 lg:min-h-screen bg-[#F4EFE6] border-b lg:border-b-0 lg:border-r border-[#E5DCCB] flex-shrink-0">
        <div className="px-5 py-4 border-b border-[#E5DCCB] flex items-center justify-between lg:block">
          <div>
            <a href="/console" className="text-lg font-semibold tracking-tight text-[#1B1917]">
              Divyantar Console
            </a>
            <p className="text-xs text-[#786E62] mt-0.5">
              {hasRole ? 'Guide / Admin' : isDev ? 'Preview mode' : 'Ops'}
            </p>
          </div>
          <a
            href="/"
            className="lg:hidden text-xs font-medium text-[#7A5B2B] underline underline-offset-2"
          >
            Open app
          </a>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-visible">
          {NAV_ITEMS.map((item) => {
            const active = item.key === activeNav;
            const badgeCount = item.badgeKey ? counts[item.badgeKey] : 0;
            return (
              <a
                key={item.key}
                href={item.href}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#1B1917] text-white font-medium shadow-xs'
                    : 'text-[#3F3932] hover:bg-[#EAE2D3]'
                }`}
              >
                <span>{item.label}</span>
                {item.badgeKey && (
                  <span
                    className={`min-w-[22px] h-[20px] px-1.5 rounded-full text-[11px] font-semibold inline-flex items-center justify-center tabular-nums ${
                      active
                        ? badgeCount > 0
                          ? 'bg-[#D99B43] text-[#1B1917]'
                          : 'bg-white/15 text-white/80'
                        : badgeCount > 0
                          ? 'bg-[#B47B34] text-white'
                          : 'bg-[#E5DCCB] text-[#6B6258]'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="hidden lg:block px-5 py-4 mt-auto border-t border-[#E5DCCB]">
          <a
            href="/"
            className="text-xs font-medium text-[#6B6258] hover:text-[#1B1917] inline-flex items-center gap-1"
          >
            ← Back to member app
          </a>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0">
        <StoragePersistenceWarningBanner health={storageWarning} />
        <header className="bg-white/85 backdrop-blur border-b border-[#E5DCCB] px-5 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#1B1917]">{title}</h1>
            {subtitle && <p className="text-xs text-[#6B6258] mt-0.5">{subtitle}</p>}
          </div>
          {headerRight && <div className="flex items-center gap-2">{headerRight}</div>}
        </header>

        <main className="p-5 lg:p-8 max-w-6xl">
          {children({user, counts, refreshCounts})}
        </main>
      </div>
    </div>
  );
};

interface ConsoleSidebarShellProps {
  activeNav: ConsoleNavKey;
  children: React.ReactNode;
}

/**
 * Lightweight left-nav shell used to wrap existing console/admin screens
 * (/console/review, /console/calls, /console/whatsapp, /admin/content)
 * so every ops page shares the unified sidebar and live count badges.
 */
export const ConsoleSidebarShell: React.FC<ConsoleSidebarShellProps> = ({
  activeNav,
  children,
}) => {
  const {user, authReady, canAccess, hasRole, isDev} = useConsoleAuth();
  const [counts, setCounts] = useState<ConsoleCounts>(EMPTY_COUNTS);
  const storageWarning = usePublishedStorageWarning();

  useEffect(() => {
    if (!authReady || !canAccess) return;
    let active = true;
    (async () => {
      try {
        const idToken = user ? await user.getIdToken() : null;
        const res = await api.consoleGetCounts(idToken);
        if (active) setCounts(res.counts);
      } catch {
        // Non-blocking badge refresh
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, canAccess, user]);

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#1B1917] flex flex-col lg:flex-row">
      <aside className="w-full lg:w-64 lg:min-h-screen bg-[#F4EFE6] border-b lg:border-b-0 lg:border-r border-[#E5DCCB] flex-shrink-0">
        <div className="px-5 py-4 border-b border-[#E5DCCB] flex items-center justify-between lg:block">
          <div>
            <a href="/console" className="text-lg font-semibold tracking-tight text-[#1B1917]">
              Divyantar Console
            </a>
            <p className="text-xs text-[#786E62] mt-0.5">
              {hasRole ? 'Guide / Admin' : isDev ? 'Preview mode' : 'Ops'}
            </p>
          </div>
          <a
            href="/"
            className="lg:hidden text-xs font-medium text-[#7A5B2B] underline underline-offset-2"
          >
            Open app
          </a>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-visible">
          {NAV_ITEMS.map((item) => {
            const active = item.key === activeNav;
            const badgeCount = item.badgeKey ? counts[item.badgeKey] : 0;
            return (
              <a
                key={item.key}
                href={item.href}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#1B1917] text-white font-medium shadow-xs'
                    : 'text-[#3F3932] hover:bg-[#EAE2D3]'
                }`}
              >
                <span>{item.label}</span>
                {item.badgeKey && (
                  <span
                    className={`min-w-[22px] h-[20px] px-1.5 rounded-full text-[11px] font-semibold inline-flex items-center justify-center tabular-nums ${
                      active
                        ? badgeCount > 0
                          ? 'bg-[#D99B43] text-[#1B1917]'
                          : 'bg-white/15 text-white/80'
                        : badgeCount > 0
                          ? 'bg-[#B47B34] text-white'
                          : 'bg-[#E5DCCB] text-[#6B6258]'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </a>
            );
          })}
        </nav>

        <div className="hidden lg:block px-5 py-4 mt-auto border-t border-[#E5DCCB]">
          <a
            href="/"
            className="text-xs font-medium text-[#6B6258] hover:text-[#1B1917] inline-flex items-center gap-1"
          >
            ← Back to member app
          </a>
        </div>
      </aside>

      <div className="flex-1 min-w-0">
        <StoragePersistenceWarningBanner health={storageWarning} />
        {children}
      </div>
    </div>
  );
};
