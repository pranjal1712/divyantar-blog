import React, {useCallback, useEffect, useRef, useState} from 'react';
import {type User} from 'firebase/auth';
import {Menu, X, LogOut, ArrowLeft} from 'lucide-react';
import {api} from '../../lib/api';
import {consoleAuth} from '../../lib/firebase';
import {isPreviewDevEnvironment} from '../../lib/previewEnv';
import type {ConsoleCounts, HealthStatusResponse} from '../../types/console';
import {
  ConsoleAuthGate,
  useConsoleAuth,
  type ConsoleAuthState,
} from './ConsoleAuthGate';

export {useConsoleAuth, type ConsoleAuthState};
// Retain direct reference to shared consoleAuth instance for eager Firebase Auth bootstrap
void consoleAuth;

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

/**
 * Forward PageDown / PageUp / Space / Home / End keyboard navigation to the
 * independently scrollable main pane whenever focus is not inside a form control
 * or interactive button/link. Ensures keyboard scrolling works immediately upon load.
 */
function useKeyboardMainScroll(scrollRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
        if (event.key === ' ' && (tag === 'BUTTON' || tag === 'A' || target.getAttribute('role') === 'button')) {
          return;
        }
      }
      const el = scrollRef.current;
      if (!el) return;
      const pageDelta = Math.max(240, Math.round(el.clientHeight * 0.82));
      if (event.key === 'PageDown' || (event.key === ' ' && !event.shiftKey)) {
        event.preventDefault();
        el.scrollBy({top: pageDelta, behavior: 'smooth'});
      } else if (event.key === 'PageUp' || (event.key === ' ' && event.shiftKey)) {
        event.preventDefault();
        el.scrollBy({top: -pageDelta, behavior: 'smooth'});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [scrollRef]);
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
  | 'users'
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

