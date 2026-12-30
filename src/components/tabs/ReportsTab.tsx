import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {api} from '../../lib/api';
import {getActiveAuthUser} from '../../lib/betaSession';
import {getFirstName, normalizeSingleProfileId} from '../../lib/homeProfileHelpers';
import {getDayVerdictLabel} from '../../lib/i18n';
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
  {color: string; bg: string; border: string; label: string; labelEn: string; labelHi: string}
> = {
  good: {
    color: '#4FCB8A',
    bg: 'rgba(79, 203, 138, 0.16)',
    border: 'rgba(79, 203, 138, 0.42)',
    label: 'Achha samay',
    labelEn: 'Supportive',
    labelHi: 'अच्छा समय',
  },
  prepare: {
    color: '#F0B44C',
    bg: 'rgba(240, 180, 76, 0.16)',
    border: 'rgba(240, 180, 76, 0.42)',
    label: 'Taiyaari',
    labelEn: 'Prepare',
    labelHi: 'तैयारी',
  },
  careful: {
    color: '#E5484D',
    bg: 'rgba(229, 72, 77, 0.16)',
    border: 'rgba(229, 72, 77, 0.42)',
    label: 'Sambhal kar',
    labelEn: 'Careful',
    labelHi: 'संभल कर',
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

export const ReportsTab: React.FC = () => {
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
  const isHi = state.language === 'hi';
  const isHinglish = state.language === 'hinglish';

  const [view, setViewState] = useState<ReportViewMode>('hub');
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

  const [daily, setDaily] = useState<DailyReportPayload | null>(null);
  const [monthly, setMonthly] = useState<MonthlyReportPayload | null>(null);
  const [yearly, setYearly] = useState<YearlyReportPayload | null>(null);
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

  const billingState = state.billingCatalog?.state;
  const activeYear = useMemo(() => {
    const now = new Date();
    // From October onward, plan for the upcoming calendar year (e.g. 2027)
    return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
  }, []);

  // Clear previously rendered profile's reports immediately when switching profiles
  useEffect(() => {
    setDaily(null);
    setMonthly(null);
    setYearly(null);
  }, [profileId]);

  const loadDaily = useCallback(async () => {
    const user = getActiveAuthUser();
    if (!user) return;
    const reqId = ++dailyReqRef.current;
    setLoadingDaily(true);
    try {
      const idToken = await user.getIdToken();
      const res = await api.getDailyReport({profileId, language: state.language}, idToken);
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
  }, [profileId, state.language]);

  const loadMonthly = useCallback(async () => {
    const user = getActiveAuthUser();
    if (!user) return;
    const reqId = ++monthlyReqRef.current;
    setLoadingMonthly(true);
    try {
      const idToken = await user.getIdToken();
      const res = await api.getMonthlyReport(
        {profileId, monthOffset, language: state.language},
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
  }, [profileId, monthOffset, state.language]);

  const loadYearly = useCallback(async () => {
    const user = getActiveAuthUser();
    if (!user) return;
    const reqId = ++yearlyReqRef.current;
    setLoadingYearly(true);
    try {
      const idToken = await user.getIdToken();
      const res = await api.getYearlyReport(
        {profileId, year: activeYear, language: state.language},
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
  }, [profileId, activeYear, state.language]);

  // Load daily preview + reminders on mount / profile change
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

  // Lazy load monthly / yearly when opened or when billing unlocks change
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
        value === 'matched'
          ? isHi
            ? 'शाम का चेक-इन सेव हो गया — आज का दिन मेल खाया।'
            : 'Saved — today matched your timing note.'
          : isHi
            ? 'शाम का चेक-इन सेव हो गया — हम इसे ध्यान में रखेंगे।'
            : 'Saved — noted for your monthly review.'
      );
    } catch {
      showToast('Could not save check-in right now.');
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
      // revert on failure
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

  const statusText = (s: WindowStatusKey) => getDayVerdictLabel(s, state.language);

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
      {/* Left-aligned >=44px Back button on every inner report view */}
      {view !== 'hub' && (
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'flex-start'}}>
          <button
            type="button"
            className="back dv-back-btn"
            onClick={() => setView('hub')}
            data-testid="reports-back-hub-btn"
          >
            ← {isHi ? 'वापस' : 'Back'}
          </button>
        </div>
      )}

      {/* Header + Planning philosophy */}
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
            {isHi
              ? 'रिपोर्ट्स · दैनिक · मासिक · वार्षिक · कपल'
              : isHinglish
                ? 'Reports · Daily · Monthly · Yearly · Couple'
                : 'Reports · Daily · Monthly · Yearly · Couple'}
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
            {view === 'hub'
              ? isHi
                ? 'आपकी समय रिपोर्ट्स'
                : isHinglish
                  ? 'Aapki timing reports'
                  : 'Your Reports'
              : view === 'yearly'
                ? isHi
                  ? `${activeYear} का वार्षिक नक्शा`
                  : isHinglish
                    ? `${activeYear} ka Yearly Report`
                    : `${activeYear} Yearly Report`
                : view === 'monthly'
                  ? isHi
                    ? 'मासिक समीक्षा'
                    : isHinglish
                      ? 'Monthly Review'
                      : 'Monthly Review'
                  : view === 'couple'
                    ? isHi
                      ? 'हम दोनों — कपल रिपोर्ट'
                      : isHinglish
                        ? 'Hum dono — Couple Report'
                        : 'Couple Report'
                    : isHi
                      ? 'आज का दैनिक नोट'
                      : isHinglish
                        ? 'Aaj ka Daily Report'
                        : 'Daily Report'}
          </h1>
          <p style={{margin: '6px 0 0', fontSize: '13px', color: '#A7B0C6', lineHeight: 1.45}}>
            {isHi
              ? 'रोज़ का साफ नोट, मासिक समीक्षा, वार्षिक नक्शा और कपल रिपोर्ट — आपकी कुंडली के अनुसार।'
              : isHinglish
                ? 'Roz ka saaf note, monthly review, yearly naksha aur couple report — aapke chart se.'
                : 'Your daily note, monthly review, yearly map, and couple reading — all from your chart.'}
          </p>
        </div>
        <button
          type="button"
          className="v3-avatar-chip"
          data-testid="reports-avatar-btn"
          aria-label={isHi ? 'प्रोफ़ाइल खोलें' : 'Open profile'}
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
          {isHi ? 'आप' : 'You'}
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
          + {isHi ? 'परिवार' : 'Parivaar'}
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
                {isHi ? 'वार्षिक योजना' : 'Annual Plan'}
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
                  ? isHi
                    ? 'अनलॉक्ड'
                    : 'Unlocked'
                  : isHi
                    ? 'प्रीव्यू मुफ़्त · पूरा ₹399'
                    : 'Preview free · Full ₹399'}
              </span>
            </div>
            <div
              style={{
                fontFamily: 'var(--font-display, "Fraunces", serif)',
                fontSize: '20px',
                fontWeight: 600,
              }}
            >
              {isHi
                ? `${activeYear} वार्षिक मार्ग और निर्णय कैलेंडर`
                : isHinglish
                  ? `${activeYear} Yearly Road & Kab Kya Karein`
                  : `${activeYear} Yearly Road & Decision Calendar`}
            </div>
            <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
              {isHi
                ? '12 महीनों का समय वक्र, सबसे बड़ा बदलाव और करियर, रिश्ते व पैसे के सबसे अच्छे महीने।'
                : isHinglish
                  ? '12 mahinon ka timing curve, sabse bada shift aur Career, Rishte aur Paise ke best mahine.'
                  : 'Your 12-month timing curve, biggest planetary shift, and best months for Career, Love & Money.'}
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
                {isHi ? 'मासिक समीक्षा' : 'Monthly Review'}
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
                {isHi ? 'यह महीना मुफ़्त · अगला Plus में' : 'This month free · Next in Plus'}
              </span>
            </div>
            <div
              style={{
                fontFamily: 'var(--font-display, "Fraunces", serif)',
                fontSize: '20px',
                fontWeight: 600,
              }}
            >
              Monthly Scorecard &amp; Key Dates
            </div>
            <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
              {isHi
                ? '5 क्षेत्रों का स्कोरकार्ड, खास तारीख़ों का कैलेंडर, 3 मासिक लक्ष्य और पिछले महीने का फीडबैक।'
                : 'Scorecard across all 5 areas, key-dates calendar, 3 monthly goals, and last month check-in review.'}
            </div>
          </button>

          {/* 3. Daily Stand-up Card (Free forever) */}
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
                {isHi ? 'दैनिक चेक-इन' : 'Daily Stand-up'}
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
                {isHi ? 'हमेशा मुफ़्त' : 'Free forever'}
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
                {daily ? `${daily.dateHuman} · ${daily.score}/100` : "Today's Daily Report"}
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
              {daily?.headline ||
                (isHi
                  ? 'आज का संकेत, क्या करें / क्या टालें, क्षेत्र अनुसार स्थिति और शाम का चेक-इन।'
                  : "Today's verdict, Do / Avoid, by area, and evening check-in.")}
            </div>
          </button>

          {/* 4. Couple Report Card — C2: only unlock/show full Couple card when a partner/spouse exists */}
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
                    {isHi ? 'हम दोनों' : isHinglish ? 'Us two' : 'Us two'}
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
                      {isHi ? 'प्रीव्यू मुफ़्त · पूरा ₹499' : 'Preview free · Full ₹499'}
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
                    ? isHi
                      ? 'हम दोनों · अष्टकूट मिलान और साझा समय'
                      : isHinglish
                        ? 'Us two · Guna Milan aur saath ka samay'
                        : 'Us two · Guna Milan & shared windows'
                    : isHi
                      ? 'हम दोनों अनलॉक करने के लिए अपने पार्टनर को जोड़ें'
                      : isHinglish
                        ? 'Us two unlock karne ke liye apne partner ko add karein'
                        : 'Add your partner to unlock Us two'}
                </div>
                <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
                  {hasPartner
                    ? isHi
                      ? 'पार्टनर या जीवनसाथी के साथ 8-कूट मिलान, ताकत, ध्यान रखने योग्य बातें और साथ के अच्छे महीने।'
                      : isHinglish
                        ? 'Partner ke saath simple Guna Milan, strengths, watch points aur saath ke achhe mahine.'
                        : 'Plain-language Guna Milan breakdown, strengths, watch points, and good windows together.'
                    : isHi
                      ? 'पार्टनर का जन्म विवरण जोड़ने के बाद मिलान और साझा समय रिपोर्ट खुलती है।'
                      : isHinglish
                        ? 'Partner ki birth details add karne ke baad Guna Milan aur shared timing report khulegi.'
                        : 'Add your partner or spouse in Family to view compatibility and shared timing windows.'}
                </div>
              </button>
            );
          })()}

          {/* Reminder Toggles */}
          <div style={cardStyle} data-testid="report-reminders-card">
            <div style={{fontSize: '13px', fontWeight: 700, marginBottom: '10px', color: '#F7F4EC'}}>
              {isHi ? 'रिपोर्ट रिमाइंडर' : 'Report Reminders'}
            </div>
            <div style={{display: 'grid', gap: '10px'}}>
              {(
                [
                  {
                    key: 'dailyMorning',
                    label: isHi ? 'सुबह की दैनिक रिपोर्ट (7:30 AM)' : 'Daily morning stand-up (7:30 AM)',
                  },
                  {
                    key: 'eveningCheckIn',
                    label: isHi ? 'शाम का चेक-इन (Matched / Not really)' : 'Evening check-in prompt (8:00 PM)',
                  },
                  {
                    key: 'monthlyReview',
                    label: isHi ? 'हर महीने की 1 तारीख को मासिक समीक्षा' : 'Monthly review on the 1st',
                  },
                  {
                    key: 'yearlyShift',
                    label: isHi ? 'बड़े ग्रह परिवर्तन की सूचना' : 'Major yearly shift alerts',
                  },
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
            <div style={cardStyle}>Loading {activeYear} road...</div>
          ) : yearly ? (
            <>
              {/* 1. Yearly One Line */}
              <div style={cardStyle} data-testid="yearly-one-line-card">
                <div style={{fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.09em', color: '#F2A93B', fontWeight: 700}}>
                  {isHi ? `${yearly.year} एक पंक्ति में` : isHinglish ? `${yearly.year} ek line mein` : `${yearly.year} in one line`}
                </div>
                <div style={{fontFamily: 'var(--serif)', fontSize: '18px', lineHeight: 1.4, color: '#FBF5E6', marginTop: '5px'}}>
                  {yearly.bestWindowLine}
                </div>
              </div>

              {/* 2. At a Glance — SVG Road of the Year */}
              <div style={cardStyle} data-testid="yearly-at-a-glance-card">
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px'}}>
                  <div style={{fontSize: '14px', fontWeight: 700}}>
                    {isHi ? `${yearly.year} एक नज़र में` : isHinglish ? `${yearly.year} ek nazar mein` : `${yearly.year} at a glance`}
                  </div>
                  <span style={{fontSize: '11px', color: '#A7B0C6'}}>{yearly.profileName}</span>
                </div>

                <svg
                  viewBox="0 0 340 126"
                  style={{width: '100%', height: 'auto', display: 'block'}}
                  role="img"
                  aria-label="Yearly timing road"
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
                          {pt.monthLabel}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {/* Strict 3-word legend */}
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

              {/* 3. Quarter by Quarter (Kab kya karein) */}
              <div style={cardStyle} data-testid="yearly-quarter-by-quarter-card">
                <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                  {isHi ? 'तिमाही दर तिमाही · कब क्या करें' : isHinglish ? 'Quarter by quarter · Kab kya karein' : 'Quarter by quarter'}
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
                            {`Q${idx + 1} · ${row.monthRange}`}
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
                            {row.statusLabel}
                          </span>
                        </div>
                        <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.45}}>
                          {locked
                            ? isHi
                              ? 'पूरी वार्षिक रिपोर्ट में अनलॉक करें (₹399)'
                              : 'Unlock in the full Yearly Report (₹399) to see exact guidance for this phase.'
                            : row.action}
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
                      ? 'Unlocking...'
                      : isHi
                        ? `पूरी ${yearly.year} रिपोर्ट अनलॉक करें · ₹${yearly.priceInr}`
                        : `Unlock full ${yearly.year} Yearly Report · ₹${yearly.priceInr}`}
                  </button>
                )}
              </div>

              {/* Yearly Theme / Biggest Shift */}
              <div style={cardStyle}>
                <div style={{fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#F2A93B', fontWeight: 700}}>
                  {isHi ? 'साल का मुख्य विषय' : 'Theme of the Year'}
                </div>
                <div style={{fontSize: '15px', fontWeight: 700, marginTop: '4px'}}>
                  {yearly.biggestShift.title} ({yearly.biggestShift.monthRange})
                </div>
                <p style={{margin: '6px 0 0', fontSize: '13px', color: '#CFD6EA', lineHeight: 1.5}}>
                  {yearly.biggestShift.detail}
                </p>
              </div>

              {/* Decision Calendar / Best Months For */}
              <div style={cardStyle}>
                <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                  {isHi ? 'निर्णय कैलेंडर — हर क्षेत्र के सबसे अच्छे महीने' : 'Decision Calendar — Best Months For'}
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
                        {item.months}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Dasha & Transits for the Year */}
              {yearly.dashaTransitSection && (
                <div style={cardStyle} data-testid="yearly-dasha-transit-card">
                  <div style={{fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#F2A93B', fontWeight: 700}}>
                    {isHi ? 'दशा और गोचर' : isHinglish ? 'Dasha aur Transits' : 'Dasha & Transits'}
                  </div>
                  <div style={{display: 'grid', gap: '8px', marginTop: '10px'}}>
                    <div style={{padding: '10px 12px', borderRadius: '12px', background: 'rgba(11,16,32,0.72)', border: '1px solid rgba(255,255,255,0.08)'}}>
                      <div style={{fontSize: '13px', fontWeight: 700, color: '#F7F4EC'}}>
                        {isHi ? 'मुख्य दशा: ' : isHinglish ? 'Main period: ' : 'Main period: '}
                        {yearly.dashaTransitSection.mainPeriod.lord} Mahadasha ({yearly.dashaTransitSection.mainPeriod.dateRange})
                      </div>
                      <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.45, marginTop: '4px'}}>
                        {yearly.dashaTransitSection.mainPeriod.plainNote}
                      </div>
                    </div>
                    <div style={{padding: '10px 12px', borderRadius: '12px', background: 'rgba(11,16,32,0.72)', border: '1px solid rgba(255,255,255,0.08)'}}>
                      <div style={{fontSize: '13px', fontWeight: 700, color: '#F7F4EC'}}>
                        {isHi ? 'उप-दशा: ' : isHinglish ? 'Sub-period: ' : 'Sub-period: '}
                        {yearly.dashaTransitSection.subPeriod.lord} Antardasha ({yearly.dashaTransitSection.subPeriod.dateRange})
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
                          <span style={{fontSize: '11.5px', fontWeight: 700, color: '#F2A93B'}}>{chg.timing}</span>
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
                    {isHi ? 'सभी 8 जीवन क्षेत्रों का विस्तार' : isHinglish ? 'Sabhi 8 life areas ka detail' : 'All 8 Life Areas in Detail'}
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
                            <span style={{fontSize: '11.5px', fontWeight: 700, color: '#4FCB8A'}}>{area.bestMonths}</span>
                          </div>
                          {locked ? (
                            <div style={{fontSize: '12.5px', color: '#A7B0C6', lineHeight: 1.45}}>
                              {isHi
                                ? `पूरी वार्षिक रिपोर्ट में ${area.areaLabel} के विस्तृत महीने और कदम अनलॉक करें (₹${yearly.priceInr})।`
                                : `Unlock the full ${yearly.year} report (₹${yearly.priceInr}) for ${area.areaLabel}'s theme, do's & don'ts, and key dates.`}
                            </div>
                          ) : (
                            <>
                              <div style={{fontSize: '13px', color: '#CFD6EA', lineHeight: 1.48}}>{area.theme}</div>
                              <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.45}}>
                                <strong style={{color: '#4FCB8A'}}>{isHi ? 'सबसे अच्छे महीने: ' : 'Best months: '}</strong>
                                {area.bestMonths} — {area.bestMonthsReason}
                              </div>
                              <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.45}}>
                                <strong style={{color: '#F0B44C'}}>{isHi ? 'सावधानी के महीने: ' : 'Careful months: '}</strong>
                                {area.carefulMonths} — {area.carefulMonthsReason}
                              </div>
                              <div style={{fontSize: '12.5px', color: '#F7F4EC', lineHeight: 1.45, display: 'grid', gap: '3px'}}>
                                <strong style={{color: '#F2A93B'}}>{isHi ? 'क्या करें:' : 'Do:'}</strong>
                                <ul style={{margin: 0, paddingLeft: '16px', display: 'grid', gap: '2px'}}>
                                  {area.dos.map((d, dIdx) => (
                                    <li key={dIdx}>{d}</li>
                                  ))}
                                </ul>
                              </div>
                              <div style={{fontSize: '12.5px', color: '#A7B0C6', lineHeight: 1.45}}>
                                <strong style={{color: '#E5484D'}}>{isHi ? 'क्या टालें: ' : "Don't: "}</strong>
                                {area.dont}
                              </div>
                              <div style={{fontSize: '12px', color: '#F2A93B', lineHeight: 1.42}}>
                                <strong>{isHi ? 'खास अवधि नोट करें: ' : 'Mark on calendar: '}</strong>
                                {area.keyDateRange} — {area.keyDateNote}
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
                    <span>{isHi ? `${yearly.year} महीना-दर-महीना (12 महीने)` : isHinglish ? `${yearly.year} Month by Month (12 mahine)` : `${yearly.year} Month by Month (12 months)`}</span>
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
                            <span style={{fontSize: '13px', fontWeight: 700, color: '#F7F4EC'}}>{m.monthLabel}</span>
                            <span style={{fontSize: '11px', fontWeight: 700, color: st.color}}>{m.statusLabel}</span>
                          </div>
                          {locked ? (
                            <div style={{fontSize: '12px', color: '#A7B0C6'}}>
                              {isHi ? 'पूरी वार्षिक रिपोर्ट में अनलॉक करें।' : 'Unlock full Yearly Report to view this month.'}
                            </div>
                          ) : (
                            <>
                              <div style={{fontSize: '12.5px', color: '#F7F4EC', lineHeight: 1.44}}>
                                <strong style={{color: '#F2A93B'}}>{isHi ? 'फ़ोकस: ' : 'Focus: '}</strong>
                                {m.focus}
                              </div>
                              <div style={{fontSize: '12.5px', color: '#CFD6EA', lineHeight: 1.44}}>
                                <strong style={{color: '#4FCB8A'}}>{isHi ? 'अवसर: ' : 'Opportunity: '}</strong>
                                {m.opportunity}
                              </div>
                              <div style={{fontSize: '12.5px', color: '#A7B0C6', lineHeight: 1.44}}>
                                <strong style={{color: '#F0B44C'}}>{isHi ? 'सावधानी: ' : 'Caution: '}</strong>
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
                    {isHi ? `${yearly.year} के लिए आपकी 3 प्राथमिकताएँ` : isHinglish ? `${yearly.year} ke liye aapki 3 priorities` : `Your 3 priorities for ${yearly.year}`}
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
          {/* This month / Next month switch */}
          <div style={{display: 'flex', gap: '8px'}}>
            {(
              [
                {offset: 0 as const, label: isHi ? 'यह महीना (मुफ़्त)' : isHinglish ? 'Is mahine (Free)' : 'This month (Free)'},
                {offset: 1 as const, label: isHi ? 'अगला महीना (Plus)' : isHinglish ? 'Agla mahina (Plus)' : 'Next month (Plus)'},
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
            <div style={cardStyle}>Loading monthly review...</div>
          ) : monthly ? (
            !monthly.unlocked ? (
              <div style={{...cardStyle, textAlign: 'center', display: 'grid', gap: '10px'}}>
                <div style={{fontSize: '16px', fontWeight: 700}}>
                  {monthly.monthLabel} — {isHi ? 'Plus या Family में अनलॉक' : 'Next month preview locked'}
                </div>
                <p style={{margin: 0, fontSize: '13px', color: '#A7B0C6'}}>
                  {isHi
                    ? 'Plus (₹299/माह) या Family (₹599/माह) के साथ अगले महीने का पूरा स्कोरकार्ड, खास तारीखें और 3 लक्ष्य पहले से देखें।'
                    : 'Plan ahead with next month’s scorecard, key dates calendar, and 3 focus goals inside Plus (₹299/mo) or Family (₹599/mo).'}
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
                  {isHi ? 'Plus अनलॉक करें · ₹299/माह' : 'Unlock with Plus · ₹299/mo'}
                </button>
              </div>
            ) : (
              <>
                {/* Scorecard by area */}
                <div style={cardStyle}>
                  <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: '10px'}}>
                    <span style={{fontSize: '14px', fontWeight: 700}}>
                      {monthly.monthLabel} — {isHi ? 'क्षेत्र अनुसार स्कोरकार्ड' : 'Scorecard by area'}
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
                              {row.score}/100 · {row.statusLabel}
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
                    {isHi ? 'इस महीने की खास तारीख़ें' : 'Key Dates Calendar'}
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
                            {d.dateShort}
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
                            {d.statusLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 3 Goals */}
                <div style={cardStyle}>
                  <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '8px'}}>
                    {isHi ? 'इस महीने के 3 लक्ष्य' : '3 Goals for This Month'}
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
                    {isHi ? 'पिछले महीने की समीक्षा' : `Last Month Review (${monthly.lastMonthReview.monthLabel})`}
                  </div>
                  <div style={{fontSize: '12px', color: '#4FCB8A', marginBottom: '6px'}}>
                    {monthly.lastMonthReview.totalCheckIns > 0
                      ? `${monthly.lastMonthReview.matchedCount}/${monthly.lastMonthReview.totalCheckIns} evenings matched`
                      : 'Tap Matched / Not really in Daily Report each evening to build your personal accuracy log.'}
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
            <div style={cardStyle}>Loading today&apos;s stand-up...</div>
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
                    {daily.dateHuman} · {daily.profileName}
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
                    {daily.statusLabel}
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
                    {isHi ? 'आज करें (Do)' : 'Do today'}
                  </div>
                  <div style={{fontSize: '13px', color: '#E8ECF7', lineHeight: 1.45}}>{daily.doItem}</div>
                </div>
                <div style={cardStyle}>
                  <div style={{fontSize: '11px', fontWeight: 700, color: '#E5484D', textTransform: 'uppercase', marginBottom: '6px'}}>
                    {isHi ? 'आज टालें (Avoid)' : 'Avoid today'}
                  </div>
                  <div style={{fontSize: '13px', color: '#E8ECF7', lineHeight: 1.45}}>{daily.avoidItem}</div>
                </div>
              </div>

              {/* By Area */}
              <div style={cardStyle}>
                <div style={{fontSize: '14px', fontWeight: 700, marginBottom: '10px'}}>
                  {isHi ? 'आज का दिन — क्षेत्र अनुसार' : 'Today by area'}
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
                          {row.statusLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Evening Check-in */}
              <div style={cardStyle} data-testid="daily-evening-checkin-card">
                <div style={{fontSize: '14px', fontWeight: 700}}>
                  {isHi ? 'शाम का चेक-इन — क्या आज का नोट मेल खाया?' : 'Evening check-in — did today match?'}
                </div>
                <p style={{margin: '4px 0 12px', fontSize: '12.5px', color: '#A7B0C6'}}>
                  {isHi
                    ? 'आपका जवाब हर दिन सेव होता है और मासिक समीक्षा में दिखता है।'
                    : 'Stored per day and rolled into your Monthly Review.'}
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
                    ✓ {isHi ? 'मेल खाया' : isHinglish ? 'Match hua' : 'Matched'}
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
                    {isHi ? 'खास नहीं' : isHinglish ? 'Khaas nahi' : 'Not really'}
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
