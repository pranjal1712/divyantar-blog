import React, {useEffect, useMemo, useRef, useState} from 'react';
import {api} from '../../lib/api';
import {buildChartInBrief} from '../../lib/chartInBrief';
import {stripDisplayPlaceholders} from '../../lib/confidence';
import {getUiStrings} from '../../lib/i18n';
import {getPillarLabel} from '../../lib/pillars';
import {clampToWordBudget, toPlainAstroLanguage} from '../../lib/plainLanguage';
import {isPreviewDevEnvironment} from '../../lib/previewEnv';
import {ASTROLOGER_CALL_OFFER} from '../../lib/pricingCatalog';
import {useAppStore} from '../../store/useAppStore';
import type {PlanApiResponse, ReportFeedbackSection} from '../../types/divtara';
import {ChartInBriefCard} from '../ChartInBriefCard';
import {Disha90DayTimeline} from '../compass/Disha90DayTimeline';
import {
  CompassShareCard,
  EditorialInsightCard,
  getPillarCssVars,
  GuideSignatureLine,
} from '../compass/InkDaylightPrimitives';
import {FitCard} from '../FitCard';
import {PlainTermExplainer} from '../PlainTermExplainer';
import {SectionRealityCheck} from '../SectionRealityCheck';
import {Icon} from '../SvgSprites';

const OPTION_FEEDBACK_SECTIONS: readonly ReportFeedbackSection[] = [
  'option_1',
  'option_2',
  'option_3',
];

const PACK_PREP_STEPS = [
  'Reading your birth details',
  'Checking your active timing windows',
  'Drafting your clear next step and options',
  'Running safety checks',
];

