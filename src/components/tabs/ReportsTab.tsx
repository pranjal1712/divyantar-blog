import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {api} from '../../lib/api';
import {getActiveAuthUser} from '../../lib/betaSession';
import {getFirstName, normalizeSingleProfileId} from '../../lib/homeProfileHelpers';
import {
  formatTemplate,
  getAppCopy,
  getDayVerdictLabel,
  localizeDateString,
  localizePlanetName,
} from '../../lib/i18n';
import {useAppStore} from '../../store/useAppStore';
import type {
  DailyCheckInValue,
  DailyReportPayload,
  MonthlyReportPayload,
  ReportRemindersState,
  WindowStatusKey,
  YearlyReportPayload,
} from '../../types/v2BuildB';

type ReportViewMode = 'hub' | 'yearly' | 'monthly' | 'daily' | 'couple';

const STATUS_STYLE: Record<
  WindowStatusKey,
  {color: string; bg: string; border: string}
> = {
  good: {
    color: '#4FCB8A',
    bg: 'rgba(79, 203, 138, 0.16)',
    border: 'rgba(79, 203, 138, 0.42)',
  },
  prepare: {
    color: '#F0B44C',
    bg: 'rgba(240, 180, 76, 0.16)',
    border: 'rgba(240, 180, 76, 0.42)',
  },
  careful: {
    color: '#E5484D',
    bg: 'rgba(229, 72, 77, 0.16)',
    border: 'rgba(229, 72, 77, 0.42)',
  },
};

const cardStyle: React.CSSProperties = {
  background: 'rgba(19, 26, 46, 0.86)',
  border: '1px solid rgba(255, 255, 255, 0.1)',
  borderRadius: '18px',
  padding: '16px',
  color: '#F7F4EC',
  boxSizing: 'border-box',
  width: '100%',
  maxWidth: '100%',
  minWidth: 0,
};

interface YearlyRoadSegment {
  d: string;
  color: string;
  status: WindowStatusKey;
}

function buildSmoothRoadSegments(
  pts: Array<{x: number; y: number; status: WindowStatusKey}>
): YearlyRoadSegment[] {
  const segments: YearlyRoadSegment[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    const d = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    segments.push({
      d,
      color: STATUS_STYLE[p1.status].color,
      status: p1.status,
    });
  }
  return segments;
}

export interface ReportsTabProps {
  initialView?: ReportViewMode;
  initialDaily?: DailyReportPayload | null;
  initialMonthly?: MonthlyReportPayload | null;
  initialYearly?: YearlyReportPayload | null;
}

