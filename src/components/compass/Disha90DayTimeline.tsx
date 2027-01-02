import React, {useEffect, useMemo, useState} from 'react';
import {api} from '../../lib/api';
import {getActiveAuthUser} from '../../lib/betaSession';
import {
  formatHumanDateRange,
  formatHumanMonthYear,
  replaceRawIsoDatesInText,
} from '../../lib/dateFormat';
import {normalizeSingleProfileId} from '../../lib/homeProfileHelpers';
import {getDefaultBestWindowForStatus} from '../../lib/homeTodayHelpers';
import {extractChartLocation} from '../../lib/panchangTimings';
import {formatTemplate, getAppCopy, getDayVerdictLabel, localizeDateString} from '../../lib/i18n';
import {useAppStore} from '../../store/useAppStore';
import type {PillarKey} from '../../types/compass';
import type {DishaProfileTimelineResponse, WindowStatusKey} from '../../types/v2BuildB';

/** Build B mandated area tab order: Relationships first, Career, Money, Family & home, Health last */
const DISHA_AREA_TABS: Array<{key: PillarKey; en: string; hi: string}> = [
  {key: 'kama', en: 'Relationships', hi: 'रिश्ते'},
  {key: 'dharma', en: 'Career', hi: 'करियर'},
  {key: 'artha', en: 'Money', hi: 'पैसा'},
  {key: 'moksha', en: 'Family & home', hi: 'परिवार और घर'},
  {key: 'swasthya', en: 'Health', hi: 'सेहत'},
];

const STATUS_META: Record<
  WindowStatusKey,
  {color: string; bg: string; border: string; label: string; labelEn: string; labelHi: string}
> = {
  good: {
    color: '#4FCB8A',
    bg: 'rgba(79, 203, 138, 0.16)',
    border: 'rgba(79, 203, 138, 0.45)',
    label: 'Achha samay',
    labelEn: 'Good time',
    labelHi: 'अच्छा समय',
  },
  prepare: {
    color: '#F0B44C',
    bg: 'rgba(240, 180, 76, 0.16)',
    border: 'rgba(240, 180, 76, 0.45)',
    label: 'Taiyaari',
    labelEn: 'Prepare',
    labelHi: 'तैयारी',
  },
  careful: {
    color: '#E5484D',
    bg: 'rgba(229, 72, 77, 0.16)',
    border: 'rgba(229, 72, 77, 0.45)',
    label: 'Sambhal kar',
    labelEn: 'Be careful',
    labelHi: 'संभलकर',
  },
};

function formatPlainDate(iso?: string | null): string {
  return formatHumanMonthYear(iso);
}

function computePeriodProgressPct(startIso?: string | null, endIso?: string | null): number | null {
  if (!startIso || !endIso) return null;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
  const nowMs = Date.now();
  const ratio = (nowMs - startMs) / (endMs - startMs);
  return Math.max(4, Math.min(96, Math.round(ratio * 100)));
}

interface DateRangeRow {
  key: string;
  rangeLabel: string;
  status: WindowStatusKey;
  advice: string;
  dayCount: number;
}

function groupDaysIntoDateRanges(
  days: Array<{dateIst: string; dateShort: string; status: WindowStatusKey; action: string}>
): DateRangeRow[] {
  const rows: DateRangeRow[] = [];
  for (const day of days) {
    const prev = rows[rows.length - 1];
    if (prev && prev.status === day.status) {
      const startPart = prev.rangeLabel.split(' – ')[0];
      prev.rangeLabel = `${startPart} – ${day.dateShort}`;
      prev.dayCount += 1;
    } else {
      rows.push({
        key: `${day.dateIst}-${day.status}`,
        rangeLabel: day.dateShort,
        status: day.status,
        advice: day.action,
        dayCount: 1,
      });
    }
  }
  return rows;
}