export const CONSOLE_NAV_ITEMS: NavItem[] = [
  {key: 'home', label: 'Console Home', href: '/console'},
  {key: 'users', label: 'Users', href: '/console/users'},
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

const NAV_ITEMS = CONSOLE_NAV_ITEMS;

const EMPTY_COUNTS: ConsoleCounts = {
  inReviewPacks: 0,
  callsNeedingScheduling: 0,
  pendingWhatsapp: 0,
};

interface SidebarNavListProps {
  activeNav: ConsoleNavKey;
  counts: ConsoleCounts;
  onItemClick?: () => void;
}

const SidebarNavList: React.FC<SidebarNavListProps> = ({activeNav, counts, onItemClick}) => (
  <nav aria-label="Console navigation" className="p-3 space-y-1">
    {NAV_ITEMS.map((item) => {
      const active = item.key === activeNav;
      const badgeCount = item.badgeKey ? counts[item.badgeKey] : 0;
      return (
        <a
          key={item.key}
          href={item.href}
          onClick={onItemClick}
          aria-current={active ? 'page' : undefined}
          className={`flex items-center justify-between gap-2 px-3 py-2.5 min-h-[40px] rounded-xl text-sm transition-colors ${
            active
              ? 'bg-[#1B1917] text-white font-semibold shadow-xs'
              : 'text-[#3F3932] hover:bg-[#EAE2D3] hover:text-[#1B1917] font-medium'
          }`}
        >
          <span className="truncate">{item.label}</span>
          {item.badgeKey && (
            <span
              className={`min-w-[22px] h-[20px] px-1.5 rounded-full text-[11px] font-semibold inline-flex items-center justify-center tabular-nums ${
                active
                  ? badgeCount > 0
                    ? 'bg-[#D99B43] text-[#1B1917]'
                    : 'bg-white/20 text-white'
                  : badgeCount > 0
                    ? 'bg-[#8F5B18] text-white'
                    : 'bg-[#E5DCCB] text-[#3F3932]'
              }`}
            >
              {badgeCount}
            </span>
          )}
        </a>
      );
    })}
  </nav>
);

interface ConsoleFrameProps {
  activeNav: ConsoleNavKey;
  counts: ConsoleCounts;
  roleLabel: string;
  signedInLabel?: string | null;
  onSignOut?: () => void;
  storageWarning: HealthStatusResponse | null;
  pageHeader?: React.ReactNode;
  children: React.ReactNode;
}

const ConsoleFrame: React.FC<ConsoleFrameProps> = ({
  activeNav,
  counts,
  roleLabel,
  signedInLabel,
  onSignOut,
  storageWarning,
  pageHeader,
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  useKeyboardMainScroll(mainScrollRef);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const activeItemLabel = NAV_ITEMS.find((item) => item.key === activeNav)?.label ?? 'Console';

  return (
    <div className="dv-console-root h-[100dvh] max-h-[100dvh] w-full overflow-hidden bg-[#FAF6F0] text-[#1B1917] flex flex-col lg:flex-row">
      {/* Mobile / Tablet Top Bar (< lg) */}
      <div className="lg:hidden shrink-0 bg-[#F4EFE6] border-b border-[#DFD4C0] px-3 py-2 flex items-center justify-between gap-2 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open console navigation"
            aria-expanded={drawerOpen}
            className="w-11 h-11 rounded-xl border border-[#DFD4C0] bg-white text-[#1B1917] inline-flex items-center justify-center shrink-0 hover:bg-[#FAF6F0] cursor-pointer"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <a
              href="/console"
              className="block text-sm font-bold tracking-tight text-[#1B1917] truncate"
            >
              Divyantar Console
            </a>
            <p className="text-[11px] font-medium text-[#5C5348] truncate">
              {activeItemLabel} · {roleLabel}
            </p>
          </div>
        </div>
        <a
          href="/"
          className="px-3 min-h-[40px] inline-flex items-center rounded-lg text-xs font-semibold text-[#7A5119] hover:bg-[#EAE2D3] shrink-0"
        >
          Open app
        </a>
      </div>

      {/* Mobile / Tablet Slide-over Drawer */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Console navigation menu"
        >
          <div
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-[#1B1917]/45 backdrop-blur-[1px]"
          />
          <aside className="relative z-10 w-72 max-w-[84vw] h-[100dvh] bg-[#F4EFE6] border-r border-[#DFD4C0] flex flex-col shadow-2xl">
            <div className="px-4 py-3.5 border-b border-[#DFD4C0] flex items-center justify-between gap-2 shrink-0">
              <div>
                <a
                  href="/console"
                  onClick={() => setDrawerOpen(false)}
                  className="text-base font-bold tracking-tight text-[#1B1917]"
                >
                  Divyantar Console
                </a>
                <p className="text-xs font-medium text-[#5C5348] mt-0.5">{roleLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
                className="w-10 h-10 rounded-xl bg-white border border-[#DFD4C0] text-[#1B1917] inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
              <SidebarNavList
                activeNav={activeNav}
                counts={counts}
                onItemClick={() => setDrawerOpen(false)}
              />
            </div>
            <div className="shrink-0 px-4 py-3.5 border-t border-[#DFD4C0] bg-[#EFE8DC] space-y-2">
              {signedInLabel && (
                <p className="text-[11px] text-[#5C5348] truncate">{signedInLabel}</p>
              )}
              <div className="flex items-center justify-between gap-2">
                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onSignOut();
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7A5119] hover:text-[#1B1917] min-h-[36px] cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Sign out
                  </button>
                )}
                <a
                  href="/"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#3F3932] hover:text-[#1B1917] min-h-[36px]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Member app
                </a>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Sticky Sidebar (lg+) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:h-full lg:shrink-0 bg-[#F4EFE6] border-r border-[#DFD4C0]">
        <div className="px-5 py-4 border-b border-[#DFD4C0] shrink-0">
          <a href="/console" className="text-[17px] font-bold tracking-tight text-[#1B1917] block">
            Divyantar Console
          </a>
          <p className="text-xs font-medium text-[#5C5348] mt-0.5">{roleLabel}</p>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
          <SidebarNavList activeNav={activeNav} counts={counts} />
        </div>

        <div className="shrink-0 flex flex-col gap-2 px-5 py-4 border-t border-[#DFD4C0] bg-[#EFE8DC]/70">
          {signedInLabel && (
            <p className="text-[11px] font-medium text-[#5C5348] truncate" title={signedInLabel}>
              {signedInLabel}
            </p>
          )}
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 text-left text-xs font-semibold text-[#7A5119] hover:text-[#1B1917] cursor-pointer py-1"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign out
            </button>
          )}
          <a
            href="/"
            className="text-xs font-semibold text-[#3F3932] hover:text-[#1B1917] inline-flex items-center gap-1 py-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to member app
          </a>
        </div>
      </aside>

      {/* Independently Scrollable Main Content Pane */}
      <div
        ref={mainScrollRef}
        data-testid="console-main-scroll"
        tabIndex={0}
        className="dv-console-scroll flex-1 min-w-0 min-h-0 h-full overflow-y-auto overscroll-y-contain focus:outline-none"
      >
        <StoragePersistenceWarningBanner health={storageWarning} />
        {pageHeader}
        {children}
      </div>
    </div>
  );
};

interface ConsoleLayoutProps {
  activeNav: ConsoleNavKey;
  title: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  /** When true and the user is owner/admin, omit the generic layout header so the child renders its own sticky header. */
  omitHeaderForOwner?: boolean;
  /** When true and the user is owner/admin, remove max-w-6xl / outer padding so full-bleed sticky headers align cleanly. */
  fullWidthForOwner?: boolean;
  children: (ctx: {
    user: User | null;
    counts: ConsoleCounts;
    refreshCounts: () => Promise<void>;
    consoleRole: ConsoleAuthState['consoleRole'];
    isOwnerOrAdmin: boolean;
    getIdToken: ConsoleAuthState['getIdToken'];
  }) => React.ReactNode;
}

export const ConsoleLayout: React.FC<ConsoleLayoutProps> = ({
  activeNav,
  title,
  subtitle,
  headerRight,
  omitHeaderForOwner = false,
  fullWidthForOwner = false,
  children,
}) => {
  const authState = useConsoleAuth();
  const {
    user,
    activeUser,
    authReady,
    canAccess,
    isDev,
    hasRole,
    consoleRole,
    getIdToken,
    signOutAndReset,
  } = authState;
  const isOwnerOrAdmin = consoleRole === 'owner' || consoleRole === 'admin';
  const [counts, setCounts] = useState<ConsoleCounts>(EMPTY_COUNTS);
  const storageWarning = usePublishedStorageWarning();

  const refreshCounts = useCallback(async () => {
    if (!canAccess) return;
    try {
      const idToken = await getIdToken();
      const res = await api.consoleGetCounts(idToken);
      setCounts(res.counts);
    } catch {
      // Non-blocking badge refresh
    }
  }, [canAccess, getIdToken]);

  useEffect(() => {
    if (authReady && canAccess) {
      void refreshCounts();
    }
  }, [authReady, canAccess, refreshCounts]);

  if (!authReady || !canAccess) {
    return (
      <ConsoleAuthGate authState={authState} loadingLabel="Loading Divyantar console…">
        {null}
      </ConsoleAuthGate>
    );
  }

  const roleLabel =
    consoleRole === 'owner'
      ? 'Owner · Operations Console'
      : consoleRole === 'admin'
        ? 'Admin · Operations Console'
        : hasRole
          ? 'Guide / Astrologer'
          : isDev
            ? 'Preview mode'
            : 'Operations Console';

  const signedInLabel = activeUser?.email || activeUser?.phoneNumber || null;
  const hideHeader = omitHeaderForOwner && isOwnerOrAdmin;
  const useFullWidth = fullWidthForOwner && isOwnerOrAdmin;

  return (
    <ConsoleFrame
      activeNav={activeNav}
      counts={counts}
      roleLabel={roleLabel}
      signedInLabel={signedInLabel}
      onSignOut={activeUser ? () => void signOutAndReset() : undefined}
      storageWarning={storageWarning}
      pageHeader={
        hideHeader ? undefined : (
          <header className="sticky top-0 z-20 bg-[#FAF6F0]/95 backdrop-blur border-b border-[#DFD4C0] px-5 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#1B1917]">{title}</h1>
              {subtitle && <p className="text-xs font-medium text-[#5C5348] mt-0.5">{subtitle}</p>}
            </div>
            {headerRight && <div className="flex items-center gap-2">{headerRight}</div>}
          </header>
        )
      }
    >
      <main className={useFullWidth ? 'w-full' : 'p-5 lg:p-8 max-w-6xl'}>
        {children({
          user: user ?? (activeUser as unknown as User | null),
          counts,
          refreshCounts,
          consoleRole,
          isOwnerOrAdmin,
          getIdToken,
        })}
      </main>
    </ConsoleFrame>
  );
};

interface ConsoleSidebarShellProps {
  activeNav: ConsoleNavKey;
  children: React.ReactNode;
}

/**
 * Unified left-nav shell wrapping standalone console/admin screens
 * (/console/review, /console/calls, /admin/content) with independent main-pane
 * scrolling, sticky desktop sidebar, mobile drawer, and live count badges.
 */
export const ConsoleSidebarShell: React.FC<ConsoleSidebarShellProps> = ({
  activeNav,
  children,
}) => {
  const authState = useConsoleAuth();
  const {activeUser, authReady, canAccess, hasRole, isDev, consoleRole, getIdToken, signOutAndReset} =
    authState;
  const [counts, setCounts] = useState<ConsoleCounts>(EMPTY_COUNTS);
  const storageWarning = usePublishedStorageWarning();

  useEffect(() => {
    if (!authReady || !canAccess) return;
    let active = true;
    (async () => {
      try {
        const idToken = await getIdToken();
        const res = await api.consoleGetCounts(idToken);
        if (active) setCounts(res.counts);
      } catch {
        // Non-blocking badge refresh
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, canAccess, getIdToken]);

  if (!authReady || !canAccess) {
    return (
      <ConsoleAuthGate authState={authState} loadingLabel="Loading Divyantar console…">
        {null}
      </ConsoleAuthGate>
    );
  }

  const roleLabel =
    consoleRole === 'owner'
      ? 'Owner · Operations Console'
      : consoleRole === 'admin'
        ? 'Admin · Operations Console'
        : hasRole
          ? 'Guide / Astrologer'
          : isDev
            ? 'Preview mode'
            : 'Operations Console';

  return (
    <ConsoleFrame
      activeNav={activeNav}
      counts={counts}
      roleLabel={roleLabel}
      signedInLabel={activeUser?.email || activeUser?.phoneNumber || null}
      onSignOut={activeUser ? () => void signOutAndReset() : undefined}
      storageWarning={storageWarning}
    >
      {children}
    </ConsoleFrame>
  );
};
