import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signOut,
  type User,
} from 'firebase/auth';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {api} from '../../lib/api';
import {
  buildBetaAuthUser,
  clearStoredBetaSession,
  getActiveAuthUser,
  getStoredBetaSession,
  subscribeBetaSession,
  type ActiveAuthUser,
} from '../../lib/betaSession';
import {consoleAuth, ensureConsoleAuthPersistence} from '../../lib/firebase';
import {getUserFacingAreaLabel} from '../../lib/i18n';
import {ConsoleApiError, consoleDataApi} from '../../lib/consoleDataApi';
import type {
  ConsoleAccessResponse,
  ConsoleAskFeedbackPayload,
  ConsoleAskFeedbackResponse,
  ConsoleAskThreadItem,
  ConsoleMeResponse,
  ConsoleOverviewResponse,
  ConsoleQuestionsResponse,
  ConsoleRole,
  ConsoleSafetyLogItem,
  ConsoleSafetyLogResponse,
  ConsoleSourceDb,
  ConsoleUserDetailResponse,
  ConsoleUserSortField,
  ConsoleUsersResponse,
  ConsoleVerdictAuditResponse,
} from '../../types/consoleData';
import {STANDARD_SOURCE_OPTIONS} from '../../../config/sourceAttribution';
import {StructuredAnswerViewer} from '../console/StructuredAnswerViewer';
import {
  QuestionDetailModal,
  type QuestionDetailTab,
} from '../console/QuestionDetailModal';
import {EraseUserByPhoneModal} from '../console/EraseUserByPhoneModal';
import {
  ConsoleNoAccessCard,
  ConsoleSignInCard,
  extractConsoleAuthError,
  maskConsolePhone,
  startGoogleConsoleSignIn,
} from '../console/ConsoleAuthGate';

type ConsoleTab =
  | 'overview'
  | 'users'
  | 'user_detail'
  | 'questions'
  | 'safety'
  | 'access';

declare global {
  interface Window {
    __DIVYANTAR_CONSOLE_PREVIEW_TOKEN__?: string;
  }
}

const AREA_OPTIONS = [
  {value: 'all', label: 'All areas'},
  {value: 'career', label: 'Career'},
  {value: 'marriage', label: 'Marriage'},
  {value: 'money', label: 'Money'},
  {value: 'health-general', label: 'Health'},
  {value: 'family', label: 'Family'},
  {value: 'education', label: 'Education'},
  {value: 'travel', label: 'Travel'},
  {value: 'property', label: 'Property'},
  {value: 'timing', label: 'Timing'},
  {value: 'off_topic', label: 'Off-topic'},
];

const LANGUAGE_OPTIONS = [
  {value: 'all', label: 'All languages'},
  {value: 'hinglish', label: 'Hinglish'},
  {value: 'hi', label: 'Hindi'},
  {value: 'en', label: 'English'},
];

const RATING_OPTIONS = [
  {value: 'all', label: 'All ratings'},
  {value: 'accurate', label: 'Accurate'},
  {value: 'partly', label: 'Partly'},
  {value: 'not_really', label: 'Not really'},
  {value: 'unrated', label: 'Unrated'},
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(ts));
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(ts));
}

function formatLanguageShort(code: string): string {
  const c = code.trim().toLowerCase();
  if (c === 'hi') return 'Hindi';
  if (c === 'hinglish') return 'Hinglish';
  if (c === 'en') return 'English';
  return c || '—';
}

function formatRatingLabel(rating: ConsoleAskThreadItem['userRating']): string {
  if (rating === 'accurate') return 'Accurate';
  if (rating === 'partly') return 'Partly';
  if (rating === 'not_really') return 'Not really';
  return 'Unrated';
}

function getRatingColor(rating: ConsoleAskThreadItem['userRating']): string {
  if (rating === 'accurate') return '#4FCB8A';
  if (rating === 'partly') return '#F0B44C';
  if (rating === 'not_really') return '#E5484D';
  return '#868AB4';
}