function formatCheckInDate(isoDate: string | null): string {
  if (!isoDate) return '7 days after release';
  const dt = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatReportDate(iso: string | null | undefined): string {
  if (!iso) return 'today';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'today';
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

export const PlanTab: React.FC = () => {
  const {
    state,
    setTab,
    openOverlay,
    openPaywallPlacement,
    refreshUserPack,
    generateUserClarityPack,
    toggleClarityPackStep,
    setPackWouldActIntent,
    markPackViewed,
    selectPastPack,
    showToast,
  } = useAppStore();

  const ui = getUiStrings(state.language);
  const [data, setData] = useState<PlanApiResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [prepStepIdx, setPrepStepIdx] = useState(0);
  const [detailedReportOpen, setDetailedReportOpen] = useState(false);
  const [whyPlanOpen, setWhyPlanOpen] = useState(false);
  const packStatusRef = useRef<HTMLDivElement | null>(null);

  const sitCtx = state.ctx[state.sit] ?? [0, 0, 0];
  const ctxKey = sitCtx.join(',');

  useEffect(() => {
    let active = true;
    api
      .getPlan({situation: state.sit, ctx: sitCtx, seed: state.uid || 'guest'})
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [state.sit, ctxKey, state.uid]);

  // Animate preparing steps and auto-scroll smoothly into view when generating a plan
  useEffect(() => {
    if (!state.packGenerating) {
      setPrepStepIdx(0);
      return;
    }
    packStatusRef.current?.scrollIntoView({behavior: 'smooth', block: 'center'});
    const id = window.setInterval(() => {
      setPrepStepIdx((prev) => (prev < PACK_PREP_STEPS.length - 1 ? prev + 1 : prev));
    }, 900);
    return () => window.clearInterval(id);
  }, [state.packGenerating]);

  // Refresh pack status when returning to the Disha tab while report is preparing
  useEffect(() => {
    if (state.paid && state.pack && state.pack.status !== 'released' && !state.packGenerating) {
      void refreshUserPack();
    }
  }, [state.paid, state.pack?.id, state.pack?.status, state.packGenerating, refreshUserPack]);

  const handleCheckStatus = async () => {
    setRefreshing(true);
    const updated = await refreshUserPack();
    setRefreshing(false);
    if (updated?.status === 'released') {
      showToast('Your detailed report is ready.');
    } else {
      showToast('Your detailed report is still being prepared.');
    }
  };

  const pack = state.pack;
  const released = pack?.status === 'released';
  const doneCount = pack ? pack.stepCompletions.filter(Boolean).length : 0;
  const chartInBrief =
    pack?.chartInBrief ?? (state.chart ? buildChartInBrief(state.chart.chartFacts) : null);

  useEffect(() => {
    if (released && pack?.id) {
      void markPackViewed(pack.id);
    }
  }, [released, pack?.id, markPackViewed]);

  const primaryPalette = getPillarCssVars(state.primaryFocus);

  const handleOpenDetailedReport = () => {
    if (detailedReportOpen) {
      setDetailedReportOpen(false);
      return;
    }
    openPaywallPlacement('detailed_report', () => {
      setDetailedReportOpen(true);
      window.setTimeout(() => {
        packStatusRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
      }, 60);
    });
  };

  // Deduplicate focus plans by pillar (keeping the newest per pillar) so the count always matches rendered buttons
  const uniqueFocusPlans = useMemo(() => {
    const byPillar = new Map<string, (typeof state.pastPacks)[number]>();
    for (const item of state.pastPacks) {
      const key = item.pillar ?? 'dharma';
      const existing = byPillar.get(key);
      if (!existing || (item.createdAt || '') > (existing.createdAt || '')) {
        byPillar.set(key, item);
      }
    }
    return Array.from(byPillar.values());
  }, [state.pastPacks]);

  const surfaceSummaryLine = pack
    ? stripDisplayPlaceholders(
        clampToWordBudget(
          toPlainAstroLanguage(pack.plan.whatIsHappening[0] || pack.plan.headline),
          35
        )
      )
    : '';

  const surfaceFirstStep = pack?.plan.sevenDayPlan?.[0]?.text
    ? stripDisplayPlaceholders(
        clampToWordBudget(toPlainAstroLanguage(pack.plan.sevenDayPlan[0].text), 22)
      )
    : '';

  const userInitial = (state.name || 'Y').trim().charAt(0).toUpperCase() || 'Y';

  return (
    <div
      className="ns-screen-enter dv-page-shell dv-page-shell--wide"
      data-testid="disha-plan-shell"
    >
      <div style={{display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px'}}>
        <div style={{display: 'grid', gap: '4px', minWidth: 0}}>
          <span className="ns-label">
            {state.language === 'hi'
              ? 'दिशा · समय नक्शा'
              : state.language === 'hinglish'
                ? 'DISHA · SAMAY NAKSHA'
                : 'DISHA · TIMING MAP'}
          </span>
          <h1
            style={{
              margin: 0,
              fontFamily: 'var(--serif)',
              fontSize: '28px',
              fontWeight: 500,
              color: '#FBF5E6',
            }}
          >
            {ui.planTitle}
          </h1>
          <p style={{margin: 0, fontSize: '13.5px', color: 'rgba(251,245,230,0.74)'}}>
            {state.language === 'hi'
              ? 'अगले 15 दिन मुफ़्त · वर्तमान दशा · 90-दिन का नक्शा'
              : state.language === 'hinglish'
                ? 'Agle 15 din free · Abhi ki dasha · 90-din ka naksha'
                : 'Next 15 days free · Current period · 90-day timing map'}
          </p>
        </div>
        <button
          type="button"
          className="v3-avatar-chip"
          data-testid="disha-avatar-btn"
          aria-label="Open You profile"
          onClick={() => setTab('more')}
        >
          {userInitial}
        </button>
      </div>

      <div className="dv-disha-stack">
        {/* Build B Disha: person picker, area tabs, 15 days free, Dasha, 90-day map */}
        <Disha90DayTimeline />

        {/* Deduplicated focus plan switcher (count always equals rendered plans) */}
        {uniqueFocusPlans.length > 1 && (
          <div className="card" data-testid="focus-plans-switcher" style={{padding: '12px 14px'}}>
            <div className="lbl2" style={{marginBottom: '8px'}}>
              Your focus plans ({uniqueFocusPlans.length})
            </div>
            <div className="dv-chip-rail">
              {uniqueFocusPlans.map((item) => {
                const active = pack?.id === item.id;
                const areaLabel = getPillarLabel(item.pillar ?? 'dharma', state.language);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectPastPack(item.id)}
                    style={{
                      minHeight: '44px',
                      padding: '6px 12px',
                      borderRadius: '10px',
                      border: active ? '1.5px solid var(--gold)' : '1px solid var(--line)',
                      background: active ? 'var(--gold-soft)' : 'var(--bg)',
                      color: 'var(--ink)',
                      fontSize: '12.5px',
                      fontWeight: active ? 700 : 500,
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                    }}
                  >
                    {areaLabel} — 90-Day Plan
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Scroll anchor for generated detailed report */}
        <div ref={packStatusRef} />

        {/* 1) Inline thinking state while Clarity Pack generates */}
        {state.packGenerating && (
          <div
            className="card"
            role="status"
            aria-live="polite"
            style={{padding: '20px 18px', display: 'grid', gap: '12px'}}
          >
            <div style={{display: 'flex', alignItems: 'center', gap: '10px'}}>
              <div className="spin" style={{width: '20px', height: '20px', flexShrink: 0}} />
              <div className="ct" style={{margin: 0}}>
                Divyantar is thinking…
              </div>
            </div>
            <p className="cs" style={{margin: 0}}>
              Putting your timing windows and practical next step together.
            </p>
            <div style={{display: 'grid', gap: '8px'}}>
              {PACK_PREP_STEPS.map((label, idx) => {
                const done = idx < prepStepIdx;
                const current = idx === prepStepIdx;
                return (
                  <div
                    key={label}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      fontSize: '13px',
                      color: done || current ? 'var(--ink)' : 'var(--mut)',
                      fontWeight: current ? 600 : 400,
                    }}
                  >
                    <span
                      style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        display: 'grid',
                        placeItems: 'center',
                        background: done
                          ? 'var(--green-soft)'
                          : current
                            ? 'var(--gold-soft)'
                            : 'var(--soft)',
                        color: done
                          ? 'var(--green)'
                          : current
                            ? 'var(--gold-ink)'
                            : 'var(--mut)',
                        fontSize: '11px',
                        flexShrink: 0,
                      }}
                    >
                      {done ? '✓' : idx + 1}
                    </span>
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 2) Skeleton loader while initial plan metadata loads */}
        {!state.packGenerating && !pack && !data && state.dishaPlanLoading && (
          <div
            className="card"
            data-testid="plan-loading-skeleton"
            role="status"
            aria-label="Loading your Disha plan"
            style={{display: 'grid', gap: '10px', padding: '18px'}}
          >
            <div className="skel-line" style={{width: '40%', height: '12px'}} />
            <div className="skel-line" style={{width: '82%', height: '20px'}} />
            <div className="skel-line" style={{width: '94%', height: '14px'}} />
            <div className="skel-line" style={{width: '68%', height: '14px'}} />
          </div>
        )}

        {/* 2b) Build detailed report recovery */}
        {!state.packGenerating && !pack && (data || !state.dishaPlanLoading) && (
          <div className="card">
            <div className="ct">Create your detailed timing report</div>
            <p className="cs" style={{marginTop: '6px'}}>
              {state.packError ||
                'Get a written reading prepared by Divyantar from your chart, with 3 realistic options and your clearest next step.'}
            </p>
            <button
              type="button"
              className="btn"
              style={{marginTop: '14px', minHeight: '46px'}}
              onClick={() => void generateUserClarityPack()}
            >
              Build my detailed report
            </button>
          </div>
        )}

        {/* 3) Report still being prepared */}
        {!state.packGenerating && pack && !released && (
          <div className="card" style={{padding: '18px'}}>
            <div className="lbl2" style={{color: 'var(--gold-ink)'}}>
              Preparing your report
            </div>
            <div className="ct" style={{marginTop: '6px'}}>
              Finalising your detailed report
            </div>
            <p className="cs" style={{marginTop: '6px', lineHeight: 1.55}}>
              Divyantar is finishing your timing windows and practical options from your chart.
            </p>
            <button
              type="button"
              className="btn soft"
              style={{marginTop: '14px', minHeight: '44px'}}
              disabled={refreshing}
              onClick={handleCheckStatus}
            >
              {refreshing ? 'Checking status…' : 'Check status'}
            </button>

            {isPreviewDevEnvironment() && (
              <a
                href="/console/review"
                className="lnk"
                style={{
                  display: 'block',
                  textAlign: 'center',
                  marginTop: '10px',
                  fontSize: '12.5px',
                }}
              >
                Open Review Console (/console/review) →
              </a>
            )}
          </div>
        )}

        {/* 4) Released Clarity Pack — Concise Summary Card on Surface + Detailed Report Toggle (Pricing Placement: detailed_report) */}
        {!state.packGenerating && pack && released && (
          <>
            <div
              className="card fitwide"
              data-testid="clarity-pack-summary-card"
              style={{
                borderTop: `2px solid ${primaryPalette.fg}`,
                display: 'grid',
                gap: '10px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <div className="lbl2" style={{margin: 0}}>
                  Detailed timing report · {formatReportDate(pack.releasedAt ?? pack.createdAt)}
                </div>
                <span style={{fontSize: '12px', color: 'var(--mut)'}}>
                  Prepared by Divyantar from your chart
                </span>
              </div>

              <div className="ct" style={{fontSize: '18px', lineHeight: 1.32}}>
                {stripDisplayPlaceholders(toPlainAstroLanguage(pack.plan.headline))}
              </div>

              <p className="cs" style={{margin: 0, color: 'var(--ink)', lineHeight: 1.55}}>
                {surfaceSummaryLine}
              </p>

              {surfaceFirstStep && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: 'var(--bg)',
                    border: '1px solid var(--line)',
                    fontSize: '13.5px',
                    color: 'var(--ink)',
                  }}
                >
                  <strong style={{fontSize: '11.5px', textTransform: 'uppercase', color: 'var(--mut)', display: 'block', marginBottom: '2px'}}>
                    One practical step
                  </strong>
                  {surfaceFirstStep}
                </div>
              )}

              <div style={{fontSize: '12px', color: 'var(--mut)', lineHeight: 1.45}}>
                Based on your active life period and current planet movement.{' '}
                <PlainTermExplainer termKey="life_period" label="How this works" />
              </div>

              <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '2px'}}>
                <button
                  type="button"
                  className="btn"
                  data-testid="open-detailed-report-btn"
                  style={{flex: '1 1 200px', minHeight: '46px'}}
                  onClick={handleOpenDetailedReport}
                >
                  {detailedReportOpen ? 'Hide detailed report ↑' : 'Read full detailed report →'}
                </button>
                <button
                  type="button"
                  className="btn line"
                  style={{width: 'auto', minHeight: '46px', padding: '8px 14px', fontSize: '13px'}}
                  onClick={() => setWhyPlanOpen((v) => !v)}
                >
                  {whyPlanOpen ? 'Hide timing' : 'Why this timing'}
                </button>
              </div>

              {whyPlanOpen && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: 'var(--soft)',
                    fontSize: '12.5px',
                    color: 'var(--mut)',
                    display: 'grid',
                    gap: '6px',
                  }}
                >
                  <div>
                    {chartInBrief
                      ? `Current life period: ${toPlainAstroLanguage(chartInBrief.currentMainPeriod.line)} · ${toPlainAstroLanguage(chartInBrief.currentSubPeriod.line)}`
                      : 'Calculated from your birth details and active planet movements.'}
                  </div>
                  {pack.citedUserData?.slice(0, 3).map((item) => (
                    <div key={item.key}>
                      <b style={{color: 'var(--ink)'}}>{item.label}:</b> {item.summary}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Full Detailed Report (expanded after detailed_report placement interaction) */}
            {detailedReportOpen && (
              <div style={{display: 'grid', gap: '12px'}} data-testid="detailed-report-body">
                <div className="card" style={{padding: '18px'}}>
                  <div style={{display: 'flex', alignItems: 'center', gap: '12px'}}>
                    <div
                      aria-hidden="true"
                      className="av"
                      style={{width: '44px', height: '44px', fontSize: '15px'}}
                    >
                      DV
                    </div>
                    <div style={{minWidth: 0, flex: 1}}>
                      <div style={{fontSize: '15.5px', fontWeight: 600, color: 'var(--ink)'}}>
                        Prepared by Divyantar from your chart
                      </div>
                      <div style={{fontSize: '13px', color: 'var(--mut)', marginTop: '1px'}}>
                        Calculated from your birth details and active planetary periods
                      </div>
                      <div
                        className="tnum"
                        style={{
                          fontSize: '12.5px',
                          color: 'var(--gold-ink)',
                          marginTop: '3px',
                          fontWeight: 600,
                        }}
                      >
                        {ui.writtenForYouOn} {formatReportDate(pack.releasedAt ?? pack.createdAt)}
                      </div>
                    </div>
                  </div>
                  <GuideSignatureLine
                    name="Divyantar"
                    role="Prepared from your birth chart"
                    dateLabel={formatReportDate(pack.releasedAt ?? pack.createdAt)}
                  />
                </div>

                {chartInBrief && (
                  <ChartInBriefCard
                    brief={chartInBrief}
                    onViewFullChart={() => openOverlay('chart')}
                    footer={<SectionRealityCheck section="chart_in_brief" />}
                  />
                )}

                <EditorialInsightCard
                  kicker={ui.sec1LifeNow}
                  title={toPlainAstroLanguage(pack.plan.headline)}
                  pillar={pack.pillar ?? state.primaryFocus}
                  whyItems={pack.citedUserData?.slice(0, 4)}
                  whyActionLabel="Review or edit what Divyantar knows →"
                  onWhyAction={() => openOverlay('personal_context')}
                  howCalculatedContent={
                    <div>
                      Calculated from your birth details and active life periods (
                      {chartInBrief
                        ? `${toPlainAstroLanguage(chartInBrief.currentMainPeriod.line)}, ${toPlainAstroLanguage(chartInBrief.currentSubPeriod.line)}`
                        : 'current timing window'}
                      ), combined with your 5 life-area ratings and situation context.
                    </div>
                  }
                  footer={<SectionRealityCheck section="what_is_happening" />}
                >
                  <ul
                    style={{
                      margin: '4px 0 0 18px',
                      fontSize: '15px',
                      color: 'var(--ink)',
                      lineHeight: 1.65,
                      display: 'grid',
                      gap: '8px',
                    }}
                  >
                    {pack.plan.whatIsHappening.map((line, i) => (
                      <li key={`happening-${i}`}>{toPlainAstroLanguage(line)}</li>
                    ))}
                  </ul>
                  <div className="chips" style={{marginTop: '12px'}}>
                    {pack.contextChips.map((chip) => (
                      <span className="chip" key={chip}>
                        {chip}
                      </span>
                    ))}
                  </div>
                </EditorialInsightCard>

                <FitCard checkLine={state.summary?.fitLine ?? data?.checkLine ?? ''} />

                {pack.plan.whatTimingSupports && pack.plan.whatTimingSupports.length > 0 && (
                  <div className="card">
                    <div className="lbl2">{ui.sec2TimingSupports}</div>
                    <ul
                      style={{
                        margin: '10px 0 0 18px',
                        fontSize: '14px',
                        color: 'var(--ink)',
                        lineHeight: 1.6,
                        display: 'grid',
                        gap: '8px',
                      }}
                    >
                      {pack.plan.whatTimingSupports.map((line, idx) => (
                        <li key={`timing-${idx}`}>{toPlainAstroLanguage(line)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="card">
                  <div className="lbl2">{ui.sec3RealOptions}</div>
                  <div style={{display: 'grid', gap: '12px', marginTop: '10px'}}>
                    {pack.plan.options.map((opt, idx) => (
                      <div
                        key={`opt-${idx}`}
                        style={{
                          padding: '14px',
                          borderRadius: '14px',
                          background: 'var(--soft)',
                          display: 'grid',
                          gap: '6px',
                        }}
                      >
                        <b style={{fontSize: '15px', color: 'var(--ink)'}}>
                          Option {idx + 1}: {opt.title}
                        </b>
                        <p
                          style={{
                            margin: 0,
                            fontSize: '13.5px',
                            color: 'var(--ink)',
                            lineHeight: 1.5,
                          }}
                        >
                          {toPlainAstroLanguage(opt.summary)}
                        </p>
                        <div style={{fontSize: '12.5px', color: 'var(--green)', lineHeight: 1.45}}>
                          <b>{ui.optUpside}:</b> {opt.upside}
                        </div>
                        <div style={{fontSize: '12.5px', color: 'var(--mut)', lineHeight: 1.45}}>
                          <b>{ui.optTradeOff}:</b> {opt.tradeOff}
                        </div>
                        {opt.whoItSuits && (
                          <div style={{fontSize: '12.5px', color: 'var(--ink)', lineHeight: 1.45}}>
                            <b>{ui.optWhoItSuits}:</b> {opt.whoItSuits}
                          </div>
                        )}
                        <SectionRealityCheck section={OPTION_FEEDBACK_SECTIONS[idx] ?? 'option_1'} />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="card">
                  <div className="lbl2">
                    {ui.sec4ThisWeek} · {doneCount} / 5
                  </div>
                  <div className="prog" style={{margin: '8px 0 6px'}}>
                    <i style={{width: `${(doneCount / 5) * 100}%`}} />
                  </div>
                  <div style={{marginTop: '4px'}}>
                    {pack.plan.sevenDayPlan.map((step, idx) => {
                      const isDone = Boolean(pack.stepCompletions[idx]);
                      return (
                        <button
                          key={step.id || `step-${idx}`}
                          type="button"
                          className="step"
                          aria-pressed={isDone}
                          onClick={() => void toggleClarityPackStep(idx)}
                        >
                          <span className="cb">
                            <Icon name="check" />
                          </span>
                          <span>
                            <em>{step.dayLabel}</em>
                            <b>{step.text}</b>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div
                    style={{
                      marginTop: '14px',
                      paddingTop: '12px',
                      borderTop: '1px solid var(--line)',
                    }}
                  >
                    <div className="lbl2" style={{marginBottom: '8px'}}>
                      Would you act on this?
                    </div>
                    <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px'}}>
                      {(
                        [
                          {key: 'yes', label: 'Yes'},
                          {key: 'maybe', label: 'Maybe'},
                          {key: 'no', label: 'No'},
                        ] as const
                      ).map((opt) => {
                        const active = pack.wouldActIntent === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => void setPackWouldActIntent(opt.key)}
                            style={{
                              minHeight: '42px',
                              padding: '9px 6px',
                              borderRadius: '10px',
                              border: active ? '1.5px solid var(--gold)' : '1px solid var(--line)',
                              background: active ? 'var(--gold-soft)' : 'var(--bg)',
                              color: 'var(--ink)',
                              fontSize: '13px',
                              fontWeight: active ? 700 : 500,
                              cursor: 'pointer',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <SectionRealityCheck section="seven_day_plan" />
                </div>

                <div className="card">
                  <div className="lbl2">{ui.sec5WhatToWatch}</div>
                  <ul
                    style={{
                      margin: '10px 0 0 18px',
                      fontSize: '13.5px',
                      color: 'var(--ink)',
                      lineHeight: 1.55,
                      display: 'grid',
                      gap: '6px',
                    }}
                  >
                    {pack.plan.whatToAvoid.map((item, idx) => (
                      <li key={`avoid-${idx}`}>{toPlainAstroLanguage(item)}</li>
                    ))}
                  </ul>
                </div>

                <div className="card">
                  <div className="lbl2">
                    {ui.sec6WhenToTalk} &amp; {ui.planCheckInHeading}
                  </div>
                  {pack.plan.whenToTalkToGuide && (
                    <p
                      style={{
                        margin: '8px 0 12px',
                        fontSize: '13.5px',
                        color: 'var(--ink)',
                        lineHeight: 1.55,
                      }}
                    >
                      {pack.plan.whenToTalkToGuide}
                    </p>
                  )}
                  <div
                    className="vp"
                    style={{
                      padding: '10px 0 0',
                      gridTemplateColumns: '38px 1fr',
                      borderTop: pack.plan.whenToTalkToGuide ? '1px solid var(--line)' : 'none',
                    }}
                  >
                    <span
                      className="ib"
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '11px',
                        background: 'var(--gold-soft)',
                        color: 'var(--gold-ink)',
                      }}
                    >
                      <Icon name="bell" />
                    </span>
                    <div>
                      <b style={{fontSize: '15px'}}>
                        Check-in on {formatCheckInDate(pack.checkInDate)}
                      </b>
                      <span style={{marginTop: '4px', lineHeight: 1.5}}>
                        {pack.plan.checkInQuestion}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="fitwide">
                  <CompassShareCard
                    pillar={pack.pillar ?? state.primaryFocus}
                    pillarName={getPillarLabel(
                      pack.pillar ?? state.primaryFocus,
                      state.language
                    )}
                    headline={toPlainAstroLanguage(pack.plan.headline)}
                    excerpt={toPlainAstroLanguage(
                      pack.plan.whatIsHappening[0] ?? pack.tarotCard.reflection
                    )}
                    windowNote={
                      chartInBrief
                        ? `${toPlainAstroLanguage(chartInBrief.currentMainPeriod.line)} · ${toPlainAstroLanguage(chartInBrief.currentSubPeriod.line)}`
                        : undefined
                    }
                    onCopySuccess={() => showToast('Share note copied to clipboard.')}
                  />
                </div>
              </div>
            )}

            <div className="card ink">
              <div className="ct">
                {state.language === 'hi'
                  ? 'किसी बड़े फ़ैसले पर सीधी बात करना चाहते हैं?'
                  : state.language === 'hinglish'
                    ? 'Kisi bade faisle par seedhi baat karni hai?'
                    : 'Want to talk through a real decision?'}
              </div>
              <div className="cs">
                {state.language === 'hi'
                  ? `${ASTROLOGER_CALL_OFFER.priceSummaryHi} · किसी वरिष्ठ ज्योतिषी के साथ 1-ऑन-1 कॉल बुक करें।`
                  : state.language === 'hinglish'
                    ? `${ASTROLOGER_CALL_OFFER.priceSummaryHinglish} · Senior astrologer ke saath 1-on-1 call book karein.`
                    : `Book a 1-on-1 astrologer call (${ASTROLOGER_CALL_OFFER.priceSummaryEn}) to walk through your options.`}
              </div>
              <button
                type="button"
                className="btn gold"
                style={{marginTop: '12px', minHeight: '46px'}}
                onClick={() => setTab('guide')}
              >
                {state.language === 'hi'
                  ? `${ASTROLOGER_CALL_OFFER.labelHi} बुक करें`
                  : state.language === 'hinglish'
                    ? `${ASTROLOGER_CALL_OFFER.labelHinglish} book karein`
                    : `Book ${ASTROLOGER_CALL_OFFER.labelEn}`}
              </button>
            </div>

            <button
              type="button"
              className="lnk"
              style={{justifySelf: 'center'}}
              onClick={() => openOverlay('chart')}
            >
              View my birth chart
            </button>
          </>
        )}
      </div>
    </div>
  );
};