export const ReportsTab: React.FC<ReportsTabProps> = ({
  initialView = 'hub',
  initialDaily = null,
  initialMonthly = null,
  initialYearly = null,
}) => {
  const {
    state,
    initials,
    setTab,
    openOverlay,
    openFamilyOverlay,
    purchaseBillingItemAction,
    showToast,
    setSelectedProfileId,
  } = useAppStore();
  const lang = state.language ?? 'en';
  const copy = getAppCopy(lang);

  const [view, setViewState] = useState<ReportViewMode>(initialView);
  const setView = useCallback((nextView: ReportViewMode) => {
    setViewState((prev) => {
      if (prev === 'hub' && nextView !== 'hub' && typeof window !== 'undefined') {
        try {
          window.history.pushState(
            {divyantarReportView: nextView},
            '',
            window.location.pathname + window.location.search
          );
        } catch {
          // ignore sandbox history limits
        }
      }
      return nextView;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || view === 'hub') return;
    const onPop = (ev: PopStateEvent) => {
      if (!ev.state?.divyantarReportView) {
        setViewState('hub');
      }
    };
    window.addEventListener('popstate', onPop, true);
    return () => window.removeEventListener('popstate', onPop, true);
  }, [view]);

  const [monthOffset, setMonthOffset] = useState<0 | 1>(0);

  const [daily, setDaily] = useState<DailyReportPayload | null>(initialDaily);
  const [monthly, setMonthly] = useState<MonthlyReportPayload | null>(initialMonthly);
  const [yearly, setYearly] = useState<YearlyReportPayload | null>(initialYearly);
  const [reminders, setReminders] = useState<ReportRemindersState>({
    dailyMorning: true,
    monthlyReview: true,
    yearlyShift: true,
    eveningCheckIn: true,
    updatedAt: null,
  });

  const [loadingDaily, setLoadingDaily] = useState(false);
  const [loadingMonthly, setLoadingMonthly] = useState(false);
  const [loadingYearly, setLoadingYearly] = useState(false);
  const [savingCheckIn, setSavingCheckIn] = useState(false);
  const [unlockingYearly, setUnlockingYearly] = useState(false);

  const familyMembers = state.familyOverview?.members ?? [];
  const profileId = useMemo(
    () => normalizeSingleProfileId(state.selectedProfileId, familyMembers),
    [state.selectedProfileId, familyMembers]
  );
  const setProfileId = useCallback(
    (nextId: string) => {
      setSelectedProfileId(nextId);
    },
    [setSelectedProfileId]
  );

  const dailyReqRef = useRef(0);
  const monthlyReqRef = useRef(0);
  const yearlyReqRef = useRef(0);
  const isFirstCacheEffectRef = useRef(true);

  const billingState = state.billingCatalog?.state;
  const activeYear = useMemo(() => {
    const now = new Date();
    return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
  }, []);

  // Clear previously rendered reports immediately when switching profiles OR language
  useEffect(() => {
    if (isFirstCacheEffectRef.current) {
      isFirstCacheEffectRef.current = false;
      return;
    }
    setDaily(null);
    setMonthly(null);
    setYearly(null);
  }, [profileId, lang]);

  const loadDaily = useCallback(async () => {
    const user = getActiveAuthUser();
    if (!user) return;
    const reqId = ++dailyReqRef.current;
    setLoadingDaily(true);
    try {
      const idToken = await user.getIdToken();
      const res = await api.getDailyReport({profileId, language: lang}, idToken);
      if (reqId === dailyReqRef.current) {
        setDaily(res);
      }
    } catch {
      // keep previous state if offline
    } finally {
      if (reqId === dailyReqRef.current) {
        setLoadingDaily(false);
      }
    }
  }, [profileId, lang]);

  const loadMonthly = useCallback(async () => {
    const user = getActiveAuthUser();
    if (!user) return;
    const reqId = ++monthlyReqRef.current;
    setLoadingMonthly(true);
    try {
      const idToken = await user.getIdToken();
      const res = await api.getMonthlyReport(
        {profileId, monthOffset, language: lang},
        idToken
      );
      if (reqId === monthlyReqRef.current) {
        setMonthly(res);
      }
    } catch {
      // keep previous state
    } finally {
      if (reqId === monthlyReqRef.current) {
        setLoadingMonthly(false);
      }
    }
  }, [profileId, monthOffset, lang]);

  const loadYearly = useCallback(async () => {
    const user = getActiveAuthUser();
    if (!user) return;
    const reqId = ++yearlyReqRef.current;
    setLoadingYearly(true);
    try {
      const idToken = await user.getIdToken();
      const res = await api.getYearlyReport(
        {profileId, year: activeYear, language: lang},
        idToken
      );
      if (reqId === yearlyReqRef.current) {
        setYearly(res);
      }
    } catch {
      // keep previous state
    } finally {
      if (reqId === yearlyReqRef.current) {
        setLoadingYearly(false);
      }
    }
  }, [profileId, activeYear, lang]);

  useEffect(() => {
    void loadDaily();
    const user = getActiveAuthUser();
    if (!user) return;
    void user
      .getIdToken()
      .then((idToken) => api.getReportReminders(idToken))
      .then((res) => setReminders(res))
      .catch(() => {});
  }, [loadDaily]);

  useEffect(() => {
    if (view === 'monthly') {
      void loadMonthly();
    } else if (view === 'yearly') {
      void loadYearly();
    }
  }, [
    view,
    loadMonthly,
    loadYearly,
    billingState?.unlockedReports?.yearly,
    billingState?.unlockedReports?.nextMonth,
    billingState?.activeSubscription,
  ]);

  const handleCheckIn = async (value: DailyCheckInValue) => {
    const user = getActiveAuthUser();
    if (!user || savingCheckIn) return;
    setSavingCheckIn(true);
    setDaily((prev) => (prev ? {...prev, checkIn: value} : prev));
    try {
      const idToken = await user.getIdToken();
      await api.saveDailyReportCheckIn({value, dateIst: daily?.dateIst}, idToken);
      showToast(
        value === 'matched' ? copy.reportsCheckInSavedMatched : copy.reportsCheckInSavedOther
      );
    } catch {
      showToast(copy.reportsCheckInSaveError);
    } finally {
      setSavingCheckIn(false);
    }
  };

  const handleToggleReminder = async (
    key: 'dailyMorning' | 'monthlyReview' | 'yearlyShift' | 'eveningCheckIn'
  ) => {
    const nextVal = !reminders[key];
    setReminders((prev) => ({...prev, [key]: nextVal}));
    const user = getActiveAuthUser();
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const updated = await api.saveReportReminders({[key]: nextVal}, idToken);
      setReminders(updated);
    } catch {
      setReminders((prev) => ({...prev, [key]: !nextVal}));
    }
  };

  const handleUnlockYearly = async () => {
    if (unlockingYearly) return;
    setUnlockingYearly(true);
    const res = await purchaseBillingItemAction('report_yearly', {
      personId: state.selectedProfileId || 'self',
    });
    setUnlockingYearly(false);
    if (res.ok) {
      await loadYearly();
    }
  };

  const roadGeometry = useMemo(() => {
    const pts = (yearly?.roadMonths ?? []).map((m, idx, arr) => {
      const x = 22 + (idx / Math.max(1, arr.length - 1)) * 296;
      const clampedScore = Math.max(25, Math.min(96, m.score));
      const y = 96 - ((clampedScore - 25) / 71) * 70;
      return {...m, x, y};
    });
    return {pts, segments: buildSmoothRoadSegments(pts)};
  }, [yearly?.roadMonths]);

  const statusText = (s: WindowStatusKey) => getDayVerdictLabel(s, lang);

  const mainHeading =
    view === 'hub'
      ? copy.reportsHubTitle
      : view === 'yearly'
        ? formatTemplate(copy.reportsYearlyHeading, {year: activeYear})
        : view === 'monthly'
          ? copy.reportsMonthlyHeading
          : view === 'couple'
            ? copy.reportsCoupleHeading
            : copy.reportsDailyHeading;

  return (
    <div
      className="view-pad dv-page-shell dv-page-shell--wide"
      data-testid="reports-tab-v2"
      style={{
        padding: '16px 18px 96px',
        overflowX: 'hidden',
        color: '#F7F4EC',
      }}
    >
      {view !== 'hub' && (
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'flex-start'}}>
          <button
            type="button"
            className="back dv-back-btn"
            onClick={() => setView('hub')}
            data-testid="reports-back-hub-btn"
          >
            ← {copy.back}
          </button>
        </div>
      )}

      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '10px',
          minWidth: 0,
        }}
      >
        <div style={{minWidth: 0, flex: 1}}>
          <div
            style={{
              fontSize: '11px',
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: '#F2A93B',
              fontWeight: 700,
              marginBottom: '4px',
            }}
          >
            {copy.reportsEyebrow}
          </div>
          <h1
            style={{
              margin: 0,
              fontFamily: 'var(--serif)',
              fontSize: '26px',
              fontWeight: 500,
              lineHeight: 1.2,
              color: '#F7F4EC',
            }}
          >
            {mainHeading}
          </h1>
          <p style={{margin: '6px 0 0', fontSize: '13px', color: '#A7B0C6', lineHeight: 1.45}}>
            {copy.reportsHubSub}
          </p>
        </div>
        <button
          type="button"
          className="v3-avatar-chip"
          data-testid="reports-avatar-btn"
          aria-label={copy.openProfileAria}
          onClick={() => setTab('more')}
        >
          {(initials || (state.name || 'D').slice(0, 1)).slice(0, 2).toUpperCase()}
        </button>
      </div>

      {/* Person picker strip */}
      <div className="dv-chip-rail" data-testid="reports-person-picker">
        <button
          type="button"
          onClick={() => setProfileId('self')}
          style={{
            minHeight: '44px',
            padding: '8px 15px',
            borderRadius: '999px',
            border:
              profileId === 'self'
                ? '1.5px solid #F2A93B'
                : '1px solid rgba(255,255,255,0.14)',
            background:
              profileId === 'self' ? 'rgba(242,169,59,0.2)' : 'rgba(19,26,46,0.75)',
            color: profileId === 'self' ? '#F2A93B' : '#D5DCEF',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {copy.you}
        </button>

        {familyMembers.map((m) => {
          const active = profileId === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setProfileId(m.id)}
              style={{
                minHeight: '44px',
                padding: '8px 15px',
                borderRadius: '999px',
                border: active
                  ? '1.5px solid #F2A93B'
                  : '1px solid rgba(255,255,255,0.14)',
                background: active ? 'rgba(242,169,59,0.2)' : 'rgba(19,26,46,0.75)',
                color: active ? '#F2A93B' : '#D5DCEF',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {getFirstName(m.name, m.name)}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => openOverlay('family')}
          style={{
            minHeight: '44px',
            padding: '8px 14px',
            borderRadius: '999px',
            border: '1px dashed rgba(242,169,59,0.45)',
            background: 'transparent',
            color: '#F2A93B',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {copy.reportsAddFamilyChip}
        </button>
      </div>

      {/* HUB VIEW */}
      {view === 'hub' && (
        <div className="dv-reports-hub-grid" style={{minWidth: 0, maxWidth: '100%'}} data-testid="reports-hub-cards">
          {/* 1. Yearly Card */}
          <button
            type="button"
            onClick={() => setView('yearly')}
            data-testid="report-card-yearly"
            style={{
              textAlign: 'left',
              width: '100%',
              boxSizing: 'border-box',
              minWidth: 0,
              borderRadius: '20px',
              padding: '18px',
              border: '1px solid rgba(242, 169, 59, 0.35)',
              background:
                'linear-gradient(135deg, rgba(66, 44, 18, 0.92) 0%, rgba(25, 31, 61, 0.96) 65%, rgba(19, 26, 46, 0.98) 100%)',
              color: '#F7F4EC',
              cursor: 'pointer',
              display: 'grid',
              gap: '8px',
            }}
          >
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#F2A93B',
                }}
              >
                {copy.reportsAnnualEyebrow}
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: billingState?.unlockedReports?.yearly
                    ? 'rgba(79, 203, 138, 0.2)'
                    : 'rgba(242, 169, 59, 0.22)',
                  color: billingState?.unlockedReports?.yearly ? '#4FCB8A' : '#F2A93B',
                }}
              >
                {billingState?.unlockedReports?.yearly
                  ? copy.unlocked
                  : copy.reportsPreviewFreeYearly}
              </span>
            </div>
            <div
              style={{
                fontFamily: 'var(--font-display, "Fraunces", serif)',
                fontSize: '20px',
                fontWeight: 600,
              }}
            >
              {formatTemplate(copy.reportsYearlyCardTitle, {year: activeYear})}
            </div>
            <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
              {copy.reportsYearlyCardSub}
            </div>
          </button>

          {/* 2. Monthly Card */}
          <button
            type="button"
            onClick={() => setView('monthly')}
            data-testid="report-card-monthly"
            style={{
              textAlign: 'left',
              width: '100%',
              boxSizing: 'border-box',
              minWidth: 0,
              borderRadius: '20px',
              padding: '18px',
              border: '1px solid rgba(79, 203, 138, 0.34)',
              background:
                'linear-gradient(135deg, rgba(16, 56, 48, 0.9) 0%, rgba(19, 32, 54, 0.96) 70%, rgba(19, 26, 46, 0.98) 100%)',
              color: '#F7F4EC',
              cursor: 'pointer',
              display: 'grid',
              gap: '8px',
            }}
          >
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#4FCB8A',
                }}
              >
                {copy.reportsMonthlyEyebrow}
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: 'rgba(79, 203, 138, 0.18)',
                  color: '#4FCB8A',
                }}
              >
                {copy.reportsThisMonthFreeNextPlus}
              </span>
            </div>
            <div
              style={{
                fontFamily: 'var(--font-display, "Fraunces", serif)',
                fontSize: '20px',
                fontWeight: 600,
              }}
            >
              {copy.reportsMonthlyCardTitle}
            </div>
            <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
              {copy.reportsMonthlyCardSub}
            </div>
          </button>

          {/* 3. Daily Card */}
          <button
            type="button"
            onClick={() => setView('daily')}
            data-testid="report-card-daily"
            style={{
              textAlign: 'left',
              width: '100%',
              boxSizing: 'border-box',
              minWidth: 0,
              borderRadius: '20px',
              padding: '18px',
              border: '1px solid rgba(154, 136, 255, 0.36)',
              background:
                'linear-gradient(135deg, rgba(44, 34, 78, 0.92) 0%, rgba(22, 30, 56, 0.96) 70%, rgba(19, 26, 46, 0.98) 100%)',
              color: '#F7F4EC',
              cursor: 'pointer',
              display: 'grid',
              gap: '8px',
            }}
          >
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#C7B8FF',
                }}
              >
                {copy.reportsDailyEyebrow}
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: 'rgba(79, 203, 138, 0.18)',
                  color: '#4FCB8A',
                }}
              >
                {copy.reportsFreeForever}
              </span>
            </div>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px'}}>
              <div
                style={{
                  fontFamily: 'var(--font-display, "Fraunces", serif)',
                  fontSize: '20px',
                  fontWeight: 600,
                }}
              >
                {daily
                  ? `${localizeDateString(daily.dateHuman, lang)} · ${daily.score}/100`
                  : copy.reportsDailyCardFallbackTitle}
              </div>
              {daily && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: STATUS_STYLE[daily.status].color,
                  }}
                >
                  {statusText(daily.status)}
                </span>
              )}
            </div>
            <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
              {daily?.headline || copy.reportsDailyCardFallbackSub}
            </div>
          </button>

          {/* 4. Couple Card */}
          {(() => {
            const hasPartner = familyMembers.some((m) =>
              ['partner', 'spouse', 'wife', 'husband'].includes(String(m.relation ?? '').toLowerCase())
            );
            return (
              <button
                type="button"
                onClick={() => openFamilyOverlay(hasPartner ? 'couple' : 'list')}
                data-testid={hasPartner ? 'report-card-couple' : 'report-card-couple-locked'}
                style={{
                  textAlign: 'left',
                  width: '100%',
                  boxSizing: 'border-box',
                  minWidth: 0,
                  borderRadius: '20px',
                  padding: '18px',
                  border: hasPartner
                    ? '1px solid rgba(242, 169, 59, 0.3)'
                    : '1px dashed rgba(242, 169, 59, 0.34)',
                  background: hasPartner
                    ? 'linear-gradient(135deg, rgba(64, 34, 62, 0.88) 0%, rgba(25, 29, 56, 0.96) 70%, rgba(19, 26, 46, 0.98) 100%)'
                    : 'rgba(19, 26, 46, 0.72)',
                  color: '#F7F4EC',
                  cursor: 'pointer',
                  display: 'grid',
                  gap: '8px',
                }}
              >
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: '#F2A93B',
                    }}
                  >
                    {copy.reportsCoupleEyebrow}
                  </span>
                  {hasPartner && (
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '3px 9px',
                        borderRadius: '999px',
                        background: 'rgba(242, 169, 59, 0.18)',
                        color: '#F2A93B',
                      }}
                    >
                      {copy.reportsPreviewFreeCouple}
                    </span>
                  )}
                </div>
                <div
                  style={{
                    fontFamily: 'var(--serif)',
                    fontSize: '20px',
                    fontWeight: 500,
                  }}
                >
                  {hasPartner
                    ? copy.reportsCoupleCardTitleWithPartner
                    : copy.reportsCoupleCardTitleNoPartner}
                </div>
                <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
                  {hasPartner
                    ? copy.reportsCoupleCardSubWithPartner
                    : copy.reportsCoupleCardSubNoPartner}
                </div>
              </button>
            );
          })()}

          {/* Reminder Toggles */}
          <div style={cardStyle} data-testid="report-reminders-card">
            <div style={{fontSize: '13px', fontWeight: 700, marginBottom: '10px', color: '#F7F4EC'}}>
              {copy.reportsRemindersHeading}
            </div>
            <div style={{display: 'grid', gap: '10px'}}>
              {(
                [
                  {key: 'dailyMorning', label: copy.reportsReminderDaily},
                  {key: 'eveningCheckIn', label: copy.reportsReminderEvening},
                  {key: 'monthlyReview', label: copy.reportsReminderMonthly},
                  {key: 'yearlyShift', label: copy.reportsReminderYearly},
                ] as const
              ).map((item) => {
                const enabled = Boolean(reminders[item.key]);
                return (
                  <div
                    key={item.key}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '12px',
                    }}
                  >
                    <span style={{fontSize: '13px', color: '#CFD6EA'}}>{item.label}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={item.label}
                      onClick={() => void handleToggleReminder(item.key)}
                      style={{
                        minWidth: '48px',
                        minHeight: '44px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          width: '44px',
                          height: '24px',
                          borderRadius: '999px',
                          background: enabled ? '#4FCB8A' : 'rgba(255,255,255,0.18)',
                          position: 'relative',
                          display: 'block',
                        }}
                      >
                        <span
                          style={{
                            position: 'absolute',
                            top: '3px',
                            left: enabled ? '23px' : '3px',
                            width: '18px',
                            height: '18px',
                            borderRadius: '50%',
                            background: '#0B1020',
                            transition: 'left 0.16s ease',
                          }}
                        />
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* YEARLY VIEW */}
      {view === 'yearly' && (
        <div style={{display: 'grid', gap: '14px', minWidth: 0, maxWidth: '100%'}} data-testid="yearly-report-view">
          {loadingYearly && !yearly ? (
            <div style={cardStyle}>
              {formatTemplate(copy.reportsLoadingYearly, {year: activeYear})}
            </div>
          ) : yearly ? (
            <>
              {/* 1. Yearly One Line */}
              <div style={cardStyle} data-testid="yearly-one-line-card">
                <div style={{fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.09em', color: '#F2A93B', fontWeight: 700}}>
                  {formatTemplate(copy.reportsYearInOneLine, {year: yearly.year})}
                </div>
                <div style={{fontFamily: 'var(--serif)', fontSize: '18px', lineHeight: 1.4, color: '#FBF5E6', marginTop: '5px'}}>
                  {yearly.bestWindowLine}
                </div>
              </div>

              {/* 2. At a Glance — SVG Road of the Year */}
              <div style={cardStyle} data-testid="yearly-at-a-glance-card">
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px'}}>
                  <div style={{fontSize: '14px', fontWeight: 700}}>
                    {formatTemplate(copy.reportsYearAtAGlance, {year: yearly.year})}
                  </div>
                  <span style={{fontSize: '11px', color: '#A7B0C6'}}>{yearly.profileName}</span>
                </div>

                <svg
                  viewBox="0 0 340 126"
                  style={{width: '100%', height: 'auto', display: 'block'}}
                  role="img"
                  aria-label={formatTemplate(copy.reportsYearAtAGlance, {year: yearly.year})}
                  data-testid="yearly-road-svg"
                >
                  <line x1="16" y1="30" x2="324" y2="30" stroke="rgba(79,203,138,0.15)" strokeDasharray="3 4" />
                  <line x1="16" y1="62" x2="324" y2="62" stroke="rgba(240,180,76,0.15)" strokeDasharray="3 4" />
                  <line x1="16" y1="94" x2="324" y2="94" stroke="rgba(229,72,77,0.15)" strokeDasharray="3 4" />
                  {roadGeometry.segments.map((seg, idx) => (
                    <path
                      key={`yr-seg-${idx}`}
                      d={seg.d}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      data-status={seg.status}
                    />
                  ))}
                  {roadGeometry.pts.map((pt) => {
                    const col = STATUS_STYLE[pt.status].color;
                    return (
                      <g key={pt.monthKey}>
                        {pt.isBestWindow && (
                          <circle cx={pt.x} cy={pt.y} r="9" fill="rgba(79,203,138,0.28)" />
                        )}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={pt.isBestWindow ? 4.8 : 3.4}
                          fill={col}
                          stroke="#0B1020"
                          strokeWidth="1.2"
                        />
                        <text
                          x={pt.x}
                          y="116"
                          textAnchor="middle"
                          fontSize="8.5"
                          fill="#A7B0C6"
                        >
                          {localizeDateString(pt.monthLabel, lang)}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {/* Strict 3-status legend */}
                <div style={{display: 'flex', gap: '14px', flexWrap: 'wrap', marginTop: '8px', fontSize: '11px', color: '#CFD6EA'}}>
                  {(['good', 'prepare', 'careful'] as WindowStatusKey[]).map((st) => (
                    <span key={st} style={{display: 'inline-flex', alignItems: 'center', gap: '5px'}}>
                      <span
                        style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: STATUS_STYLE[st].color,
                          display: 'inline-block',
                        }}
                      />
                      {statusText(st)}
                    </span>
                  ))}
                </div>
              </div>

              {/* 3. Quarter by Quarter */}
              <div style={cardStyle} data-testid="yearly-quarter-by-quarter-card">
                <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                  {copy.reportsQuarterByQuarter}
                </div>
                <div style={{display: 'grid', gap: '10px'}}>
                  {yearly.kabKyaKarein.map((row, idx) => {
                    const locked = !yearly.unlocked && !row.isPreviewFree;
                    const st = STATUS_STYLE[row.status];
                    return (
                      <div
                        key={`${row.monthRange}-${idx}`}
                        style={{
                          padding: '12px',
                          borderRadius: '14px',
                          background: 'rgba(11, 16, 32, 0.7)',
                          border: `1px solid ${locked ? 'rgba(255,255,255,0.07)' : st.border}`,
                          opacity: locked ? 0.6 : 1,
                          display: 'grid',
                          gap: '5px',
                        }}
                      >
                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
                          <span style={{fontSize: '12px', fontWeight: 700, color: '#F7F4EC'}}>
                            {`Q${idx + 1} · ${localizeDateString(row.monthRange, lang)}`}
                          </span>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: '999px',
                              background: st.bg,
                              color: st.color,
                            }}
                          >
                            {statusText(row.status)}
                          </span>
                        </div>
                        <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
                          {locked ? copy.reportsYearlyLockedQuarterHint : row.action}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {!yearly.unlocked && (
                  <button
                    type="button"
                    disabled={unlockingYearly}
                    onClick={() => void handleUnlockYearly()}
                    data-testid="unlock-yearly-report-btn"
                    style={{
                      marginTop: '12px',
                      width: '100%',
                      padding: '12px 16px',
                      borderRadius: '14px',
                      border: 'none',
                      background: 'linear-gradient(135deg, #F2A93B, #E08E22)',
                      color: '#0B1020',
                      fontWeight: 700,
                      fontSize: '14px',
                      cursor: 'pointer',
                    }}
                  >
                    {unlockingYearly
                      ? copy.reportsUnlockingBtn
                      : formatTemplate(copy.reportsUnlockYearlyBtn, {
                          year: yearly.year,
                          price: yearly.priceInr,
                        })}
                  </button>
                )}
              </div>

              {/* Yearly Theme / Biggest Shift */}
              <div style={cardStyle}>
                <div style={{fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#F2A93B', fontWeight: 700}}>
                  {copy.reportsThemeOfYear}
                </div>
                <div style={{fontSize: '15px', fontWeight: 700, marginTop: '4px'}}>
                  {yearly.biggestShift.title} ({localizeDateString(yearly.biggestShift.monthRange, lang)})
                </div>
                <p style={{margin: '6px 0 0', fontSize: '13px', color: '#CFD6EA', lineHeight: 1.5}}>
                  {yearly.biggestShift.detail}
                </p>
              </div>

              {/* Decision Calendar / Best Months For */}
              <div style={cardStyle}>
                <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                  {copy.reportsDecisionCalendarHeading}
                </div>
                <div style={{display: 'grid', gap: '9px'}}>
                  {yearly.bestMonthsFor.map((item) => (
                    <div
                      key={item.area}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '10px',
                        paddingBottom: '8px',
                        borderBottom: '1px solid rgba(255,255,255,0.07)',
                      }}
                    >
                      <div>
                        <div style={{fontSize: '13px', fontWeight: 700}}>{item.areaLabel}</div>
                        <div style={{fontSize: '12px', color: '#A7B0C6'}}>{item.note}</div>
                      </div>
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#4FCB8A',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {localizeDateString(item.months, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Dasha and Transits for the Year */}
              {yearly.dashaTransitSection && (
                <div style={cardStyle} data-testid="yearly-dasha-transit-card">
                  <div style={{fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#F2A93B', fontWeight: 700}}>
                    {copy.reportsDashaAndTransits}
                  </div>
                  <div style={{display: 'grid', gap: '8px', marginTop: '10px'}}>
                    <div style={{padding: '10px 12px', borderRadius: '12px', background: 'rgba(11,16,32,0.72)', border: '1px solid rgba(255,255,255,0.08)'}}>
                      <div style={{fontSize: '13px', fontWeight: 700, color: '#F7F4EC'}}>
                        {copy.reportsMainPeriodLabel}
                        {localizePlanetName(yearly.dashaTransitSection.mainPeriod.lord, lang)}{' '}
                        {copy.reportsMahadashaWord} (
                        {localizeDateString(yearly.dashaTransitSection.mainPeriod.dateRange, lang)})
                      </div>
                      <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.45, marginTop: '4px'}}>
                        {yearly.dashaTransitSection.mainPeriod.plainNote}
                      </div>
                    </div>
                    <div style={{padding: '10px 12px', borderRadius: '12px', background: 'rgba(11,16,32,0.72)', border: '1px solid rgba(255,255,255,0.08)'}}>
                      <div style={{fontSize: '13px', fontWeight: 700, color: '#F7F4EC'}}>
                        {copy.reportsSubPeriodLabel}
                        {localizePlanetName(yearly.dashaTransitSection.subPeriod.lord, lang)}{' '}
                        {copy.reportsAntardashaWord} (
                        {localizeDateString(yearly.dashaTransitSection.subPeriod.dateRange, lang)})
                      </div>
                      <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.45, marginTop: '4px'}}>
                        {yearly.dashaTransitSection.subPeriod.plainNote}
                      </div>
                    </div>
                    {yearly.dashaTransitSection.changesDuringYear.map((chg, cIdx) => (
                      <div
                        key={`chg-${cIdx}`}
                        style={{
                          padding: '9px 12px',
                          borderRadius: '12px',
                          background: 'rgba(242, 169, 59, 0.08)',
                          border: '1px solid rgba(242, 169, 59, 0.22)',
                          display: 'grid',
                          gap: '3px',
                        }}
                      >
                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
                          <span style={{fontSize: '12.5px', fontWeight: 700, color: '#F7F4EC'}}>{chg.title}</span>
                          <span style={{fontSize: '11.5px', fontWeight: 700, color: '#F2A93B'}}>
                            {localizeDateString(chg.timing, lang)}
                          </span>
                        </div>
                        <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.45}}>{chg.plainNote}</div>
                      </div>
                    ))}
                    <div style={{fontSize: '12.5px', color: '#A7B0C6', lineHeight: 1.48}}>
                      {yearly.dashaTransitSection.summary}
                    </div>
                  </div>
                </div>
              )}

              {/* All 8 Life Areas Detailed Breakdown */}
              {(yearly.areaBreakdowns?.length ?? 0) > 0 && (
                <div style={cardStyle} data-testid="yearly-area-breakdowns-card">
                  <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                    {copy.reportsAll8AreasHeading}
                  </div>
                  <div style={{display: 'grid', gap: '12px'}}>
                    {(yearly.areaBreakdowns ?? []).map((area, aIdx) => {
                      const locked = !yearly.unlocked && aIdx >= 2;
                      return (
                        <div
                          key={area.areaKey}
                          data-testid={`yearly-area-${area.areaKey}`}
                          style={{
                            padding: '12px 13px',
                            borderRadius: '14px',
                            background: 'rgba(11, 16, 32, 0.72)',
                            border: '1px solid rgba(255,255,255,0.09)',
                            opacity: locked ? 0.65 : 1,
                            display: 'grid',
                            gap: '7px',
                          }}
                        >
                          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
                            <span style={{fontSize: '14px', fontWeight: 700, color: '#F7F4EC'}}>{area.areaLabel}</span>
                            <span style={{fontSize: '11.5px', fontWeight: 700, color: '#4FCB8A'}}>
                              {localizeDateString(area.bestMonths, lang)}
                            </span>
                          </div>
                          {locked ? (
                            <div style={{fontSize: '12.5px', color: '#A7B0C6', lineHeight: 1.45}}>
                              {formatTemplate(copy.reportsYearlyLockedAreaHint, {
                                year: yearly.year,
                                price: yearly.priceInr,
                                area: area.areaLabel,
                              })}
                            </div>
                          ) : (
                            <>
                              <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.48}}>{area.theme}</div>
                              <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.45}}>
                                <strong style={{color: '#4FCB8A'}}>{copy.reportsBestMonthsLabel}</strong>
                                {localizeDateString(area.bestMonths, lang)}: {area.bestMonthsReason}
                              </div>
                              <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.45}}>
                                <strong style={{color: '#F0B44C'}}>{copy.reportsCarefulMonthsLabel}</strong>
                                {localizeDateString(area.carefulMonths, lang)}: {area.carefulMonthsReason}
                              </div>
                              <div style={{fontSize: '12.5px', color: '#F7F4EC', lineHeight: 1.45, display: 'grid', gap: '3px'}}>
                                <strong style={{color: '#F2A93B'}}>{copy.reportsDoLabel}</strong>
                                <ul style={{margin: 0, paddingLeft: '16px', display: 'grid', gap: '2px'}}>
                                  {area.dos.map((d, dIdx) => (
                                    <li key={dIdx}>{d}</li>
                                  ))}
                                </ul>
                              </div>
                              <div style={{fontSize: '12.5px', color: '#A7B0C6', lineHeight: 1.45}}>
                                <strong style={{color: '#E5484D'}}>{copy.reportsDontLabel}</strong>
                                {area.dont}
                              </div>
                              <div style={{fontSize: '12px', color: '#F2A93B', lineHeight: 1.42}}>
                                <strong>{copy.reportsMarkCalendarLabel}</strong>
                                {localizeDateString(area.keyDateRange, lang)}: {area.keyDateNote}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Month-by-Month 12 Entries */}
              {(yearly.monthByMonth?.length ?? 0) > 0 && (
                <details style={cardStyle} data-testid="yearly-more-detail" open={yearly.unlocked}>
                  <summary
                    style={{
                      cursor: 'pointer',
                      fontSize: '14px',
                      fontWeight: 700,
                      color: '#F7F4EC',
                      minHeight: '44px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>{formatTemplate(copy.reportsMonthByMonthHeading, {year: yearly.year})}</span>
                    <span style={{fontSize: '12px', color: '#F2A93B'}}>⌄</span>
                  </summary>
                  <div style={{marginTop: '10px', display: 'grid', gap: '9px'}}>
                    {(yearly.monthByMonth ?? []).map((m) => {
                      const locked = !yearly.unlocked && m.monthIndex >= 3;
                      const st = STATUS_STYLE[m.status];
                      return (
                        <div
                          key={m.monthKey}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '12px',
                            background: 'rgba(11, 16, 32, 0.72)',
                            border: `1px solid ${locked ? 'rgba(255,255,255,0.07)' : st.border}`,
                            opacity: locked ? 0.6 : 1,
                            display: 'grid',
                            gap: '4px',
                          }}
                        >
                          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
                            <span style={{fontSize: '13px', fontWeight: 700, color: '#F7F4EC'}}>
                              {localizeDateString(m.monthLabel, lang)}
                            </span>
                            <span style={{fontSize: '11px', fontWeight: 700, color: st.color}}>
                              {statusText(m.status)}
                            </span>
                          </div>
                          {locked ? (
                            <div style={{fontSize: '12px', color: '#A7B0C6'}}>
                              {copy.reportsYearlyLockedMonthHint}
                            </div>
                          ) : (
                            <>
                              <div style={{fontSize: '12.5px', color: '#F7F4EC', lineHeight: 1.44}}>
                                <strong style={{color: '#F2A93B'}}>{copy.reportsFocusLabel}</strong>
                                {m.focus}
                              </div>
                              <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.44}}>
                                <strong style={{color: '#4FCB8A'}}>{copy.reportsOpportunityLabel}</strong>
                                {m.opportunity}
                              </div>
                              <div style={{fontSize: '12.5px', color: '#A7B0C6', lineHeight: 1.44}}>
                                <strong style={{color: '#F0B44C'}}>{copy.reportsCautionLabel}</strong>
                                {m.caution}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}

              {/* Closing: Your 3 Priorities for the Year */}
              {(yearly.yearPriorities?.length ?? 0) > 0 && (
                <div style={cardStyle} data-testid="yearly-priorities-card">
                  <div style={{fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#F2A93B', fontWeight: 700}}>
                    {formatTemplate(copy.reportsPrioritiesHeading, {year: yearly.year})}
                  </div>
                  <ol style={{margin: '10px 0 0', paddingLeft: '18px', display: 'grid', gap: '8px', fontSize: '13px', color: '#F7F4EC', lineHeight: 1.5}}>
                    {(yearly.yearPriorities ?? []).map((p, idx) => (
                      <li key={idx}>{p}</li>
                    ))}
                  </ol>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* MONTHLY VIEW */}
      {view === 'monthly' && (
        <div style={{display: 'grid', gap: '14px', minWidth: 0, maxWidth: '100%'}} data-testid="monthly-report-view">
          <div style={{display: 'flex', gap: '8px'}}>
            {(
              [
                {offset: 0 as const, label: copy.reportsThisMonthTab},
                {offset: 1 as const, label: copy.reportsNextMonthTab},
              ]
            ).map((opt) => (
              <button
                key={opt.offset}
                type="button"
                onClick={() => setMonthOffset(opt.offset)}
                style={{
                  flex: 1,
                  minHeight: '44px',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  border:
                    monthOffset === opt.offset
                      ? '1.5px solid #4FCB8A'
                      : '1px solid rgba(255,255,255,0.12)',
                  background:
                    monthOffset === opt.offset
                      ? 'rgba(79,203,138,0.16)'
                      : 'rgba(19,26,46,0.75)',
                  color: monthOffset === opt.offset ? '#4FCB8A' : '#CFD6EA',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {loadingMonthly && !monthly ? (
            <div style={cardStyle}>{copy.reportsLoadingMonthly}</div>
          ) : monthly ? (
            !monthly.unlocked ? (
              <div style={{...cardStyle, textAlign: 'center', display: 'grid', gap: '10px'}}>
                <div style={{fontSize: '16px', fontWeight: 700}}>
                  {formatTemplate(copy.reportsNextMonthLockedTitle, {
                    month: localizeDateString(monthly.monthLabel, lang),
                  })}
                </div>
                <p style={{margin: 0, fontSize: '13px', color: '#A7B0C6'}}>
                  {copy.reportsNextMonthLockedBody}
                </p>
                <button
                  type="button"
                  onClick={() => openOverlay('plans')}
                  style={{
                    padding: '12px 16px',
                    borderRadius: '14px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #F2A93B, #E08E22)',
                    color: '#0B1020',
                    fontWeight: 700,
                    fontSize: '14px',
                    cursor: 'pointer',
                  }}
                >
                  {copy.reportsUnlockWithPlusBtn}
                </button>
              </div>
            ) : (
              <>
                {/* Scorecard by area */}
                <div style={cardStyle}>
                  <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: '10px'}}>
                    <span style={{fontSize: '14px', fontWeight: 700}}>
                      {formatTemplate(copy.reportsScorecardByArea, {
                        month: localizeDateString(monthly.monthLabel, lang),
                      })}
                    </span>
                    <span style={{fontSize: '11px', color: '#A7B0C6'}}>{monthly.profileName}</span>
                  </div>
                  <div style={{display: 'grid', gap: '10px'}}>
                    {monthly.scorecardByArea.map((row) => {
                      const st = STATUS_STYLE[row.status];
                      return (
                        <div key={row.area} style={{display: 'grid', gap: '4px'}}>
                          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                            <span style={{fontSize: '13px', fontWeight: 600}}>{row.label}</span>
                            <span style={{fontSize: '12px', fontWeight: 700, color: st.color}}>
                              {row.score}/100 · {statusText(row.status)}
                            </span>
                          </div>
                          <div
                            style={{
                              height: '6px',
                              borderRadius: '999px',
                              background: 'rgba(255,255,255,0.08)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${Math.min(100, Math.max(12, row.score))}%`,
                                height: '100%',
                                background: st.color,
                                borderRadius: '999px',
                              }}
                            />
                          </div>
                          <div style={{fontSize: '12px', color: '#A7B0C6'}}>{row.summary}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Key Dates Calendar */}
                <div style={cardStyle}>
                  <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                    {copy.reportsKeyDatesCalendar}
                  </div>
                  <div style={{display: 'grid', gap: '8px'}}>
                    {monthly.keyDates.map((d) => {
                      const st = STATUS_STYLE[d.status];
                      return (
                        <div
                          key={d.dateIst}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            padding: '9px 11px',
                            borderRadius: '12px',
                            background: 'rgba(11,16,32,0.7)',
                            border: `1px solid ${st.border}`,
                          }}
                        >
                          <span
                            style={{
                              minWidth: '58px',
                              fontSize: '12px',
                              fontWeight: 700,
                              color: st.color,
                            }}
                          >
                            {localizeDateString(d.dateShort, lang)}
                          </span>
                          <div style={{flex: 1, fontSize: '12.5px', color: '#CFD6EA'}}>{d.note}</div>
                          <span
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: '999px',
                              background: st.bg,
                              color: st.color,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {statusText(d.status)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 3 Goals */}
                <div style={cardStyle}>
                  <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '8px'}}>
                    {copy.reportsGoalsForMonth}
                  </div>
                  <ol style={{margin: 0, paddingLeft: '18px', display: 'grid', gap: '6px', fontSize: '13px', color: '#CFD6EA'}}>
                    {monthly.goals.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ol>
                </div>

                {/* Last Month Review */}
                <div style={cardStyle}>
                  <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '6px'}}>
                    {formatTemplate(copy.reportsLastMonthReview, {
                      month: localizeDateString(monthly.lastMonthReview.monthLabel, lang),
                    })}
                  </div>
                  <div style={{fontSize: '12px', color: '#4FCB8A', marginBottom: '6px'}}>
                    {monthly.lastMonthReview.totalCheckIns > 0
                      ? formatTemplate(copy.reportsEveningsMatched, {
                          matched: monthly.lastMonthReview.matchedCount,
                          total: monthly.lastMonthReview.totalCheckIns,
                        })
                      : copy.reportsEveningLogHint}
                  </div>
                  <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
                    {monthly.lastMonthReview.reflection}
                  </div>
                </div>
              </>
            )
          ) : null}
        </div>
      )}

      {/* DAILY VIEW */}
      {view === 'daily' && (
        <div style={{display: 'grid', gap: '14px', minWidth: 0, maxWidth: '100%'}} data-testid="daily-report-view">
          {loadingDaily && !daily ? (
            <div style={cardStyle}>{copy.reportsLoadingDaily}</div>
          ) : daily ? (
            <>
              <div
                style={{
                  ...cardStyle,
                  background:
                    'linear-gradient(135deg, rgba(35, 34, 72, 0.94), rgba(19, 26, 46, 0.96))',
                  border: `1px solid ${STATUS_STYLE[daily.status].border}`,
                }}
              >
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                  <span style={{fontSize: '12px', color: '#A7B0C6'}}>
                    {localizeDateString(daily.dateHuman, lang)} · {daily.profileName}
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      padding: '3px 9px',
                      borderRadius: '999px',
                      background: STATUS_STYLE[daily.status].bg,
                      color: STATUS_STYLE[daily.status].color,
                    }}
                  >
                    {statusText(daily.status)}
                  </span>
                </div>

                <div style={{display: 'flex', alignItems: 'baseline', gap: '10px', marginTop: '10px'}}>
                  <span
                    data-testid="daily-report-verdict-word"
                    style={{
                      fontFamily: 'var(--serif)',
                      fontSize: '30px',
                      fontWeight: 500,
                      color: STATUS_STYLE[daily.status].color,
                      lineHeight: 1.1,
                    }}
                  >
                    {statusText(daily.status)}
                  </span>
                </div>

                <div
                  data-testid="daily-report-headline"
                  style={{marginTop: '10px', fontSize: '15px', lineHeight: 1.55, color: '#F7F4EC', fontWeight: 500}}
                >
                  {daily.headline}
                </div>
              </div>

              {/* Do & Avoid */}
              <div style={{display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', minWidth: 0}}>
                <div style={cardStyle}>
                  <div style={{fontSize: '11px', fontWeight: 700, color: '#4FCB8A', textTransform: 'uppercase', marginBottom: '6px'}}>
                    {copy.reportsDoToday}
                  </div>
                  <div style={{fontSize: '13px', color: '#E8ECF7', lineHeight: 1.45}}>{daily.doItem}</div>
                </div>
                <div style={cardStyle}>
                  <div style={{fontSize: '11px', fontWeight: 700, color: '#E5484D', textTransform: 'uppercase', marginBottom: '6px'}}>
                    {copy.reportsAvoidToday}
                  </div>
                  <div style={{fontSize: '13px', color: '#E8ECF7', lineHeight: 1.45}}>{daily.avoidItem}</div>
                </div>
              </div>

              {/* By Area */}
              <div style={cardStyle}>
                <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                  {copy.reportsTodayByArea}
                </div>
                <div style={{display: 'grid', gap: '9px'}}>
                  {daily.byArea.map((row) => {
                    const st = STATUS_STYLE[row.status];
                    return (
                      <div
                        key={row.area}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: '10px',
                          paddingBottom: '8px',
                          borderBottom: '1px solid rgba(255,255,255,0.07)',
                        }}
                      >
                        <div>
                          <div style={{fontSize: '13px', fontWeight: 700}}>{row.label}</div>
                          <div style={{fontSize: '12px', color: '#A7B0C6'}}>{row.note}</div>
                        </div>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            color: st.color,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {statusText(row.status)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Evening Check-in */}
              <div style={cardStyle} data-testid="daily-evening-checkin-card">
                <div style={{fontSize: '14px', fontWeight: 700}}>
                  {copy.reportsEveningCheckInTitle}
                </div>
                <p style={{margin: '4px 0 12px', fontSize: '12.5px', color: '#A7B0C6'}}>
                  {copy.reportsEveningCheckInSub}
                </p>
                <div style={{display: 'flex', gap: '10px'}}>
                  <button
                    type="button"
                    disabled={savingCheckIn}
                    onClick={() => void handleCheckIn('matched')}
                    data-testid="daily-checkin-matched-btn"
                    style={{
                      flex: 1,
                      minHeight: '44px',
                      padding: '11px 12px',
                      borderRadius: '12px',
                      border:
                        daily.checkIn === 'matched'
                          ? '1.5px solid #4FCB8A'
                          : '1px solid rgba(255,255,255,0.16)',
                      background:
                        daily.checkIn === 'matched'
                          ? 'rgba(79,203,138,0.22)'
                          : 'rgba(11,16,32,0.7)',
                      color: daily.checkIn === 'matched' ? '#4FCB8A' : '#F7F4EC',
                      fontWeight: 700,
                      fontSize: '13px',
                      cursor: 'pointer',
                    }}
                  >
                    ✓ {copy.reportsMatchedBtn}
                  </button>
                  <button
                    type="button"
                    disabled={savingCheckIn}
                    onClick={() => void handleCheckIn('not_really')}
                    data-testid="daily-checkin-not-really-btn"
                    style={{
                      flex: 1,
                      minHeight: '44px',
                      padding: '11px 12px',
                      borderRadius: '12px',
                      border:
                        daily.checkIn === 'not_really'
                          ? '1.5px solid #F0B44C'
                          : '1px solid rgba(255,255,255,0.16)',
                      background:
                        daily.checkIn === 'not_really'
                          ? 'rgba(240,180,76,0.22)'
                          : 'rgba(11,16,32,0.7)',
                      color: daily.checkIn === 'not_really' ? '#F0B44C' : '#F7F4EC',
                      fontWeight: 700,
                      fontSize: '13px',
                      cursor: 'pointer',
                    }}
                  >
                    {copy.reportsNotReallyBtn}
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