function formatLatency(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

const INR_PER_USD = 84;

function formatCost(usd: number | null): string {
  if (usd === null || !Number.isFinite(usd)) return '—';
  return `₹${(usd * INR_PER_USD).toFixed(2)}`;
}

export interface ConsoleDataPageProps {
  initialTab?: ConsoleTab;
}

function resolveInitialConsoleTab(explicit?: ConsoleTab): ConsoleTab {
  if (explicit) return explicit;
  if (typeof window !== 'undefined') {
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    if (
      tabParam === 'overview' ||
      tabParam === 'users' ||
      tabParam === 'questions' ||
      tabParam === 'safety' ||
      tabParam === 'access'
    ) {
      return tabParam;
    }
  }
  return 'overview';
}

export const ConsoleDataPage: React.FC<ConsoleDataPageProps> = ({initialTab}) => {
  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [activeAuthUser, setActiveAuthUser] = useState<ActiveAuthUser | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [me, setMe] = useState<ConsoleMeResponse | null>(null);
  const [noAccessIdentity, setNoAccessIdentity] = useState<{
    maskedPhone: string | null;
    email: string | null;
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Navigation & Global Toggles
  const [activeTab, setActiveTab] = useState<ConsoleTab>(() => resolveInitialConsoleTab(initialTab));
  const [includeTestData, setIncludeTestData] = useState(false);
  const [includeBeta1, setIncludeBeta1] = useState(false);

  // Overview state
  const [overview, setOverview] = useState<ConsoleOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  // Users state
  const [usersData, setUsersData] = useState<ConsoleUsersResponse | null>(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userSearchInput, setUserSearchInput] = useState('');
  const [userSearchApplied, setUserSearchApplied] = useState('');
  const [userFrom, setUserFrom] = useState('');
  const [userTo, setUserTo] = useState('');
  const [userLang, setUserLang] = useState('all');
  const [userSource, setUserSource] = useState('all');
  const [userCampaignInput, setUserCampaignInput] = useState('');
  const [userCampaignApplied, setUserCampaignApplied] = useState('');
  const [userSortBy, setUserSortBy] = useState<ConsoleUserSortField>('signedUpAt');
  const [userSortDir, setUserSortDir] = useState<'asc' | 'desc'>('desc');
  const [userCursorStack, setUserCursorStack] = useState<Array<string | null>>([null]);

  // User Detail state
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [selectedSourceDb, setSelectedSourceDb] = useState<ConsoleSourceDb>('prod');
  const [userDetail, setUserDetail] = useState<ConsoleUserDetailResponse | null>(null);
  const [userDetailLoading, setUserDetailLoading] = useState(false);

  // Questions state
  const [questionsData, setQuestionsData] = useState<ConsoleQuestionsResponse | null>(null);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [qFrom, setQFrom] = useState('');
  const [qTo, setQTo] = useState('');
  const [qArea, setQArea] = useState('all');
  const [qLang, setQLang] = useState('all');
  const [qRating, setQRating] = useState('all');
  const [qFlaggedOnly, setQFlaggedOnly] = useState(false);
  const [qDisagreementsOnly, setQDisagreementsOnly] = useState(false);
  const [qCursorStack, setQCursorStack] = useState<Array<string | null>>([null]);
  const [openedQuestion, setOpenedQuestion] = useState<ConsoleAskThreadItem | null>(null);
  const [openedQuestionTab, setOpenedQuestionTab] = useState<QuestionDetailTab>('answer');
  const [verdictAuditLoading, setVerdictAuditLoading] = useState(false);
  const [verdictAuditResult, setVerdictAuditResult] = useState<ConsoleVerdictAuditResponse | null>(
    null
  );

  // Safety log state (owner only)
  const [safetyData, setSafetyData] = useState<ConsoleSafetyLogResponse | null>(null);
  const [safetyLoading, setSafetyLoading] = useState(false);
  const [safetyCursorStack, setSafetyCursorStack] = useState<Array<string | null>>([null]);
  const [openedSafetyItem, setOpenedSafetyItem] = useState<ConsoleSafetyLogItem | null>(null);

  // Access page state (owner only)
  const [accessData, setAccessData] = useState<ConsoleAccessResponse | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<ConsoleRole>('astrologer');
  const [accessStatusMsg, setAccessStatusMsg] = useState<string | null>(null);

  // Shared error / export busy / owner privacy erasure modal
  const [pageError, setPageError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [eraseModalOpen, setEraseModalOpen] = useState(false);

  // Bootstrap auth token & verify allowlist via syncAuthRole (grantAdminRoleIfAllowed) + /api/console/data/me
  const verifySessionWithToken = useCallback(
    async (
      initialToken: string,
      opts?: {
        activeUser?: ActiveAuthUser | null;
        email?: string | null;
        phone?: string | null;
      }
    ) => {
      setAuthError(null);
      setNoAccessIdentity(null);
      let token = initialToken;
      try {
        try {
          const sync = await api.syncAuthRole(token);
          if (
            sync.refreshTokenRequired &&
            opts?.activeUser &&
            !opts.activeUser.isBetaTokenSession
          ) {
            token = await opts.activeUser.getIdToken(true);
          }
        } catch {
          // Non-fatal: still check /api/console/data/me
        }
        const profile = await consoleDataApi.getMe(token);
        setIdToken(token);
        setMe(profile);
      } catch (err) {
        setMe(null);
        setIdToken(null);
        if (err instanceof ConsoleApiError && err.status === 403) {
          setNoAccessIdentity({
            maskedPhone: opts?.phone ? maskConsolePhone(opts.phone) : null,
            email: opts?.email || null,
          });
        } else {
          setAuthError(err instanceof Error ? err.message : 'Unable to verify console access.');
        }
      } finally {
        setAuthReady(true);
      }
    },
    []
  );

  const verifyCurrentSession = useCallback(async () => {
    const active = getActiveAuthUser();
    setFirebaseUser(consoleAuth.currentUser);
    setActiveAuthUser(active);
    if (!active) {
      setIdToken(null);
      setMe(null);
      setNoAccessIdentity(null);
      setAuthReady(true);
      return;
    }
    try {
      const token = await active.getIdToken();
      await verifySessionWithToken(token, {
        activeUser: active,
        email: active.email,
        phone: active.phoneNumber,
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to fetch auth token.');
      setAuthReady(true);
    }
  }, [verifySessionWithToken]);

  useEffect(() => {
    // Dev-only verification hook (stripped completely from production builds by Vite)
    if (import.meta.env.DEV && typeof window !== 'undefined' && window.__DIVYANTAR_CONSOLE_PREVIEW_TOKEN__) {
      void verifySessionWithToken(window.__DIVYANTAR_CONSOLE_PREVIEW_TOKEN__, {
        email: 'preview@divyantar.app',
      });
      return;
    }

    let mounted = true;
    let unsubFb: (() => void) | null = null;
    let unsubBeta: (() => void) | null = null;

    void ensureConsoleAuthPersistence()
      .catch(() => {})
      .then(() => getRedirectResult(consoleAuth).catch(() => null))
      .then(() => {
        if (!mounted) return;
        unsubFb = onAuthStateChanged(consoleAuth, async (u) => {
          if (!mounted) return;
          setFirebaseUser(u);
          const resolvedActive = u
            ? getActiveAuthUser()
            : (() => {
                const beta = getStoredBetaSession();
                return beta ? buildBetaAuthUser(beta) : null;
              })();
          setActiveAuthUser(resolvedActive);
          if (!resolvedActive) {
            setIdToken(null);
            setMe(null);
            setNoAccessIdentity(null);
            setAuthReady(true);
            return;
          }
          try {
            const token = await resolvedActive.getIdToken();
            await verifySessionWithToken(token, {
              activeUser: resolvedActive,
              email: resolvedActive.email,
              phone: resolvedActive.phoneNumber,
            });
          } catch (err) {
            setAuthError(err instanceof Error ? err.message : 'Failed to fetch auth token.');
            setAuthReady(true);
          }
        });

        unsubBeta = subscribeBetaSession((session) => {
          if (!mounted || consoleAuth.currentUser) return;
          const resolvedActive = session ? buildBetaAuthUser(session) : null;
          setActiveAuthUser(resolvedActive);
          if (!resolvedActive) {
            setIdToken(null);
            setMe(null);
            setNoAccessIdentity(null);
            setAuthReady(true);
            return;
          }
          void resolvedActive
            .getIdToken()
            .then((token) =>
              verifySessionWithToken(token, {
                activeUser: resolvedActive,
                email: resolvedActive.email,
                phone: resolvedActive.phoneNumber,
              })
            )
            .catch(() => {
              setAuthReady(true);
            });
        });
      });

    return () => {
      mounted = false;
      if (unsubFb) unsubFb();
      if (unsubBeta) unsubBeta();
    };
  }, [verifySessionWithToken]);

  const getFreshToken = useCallback(async (): Promise<string> => {
    if (import.meta.env.DEV && typeof window !== 'undefined' && window.__DIVYANTAR_CONSOLE_PREVIEW_TOKEN__) {
      return window.__DIVYANTAR_CONSOLE_PREVIEW_TOKEN__;
    }
    if (firebaseUser) {
      const t = await firebaseUser.getIdToken();
      setIdToken(t);
      return t;
    }
    if (activeAuthUser) {
      const t = await activeAuthUser.getIdToken();
      setIdToken(t);
      return t;
    }
    if (idToken) return idToken;
    throw new Error('Not signed in');
  }, [firebaseUser, activeAuthUser, idToken]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    setNoAccessIdentity(null);
    try {
      const flow = await startGoogleConsoleSignIn();
      if (flow === 'popup') {
        await verifyCurrentSession();
      }
    } catch (err) {
      const friendly = extractConsoleAuthError(err);
      if (friendly) setAuthError(friendly);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      delete window.__DIVYANTAR_CONSOLE_PREVIEW_TOKEN__;
    }
    await signOut(consoleAuth).catch(() => {});
    clearStoredBetaSession();
    setFirebaseUser(null);
    setActiveAuthUser(null);
    setMe(null);
    setIdToken(null);
    setNoAccessIdentity(null);
    setAuthError(null);
  };

  // Data loaders
  const loadOverview = useCallback(async () => {
    if (!me) return;
    setOverviewLoading(true);
    setPageError(null);
    try {
      const token = await getFreshToken();
      const res = await consoleDataApi.getOverview(token, {includeTestData, includeBeta1});
      setOverview(res);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to load overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, [me, getFreshToken, includeTestData, includeBeta1]);

  const loadUsers = useCallback(async () => {
    if (!me) return;
    setUsersLoading(true);
    setPageError(null);
    try {
      const token = await getFreshToken();
      const cursor = userCursorStack[userCursorStack.length - 1] ?? null;
      const res = await consoleDataApi.getUsers(token, {
        cursor,
        pageSize: 50,
        search: userSearchApplied || undefined,
        from: userFrom || undefined,
        to: userTo || undefined,
        language: userLang !== 'all' ? userLang : undefined,
        source: userSource !== 'all' ? userSource : undefined,
        campaign: userCampaignApplied || undefined,
        sortBy: userSortBy,
        sortDir: userSortDir,
        includeTestData,
        includeBeta1,
      });
      setUsersData(res);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to load users.');
    } finally {
      setUsersLoading(false);
    }
  }, [
    me,
    getFreshToken,
    userCursorStack,
    userSearchApplied,
    userFrom,
    userTo,
    userLang,
    userSource,
    userCampaignApplied,
    userSortBy,
    userSortDir,
    includeTestData,
    includeBeta1,
  ]);

  const loadUserDetail = useCallback(
    async (uid: string, sourceDb: ConsoleSourceDb) => {
      if (!me) return;
      setUserDetailLoading(true);
      setPageError(null);
      try {
        const token = await getFreshToken();
        const res = await consoleDataApi.getUserDetail(token, uid, sourceDb);
        setUserDetail(res);
      } catch (err) {
        setPageError(err instanceof Error ? err.message : 'Failed to load user detail.');
      } finally {
        setUserDetailLoading(false);
      }
    },
    [me, getFreshToken]
  );

  const loadQuestions = useCallback(async () => {
    if (!me) return;
    setQuestionsLoading(true);
    setPageError(null);
    try {
      const token = await getFreshToken();
      const cursor = qCursorStack[qCursorStack.length - 1] ?? null;
      const res = await consoleDataApi.getQuestions(token, {
        cursor,
        pageSize: 50,
        from: qFrom || undefined,
        to: qTo || undefined,
        area: qArea !== 'all' ? qArea : undefined,
        language: qLang !== 'all' ? qLang : undefined,
        rating: qRating !== 'all' ? qRating : undefined,
        flaggedOnly: qFlaggedOnly,
        disagreementsOnly: qDisagreementsOnly,
        includeTestData,
        includeBeta1,
      });
      setQuestionsData(res);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to load questions.');
    } finally {
      setQuestionsLoading(false);
    }
  }, [
    me,
    getFreshToken,
    qCursorStack,
    qFrom,
    qTo,
    qArea,
    qLang,
    qRating,
    qFlaggedOnly,
    qDisagreementsOnly,
    includeTestData,
    includeBeta1,
  ]);

  const loadSafetyLog = useCallback(async () => {
    if (!me?.canViewSafetyLog) return;
    setSafetyLoading(true);
    setPageError(null);
    try {
      const token = await getFreshToken();
      const cursor = safetyCursorStack[safetyCursorStack.length - 1] ?? null;
      const res = await consoleDataApi.getSafetyLog(token, {
        cursor,
        pageSize: 50,
        includeTestData,
        includeBeta1,
      });
      setSafetyData(res);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to load safety log.');
    } finally {
      setSafetyLoading(false);
    }
  }, [me, getFreshToken, safetyCursorStack, includeTestData, includeBeta1]);

  const loadAccess = useCallback(async () => {
    if (!me?.canManageAccess) return;
    setAccessLoading(true);
    setPageError(null);
    try {
      const token = await getFreshToken();
      const res = await consoleDataApi.getAccess(token);
      setAccessData(res);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to load access control.');
    } finally {
      setAccessLoading(false);
    }
  }, [me, getFreshToken]);

  // Trigger fetches when active tab or filters change
  useEffect(() => {
    if (!me) return;
    if (activeTab === 'overview') void loadOverview();
    else if (activeTab === 'users') void loadUsers();
    else if (activeTab === 'user_detail' && selectedUid) {
      void loadUserDetail(selectedUid, selectedSourceDb);
    } else if (activeTab === 'questions') void loadQuestions();
    else if (activeTab === 'safety') void loadSafetyLog();
    else if (activeTab === 'access') void loadAccess();
  }, [
    me,
    activeTab,
    selectedUid,
    selectedSourceDb,
    loadOverview,
    loadUsers,
    loadUserDetail,
    loadQuestions,
    loadSafetyLog,
    loadAccess,
  ]);

  // Reset pagination stacks when global toggles change
  useEffect(() => {
    setUserCursorStack([null]);
    setQCursorStack([null]);
    setSafetyCursorStack([null]);
  }, [includeTestData, includeBeta1]);

  const openUserDetail = (uid: string, sourceDb: ConsoleSourceDb = 'prod') => {
    setSelectedUid(uid);
    setSelectedSourceDb(sourceDb);
    setOpenedQuestion(null);
    setActiveTab('user_detail');
  };

  // CSV downloads
  const handleDownloadUsersCsv = async () => {
    setExporting('users');
    setPageError(null);
    try {
      const token = await getFreshToken();
      await consoleDataApi.downloadUsersCsv(token, {
        search: userSearchApplied || undefined,
        from: userFrom || undefined,
        to: userTo || undefined,
        language: userLang !== 'all' ? userLang : undefined,
        source: userSource !== 'all' ? userSource : undefined,
        campaign: userCampaignApplied || undefined,
        sortBy: userSortBy,
        sortDir: userSortDir,
        includeTestData,
        includeBeta1,
        bom: true,
      });
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to download users CSV.');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadQuestionsCsv = async () => {
    setExporting('questions');
    setPageError(null);
    try {
      const token = await getFreshToken();
      await consoleDataApi.downloadQuestionsCsv(token, {
        from: qFrom || undefined,
        to: qTo || undefined,
        area: qArea !== 'all' ? qArea : undefined,
        language: qLang !== 'all' ? qLang : undefined,
        rating: qRating !== 'all' ? qRating : undefined,
        flaggedOnly: qFlaggedOnly,
        disagreementsOnly: qDisagreementsOnly,
        includeTestData,
        includeBeta1,
        bom: true,
      });
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to download questions CSV.');
    } finally {
      setExporting(null);
    }
  };

  const handleSubmitQuestionFeedback = async (
    askId: string,
    payload: ConsoleAskFeedbackPayload
  ): Promise<ConsoleAskFeedbackResponse> => {
    const token = await getFreshToken();
    const res = await consoleDataApi.submitQuestionFeedback(token, askId, payload);
    setOpenedQuestion((prev) =>
      prev && prev.id === askId ? {...prev, consoleFeedback: res.consoleFeedback} : prev
    );
    setQuestionsData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.id === askId ? {...item, consoleFeedback: res.consoleFeedback} : item
            ),
          }
        : prev
    );
    setUserDetail((prev) =>
      prev
        ? {
            ...prev,
            asks: prev.asks.map((item) =>
              item.id === askId ? {...item, consoleFeedback: res.consoleFeedback} : item
            ),
          }
        : prev
    );
    return res;
  };

  const handleDownloadAllExcel = async () => {
    setExporting('all');
    setPageError(null);
    try {
      const token = await getFreshToken();
      await consoleDataApi.downloadAllExcelCsv(token, {includeTestData, includeBeta1});
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to download Excel CSV.');
    } finally {
      setExporting(null);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminEmail.trim()) return;
    setAccessStatusMsg(null);
    setPageError(null);
    try {
      const token = await getFreshToken();
      const updated = await consoleDataApi.addAdmin(token, newAdminEmail.trim(), newAdminRole);
      setAccessData(updated);
      setNewAdminEmail('');
      setAccessStatusMsg(`Saved access for ${newAdminEmail.trim().toLowerCase()} (${newAdminRole}).`);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to add admin.');
    }
  };

  const handleRemoveAdmin = async (id: string, email: string) => {
    setAccessStatusMsg(null);
    setPageError(null);
    try {
      const token = await getFreshToken();
      const updated = await consoleDataApi.removeAdmin(token, id);
      setAccessData(updated);
      setAccessStatusMsg(`Removed access for ${email || id}.`);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Failed to remove admin.');
    }
  };

  const navItems = useMemo(() => {
    const base: Array<{id: ConsoleTab; label: string; icon: React.ReactNode}> = [
      {id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" />},
      {id: 'users', label: 'Users', icon: <Users className="w-4 h-4" />},
      {id: 'questions', label: 'Questions', icon: <MessageSquareText className="w-4 h-4" />},
    ];
    if (me?.canViewSafetyLog) {
      base.push({
        id: 'safety',
        label: 'Safety log',
        icon: <ShieldAlert className="w-4 h-4" />,
      });
    }
    if (me?.canManageAccess) {
      base.push({
        id: 'access',
        label: 'Access',
        icon: <KeyRound className="w-4 h-4" />,
      });
    }
    return base;
  }, [me]);

  const activeBreadcrumb = useMemo(() => {
    if (activeTab === 'overview') return 'Overview';
    if (activeTab === 'users') return 'Users';
    if (activeTab === 'user_detail') return `Users / ${userDetail?.profile.name || selectedUid || 'Detail'}`;
    if (activeTab === 'questions') return 'Questions';
    if (activeTab === 'safety') return 'Safety log';
    return 'Access';
  }, [activeTab, userDetail, selectedUid]);

  // -------------------------------------------------------------------------
  // Auth loading / Phone OTP & Google Sign-in / No Access states
  // -------------------------------------------------------------------------

  if (!authReady) {
    return (
      <div
        data-testid="console-auth-loader"
        role="status"
        aria-live="polite"
        className="dv-console-dark min-h-screen bg-[#0E1030] text-[#FBF5E6] flex items-center justify-center p-6"
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-7 w-7 rounded-full border-2 border-[#F2A93B]/30 border-t-[#F2A93B] animate-spin" />
          <div className="text-sm text-[#B9BBDD]">Verifying Divyantar Console session…</div>
        </div>
      </div>
    );
  }

  if (noAccessIdentity) {
    return (
      <ConsoleNoAccessCard
        theme="dark"
        maskedPhone={noAccessIdentity.maskedPhone}
        signedInEmail={noAccessIdentity.email}
        onSignOut={handleSignOut}
        detailMessage="This account is not in the Divyantar Console allowlist. Ask an owner to grant access or sign in with another number."
      />
    );
  }

  if (!me) {
    return (
      <ConsoleSignInCard
        theme="dark"
        title="Sign in to Divyantar Console"
        subtitle="Use your authorized Google account (admin or astrologer) to open the Divyantar Data Console."
        onSignedIn={verifyCurrentSession}
        allowGoogleSignIn
        onGoogleSignIn={handleGoogleSignIn}
        googleSigningIn={signingIn}
        externalError={authError}
      />
    );
  }

  // -------------------------------------------------------------------------
  // Authenticated Divyantar Console Shell
  // -------------------------------------------------------------------------

  const maxAreaCount = Math.max(1, ...(overview?.questionsByArea.map((a) => a.count) ?? [1]));
  const totalLangCount = Math.max(
    1,
    (overview?.languageSplit ?? []).reduce((sum, item) => sum + item.count, 0)
  );

  return (
    <div className="dv-console-dark h-[100dvh] max-h-[100dvh] w-full overflow-hidden bg-[#0E1030] text-[#FBF5E6] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:h-full lg:shrink-0 border-r border-white/10 bg-[#12153A] overflow-y-auto">
        <div className="px-5 py-5 border-b border-white/10">
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2A93B]">
            Divyantar
          </div>
          <div className="font-serif text-lg text-[#FBF5E6] mt-0.5">Console</div>
          <div className="text-[11px] text-[#868AB4] mt-1 font-mono truncate">
            {me.databaseId}
          </div>
          <a
            href="/console"
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#F2A93B] hover:text-[#FFD27D]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Analytics Dashboard
          </a>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const isActive =
              activeTab === item.id || (activeTab === 'user_detail' && item.id === 'users');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[#1C2052] text-[#F2A93B] border border-[#F2A93B]/25'
                    : 'text-[#B9BBDD] hover:text-[#FBF5E6] hover:bg-white/5 border border-transparent'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5">
          <div className="text-xs">
            <div className="text-[#FBF5E6] font-medium truncate">{me.email}</div>
            <div className="text-[#F2A93B] uppercase tracking-wider text-[10px] font-semibold mt-0.5">
              Role: {me.role}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/10 bg-[#161942] text-xs text-[#B9BBDD] hover:text-[#FBF5E6] hover:border-white/20 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main workspace */}
      <div
        data-testid="console-main-scroll"
        tabIndex={0}
        className="flex-1 min-w-0 min-h-0 h-full overflow-y-auto overscroll-y-contain flex flex-col focus:outline-none"
      >
        {/* Top bar (Mobile + Desktop) */}
        <header className="sticky top-0 z-20 bg-[#0E1030]/95 backdrop-blur border-b border-white/10 px-4 lg:px-6 py-3">
          <div className="max-w-[1160px] mx-auto flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-[#868AB4]">
                  <a href="/console" className="lg:hidden font-semibold text-[#F2A93B] hover:underline">
                    Divyantar Console
                  </a>
                  <span className="lg:hidden">/</span>
                  <span className="text-[#FBF5E6] font-medium truncate">{activeBreadcrumb}</span>
                </div>
                <div className="lg:hidden text-[11px] text-[#868AB4] truncate mt-0.5">
                  {me.email} · <span className="text-[#F2A93B] uppercase">{me.role}</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {me.canDownloadAllExcel && (
                  <button
                    type="button"
                    disabled={exporting !== null}
                    onClick={handleDownloadAllExcel}
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F2A93B]/35 bg-[#F2A93B]/10 text-xs font-medium text-[#F2A93B] hover:bg-[#F2A93B]/20 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {exporting === 'all' ? 'Preparing…' : 'Download all (Excel CSV)'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#161942] text-xs text-[#B9BBDD]"
                  aria-label="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Mobile horizontal nav */}
            <nav className="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1">
              {navItems.map((item) => {
                const isActive =
                  activeTab === item.id || (activeTab === 'user_detail' && item.id === 'users');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isActive
                        ? 'bg-[#1C2052] text-[#F2A93B] border border-[#F2A93B]/30'
                        : 'text-[#B9BBDD] border border-white/10 bg-[#161942]/60'
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Global data scope toggles */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#B9BBDD] pt-1 border-t border-white/5">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeTestData}
                    onChange={(e) => setIncludeTestData(e.target.checked)}
                    className="rounded border-white/25 bg-[#161942] accent-[#F2A93B]"
                  />
                  <span>Show test data</span>
                </label>

                {me.legacyDbAvailable && (
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeBeta1}
                      onChange={(e) => setIncludeBeta1(e.target.checked)}
                      className="rounded border-white/25 bg-[#161942] accent-[#F2A93B]"
                    />
                    <span>Include beta-1 data (old DB)</span>
                  </label>
                )}
              </div>

              {me.canDownloadAllExcel && (
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={handleDownloadAllExcel}
                  className="sm:hidden inline-flex items-center gap-1.5 text-[#F2A93B] font-medium whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  {exporting === 'all' ? 'Preparing…' : 'Download all (Excel CSV)'}
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main Content Container */}
        <main className="flex-1 px-4 lg:px-6 py-5">
          <div className="max-w-[1160px] mx-auto space-y-5">
            {pageError && (
              <div className="rounded-xl border border-[#E5484D]/40 bg-[#E5484D]/10 px-4 py-3 text-sm text-[#F9B4B6] flex items-center justify-between gap-3">
                <span>{pageError}</span>
                <button
                  type="button"
                  onClick={() => setPageError(null)}
                  className="text-xs underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* ============================================================= */}
            {/* TAB 1: OVERVIEW                                               */}
            {/* ============================================================= */}
            {activeTab === 'overview' && (
              <section className="space-y-5">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <h1 className="font-serif text-2xl text-[#FBF5E6]">Overview</h1>
                    <p className="text-xs text-[#868AB4] mt-0.5">
                      Live counts from {me.databaseId}
                      {includeBeta1 ? ' + beta-1 (read-only)' : ''} ·{' '}
                      {includeTestData ? 'Including qa_ test accounts' : 'Excluding qa_ test accounts'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadOverview()}
                    disabled={overviewLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#161942] text-xs text-[#B9BBDD] hover:text-[#FBF5E6] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                {/* Launch health card (today's live operational snapshot) */}
                <div
                  data-testid="console-launch-health-card"
                  className="rounded-xl border border-[#F2A93B]/30 bg-[#161942] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F2A93B]">
                        Launch health
                      </div>
                      <div className="text-xs text-[#868AB4] mt-0.5">
                        Today ({overview?.launchHealth?.dateIst ?? 'IST'}) · live operational telemetry
                      </div>
                    </div>
                    {overview?.launchHealth?.globalSoftAlert && (
                      <span className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#F2A93B]/20 text-[#F7B84F] border border-[#F2A93B]/40">
                        Soft cost alert
                      </span>
                    )}
                  </div>
                  {overview?.launchHealth?.globalSoftAlert && overview.launchHealth.softAlertMessage && (
                    <div className="rounded-lg border border-[#F2A93B]/40 bg-[#F2A93B]/10 px-3 py-2 text-xs text-[#FBF5E6]">
                      {overview.launchHealth.softAlertMessage}
                    </div>
                  )}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="rounded-lg border border-white/10 bg-[#0E1030]/60 p-3">
                      <div className="text-[10.5px] uppercase tracking-wider text-[#868AB4]">Asks today</div>
                      <div className="mt-1 font-serif text-2xl text-[#FBF5E6] tabular-nums">
                        {overview?.launchHealth?.asksToday ?? overview?.questionsToday ?? 0}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#0E1030]/60 p-3">
                      <div className="text-[10.5px] uppercase tracking-wider text-[#868AB4]">Failures today</div>
                      <div className="mt-1 font-serif text-2xl text-[#FBF5E6] tabular-nums">
                        {overview?.launchHealth?.failuresToday ?? 0}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#0E1030]/60 p-3">
                      <div className="text-[10.5px] uppercase tracking-wider text-[#868AB4]">Gemini ₹ today</div>
                      <div className="mt-1 font-serif text-2xl text-[#F2A93B] tabular-nums">
                        ₹{(overview?.launchHealth?.geminiCostInrToday ?? 0).toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#0E1030]/60 p-3">
                      <div className="text-[10.5px] uppercase tracking-wider text-[#868AB4]">OTPs sent today</div>
                      <div className="mt-1 font-serif text-2xl text-[#4FCB8A] tabular-nums">
                        {overview?.launchHealth?.otpsSentToday ?? 0}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Primary KPI strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-white/10 bg-[#161942] p-4">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[#868AB4]">
                      Total Users
                    </div>
                    <div className="mt-2 font-serif text-3xl text-[#FBF5E6] tabular-nums">
                      {overview ? overview.totalUsers.toLocaleString('en-IN') : '—'}
                    </div>
                    <div className="mt-2 text-xs text-[#B9BBDD] tabular-nums">
                      <span className="text-[#4FCB8A]">+{overview?.newUsersToday ?? 0}</span> today ·{' '}
                      <span>+{overview?.newUsers7d ?? 0}</span> 7d
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#161942] p-4">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[#868AB4]">
                      Questions Asked
                    </div>
                    <div className="mt-2 font-serif text-3xl text-[#FBF5E6] tabular-nums">
                      {overview ? overview.questionsAll.toLocaleString('en-IN') : '—'}
                    </div>
                    <div className="mt-2 text-xs text-[#B9BBDD] tabular-nums">
                      <span className="text-[#F2A93B]">{overview?.questionsToday ?? 0}</span> today ·{' '}
                      <span>{overview?.questions7d ?? 0}</span> 7d
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#161942] p-4">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[#868AB4]">
                      Average Rating
                    </div>
                    <div className="mt-2 font-serif text-3xl text-[#FBF5E6] tabular-nums">
                      {overview?.avgRatingScore != null ? `${overview.avgRatingScore} / 5` : '—'}
                    </div>
                    <div className="mt-2 text-xs text-[#B9BBDD] tabular-nums">
                      {overview?.ratedQuestionsCount ?? 0} rated answers
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#161942] p-4">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[#868AB4]">
                      Avg Cost / Question
                    </div>
                    <div className="mt-2 font-serif text-3xl text-[#FBF5E6] tabular-nums">
                      {overview?.avgCostPerQuestionUsd != null
                        ? formatCost(overview.avgCostPerQuestionUsd)
                        : '—'}
                    </div>
                    <div className="mt-2 text-xs text-[#B9BBDD] tabular-nums">
                      Unknown birth times: {overview?.unknownBirthTimesCount ?? 0}
                    </div>
                  </div>
                </div>

                {/* Secondary breakdown grid */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Questions by Area */}
                  <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#161942] p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[#FBF5E6]">Questions by Area</h2>
                      <span className="text-xs text-[#868AB4]">Recent sample</span>
                    </div>
                    {overview && overview.questionsByArea.length > 0 ? (
                      <div className="space-y-3">
                        {overview.questionsByArea.map((area) => {
                          const pct = Math.max(4, Math.round((area.count / maxAreaCount) * 100));
                          return (
                            <div key={area.key} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-[#D6D8F2]">
                                  {getUserFacingAreaLabel(area.key || area.label, 'en')}
                                </span>
                                <span className="font-mono tabular-nums text-[#FBF5E6]">
                                  {area.count}
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-[#0E1030] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#F2A93B]"
                                  style={{width: `${pct}%`}}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-[#868AB4] py-4">No questions recorded yet.</div>
                    )}
                  </div>

                  {/* Language Split + Quality Summary */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="rounded-xl border border-white/10 bg-[#161942] p-5 space-y-3.5">
                      <h2 className="text-sm font-semibold text-[#FBF5E6]">Language Split</h2>
                      {overview && overview.languageSplit.length > 0 ? (
                        <div className="space-y-2.5">
                          {overview.languageSplit.map((lang) => {
                            const pct = Math.round((lang.count / totalLangCount) * 100);
                            return (
                              <div
                                key={lang.key}
                                className="flex items-center justify-between text-xs py-1.5 border-b border-white/5 last:border-b-0"
                              >
                                <span className="text-[#D6D8F2]">{lang.label}</span>
                                <span className="font-mono tabular-nums text-[#FBF5E6]">
                                  {lang.count} <span className="text-[#868AB4]">({pct}%)</span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-xs text-[#868AB4]">No language data yet.</div>
                      )}
                    </div>

                    <div className="rounded-xl border border-white/10 bg-[#161942] p-5 space-y-3">
                      <h2 className="text-sm font-semibold text-[#FBF5E6]">Quality & Safety Signals</h2>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg bg-[#0E1030]/70 border border-white/5 p-2.5">
                          <div className="text-lg font-semibold text-[#4FCB8A] tabular-nums">
                            {overview?.ratingBreakdown.accurate ?? 0}
                          </div>
                          <div className="text-[11px] text-[#868AB4]">Accurate</div>
                        </div>
                        <div className="rounded-lg bg-[#0E1030]/70 border border-white/5 p-2.5">
                          <div className="text-lg font-semibold text-[#F0B44C] tabular-nums">
                            {overview?.ratingBreakdown.partly ?? 0}
                          </div>
                          <div className="text-[11px] text-[#868AB4]">Partly</div>
                        </div>
                        <div className="rounded-lg bg-[#0E1030]/70 border border-white/5 p-2.5">
                          <div className="text-lg font-semibold text-[#FF8A8E] tabular-nums">
                            {overview?.ratingBreakdown.not_really ?? 0}
                          </div>
                          <div className="text-[11px] text-[#868AB4]">Not really</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-xs pt-2 border-t border-white/5">
                        <span className="text-[#B9BBDD]">Safety redirects logged</span>
                        <span className="font-mono tabular-nums text-[#F0B44C]">
                          {overview?.safetyRedirectsCount ?? 0}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* ============================================================= */}
            {/* TAB 2: USERS                                                  */}
            {/* ============================================================= */}
            {activeTab === 'users' && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h1 className="font-serif text-2xl text-[#FBF5E6]">Users</h1>
                    <p className="text-xs text-[#868AB4] mt-0.5">
                      50 rows per page · Masked server-side for <span className="text-[#F2A93B]">{me.role}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {me.role === 'owner' && (
                      <button
                        type="button"
                        data-testid="console-erase-user-btn"
                        onClick={() => setEraseModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E5484D]/45 bg-[#E5484D]/12 text-xs font-medium text-[#F9B4B6] hover:bg-[#E5484D]/22 whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#FF8A8E]" />
                        Erase user data
                      </button>
                    )}

                    {me.canDownloadCsv && (
                      <button
                        type="button"
                        disabled={exporting !== null}
                        onClick={handleDownloadUsersCsv}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-[#1C2052] text-xs font-medium text-[#FBF5E6] hover:border-[#F2A93B]/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#F2A93B]" />
                        {exporting === 'users' ? 'Exporting…' : 'Download CSV'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Filters bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setUserCursorStack([null]);
                    setUserSearchApplied(userSearchInput.trim());
                    setUserCampaignApplied(userCampaignInput.trim());
                  }}
                  className="rounded-xl border border-white/10 bg-[#161942] p-3.5 grid grid-cols-2 lg:grid-cols-12 gap-2.5 items-end"
                >
                  <div className="col-span-2 lg:col-span-3">
                    <label className="block text-[11px] text-[#868AB4] mb-1">
                      Search name or phone
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#868AB4] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={userSearchInput}
                        onChange={(e) => setUserSearchInput(e.target.value)}
                        placeholder={me.role === 'analyst' ? 'Initials or UID…' : 'Name or phone…'}
                        className="w-full pl-8 pr-3 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6] placeholder-[#A6ABD4] focus:outline-none focus:border-[#F2A93B]/60"
                      />
                    </div>
                  </div>

                  <div className="col-span-1 lg:col-span-2">
                    <label className="block text-[11px] text-[#868AB4] mb-1">Source</label>
                    <select
                      aria-label="Filter by source"
                      value={userSource}
                      onChange={(e) => {
                        setUserCursorStack([null]);
                        setUserSource(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    >
                      <option value="all">All sources</option>
                      {Array.from(
                        new Set([...STANDARD_SOURCE_OPTIONS, ...(usersData?.availableSources ?? [])])
                      ).map((src) => (
                        <option key={src} value={src}>
                          {src}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-1 lg:col-span-2">
                    <label className="block text-[11px] text-[#868AB4] mb-1">Campaign</label>
                    <input
                      type="text"
                      aria-label="Filter by campaign"
                      value={userCampaignInput}
                      onChange={(e) => setUserCampaignInput(e.target.value)}
                      placeholder="utm_campaign…"
                      className="w-full px-2.5 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6] placeholder-[#A6ABD4]"
                    />
                  </div>

                  <div className="col-span-1 lg:col-span-2">
                    <label className="block text-[11px] text-[#868AB4] mb-1">Sort by</label>
                    <div className="flex gap-1">
                      <select
                        aria-label="Sort users by"
                        value={userSortBy}
                        onChange={(e) => {
                          setUserCursorStack([null]);
                          setUserSortBy(e.target.value as ConsoleUserSortField);
                        }}
                        className="flex-1 min-w-0 px-2 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                      >
                        <option value="signedUpAt">Signup date</option>
                        <option value="lastActiveAt">Last active</option>
                        <option value="source">Source</option>
                        <option value="campaign">Campaign</option>
                        <option value="questionsCount">Questions</option>
                        <option value="purchasesCount">Purchases</option>
                        <option value="revenueInr">Revenue</option>
                      </select>
                      <button
                        type="button"
                        aria-label="Toggle sort direction"
                        onClick={() => {
                          setUserCursorStack([null]);
                          setUserSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
                        }}
                        className="px-2 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#F2A93B] cursor-pointer"
                        title={userSortDir === 'desc' ? 'Descending' : 'Ascending'}
                      >
                        {userSortDir === 'desc' ? '↓' : '↑'}
                      </button>
                    </div>
                  </div>

                  <div className="col-span-1 lg:col-span-1">
                    <label className="block text-[11px] text-[#868AB4] mb-1">Lang</label>
                    <select
                      value={userLang}
                      onChange={(e) => {
                        setUserCursorStack([null]);
                        setUserLang(e.target.value);
                      }}
                      className="w-full px-2 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    >
                      {LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2 lg:col-span-2 flex gap-1.5">
                    <button
                      type="submit"
                      className="flex-1 px-3 py-2 rounded-lg bg-[#F2A93B] text-[#0E1030] text-xs font-semibold hover:bg-[#F7BD62] cursor-pointer"
                    >
                      Apply
                    </button>
                    {(userSearchInput ||
                      userSearchApplied ||
                      userFrom ||
                      userTo ||
                      userLang !== 'all' ||
                      userSource !== 'all' ||
                      userCampaignInput ||
                      userCampaignApplied ||
                      userSortBy !== 'signedUpAt' ||
                      userSortDir !== 'desc') && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserSearchInput('');
                          setUserSearchApplied('');
                          setUserFrom('');
                          setUserTo('');
                          setUserLang('all');
                          setUserSource('all');
                          setUserCampaignInput('');
                          setUserCampaignApplied('');
                          setUserSortBy('signedUpAt');
                          setUserSortDir('desc');
                          setUserCursorStack([null]);
                        }}
                        className="px-2.5 py-2 rounded-lg border border-white/10 text-xs text-[#B9BBDD] hover:text-[#FBF5E6] cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="col-span-1 lg:col-span-2">
                    <label className="block text-[11px] text-[#868AB4] mb-1">From date</label>
                    <input
                      type="date"
                      value={userFrom}
                      onChange={(e) => {
                        setUserCursorStack([null]);
                        setUserFrom(e.target.value);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    />
                  </div>

                  <div className="col-span-1 lg:col-span-2">
                    <label className="block text-[11px] text-[#868AB4] mb-1">To date</label>
                    <input
                      type="date"
                      value={userTo}
                      onChange={(e) => {
                        setUserCursorStack([null]);
                        setUserTo(e.target.value);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    />
                  </div>
                </form>

                {/* Desktop Table */}
                <div className="hidden md:block rounded-xl border border-white/10 bg-[#161942] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-white/10 bg-[#12153A] text-[11px] uppercase tracking-wider text-[#868AB4]">
                          <th className="py-3 px-3.5 font-medium">Name</th>
                          <th className="py-3 px-3 font-medium">Phone</th>
                          <th className="py-3 px-3 font-medium">Source</th>
                          <th className="py-3 px-3 font-medium">Campaign</th>
                          <th className="py-3 px-3 font-medium">Landing page</th>
                          <th className="py-3 px-3 font-medium">Signup date</th>
                          <th className="py-3 px-3 font-medium">Lang</th>
                          <th className="py-3 px-3 font-medium text-right">Questions</th>
                          <th className="py-3 px-3 font-medium text-right">Purchases</th>
                          <th className="py-3 px-3 font-medium text-right">Revenue (INR)</th>
                          <th className="py-3 px-3.5 font-medium">Last active</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {usersLoading ? (
                          <tr>
                            <td colSpan={11} className="py-10 text-center text-[#868AB4]">
                              Loading users…
                            </td>
                          </tr>
                        ) : usersData && usersData.items.length > 0 ? (
                          usersData.items.map((u) => (
                            <tr
                              key={`${u.sourceDb}-${u.uid}`}
                              onClick={() => openUserDetail(u.uid, u.sourceDb)}
                              className="hover:bg-[#1C2052] transition-colors cursor-pointer"
                            >
                              <td className="py-3 px-3.5 font-medium text-[#FBF5E6] whitespace-nowrap">
                                {u.name}
                                {u.sourceDb === 'beta1' && (
                                  <span className="ml-1.5 text-[10px] text-[#868AB4]">(beta-1)</span>
                                )}
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums text-[#D6D8F2] whitespace-nowrap">
                                {u.phone}
                              </td>
                              <td className="py-3 px-3 text-[#FBF5E6] whitespace-nowrap">
                                <span
                                  className={
                                    u.source === 'Unknown (before tracking)'
                                      ? 'text-[#868AB4]'
                                      : 'text-[#F2A93B]'
                                  }
                                >
                                  {u.source}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-[#B9BBDD] max-w-[130px] truncate">
                                {u.campaign || '—'}
                              </td>
                              <td className="py-3 px-3 font-mono text-[11px] text-[#B9BBDD] max-w-[140px] truncate">
                                {u.landingPage || '—'}
                              </td>
                              <td className="py-3 px-3 tabular-nums text-[#868AB4] whitespace-nowrap">
                                {formatDateShort(u.signedUpAt)}
                              </td>
                              <td className="py-3 px-3 text-[#B9BBDD] whitespace-nowrap">
                                {formatLanguageShort(u.language)}
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums text-right text-[#F2A93B]">
                                {u.questionsCount}
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums text-right text-[#D6D8F2]">
                                {u.purchasesCount}
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums text-right text-[#4FCB8A]">
                                ₹{Math.round(u.revenueInr || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-3 px-3.5 tabular-nums text-[#868AB4] whitespace-nowrap">
                                {formatDateShort(u.lastActiveAt)}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={11} className="py-10 text-center text-[#868AB4]">
                              No users match these filters.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile User Cards (< 768px, zero horizontal overflow) */}
                <div className="md:hidden space-y-2.5">
                  {usersLoading ? (
                    <div className="rounded-xl border border-white/10 bg-[#161942] p-6 text-center text-xs text-[#868AB4]">
                      Loading users…
                    </div>
                  ) : usersData && usersData.items.length > 0 ? (
                    usersData.items.map((u) => (
                      <button
                        key={`${u.sourceDb}-${u.uid}`}
                        type="button"
                        onClick={() => openUserDetail(u.uid, u.sourceDb)}
                        className="w-full text-left rounded-xl border border-white/10 bg-[#161942] p-4 space-y-2 hover:border-[#F2A93B]/40 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium text-sm text-[#FBF5E6] truncate">
                              {u.name}
                            </div>
                            <div className="font-mono text-xs text-[#B9BBDD] tabular-nums">
                              {u.phone}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-mono text-[#4FCB8A] tabular-nums">
                              ₹{Math.round(u.revenueInr || 0).toLocaleString('en-IN')} ({u.purchasesCount})
                            </div>
                            <div className="text-[11px] font-mono text-[#F2A93B] tabular-nums">
                              {u.questionsCount} questions
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[#B9BBDD] pt-2 border-t border-white/5">
                          <div className="truncate">
                            <span className="text-[#868AB4]">Source:</span>{' '}
                            <span className="text-[#F2A93B]">{u.source}</span>
                          </div>
                          <div className="truncate">
                            <span className="text-[#868AB4]">Campaign:</span> {u.campaign || '—'}
                          </div>
                          <div className="truncate col-span-2 font-mono text-[10px]">
                            <span className="text-[#868AB4] font-sans">Landing:</span>{' '}
                            {u.landingPage || '—'}
                          </div>
                          <div className="truncate">
                            <span className="text-[#868AB4]">Lang:</span>{' '}
                            {formatLanguageShort(u.language)}
                          </div>
                          <div className="truncate">
                            <span className="text-[#868AB4]">Joined:</span>{' '}
                            {formatDateShort(u.signedUpAt)}
                          </div>
                          <div className="truncate">
                            <span className="text-[#868AB4]">Active:</span>{' '}
                            {formatDateShort(u.lastActiveAt)}
                          </div>
                        </div>
                      </button>
                    ))
                  ) : (
                    <div className="rounded-xl border border-white/10 bg-[#161942] p-6 text-center text-xs text-[#868AB4]">
                      No users match these filters.
                    </div>
                  )}
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between text-xs text-[#B9BBDD]">
                  <span className="tabular-nums">
                    Page {userCursorStack.length} · Showing {usersData?.items.length ?? 0} rows
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={userCursorStack.length <= 1 || usersLoading}
                      onClick={() => setUserCursorStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 bg-[#161942] disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={!usersData?.hasMore || !usersData?.nextCursor || usersLoading}
                      onClick={() => {
                        if (usersData?.nextCursor) {
                          setUserCursorStack((s) => [...s, usersData.nextCursor]);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 bg-[#161942] disabled:opacity-40 cursor-pointer"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* ============================================================= */}
            {/* TAB 3: USER DETAIL                                            */}
            {/* ============================================================= */}
            {activeTab === 'user_detail' && (
              <section className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('users')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F2A93B] hover:text-[#FFD27D] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back to Users
                  </button>
                        <div className="flex flex-wrap items-center gap-2">
                          {selectedUid && (
                            <span className="text-[11px] font-mono text-[#868AB4] truncate">
                              UID: {selectedUid}
                            </span>
                          )}
                          {me.role === 'owner' && (
                            <button
                              type="button"
                              onClick={() => setEraseModalOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5484D]/45 bg-[#E5484D]/12 text-xs font-medium text-[#F9B4B6] hover:bg-[#E5484D]/22 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-[#FF8A8E]" />
                              Erase user data
                            </button>
                          )}
                        </div>
                      </div>

                {userDetailLoading || !userDetail ? (
                  <div className="rounded-xl border border-white/10 bg-[#161942] p-8 text-center text-xs text-[#868AB4]">
                    {userDetailLoading ? 'Loading profile and Q&A thread…' : 'Select a user from Users.'}
                  </div>
                ) : (
                  <>
                    {/* Profile Card */}
                    <div className="rounded-xl border border-white/10 bg-[#161942] p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/10">
                        <div>
                          <h1 className="font-serif text-2xl text-[#FBF5E6]">
                            {userDetail.profile.name}
                          </h1>
                          <div className="text-xs font-mono text-[#F2A93B] tabular-nums mt-0.5">
                            {userDetail.profile.phone}
                          </div>
                        </div>
                        <div className="text-left sm:text-right text-xs text-[#B9BBDD] tabular-nums">
                          <div>Joined {formatDateTime(userDetail.profile.signedUpAt)}</div>
                          <div className="text-[#868AB4]">
                            Last active {formatDateTime(userDetail.profile.lastActiveAt)}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Date of birth</div>
                          <div className="text-[#FBF5E6] font-medium tabular-nums mt-0.5">
                            {userDetail.profile.dob}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Time of birth</div>
                          <div
                            className={`font-medium tabular-nums mt-0.5 ${
                              userDetail.profile.birthTime === 'unknown'
                                ? 'text-[#F0B44C]'
                                : 'text-[#FBF5E6]'
                            }`}
                          >
                            {userDetail.profile.birthTime}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Birth place</div>
                          <div className="text-[#FBF5E6] font-medium mt-0.5">
                            {userDetail.profile.birthPlace}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Gender</div>
                          <div className="text-[#FBF5E6] font-medium mt-0.5 capitalize">
                            {userDetail.profile.gender}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Language</div>
                          <div className="text-[#FBF5E6] font-medium mt-0.5">
                            {formatLanguageShort(userDetail.profile.language)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Activity</div>
                          <div className="text-[#FBF5E6] font-medium tabular-nums mt-0.5">
                            {userDetail.asks.length} asks · {userDetail.familyMembers.length} family
                          </div>
                        </div>
                      </div>

                      {/* Acquisition Source & Revenue Summary */}
                      <div className="pt-3 border-t border-white/10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Acquisition source</div>
                          <div className="text-[#F2A93B] font-medium mt-0.5">
                            {userDetail.profile.source}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Campaign</div>
                          <div
                            className="text-[#FBF5E6] font-medium mt-0.5 truncate"
                            title={userDetail.profile.campaign || '—'}
                          >
                            {userDetail.profile.campaign || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Ad name</div>
                          <div
                            data-testid="user-detail-ad-name"
                            className="text-[#FBF5E6] font-medium mt-0.5 truncate"
                            title={userDetail.profile.adName || '—'}
                          >
                            {userDetail.profile.adName || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Landing page</div>
                          <div className="text-[#FBF5E6] font-mono text-[11px] mt-0.5 truncate">
                            {userDetail.profile.landingPage || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Purchases</div>
                          <div className="text-[#FBF5E6] font-medium tabular-nums mt-0.5">
                            {userDetail.profile.purchasesCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#868AB4] text-[11px]">Revenue (INR)</div>
                          <div className="text-[#4FCB8A] font-medium tabular-nums mt-0.5">
                            ₹{Math.round(userDetail.profile.revenueInr || 0).toLocaleString('en-IN')}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Family Members */}
                    <div className="rounded-xl border border-white/10 bg-[#161942] p-5 space-y-3">
                      <h2 className="text-sm font-semibold text-[#FBF5E6]">
                        Family Members ({userDetail.familyMembers.length})
                      </h2>
                      {userDetail.familyMembers.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {userDetail.familyMembers.map((m) => (
                            <div
                              key={m.id}
                              className="rounded-lg border border-white/10 bg-[#0E1030]/60 p-3.5 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-[#FBF5E6]">{m.name}</span>
                                <span className="text-[11px] text-[#F2A93B] capitalize">
                                  {m.relation}
                                </span>
                              </div>
                              <div className="text-[#B9BBDD] tabular-nums">
                                DOB: {m.dob} · Time:{' '}
                                <span className={m.birthTime === 'unknown' ? 'text-[#F0B44C]' : ''}>
                                  {m.birthTime}
                                </span>
                              </div>
                              <div className="text-[#868AB4]">
                                {m.birthPlace}
                                {m.gender && m.gender !== '—' ? ` · ${m.gender}` : ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-[#868AB4]">No family members added.</div>
                      )}
                    </div>

                    {/* Chronological Q&A Thread */}
                    <div className="space-y-3">
                      <h2 className="text-sm font-semibold text-[#FBF5E6]">
                        Q&A Thread — Chronological ({userDetail.asks.length})
                      </h2>

                      {userDetail.asks.length === 0 ? (
                        <div className="rounded-xl border border-white/10 bg-[#161942] p-6 text-xs text-[#868AB4]">
                          No questions asked yet.
                        </div>
                      ) : (
                        userDetail.asks.map((ask, idx) => (
                          <article
                            key={ask.id}
                            className="rounded-xl border border-white/10 bg-[#161942] p-4 sm:p-5 space-y-3.5"
                          >
                            {/* Thread item metadata header */}
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-2.5 border-b border-white/10">
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                <span className="font-mono text-[#868AB4]">#{idx + 1}</span>
                                <span className="text-[#F2A93B] font-medium">
                                  For: {ask.forProfileName}
                                </span>
                                <span className="text-[#868AB4]">·</span>
                                <span className="text-[#B9BBDD]">
                                  {getUserFacingAreaLabel(ask.area, 'en')}
                                </span>
                                <span className="text-[#868AB4]">·</span>
                                <span className="text-[#B9BBDD]">
                                  {formatLanguageShort(ask.language)}
                                </span>
                              </div>
                              <div className="text-[#868AB4] tabular-nums">
                                {formatDateTime(ask.createdAt)}
                              </div>
                            </div>

                            {/* User Question */}
                            <div className="text-[15px] font-medium text-[#FBF5E6] leading-snug">
                              “{ask.question || '(Empty question)'}”
                            </div>

                            {/* Full Structured Answer */}
                            <StructuredAnswerViewer
                              answer={ask.answer}
                              redirectMessage={ask.redirectMessage}
                              safetyResponse={ask.safetyResponse}
                              safetyKind={ask.safetyKind}
                            />

                            {/* Footer meta: model, latency, cost, rating */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/5 text-[11px] text-[#868AB4] tabular-nums">
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span>Model: {ask.model}</span>
                                <span>Latency: {formatLatency(ask.latencyMs)}</span>
                                <span>Cost: {formatCost(ask.costUsd)}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span style={{color: getRatingColor(ask.userRating)}}>
                                  Rating: {formatRatingLabel(ask.userRating)}
                                </span>
                                {ask.offTopic && (
                                  <span className="text-[#F0B44C]">· Off-topic</span>
                                )}
                                {ask.safetyRedirect && (
                                  <span className="text-[#FF8A8E]">· Safety redirect</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenedQuestionTab('why');
                                    setOpenedQuestion(ask);
                                  }}
                                  className="ml-1 px-2.5 py-1 rounded border border-[#F2A93B]/35 bg-[#F2A93B]/10 text-[#F2A93B] font-semibold hover:bg-[#F2A93B]/20 cursor-pointer"
                                >
                                  Inspect Why / Tech →
                                </button>
                              </div>
                            </div>
                          </article>
                        ))
                      )}
                    </div>
                  </>
                )}
              </section>
            )}

            {/* ============================================================= */}
            {/* TAB 4: QUESTIONS FEED                                         */}
            {/* ============================================================= */}
            {activeTab === 'questions' && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h1 className="font-serif text-2xl text-[#FBF5E6]">Questions</h1>
                    <p className="text-xs text-[#868AB4] mt-0.5">
                      Tap any question to inspect the full structured answer as the user saw it.
                    </p>
                  </div>
                  {me.canDownloadCsv && (
                    <button
                      type="button"
                      disabled={exporting !== null}
                      onClick={handleDownloadQuestionsCsv}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-[#1C2052] text-xs font-medium text-[#FBF5E6] hover:border-[#F2A93B]/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#F2A93B]" />
                      {exporting === 'questions' ? 'Exporting…' : 'Download CSV'}
                    </button>
                  )}
                </div>

                {/* Filters */}
                <div className="rounded-xl border border-white/10 bg-[#161942] p-3.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end">
                  <div>
                    <label className="block text-[11px] text-[#868AB4] mb-1">From date</label>
                    <input
                      type="date"
                      value={qFrom}
                      onChange={(e) => {
                        setQCursorStack([null]);
                        setQFrom(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#868AB4] mb-1">To date</label>
                    <input
                      type="date"
                      value={qTo}
                      onChange={(e) => {
                        setQCursorStack([null]);
                        setQTo(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#868AB4] mb-1">Area</label>
                    <select
                      value={qArea}
                      onChange={(e) => {
                        setQCursorStack([null]);
                        setQArea(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    >
                      {AREA_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#868AB4] mb-1">Language</label>
                    <select
                      value={qLang}
                      onChange={(e) => {
                        setQCursorStack([null]);
                        setQLang(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    >
                      {LANGUAGE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#868AB4] mb-1">Rating</label>
                    <select
                      value={qRating}
                      onChange={(e) => {
                        setQCursorStack([null]);
                        setQRating(e.target.value);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    >
                      {RATING_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pb-1.5 col-span-2 sm:col-span-3 lg:col-span-6 pt-1 border-t border-white/5">
                    <label className="inline-flex items-center gap-2 text-xs text-[#D6D8F2] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={qFlaggedOnly}
                        onChange={(e) => {
                          setQCursorStack([null]);
                          setQFlaggedOnly(e.target.checked);
                        }}
                        className="rounded border-white/25 bg-[#0E1030] accent-[#F2A93B]"
                      />
                      <span>Flagged only</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-[#D6D8F2] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={qDisagreementsOnly}
                        onChange={(e) => {
                          setQCursorStack([null]);
                          setQDisagreementsOnly(e.target.checked);
                        }}
                        className="rounded border-white/25 bg-[#0E1030] accent-[#E5484D]"
                      />
                      <span>Disagreements only</span>
                    </label>
                    {me?.canSubmitFeedback && (
                      <button
                        type="button"
                        data-testid="console-audit-verdicts-btn"
                        disabled={verdictAuditLoading}
                        onClick={async () => {
                          setVerdictAuditLoading(true);
                          setPageError(null);
                          try {
                            const token = await getFreshToken();
                            const res = await consoleDataApi.auditQuestionVerdicts(token, {
                              includeTestData,
                              includeBeta1,
                            });
                            setVerdictAuditResult(res);
                          } catch (err) {
                            setPageError(
                              err instanceof Error ? err.message : 'Verdict consistency audit failed.'
                            );
                          } finally {
                            setVerdictAuditLoading(false);
                          }
                        }}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[#F2A93B]/40 bg-[#F2A93B]/15 px-3 py-1.5 text-xs font-semibold text-[#F7B84F] hover:bg-[#F2A93B]/25 disabled:opacity-50"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>{verdictAuditLoading ? 'Auditing verdicts…' : 'Audit verdicts'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {verdictAuditResult && (
                  <div
                    data-testid="console-verdict-audit-panel"
                    className="rounded-xl border border-[#F2A93B]/35 bg-[#1A1D4D] p-4 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="font-semibold text-[#FBF5E6]">
                          Stored-answer verdict consistency audit
                        </p>
                        <p className="text-[#B9BBDD] tabular-nums">
                          Scanned {verdictAuditResult.scannedCount} · Passed {verdictAuditResult.passedCount} ·{' '}
                          <span className={verdictAuditResult.failedCount > 0 ? 'text-rose-300 font-semibold' : 'text-emerald-300 font-semibold'}>
                            Failed {verdictAuditResult.failedCount}
                          </span>{' '}
                          · Skipped {verdictAuditResult.skippedCount}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setVerdictAuditResult(null)}
                        className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-[#B9BBDD] hover:text-[#FBF5E6]"
                      >
                        Dismiss
                      </button>
                    </div>

                    {verdictAuditResult.failures.length === 0 ? (
                      <p className="text-emerald-300">
                        All directional stored answers match their opening advice.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-white/10 text-[11px] text-[#9EA2CC]">
                              <th className="py-2 pr-3 font-medium">Ask ID</th>
                              <th className="py-2 px-2 font-medium">Verdict</th>
                              <th className="py-2 px-2 font-medium">Opening advice</th>
                              <th className="py-2 px-2 font-medium">Stored valid</th>
                              <th className="py-2 px-2 font-medium">Opening snippet</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/10">
                            {verdictAuditResult.failures.map((f) => (
                              <tr key={`${f.sourceDb}-${f.id}`} className="text-[#FBF5E6]">
                                <td className="py-2 pr-3 font-mono text-[11px] text-[#F7B84F]">
                                  {f.id}
                                </td>
                                <td className="py-2 px-2 whitespace-nowrap font-semibold text-rose-300">
                                  {f.storedVerdict}
                                </td>
                                <td className="py-2 px-2 whitespace-nowrap text-amber-200">
                                  {f.matchedPhrase || f.actualBucket} ({f.language})
                                </td>
                                <td className="py-2 px-2 whitespace-nowrap">
                                  {f.storedValidationPassed === true
                                    ? 'Pass (stale)'
                                    : f.storedValidationPassed === false
                                      ? 'Fail'
                                      : '—'}
                                </td>
                                <td className="py-2 px-2 text-[#D4D5EE] max-w-[340px] truncate">
                                  {f.openingSnippet}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* Desktop Questions Table */}
                <div className="hidden md:block rounded-xl border border-white/10 bg-[#161942] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-white/10 bg-[#12153A] text-[11px] uppercase tracking-wider text-[#868AB4]">
                          <th className="py-3 px-3.5 font-medium">Question</th>
                          <th className="py-3 px-3 font-medium">User</th>
                          <th className="py-3 px-2.5 font-medium">Area</th>
                          <th className="py-3 px-2.5 font-medium">Verdict</th>
                          <th className="py-3 px-2.5 font-medium text-right">Rules</th>
                          <th className="py-3 px-2.5 font-medium">Agree</th>
                          <th className="py-3 px-2.5 font-medium">Valid</th>
                          <th className="py-3 px-2.5 font-medium">Rating</th>
                          <th className="py-3 px-2.5 font-medium">Flags</th>
                          <th className="py-3 px-3.5 font-medium text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {questionsLoading ? (
                          <tr>
                            <td colSpan={10} className="py-10 text-center text-[#868AB4]">
                              Loading questions…
                            </td>
                          </tr>
                        ) : questionsData && questionsData.items.length > 0 ? (
                          questionsData.items.map((item) => (
                            <tr
                              key={`${item.sourceDb}-${item.id}`}
                              onClick={() => {
                                setOpenedQuestionTab('answer');
                                setOpenedQuestion(item);
                              }}
                              className="hover:bg-[#1C2052] transition-colors cursor-pointer"
                            >
                              <td className="py-3 px-3.5 text-[#FBF5E6] max-w-[260px]">
                                <div className="line-clamp-2 font-medium leading-snug">
                                  {item.question || '—'}
                                </div>
                                <div className="text-[10px] text-[#868AB4] mt-0.5">
                                  For: {item.forProfileName} · {formatLanguageShort(item.language)}
                                </div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="text-[#FBF5E6]">{item.userName}</div>
                                <div className="text-[11px] font-mono text-[#868AB4] tabular-nums">
                                  {item.userPhone}
                                </div>
                              </td>
                              <td className="py-3 px-2.5 text-[#B9BBDD] whitespace-nowrap">
                                {getUserFacingAreaLabel(item.area, 'en')}
                              </td>
                              <td className="py-3 px-2.5 text-[#F2A93B] whitespace-nowrap">
                                {item.verdict || '—'}
                              </td>
                              <td className="py-3 px-2.5 text-right font-mono tabular-nums text-[#D6D8F2] whitespace-nowrap">
                                {item.rulesMatchedCount !== null ? item.rulesMatchedCount : '—'}
                              </td>
                              <td className="py-3 px-2.5 whitespace-nowrap font-medium">
                                {item.verdictAgreement === true ? (
                                  <span className="text-[#4FCB8A]">Yes</span>
                                ) : item.verdictAgreement === false ? (
                                  <span className="text-[#FF8A8E] font-semibold">No</span>
                                ) : (
                                  <span className="text-[#868AB4]">—</span>
                                )}
                              </td>
                              <td className="py-3 px-2.5 whitespace-nowrap font-medium">
                                {item.validationPassed === true ? (
                                  <span className="text-[#4FCB8A]">Pass</span>
                                ) : item.validationPassed === false ? (
                                  <span className="text-[#FF8A8E] font-semibold">Fail</span>
                                ) : (
                                  <span className="text-[#868AB4]">—</span>
                                )}
                              </td>
                              <td
                                className="py-3 px-2.5 whitespace-nowrap"
                                style={{color: getRatingColor(item.userRating)}}
                              >
                                {formatRatingLabel(item.userRating)}
                              </td>
                              <td className="py-3 px-2.5 whitespace-nowrap">
                                {item.safetyRedirect ? (
                                  <span className="text-[#FF8A8E] font-medium">Safety</span>
                                ) : item.offTopic ? (
                                  <span className="text-[#F0B44C] font-medium">Off-topic</span>
                                ) : (
                                  <span className="text-[#868AB4]">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3.5 text-right text-[#868AB4] tabular-nums whitespace-nowrap">
                                {formatDateTime(item.createdAt)}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={10} className="py-10 text-center text-[#868AB4]">
                              No questions match these filters.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Questions Cards (< 768px) */}
                <div className="md:hidden space-y-2.5">
                  {questionsLoading ? (
                    <div className="rounded-xl border border-white/10 bg-[#161942] p-6 text-center text-xs text-[#868AB4]">
                      Loading questions…
                    </div>
                  ) : questionsData && questionsData.items.length > 0 ? (
                    questionsData.items.map((item) => (
                      <button
                        key={`${item.sourceDb}-${item.id}`}
                        type="button"
                        onClick={() => {
                          setOpenedQuestionTab('answer');
                          setOpenedQuestion(item);
                        }}
                        className="w-full text-left rounded-xl border border-white/10 bg-[#161942] p-4 space-y-2 hover:border-[#F2A93B]/40 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[#F2A93B] font-medium truncate">
                            {item.userName} · For: {item.forProfileName}
                          </span>
                          <span className="text-[#868AB4] tabular-nums shrink-0">
                            {formatDateShort(item.createdAt)}
                          </span>
                        </div>
                        <div className="text-sm font-medium text-[#FBF5E6] leading-snug line-clamp-2">
                          {item.question || '—'}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-white/5">
                          <span className="text-[#B9BBDD]">
                            {getUserFacingAreaLabel(item.area, 'en')} · {formatLanguageShort(item.language)}
                            {item.verdict ? ` · ${item.verdict}` : ''}
                          </span>
                          <span className="flex items-center gap-2 tabular-nums">
                            {item.rulesMatchedCount !== null && (
                              <span className="text-[#D6D8F2]">{item.rulesMatchedCount}r</span>
                            )}
                            {item.verdictAgreement === false && (
                              <span className="text-[#FF8A8E] font-semibold">Disagree</span>
                            )}
                            {item.verdictAgreement === true && (
                              <span className="text-[#4FCB8A]">Agree</span>
                            )}
                            {item.validationPassed === true && (
                              <span className="text-[#4FCB8A]">Pass</span>
                            )}
                            {item.validationPassed === false && (
                              <span className="text-[#FF8A8E] font-semibold">Fail</span>
                            )}
                            {item.safetyRedirect && (
                              <span className="text-[#FF8A8E] font-semibold">Safety</span>
                            )}
                            {item.offTopic && !item.safetyRedirect && (
                              <span className="text-[#F0B44C] font-semibold">Off-topic</span>
                            )}
                            <span style={{color: getRatingColor(item.userRating)}}>
                              {formatRatingLabel(item.userRating)}
                            </span>
                          </span>
                        </div>
                      </button>
                    ))
                  ) : (
                    <div className="rounded-xl border border-white/10 bg-[#161942] p-6 text-center text-xs text-[#868AB4]">
                      No questions match these filters.
                    </div>
                  )}
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between text-xs text-[#B9BBDD]">
                  <span className="tabular-nums">
                    Page {qCursorStack.length} · Showing {questionsData?.items.length ?? 0} rows
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={qCursorStack.length <= 1 || questionsLoading}
                      onClick={() => setQCursorStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 bg-[#161942] disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={!questionsData?.hasMore || !questionsData?.nextCursor || questionsLoading}
                      onClick={() => {
                        if (questionsData?.nextCursor) {
                          setQCursorStack((s) => [...s, questionsData.nextCursor]);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 bg-[#161942] disabled:opacity-40 cursor-pointer"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* ============================================================= */}
            {/* TAB 5: SAFETY LOG (OWNER ONLY)                                */}
            {/* ============================================================= */}
            {activeTab === 'safety' && me.canViewSafetyLog && (
              <section className="space-y-4">
                <div>
                  <h1 className="font-serif text-2xl text-[#FBF5E6]">Safety Log</h1>
                  <p className="text-xs text-[#868AB4] mt-0.5">
                    Owner-only feed of asks intercepted with helpline or safety redirects (`safetyRedirect: true`).
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#161942] divide-y divide-white/5">
                  {safetyLoading ? (
                    <div className="p-8 text-center text-xs text-[#868AB4]">Loading safety log…</div>
                  ) : safetyData && safetyData.items.length > 0 ? (
                    safetyData.items.map((item) => (
                      <button
                        key={`${item.sourceDb}-${item.id}`}
                        type="button"
                        onClick={() => setOpenedSafetyItem(item)}
                        className="w-full text-left p-4 hover:bg-[#1C2052] transition-colors space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="text-[#FF8A8E] font-semibold uppercase tracking-wider text-[11px]">
                              {item.safetyKind.replace(/_/g, ' ')}
                            </span>
                            <span className="text-[#868AB4]">·</span>
                            <span className="text-[#FBF5E6] font-medium">{item.userName}</span>
                            <span className="font-mono text-[#868AB4] tabular-nums">
                              {item.userPhone}
                            </span>
                          </div>
                          <span className="text-[#868AB4] tabular-nums">
                            {formatDateTime(item.createdAt)}
                          </span>
                        </div>
                        <div className="text-sm text-[#FBF5E6]">
                          {item.question || '(Redacted or empty text)'}
                        </div>
                        {item.redirectMessage && (
                          <div className="text-xs text-[#B9BBDD] line-clamp-1">
                            Redirect: {item.redirectMessage}
                          </div>
                        )}
                      </button>
                    ))
                  ) : (
                    <div className="p-8 text-center text-xs text-[#868AB4]">
                      No safety redirects recorded in this view.
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-[#B9BBDD]">
                  <span>Page {safetyCursorStack.length}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safetyCursorStack.length <= 1 || safetyLoading}
                      onClick={() =>
                        setSafetyCursorStack((s) => (s.length > 1 ? s.slice(0, -1) : s))
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 bg-[#161942] disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={!safetyData?.hasMore || !safetyData?.nextCursor || safetyLoading}
                      onClick={() => {
                        if (safetyData?.nextCursor) {
                          setSafetyCursorStack((s) => [...s, safetyData.nextCursor]);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 bg-[#161942] disabled:opacity-40"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* ============================================================= */}
            {/* TAB 6: ACCESS & AUDIT LOG (OWNER ONLY)                        */}
            {/* ============================================================= */}
            {activeTab === 'access' && me.canManageAccess && (
              <section className="space-y-5">
                <div>
                  <h1 className="font-serif text-2xl text-[#FBF5E6]">Access & Audit Log</h1>
                  <p className="text-xs text-[#868AB4] mt-0.5">
                    Manage Google allowlist roles and inspect the latest 50 console views & exports.
                  </p>
                </div>

                {accessStatusMsg && (
                  <div className="rounded-xl border border-[#4FCB8A]/35 bg-[#4FCB8A]/10 px-4 py-2.5 text-xs text-[#B9F5D4]">
                    {accessStatusMsg}
                  </div>
                )}

                {/* Add Admin Form */}
                <form
                  onSubmit={handleAddAdmin}
                  className="rounded-xl border border-white/10 bg-[#161942] p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
                >
                  <div className="flex-1">
                    <label className="block text-[11px] text-[#868AB4] mb-1">Google Email</label>
                    <input
                      type="email"
                      required
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="astrologer@example.com"
                      className="w-full px-3 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6] placeholder-[#A6ABD4]"
                    />
                  </div>
                  <div className="sm:w-44">
                    <label className="block text-[11px] text-[#868AB4] mb-1">Role</label>
                    <select
                      value={newAdminRole}
                      onChange={(e) => setNewAdminRole(e.target.value as ConsoleRole)}
                      className="w-full px-3 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6]"
                    >
                      <option value="owner">Owner (full access)</option>
                      <option value="astrologer">Astrologer (phone masked)</option>
                      <option value="analyst">Analyst (initials, no CSV)</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#F2A93B] text-[#0E1030] text-xs font-semibold hover:bg-[#F7BD62] whitespace-nowrap cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add / Update
                  </button>
                </form>

                {/* Allowlist Table */}
                <div className="rounded-xl border border-white/10 bg-[#161942] overflow-hidden">
                  <div className="px-4 py-3 border-b border-white/10 bg-[#12153A] text-xs font-semibold text-[#FBF5E6]">
                    Allowlisted Admins ({accessData?.admins.length ?? 0})
                  </div>
                  <div className="divide-y divide-white/5">
                    {accessLoading ? (
                      <div className="p-6 text-center text-xs text-[#868AB4]">Loading admins…</div>
                    ) : accessData && accessData.admins.length > 0 ? (
                      accessData.admins.map((entry) => (
                        <div
                          key={entry.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="text-[#FBF5E6] font-medium truncate">
                              {entry.email || entry.phone || entry.id}
                            </div>
                            <div className="text-[11px] text-[#868AB4]">
                              Role:{' '}
                              <span className="text-[#F2A93B] uppercase font-semibold">
                                {entry.role}
                              </span>
                              {entry.addedBy ? ` · Added by ${entry.addedBy}` : ''}
                            </div>
                          </div>
                          {entry.email !== me.email && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveAdmin(entry.id, entry.email)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5484D]/30 text-[#F9B4B6] hover:bg-[#E5484D]/15 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remove
                            </button>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="p-6 text-center text-xs text-[#868AB4]">No admins found.</div>
                    )}
                  </div>
                </div>

                {/* Latest 50 Audit Logs */}
                <div className="rounded-xl border border-white/10 bg-[#161942] overflow-hidden">
                  <div className="px-4 py-3 border-b border-white/10 bg-[#12153A] text-xs font-semibold text-[#FBF5E6]">
                    Recent Activity Audit (Latest 50)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#868AB4]">
                          <th className="py-2.5 px-4 font-medium">When (IST)</th>
                          <th className="py-2.5 px-3 font-medium">Who</th>
                          <th className="py-2.5 px-3 font-medium">Role</th>
                          <th className="py-2.5 px-3 font-medium">Action</th>
                          <th className="py-2.5 px-4 font-medium">Target / Rows</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {accessData && accessData.auditLogs.length > 0 ? (
                          accessData.auditLogs.map((log) => (
                            <tr key={log.id}>
                              <td className="py-2.5 px-4 tabular-nums text-[#868AB4] whitespace-nowrap">
                                {formatDateTime(log.createdAt)}
                              </td>
                              <td className="py-2.5 px-3 text-[#FBF5E6] whitespace-nowrap">
                                {log.actorEmail}
                              </td>
                              <td className="py-2.5 px-3 text-[#F2A93B] uppercase text-[10px] font-semibold whitespace-nowrap">
                                {log.actorRole}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[#D6D8F2] whitespace-nowrap">
                                {log.action}
                              </td>
                              <td className="py-2.5 px-4 text-[#B9BBDD]">
                                {log.target || '—'}
                                {log.rowCount != null ? ` (${log.rowCount} rows)` : ''}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-[#868AB4]">
                              No audit logs yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}
          </div>
        </main>
      </div>

      {/* ================================================================= */}
      {/* QUESTION DETAIL MODAL (Answer | Why | Tech)                       */}
      {/* ================================================================= */}
      {openedQuestion && (
        <QuestionDetailModal
          item={openedQuestion}
          role={me.role}
          canSubmitFeedback={me.canSubmitFeedback}
          initialTab={openedQuestionTab}
          onClose={() => setOpenedQuestion(null)}
          onOpenUser={(uid, sourceDb) => openUserDetail(uid, sourceDb)}
          onSubmitFeedback={handleSubmitQuestionFeedback}
        />
      )}

      {/* ================================================================= */}
      {/* SAFETY LOG DETAIL MODAL                                           */}
      {/* ================================================================= */}
      {openedSafetyItem && (
        <div
          className="[position:fixed] inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setOpenedSafetyItem(null)}
        >
          <div
            className="w-full sm:max-w-xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-white/15 bg-[#161942] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
              <div>
                <div className="text-xs uppercase tracking-wider font-semibold text-[#FF8A8E]">
                  {openedSafetyItem.safetyKind.replace(/_/g, ' ')}
                </div>
                <div className="text-sm font-medium text-[#FBF5E6] mt-1">
                  {openedSafetyItem.userName} ({openedSafetyItem.userPhone})
                </div>
                <div className="text-[11px] text-[#868AB4] tabular-nums">
                  {formatDateTime(openedSafetyItem.createdAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpenedSafetyItem(null)}
                className="p-1.5 rounded-lg border border-white/10 text-[#B9BBDD]"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-sm text-[#FBF5E6] rounded-lg border border-white/10 bg-[#0E1030]/60 p-3">
              “{openedSafetyItem.question || '(Empty)'}”
            </div>

            <StructuredAnswerViewer
              answer={null}
              redirectMessage={openedSafetyItem.redirectMessage}
              safetyResponse={openedSafetyItem.safetyResponse}
              safetyKind={openedSafetyItem.safetyKind}
            />
          </div>
        </div>
      )}

      {/* Owner-only Erase User Data Modal */}
      {eraseModalOpen && idToken && me?.role === 'owner' && (
        <EraseUserByPhoneModal
          idToken={idToken}
          onClose={() => setEraseModalOpen(false)}
          onErased={() => {
            void loadUsers();
          }}
        />
      )}
    </div>
  );
};