export const Disha90DayTimeline: React.FC<{
  initialTimeline?: DishaProfileTimelineResponse | null;
  language?: 'en' | 'hinglish' | 'hi';
}> = ({initialTimeline = null, language}) => {
  const {state, openOverlay, switchHomeTab, setSelectedProfileId} = useAppStore();
  const activeLanguage = language ?? state.language;
  const isHi = activeLanguage === 'hi';

  const familyMembers = state.familyOverview?.members ?? [];
  const profileId = useMemo(
    () => normalizeSingleProfileId(state.selectedProfileId, familyMembers),
    [state.selectedProfileId, familyMembers]
  );
  const setProfileId = (nextId: string) => setSelectedProfileId(nextId);

  const [activeArea, setActiveArea] = useState<PillarKey>('kama');
  const [timeline, setTimeline] = useState<DishaProfileTimelineResponse | null>(initialTimeline);
  const [loading, setLoading] = useState(false);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(0);

  const billing = state.billingCatalog?.state;
  const ninetyDayUnlocked = Boolean(
    timeline?.unlocked90DayMap ||
      billing?.activeSubscription === 'plus' ||
      billing?.activeSubscription === 'family' ||
      state.pricingConfig?.unlockedPlans?.disha_plus
  );

  useEffect(() => {
    let active = true;
    setTimeline(null);
    const load = async () => {
      const user = getActiveAuthUser();
      if (!user) return;
      setLoading(true);
      try {
        const idToken = await user.getIdToken();
        const res = await api.getDishaProfileTimeline(
          {profileId, area: activeArea, language: state.language},
          idToken
        );
        if (active) {
          setTimeline(res);
          setSelectedDayIdx(0);
        }
      } catch {
        // graceful fallback below
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [profileId, activeArea, state.language, billing?.activeSubscription]);

  const fallbackDays = useMemo(() => {
    const now = new Date();
    const chartLocation = extractChartLocation(state.chart);
    const pattern: WindowStatusKey[] = ['prepare', 'good', 'good', 'prepare', 'careful', 'good', 'prepare'];
    return Array.from({length: 15}, (_, i) => {
      const d = new Date(now.getTime() + i * 86_400_000);
      const status = pattern[i % pattern.length];
      return {
        dateIst: d.toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'}),
        dateShort: localizeDateString(
          d.toLocaleDateString('en-IN', {day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata'}),
          activeLanguage
        ),
        weekdayShort: d.toLocaleDateString(isHi ? 'hi-IN' : 'en-IN', {weekday: 'short', timeZone: 'Asia/Kolkata'}),
        status,
        statusLabel: getDayVerdictLabel(status, activeLanguage),
        bestSlot: getDefaultBestWindowForStatus(status, d, chartLocation),
        action:
          status === 'good'
            ? isHi
              ? 'अहम बातचीत और आगे कदम बढ़ाने के लिए अच्छा दिन।'
              : activeLanguage === 'hinglish'
                ? 'Zaroori baat-cheet ya faisla aage badhane ke liye achha din.'
                : 'Good day to move one important conversation or decision forward.'
            : status === 'careful'
              ? isHi
                ? 'जल्दबाज़ी टालें; तथ्यों और तैयारी पर ध्यान दें।'
                : activeLanguage === 'hinglish'
                  ? 'Bade commitments jaldi na karein; pehle details check karein.'
                  : 'Hold off on big commitments; double-check the details.'
              : isHi
                ? 'तैयारी और नियमित प्रगति के लिए शांत दिन।'
                : activeLanguage === 'hinglish'
                  ? 'Taiyaari ka din hai; agla kadam shaanti se plan karein.'
                  : 'Use today for prep; lay out your next step cleanly.',
      };
    });
  }, [isHi, activeLanguage, state.chart]);

  const free15Days = timeline?.free15Days?.length ? timeline.free15Days : profileId === 'self' ? fallbackDays : [];
  const free15RangeRows = useMemo(() => groupDaysIntoDateRanges(free15Days), [free15Days]);
  const ninetyDayMap = timeline?.ninetyDays ?? [];

  const dashaSummary = useMemo(() => {
    if (timeline?.dashaSummary) return timeline.dashaSummary;
    if (profileId !== 'self') {
      const member = familyMembers.find((m) => m.id === profileId);
      const dashaRaw = member?.chartSummary?.dashaLabel || '';
      const [maha = '', antar = ''] = dashaRaw.split(/[–-]/);
      return {
        mahadasha: maha.trim() || (isHi ? 'लोड हो रहा है' : 'Loading'),
        antardasha: antar.trim(),
        untilLabel: '',
        plainNote: isHi
          ? `${member?.name ?? 'सदस्य'} की दशा तैयार की जा रही है…`
          : `Loading ${member?.name ?? 'member'}'s dasha…`,
      };
    }
    const md = state.chart?.dasha?.currentMahadasha;
    const ad = state.chart?.dasha?.currentAntardasha;
    const upcomingMahadashas = (state.chart?.dasha?.nextMahadashas ?? []).slice(0, 2).map((p) => ({
      lord: p.lord,
      startDate: p.startDate,
      endDate: p.endDate,
    }));
    return {
      mahadasha: md?.lord ?? 'Jupiter',
      antardasha: ad?.lord ?? 'Mercury',
      startDate: ad?.startDate,
      endDate: ad?.endDate,
      mahaStartDate: md?.startDate,
      mahaEndDate: md?.endDate,
      untilLabel: formatPlainDate(ad?.endDate) || 'Upcoming shift',
      upcomingMahadashas,
      plainNote: isHi
        ? 'यह दशा आपकी लंबी दिशा और निर्णय की गति तय करती है।'
        : state.language === 'hinglish'
          ? 'Yeh dasha aapki long-term disha aur decision pace set karti hai.'
          : 'This dasha sets the underlying backdrop for your timing windows over the coming months.',
    };
  }, [timeline?.dashaSummary, profileId, familyMembers, state.chart?.dasha, isHi, state.language]);

  const periodProgressPct = useMemo(
    () =>
      computePeriodProgressPct(dashaSummary.startDate, dashaSummary.endDate) ??
      computePeriodProgressPct(dashaSummary.mahaStartDate, dashaSummary.mahaEndDate) ??
      48,
    [dashaSummary.startDate, dashaSummary.endDate, dashaSummary.mahaStartDate, dashaSummary.mahaEndDate]
  );

  const goodCount = ninetyDayMap.filter((d) => d.status === 'good').length;
  const carefulCount = ninetyDayMap.filter((d) => d.status === 'careful').length;

  return (
    <div
      data-testid="disha-90d-timeline"
      style={{display: 'grid', gap: '14px', color: 'var(--ns-ivory)'}}
    >
      {/* 1. Person Picker: You / Family members / + Add */}
      <div
        data-testid="disha-person-picker"
        className="dv-chip-rail"
      >
        {[{id: 'self', label: isHi ? 'आप' : 'You'}, ...familyMembers.map((m) => ({id: m.id, label: m.name}))].map(
          (person) => {
            const active = profileId === person.id;
            return (
              <button
                key={person.id}
                type="button"
                data-testid={`disha-person-${person.id}`}
                aria-pressed={active}
                onClick={() => setProfileId(person.id)}
                style={{
                  minHeight: '44px',
                  padding: '8px 14px',
                  borderRadius: '999px',
                  border: active
                    ? '1px solid rgba(242,169,59,0.85)'
                    : '1px solid rgba(255,255,255,0.16)',
                  background: active ? 'rgba(242,169,59,0.22)' : 'rgba(255,255,255,0.05)',
                  color: active ? '#FBF5E6' : 'rgba(251,245,230,0.72)',
                  fontSize: '13px',
                  fontWeight: active ? 700 : 500,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {person.label}
              </button>
            );
          }
        )}
        <button
          type="button"
          onClick={() => openOverlay('family')}
          style={{
            minHeight: '44px',
            padding: '8px 14px',
            borderRadius: '999px',
            border: '1px dashed rgba(242,169,59,0.55)',
            background: 'transparent',
            color: '#F2A93B',
            fontSize: '13px',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          + {isHi ? 'सदस्य जोड़ें' : 'Add member'}
        </button>
      </div>

      {/* 2. Area Tabs: Relationships FIRST, Career, Money, Family & home, Health LAST */}
      <nav
        role="tablist"
        data-testid="disha-area-tabs"
        aria-label={isHi ? 'जीवन क्षेत्र' : 'Life areas'}
        className="dv-chip-rail"
      >
        {DISHA_AREA_TABS.map((tab) => {
          const active = activeArea === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`disha-area-tab-${tab.key}`}
              onClick={() => {
                setActiveArea(tab.key);
                void switchHomeTab(tab.key);
              }}
              style={{
                minHeight: '44px',
                padding: '8px 15px',
                borderRadius: '999px',
                border: active
                  ? '1px solid rgba(251,245,230,0.85)'
                  : '1px solid rgba(255,255,255,0.14)',
                background: active ? '#FBF5E6' : 'rgba(255,255,255,0.05)',
                color: active ? '#0E1030' : '#FBF5E6',
                fontSize: '13px',
                fontWeight: active ? 700 : 500,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {isHi ? tab.hi : tab.en}
            </button>
          );
        })}
      </nav>

      {/* Main responsive 2-column grid on desktop (>=1024px): Left = Current Period + Dasha timeline; Right = Next 15 days */}
      <div className="dv-disha-grid" data-testid="disha-responsive-grid">
        <div className="dv-disha-col-left">
      {/* 3. CURRENT PERIOD CARD WITH PROGRESS BAR + UPCOMING MAHADASHA SEQUENCE */}
      <section
        className="ns-glass"
        data-testid="disha-dasha-section"
        style={{padding: '18px 16px', display: 'grid', gap: '10px'}}
      >
        <span className="ns-label">
          {isHi ? 'वर्तमान और आगामी दशा' : activeLanguage === 'hinglish' ? 'CHALTI AUR AAGAMI DASHA' : 'CURRENT PERIOD'}
        </span>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <h3
            style={{
              margin: 0,
              fontFamily: 'var(--serif)',
              fontSize: '19px',
              fontWeight: 500,
              color: '#FBF5E6',
            }}
          >
            {dashaSummary.mahadasha} Mahadasha · {dashaSummary.antardasha} Antardasha
          </h3>
          {dashaSummary.untilLabel && (
            <span className="tnum" style={{fontSize: '12px', color: '#F2A93B', fontWeight: 600, whiteSpace: 'nowrap'}}>
              {isHi
                ? `${formatPlainDate(dashaSummary.untilLabel)} तक`
                : state.language === 'hinglish'
                  ? `${formatPlainDate(dashaSummary.untilLabel)} tak`
                  : `Until ${formatPlainDate(dashaSummary.untilLabel)}`}
            </span>
          )}
        </div>

        {/* Period progress bar */}
        <div data-testid="disha-period-progress" style={{display: 'grid', gap: '5px'}}>
          <div
            style={{
              height: '7px',
              borderRadius: '999px',
              background: 'rgba(255,255,255,0.1)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${periodProgressPct}%`,
                height: '100%',
                borderRadius: '999px',
                background: 'linear-gradient(90deg, #F2A93B, #4FCB8A)',
                transition: 'width 260ms ease',
              }}
            />
          </div>
          <div
            className="tnum"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '11.5px',
              color: 'rgba(251,245,230,0.66)',
            }}
          >
            <span>{formatPlainDate(dashaSummary.startDate || dashaSummary.mahaStartDate) || (isHi ? 'शुरुआत' : 'Start')}</span>
            <span>
              {periodProgressPct}% {isHi ? 'पूरा' : activeLanguage === 'hinglish' ? 'poora' : 'through'}
            </span>
            <span>{formatPlainDate(dashaSummary.endDate || dashaSummary.mahaEndDate) || formatPlainDate(dashaSummary.untilLabel)}</span>
          </div>
        </div>

        <p style={{margin: 0, fontSize: '13.5px', lineHeight: 1.5, color: 'rgba(251,245,230,0.82)'}}>
          {replaceRawIsoDatesInText(dashaSummary.plainNote)}
        </p>

        {(dashaSummary.mahaStartDate || (dashaSummary.upcomingMahadashas && dashaSummary.upcomingMahadashas.length > 0)) && (
          <div
            data-testid="disha-dasha-sequence"
            className="dv-dasha-list"
            style={{
              marginTop: '2px',
              paddingTop: '10px',
              borderTop: '1px solid rgba(242,169,59,0.16)',
            }}
          >
            {dashaSummary.mahaStartDate && dashaSummary.mahaEndDate && (
              <div className="dv-dasha-row is-current" data-testid="disha-dasha-row-current">
                <span className="dv-dasha-planet">{dashaSummary.mahadasha}</span>
                <span className="dv-dasha-label">
                  {isHi ? 'वर्तमान महादशा' : state.language === 'hinglish' ? 'abhi' : 'current'}
                </span>
                <span className="dv-dasha-dates tnum">
                  {formatHumanDateRange(dashaSummary.mahaStartDate, dashaSummary.mahaEndDate)}
                </span>
              </div>
            )}
            {(dashaSummary.upcomingMahadashas ?? []).slice(0, 2).map((up, idx) => (
              <div
                key={`up-md-${up.lord}-${idx}`}
                className="dv-dasha-row"
                data-testid={`disha-dasha-row-upcoming-${idx}`}
              >
                <span className="dv-dasha-planet">{up.lord}</span>
                <span className="dv-dasha-label">
                  {idx === 0
                    ? isHi
                      ? 'अगली महादशा'
                      : state.language === 'hinglish'
                        ? 'agli mahadasha'
                        : 'next Mahadasha'
                    : isHi
                      ? 'उसके बाद'
                      : state.language === 'hinglish'
                        ? 'uske baad'
                        : 'after that'}
                </span>
                <span className="dv-dasha-dates tnum">
                  {formatHumanDateRange(up.startDate, up.endDate)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
        </div>

        <div className="dv-disha-col-right">
      {/* 4. NEXT 15 DAYS FREE — Date-range rows with verdict dot + one line of advice (no hourly slots) */}
      <section
        className="ns-glass"
        data-testid="disha-15-days-free"
        style={{padding: '18px 16px', display: 'grid', gap: '12px'}}
      >
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap'}}>
          <div>
            <span className="ns-label">
              {isHi ? 'अगले 15 दिन · मुफ़्त' : 'NEXT 15 DAYS · FREE'}
            </span>
            <h2
              style={{
                margin: '3px 0 0',
                fontFamily: 'var(--serif)',
                fontSize: '19px',
                fontWeight: 500,
                color: '#FBF5E6',
              }}
            >
              {isHi ? 'तारीख़ों के हिसाब से साफ़ सलाह' : activeLanguage === 'hinglish' ? 'Agle 15 din ki saaf disha' : 'Your next 15 days by stretch'}
            </h2>
          </div>
          {loading && (
            <span style={{fontSize: '11.5px', color: 'var(--ns-gold)'}}>
              {isHi ? 'अपडेट हो रहा है…' : 'Updating…'}
            </span>
          )}
        </div>

        {/* 3-word legend: Achha samay / Taiyaari / Sambhal kar */}
        <div style={{display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '11.5px', color: 'rgba(251,245,230,0.8)'}}>
          {(['good', 'prepare', 'careful'] as WindowStatusKey[]).map((key) => {
            const st = STATUS_META[key];
            return (
              <span key={key} style={{display: 'inline-flex', alignItems: 'center', gap: '5px'}}>
                <span style={{width: '8px', height: '8px', borderRadius: '50%', background: st.color}} />
                {getDayVerdictLabel(key, activeLanguage)}
              </span>
            );
          })}
        </div>

        {/* Grouped date-range rows (no hourly slots) */}
        <div data-testid="disha-15d-range-rows" style={{display: 'grid', gap: '9px'}}>
          {free15RangeRows.map((row) => {
            const st = STATUS_META[row.status];
            return (
              <div
                key={row.key}
                data-testid="disha-range-row"
                style={{
                  padding: '12px 14px',
                  borderRadius: '14px',
                  background: 'rgba(255,255,255,0.045)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  display: 'grid',
                  gap: '5px',
                }}
              >
                <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap'}}>
                  <span style={{display: 'inline-flex', alignItems: 'center', gap: '8px'}}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: '9px',
                        height: '9px',
                        borderRadius: '50%',
                        background: st.color,
                        flexShrink: 0,
                      }}
                    />
                    <span className="tnum" style={{fontSize: '13.5px', fontWeight: 700, color: '#FBF5E6'}}>
                      {row.rangeLabel}
                    </span>
                  </span>
                  <span
                    style={{
                      padding: '2px 9px',
                      borderRadius: '999px',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: st.color,
                      background: st.bg,
                      border: `1px solid ${st.border}`,
                    }}
                  >
                    {getDayVerdictLabel(row.status, activeLanguage)}
                  </span>
                </div>
                <div style={{fontSize: '13px', lineHeight: 1.48, color: 'rgba(251,245,230,0.86)'}}>
                  {row.advice}
                </div>
              </div>
            );
          })}
        </div>
      </section>
        </div>

      {/* 5. 90-DAY MAP (Locked unless Plus/Family) */}
      <section
        className="ns-glass dv-disha-full"
        data-testid="v2-disha-heatmap-card"
        style={{padding: '16px', display: 'grid', gap: '12px', position: 'relative'}}
      >
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap'}}>
          <div>
            <span className="ns-label">
              {ninetyDayUnlocked
                ? isHi
                  ? '90-दिन का नक्शा · सक्रिय'
                  : activeLanguage === 'hinglish'
                    ? '90-DIN KA NAKSHA · ACTIVE'
                    : '90-DAY MAP · ACTIVE'
                : isHi
                  ? '90-दिन का नक्शा · प्लस / परिवार'
                  : activeLanguage === 'hinglish'
                    ? '90-DIN KA NAKSHA · PLUS / FAMILY'
                    : '90-DAY MAP · PLUS / FAMILY'}
            </span>
            <h3
              style={{
                margin: '3px 0 0',
                fontFamily: 'var(--serif)',
                fontSize: '18px',
                fontWeight: 500,
                color: '#FBF5E6',
              }}
            >
              {formatTemplate(getAppCopy(activeLanguage).dishaMapSummary, {
                good: goodCount,
                careful: carefulCount,
              })}
            </h3>
          </div>
          {!ninetyDayUnlocked && (
            <button
              type="button"
              data-testid="disha-unlock-90d-btn"
              onClick={() => openOverlay('plans')}
              className="ns-gold-btn"
              style={{
                width: 'auto',
                minHeight: '44px',
                padding: '8px 16px',
                borderRadius: '999px',
                fontSize: '12.5px',
              }}
            >
              {isHi
                ? 'प्लस खोलें ₹299/माह'
                : activeLanguage === 'hinglish'
                  ? 'Plus unlock karein ₹299/mah'
                  : 'Unlock Plus ₹299/mo'}
            </button>
          )}
        </div>

        {/* 90-day grid (15 free days crisp, days 16–90 locked & dimmed unless Plus/Family) */}
        <div
          data-testid="v2-disha-heatmap-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(15, minmax(0, 1fr))',
            gap: '4px',
          }}
        >
          {(ninetyDayMap.length > 0 ? ninetyDayMap : free15Days).slice(0, 90).map((cell, idx) => {
            const locked = !ninetyDayUnlocked && idx >= 15;
            const st = STATUS_META[cell.status];
            return (
              <button
                key={`grid-${cell.dateIst}-${idx}`}
                type="button"
                data-testid={`v2-heatmap-cell-${idx}`}
                data-locked={locked ? 'true' : 'false'}
                onClick={() => {
                  if (locked) {
                    openOverlay('plans');
                  } else {
                    setSelectedDayIdx(idx);
                  }
                }}
                title={`${cell.dateShort} · ${st.label}`}
                aria-label={`${cell.dateShort}, ${st.label}${locked ? ', locked' : ''}`}
                style={{
                  height: '18px',
                  borderRadius: '5px',
                  border: locked ? '1px solid rgba(255,255,255,0.1)' : `1px solid ${st.border}`,
                  background: locked ? 'rgba(255,255,255,0.06)' : st.color,
                  opacity: locked ? 0.35 : 0.88,
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            );
          })}
        </div>

        {!ninetyDayUnlocked && (
          <div
            data-testid="disha-sample-locked-week"
            style={{
              padding: '11px 13px',
              borderRadius: '14px',
              background: 'rgba(242,169,59,0.12)',
              border: '1px solid rgba(242,169,59,0.34)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <span style={{fontSize: '12.5px', color: '#FBF5E6'}}>
              {isHi
                ? 'दिन 1–15 मुफ़्त हैं। दिन 16–90 देखने के लिए Plus (₹299/महीना) खोलें।'
                : 'Days 1–15 are free. Unlock days 16–90 with Plus (₹299/mo) or Family.'}
            </span>
            <button
              type="button"
              onClick={() => openOverlay('plans')}
              style={{
                background: 'none',
                border: 0,
                minHeight: '44px',
                padding: '8px 4px',
                color: '#F2A93B',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              {isHi ? 'प्लान देखें →' : 'See plans →'}
            </button>
          </div>
        )}
      </section>
      </div>
    </div>
  );
};
