import React, {useEffect, useState} from 'react';
import {useAppStore} from '../../store/useAppStore';
import {SafetyCareCard} from '../SafetyCareCard';
import {PlanetIcon} from '../public/AstroGlyphIcons';
import {parseLoopToMoneyDraft} from '../../lib/loopPrompts';
import {formatShortHumanDate} from '../../lib/istTime';
import {
  AreaIcon,
  BellAlertIcon,
  DecisionCheckIcon,
  GuidePersonIcon,
  JournalIcon,
  RunwayIcon,
  WindowsStripIcon,
} from './V2Icons';
import type {
  DecisionCheckInOutcome,
  DecisionFeelingOutcome,
  MoneyDecisionType,
  MoneyDecisionVerdict,
} from '../../types/rooms';
import type {SafetyResponseUi} from '../../types/dailyAsk';

type MoneySection = 'summary' | 'decision' | 'windows' | 'runway';

const DECISION_TYPES: Array<{key: MoneyDecisionType; en: string; hi: string}> = [
  {key: 'lend', en: 'Lend', hi: 'उधार देना'},
  {key: 'sign_deal', en: 'Sign a deal', hi: 'सौदा साइन'},
  {key: 'big_purchase', en: 'Big purchase', hi: 'बड़ी खरीद'},
  {key: 'switch_work', en: 'Switch work', hi: 'काम बदलना'},
  {key: 'invest_learn_only', en: 'Invest (learn)', hi: 'निवेश सीखें'},
];

export const MoneyRoomOverlay: React.FC = () => {
  const {
    state,
    closeOverlay,
    setTab,
    checkMoneyDecisionAction,
    saveDecisionToJournalAction,
    checkInDecisionAction,
    saveCashRunwayAction,
    setMoneyPrefillDate,
    clearMoneyPrefillLoop,
    showToast,
  } = useAppStore();

  const isHi = state.language === 'hi';
  const bundle = state.roomsBundle;

  const [section, setSection] = useState<MoneySection>('decision');
  // Start completely empty (no invented defaults) unless opened from an open loop or 14-day window
  const [decisionType, setDecisionType] = useState<MoneyDecisionType | null>(null);
  const [title, setTitle] = useState('');
  const [amountInr, setAmountInr] = useState('');
  const [decideByDate, setDecideByDate] = useState(state.moneyPrefillDate || '');
  const [canLoseFully, setCanLoseFully] = useState(false);
  const [writtenNote, setWrittenNote] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [verdict, setVerdict] = useState<MoneyDecisionVerdict | null>(null);
  const [safetyResponse, setSafetyResponse] = useState<SafetyResponseUi | null>(null);
  const [savingJournal, setSavingJournal] = useState(false);
  const [savedToJournal, setSavedToJournal] = useState(false);
  const [remindingBusy, setRemindingBusy] = useState(false);
  const [remindedDateShort, setRemindedDateShort] = useState<string | null>(null);

  // M5 Cash Runway inputs
  const [savingsInput, setSavingsInput] = useState(
    bundle?.cashRunway ? String(bundle.cashRunway.savingsInr) : ''
  );
  const [spendInput, setSpendInput] = useState(
    bundle?.cashRunway ? String(bundle.cashRunway.monthlySpendInr) : ''
  );
  const [runwayBusy, setRunwayBusy] = useState(false);

  // M6 Check-in draft
  const [activeCheckInId, setActiveCheckInId] = useState<string | null>(null);
  const [checkOutcome, setCheckOutcome] = useState<DecisionCheckInOutcome>('as_planned');
  const [checkFeeling, setCheckFeeling] = useState<DecisionFeelingOutcome>('lighter');

  useEffect(() => {
    if (state.moneyPrefillLoop) {
      const draft = parseLoopToMoneyDraft(state.moneyPrefillLoop);
      setDecisionType(draft.decisionType);
      setTitle(draft.title);
      setAmountInr(draft.amountInr !== null ? String(draft.amountInr) : '');
      setDecideByDate(draft.decideByDate);
      setCanLoseFully(false);
      setWrittenNote(false);
      setFormError(null);
      setVerdict(null);
      setSavedToJournal(false);
      setRemindedDateShort(null);
      setSection('decision');
      clearMoneyPrefillLoop();
    }
  }, [state.moneyPrefillLoop, clearMoneyPrefillLoop]);

  useEffect(() => {
    if (state.moneyPrefillDate) {
      setDecideByDate(state.moneyPrefillDate);
      setSection('decision');
      setMoneyPrefillDate(null);
    }
  }, [state.moneyPrefillDate, setMoneyPrefillDate]);

  const moneyLoops = (bundle?.openLoops ?? []).filter(
    (l) => l.status === 'open' && l.area === 'artha'
  );
  const runway = bundle?.cashRunway ?? null;
  const money14Days = bundle?.fourteenDayStrip ?? [];
  const journalEntries = bundle?.decisions ?? [];
  const tentativePattern = bundle?.tentativePattern ?? {
    eligible: false,
    entryCount: 0,
    label: 'From your own data, not proof',
    summary: null,
  };

  const handleRunCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;

    const trimmedTitle = title.trim();
    const parsedAmount = Number(amountInr);
    if (!decisionType) {
      setFormError(isHi ? 'पहले फैसले का प्रकार चुनें।' : 'Choose a decision type first.');
      return;
    }
    if (trimmedTitle.length < 2) {
      setFormError(isHi ? 'फैसला संक्षेप में लिखें।' : 'Enter a short description of the decision.');
      return;
    }
    if (amountInr.trim() === '' || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError(isHi ? 'कृपया सही राशि (₹) दर्ज करें।' : 'Enter the amount in ₹.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(decideByDate)) {
      setFormError(isHi ? 'तय करने की तारीख चुनें।' : 'Choose a decide-by date.');
      return;
    }

    setFormError(null);
    setChecking(true);
    setSafetyResponse(null);
    setSavedToJournal(false);
    setRemindedDateShort(null);
    const res = await checkMoneyDecisionAction({
      decisionType,
      title: trimmedTitle,
      amountInr: Math.round(parsedAmount),
      decideByDate,
      canLoseFully,
      hasWrittenNote: writtenNote,
    });
    setChecking(false);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    if (res.safetyResponse) {
      setSafetyResponse(res.safetyResponse);
      setVerdict(null);
      return;
    }
    if (res.verdict) {
      setVerdict(res.verdict);
    }
  };

  const handleSaveToJournal = async () => {
    if (!verdict || !decisionType || savingJournal) return;
    setSavingJournal(true);
    const res = await saveDecisionToJournalAction({
      area: 'artha',
      decisionType,
      title: title.trim() || DECISION_TYPES.find((d) => d.key === decisionType)?.en || 'Money decision',
      amountInr: Math.max(0, Number(amountInr) || 0),
      decideByDate,
      verdictChip: verdict.verdictChip,
      inGoodWindow: verdict.timingStrip.level === 'good',
      saferVersion: verdict.saferVersion,
      timingLine: verdict.timingStrip.reason,
      checkInAfterDays: 1,
    });
    setSavingJournal(false);
    if (res.ok) {
      setSavedToJournal(true);
    }
  };

  const handleRemindOnBestWindow = async () => {
    if (!verdict || !decisionType || remindingBusy) return;
    const bestIso = verdict.timingStrip.bestWindowDateIst || decideByDate;
    const bestShort =
      verdict.timingStrip.bestWindowDateShort ||
      formatShortHumanDate(bestIso, state.language);
    setRemindingBusy(true);
    const res = await saveDecisionToJournalAction({
      area: 'artha',
      decisionType,
      title: title.trim() || DECISION_TYPES.find((d) => d.key === decisionType)?.en || 'Money decision',
      amountInr: Math.max(0, Number(amountInr) || 0),
      decideByDate,
      verdictChip: verdict.verdictChip,
      inGoodWindow: verdict.timingStrip.level === 'good',
      saferVersion: verdict.saferVersion,
      timingLine: verdict.timingStrip.reason,
      remindOnDate: bestIso,
      checkInAfterDays: 1,
    });
    setRemindingBusy(false);
    if (res.ok) {
      setRemindedDateShort(bestShort);
      setSavedToJournal(true);
      showToast(
        isHi
          ? `${bestShort} के लिए रिमाइंडर सेट हो गया`
          : `Reminder set for ${bestShort}`
      );
    }
  };

  const handleSaveRunway = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = Math.max(0, Number(savingsInput) || 0);
    const m = Math.max(1, Number(spendInput) || 0);
    setRunwayBusy(true);
    const res = await saveCashRunwayAction(s, m);
    setRunwayBusy(false);
    if (!res.ok) showToast(res.error);
  };

  const handleSubmitCheckIn = async (decisionId: string) => {
    await checkInDecisionAction(decisionId, {outcome: checkOutcome, feeling: checkFeeling});
    setActiveCheckInId(null);
  };

  const verdictTone =
    verdict?.verdictChip === 'Go'
      ? 'good'
      : verdict?.verdictChip === 'Prepare first'
        ? 'careful'
        : 'steady';

  return (
    <div className="ov ns-screen-enter" data-testid="v2-money-room-overlay" role="dialog" aria-modal="true">
      <div className="ovtop" style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px'}}>
        <button type="button" className="back dv-back-btn" data-testid="money-room-back-btn" onClick={closeOverlay} aria-label={isHi ? 'वापस' : 'Back'}>
          <span aria-hidden="true">←</span>
          <span>{isHi ? 'वापस' : 'Back'}</span>
        </button>
        <b style={{fontFamily: 'var(--serif)', fontSize: '16px'}}>
          {isHi ? 'पैसा रूम' : 'Money Room'}
        </b>
        <span className="v2-area-badge" data-testid="v2-non-tappable-area-badge">
          <AreaIcon area="artha" size={13} />
          {isHi ? 'पैसा' : 'Money'}
        </span>
      </div>

      <div className="ov-bd" style={{display: 'flex', flexDirection: 'column', gap: '14px'}}>
        {/* M1 Visual Summary Strip */}
        <div className="v2-card" data-testid="v2-money-summary" style={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', padding: '12px'}}>
          <div>
            <div style={{fontSize: '10.5px', color: 'var(--mut)', fontWeight: 700, textTransform: 'uppercase'}}>
              {isHi ? 'अगला समय' : 'Next window'}
            </div>
            <div className="tnum" style={{fontSize: '12.5px', fontWeight: 700, color: 'var(--ink)', marginTop: '2px'}}>
              {bundle?.todayRing?.nextWindowLabel ?? '10:00–11:30 AM'}
            </div>
          </div>
          <div>
            <div style={{fontSize: '10.5px', color: 'var(--mut)', fontWeight: 700, textTransform: 'uppercase'}}>
              {isHi ? 'खुले काम' : 'Open loops'}
            </div>
            <div className="tnum" style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)', marginTop: '2px'}}>
              {moneyLoops.length}
            </div>
          </div>
          <div>
            <div style={{fontSize: '10.5px', color: 'var(--mut)', fontWeight: 700, textTransform: 'uppercase'}}>
              {isHi ? 'रनवे' : 'Runway'}
            </div>
            <div
              className="tnum"
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: runway?.isLowRunway ? 'var(--vermilion)' : 'var(--ink)',
                marginTop: '2px',
              }}
            >
              {runway ? `${runway.runwayMonths} mo` : '—'}
            </div>
          </div>
          <div style={{gridColumn: '1 / -1', paddingTop: '6px', borderTop: '1px solid var(--line)', fontSize: '12px', color: 'var(--mut2)'}} data-astro-reason="money-summary-chart">
            <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
            {bundle?.homeChartMeta?.dashaPlainLabel
              ? `${bundle.homeChartMeta.dashaPlainLabel} · ${bundle?.todayRing?.basisLine ?? ''}`
              : bundle?.todayRing?.basisLine ?? (isHi ? 'चंद्र गोचर आधारित समय' : 'Grounded in your active chart timing')}
          </div>
        </div>

        {/* Sub-tool switcher */}
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px'}}>
          {(
            [
              {id: 'decision', label: isHi ? 'जाँचें' : 'Decision Check', icon: <DecisionCheckIcon size={15} />},
              {id: 'windows', label: isHi ? '14 दिन' : '14-Day Strip', icon: <WindowsStripIcon size={15} />},
              {id: 'runway', label: isHi ? 'रनवे / डायरी' : 'Runway & Log', icon: <RunwayIcon size={15} />},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`v2-money-tab-${t.id}`}
              onClick={() => setSection(t.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                padding: '9px 6px',
                borderRadius: '12px',
                border: `1.5px solid ${section === t.id ? 'var(--ink)' : 'var(--line)'}`,
                background: section === t.id ? 'var(--ink)' : 'var(--card)',
                color: section === t.id ? 'var(--ink-on-dark)' : 'var(--ink)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {safetyResponse && <SafetyCareCard safety={safetyResponse} />}

        {/* M2 + M3: Decision Check & Verdict */}
        {section === 'decision' && (
          <div style={{display: 'grid', gap: '12px'}}>
            <form onSubmit={handleRunCheck} className="v2-card" data-testid="v2-money-decision-form" style={{display: 'grid', gap: '11px'}}>
              <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
                {DECISION_TYPES.map((dt) => (
                  <button
                    key={dt.key}
                    type="button"
                    data-testid={`v2-money-type-${dt.key}`}
                    aria-pressed={decisionType === dt.key}
                    onClick={() => {
                      setDecisionType(dt.key);
                      setFormError(null);
                    }}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '999px',
                      border: `1.5px solid ${decisionType === dt.key ? 'var(--ink)' : 'var(--line)'}`,
                      background: decisionType === dt.key ? 'var(--area-tint)' : 'var(--bg)',
                      color: 'var(--ink)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {isHi ? dt.hi : dt.en}
                  </button>
                ))}
              </div>

              <input
                type="text"
                data-testid="v2-money-title-input"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder={isHi ? 'संक्षेप में लिखें (जैसे: फ्लैट डिपॉज़िट)' : 'What is the decision? (e.g. Flat deposit)'}
                style={{
                  padding: '10px 12px',
                  borderRadius: '11px',
                  border: '1.5px solid var(--line-strong)',
                  background: 'var(--bg)',
                  color: 'var(--ink)',
                  fontSize: '13.5px',
                }}
              />

              <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px'}}>
                <label style={{display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 600, color: 'var(--mut)'}}>
                  {isHi ? 'राशि (₹)' : 'Amount (₹)'}
                  <input
                    type="number"
                    data-testid="v2-money-amount-input"
                    min={1}
                    placeholder={isHi ? 'उदा. 400000' : 'e.g. 400000'}
                    value={amountInr}
                    onChange={(e) => {
                      setAmountInr(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="tnum"
                    style={{
                      padding: '9px 10px',
                      borderRadius: '10px',
                      border: '1.5px solid var(--line-strong)',
                      background: 'var(--bg)',
                      color: 'var(--ink)',
                      fontSize: '13.5px',
                    }}
                  />
                </label>
                <label style={{display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 600, color: 'var(--mut)'}}>
                  {isHi ? 'कब तक तय करना है' : 'Decide by'}
                  <input
                    type="date"
                    data-testid="v2-money-date-input"
                    value={decideByDate}
                    onChange={(e) => {
                      setDecideByDate(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    className="tnum"
                    style={{
                      padding: '9px 10px',
                      borderRadius: '10px',
                      border: '1.5px solid var(--line-strong)',
                      background: 'var(--bg)',
                      color: 'var(--ink)',
                      fontSize: '13px',
                    }}
                  />
                </label>
              </div>

              <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px'}}>
                <button
                  type="button"
                  data-testid="v2-money-can-lose-btn"
                  aria-pressed={canLoseFully}
                  onClick={() => setCanLoseFully((v) => !v)}
                  style={{
                    padding: '9px 10px',
                    borderRadius: '11px',
                    border: `1.5px solid ${canLoseFully ? 'var(--marigold)' : 'var(--line)'}`,
                    background: canLoseFully ? 'var(--marigold-soft)' : 'var(--bg)',
                    color: 'var(--ink)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {isHi ? 'पूरा खोना सह सकते हैं?' : 'Can lose fully?'} {canLoseFully ? '✓' : 'No'}
                </button>
                <button
                  type="button"
                  data-testid="v2-money-written-note-btn"
                  aria-pressed={writtenNote}
                  onClick={() => setWrittenNote((v) => !v)}
                  style={{
                    padding: '9px 10px',
                    borderRadius: '11px',
                    border: `1.5px solid ${writtenNote ? 'var(--marigold)' : 'var(--line)'}`,
                    background: writtenNote ? 'var(--marigold-soft)' : 'var(--bg)',
                    color: 'var(--ink)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {isHi ? 'लिखित समझौता?' : 'Written note?'} {writtenNote ? '✓' : 'No'}
                </button>
              </div>

              {formError && (
                <div
                  data-testid="v2-money-form-error"
                  role="alert"
                  style={{
                    padding: '8px 10px',
                    borderRadius: '10px',
                    background: 'var(--vermilion-soft)',
                    border: '1px solid var(--vermilion)',
                    color: 'var(--ink)',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  {formError}
                </div>
              )}

              <button
                type="submit"
                data-testid="v2-money-check-submit-btn"
                disabled={checking}
                className="btn primary"
                style={{width: '100%'}}
              >
                {checking
                  ? isHi
                    ? 'जाँच रहे हैं…'
                    : 'Checking decision…'
                  : isHi
                    ? 'फैसला जाँचें'
                    : 'Check this decision'}
              </button>

              <div style={{fontSize: '11px', color: 'var(--mut)', textAlign: 'center'}}>
                {isHi
                  ? 'यह वित्तीय सलाह नहीं है। निवेश केवल सीखने के लिए।'
                  : 'Not financial advice. Invest option is for learning only.'}
              </div>
            </form>

            {/* M3 Verdict Card */}
            {verdict && (() => {
              const stripDays = verdict.timingStrip.days ?? [];
              const bestDateShort =
                verdict.timingStrip.bestWindowDateShort ||
                formatShortHumanDate(
                  verdict.timingStrip.bestWindowDateIst || decideByDate,
                  state.language
                );
              return (
                <div className="v2-card" data-testid="v2-money-verdict-card" style={{display: 'grid', gap: '12px'}}>
                  <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
                    <span className={`v2-signal-pill ${verdictTone}`} data-testid="v2-money-verdict-chip">
                      <span className={`v2-signal-dot ${verdictTone}`} />
                      {verdict.verdictChip}
                    </span>
                    <span style={{fontSize: '11px', color: 'var(--mut)'}}>{verdict.disclaimer}</span>
                  </div>

                  {/* Visual Engine/Gemini Timing Strip: Today -> Decide By */}
                  <div
                    data-testid="v2-money-timing-strip"
                    style={{
                      padding: '10px 11px',
                      borderRadius: '12px',
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      display: 'grid',
                      gap: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{fontSize: '11px', fontWeight: 700, color: 'var(--ink)', textTransform: 'uppercase'}}>
                        {isHi ? 'तारीख़ तक का समय' : 'Timing until decide-by'}
                      </span>
                      <div style={{display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '10.5px', color: 'var(--mut)'}}>
                        <span style={{display: 'inline-flex', alignItems: 'center', gap: '3px'}}>
                          <span className="v2-signal-dot good" />
                          {isHi ? 'अच्छा' : 'Good'}
                        </span>
                        <span style={{display: 'inline-flex', alignItems: 'center', gap: '3px'}}>
                          <span className="v2-signal-dot steady" />
                          {isHi ? 'स्थिर' : 'Steady'}
                        </span>
                        <span style={{display: 'inline-flex', alignItems: 'center', gap: '3px'}}>
                          <span className="v2-signal-dot careful" />
                          {isHi ? 'सचेत' : 'Careful'}
                        </span>
                      </div>
                    </div>

                    <div
                      data-testid="v2-verdict-day-strip"
                      className="dv-no-scrollbar"
                      style={{
                        display: 'flex',
                        gap: '6px',
                        overflowX: 'auto',
                        paddingBottom: '2px',
                        scrollbarWidth: 'none',
                      }}
                    >
                      {stripDays.map((d) => {
                        const bg =
                          d.level === 'good'
                            ? 'var(--marigold-soft)'
                            : d.level === 'careful'
                              ? 'var(--vermilion-soft)'
                              : 'var(--card)';
                        const borderColor = d.isBestWindow
                          ? 'var(--ink)'
                          : d.level === 'good'
                            ? 'var(--marigold)'
                            : d.level === 'careful'
                              ? 'var(--vermilion)'
                              : 'var(--ink)';
                        return (
                          <div
                            key={d.dateIst}
                            data-testid={`v2-verdict-day-${d.dateIst}`}
                            data-level={d.level}
                            data-best={d.isBestWindow ? 'true' : 'false'}
                            style={{
                              minWidth: '58px',
                              flex: '0 0 auto',
                              padding: '7px 6px',
                              borderRadius: '11px',
                              background: bg,
                              border: d.isBestWindow ? `2px solid ${borderColor}` : `1.25px solid ${borderColor}`,
                              display: 'grid',
                              justifyItems: 'center',
                              gap: '2px',
                              boxShadow: d.isBestWindow ? '0 2px 6px rgba(21, 29, 69, 0.14)' : 'none',
                            }}
                          >
                            <span style={{fontSize: '10px', fontWeight: 700, color: 'var(--mut)', textTransform: 'uppercase'}}>
                              {d.weekdayShort}
                            </span>
                            <span className="tnum" style={{fontSize: '12px', fontWeight: 700, color: 'var(--ink)'}}>
                              {d.dateShort}
                            </span>
                            {d.isBestWindow ? (
                              <span
                                data-testid="v2-verdict-best-badge"
                                style={{
                                  marginTop: '1px',
                                  padding: '1px 5px',
                                  borderRadius: '999px',
                                  background: 'var(--ink)',
                                  color: 'var(--ink-on-dark)',
                                  fontSize: '9.5px',
                                  fontWeight: 700,
                                  lineHeight: 1.3,
                                }}
                              >
                                {isHi ? 'सर्वोत्तम' : 'Best'}
                              </span>
                            ) : d.isDecideBy ? (
                              <span
                                style={{
                                  fontSize: '9.5px',
                                  fontWeight: 700,
                                  color: 'var(--accent)',
                                }}
                              >
                                {isHi ? 'अंतिम' : 'Due'}
                              </span>
                            ) : (
                              <span className={`v2-signal-dot ${d.level}`} style={{marginTop: '2px'}} />
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div
                      data-testid="v2-verdict-timing-line"
                      data-astro-reason="money-verdict-timing"
                      style={{fontSize: '12.5px', color: 'var(--ink)', lineHeight: 1.4}}
                    >
                      <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                      {verdict.timingStrip.reason}
                    </div>
                  </div>

                  {/* Claude Non-Astro Fact-Check Flags + Safer Version */}
                  <div style={{display: 'grid', gap: '6px'}}>
                    <div style={{fontSize: '11.5px', fontWeight: 700, color: 'var(--mut)', textTransform: 'uppercase'}}>
                      {isHi ? 'व्यावहारिक जाँच' : 'Practical checks'}
                    </div>
                    {verdict.factCheckFlags.map((flag, i) => (
                      <div key={i} style={{fontSize: '13px', color: 'var(--ink)', display: 'flex', gap: '6px'}}>
                        <span>•</span>
                        <span>{flag}</span>
                      </div>
                    ))}
                    <div
                      style={{
                        marginTop: '4px',
                        padding: '9px 11px',
                        borderRadius: '11px',
                        background: 'var(--bg)',
                        border: '1px solid var(--line)',
                        fontSize: '13px',
                        color: 'var(--ink)',
                      }}
                    >
                      <b>{isHi ? 'सुरक्षित तरीका: ' : 'Safer version: '}</b>
                      {verdict.saferVersion}
                    </div>
                  </div>

                  {/* Verdict Actions: Save to journal + Remind me on <best date> */}
                  <div style={{display: 'grid', gap: '8px'}}>
                    <div style={{display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px'}}>
                      <button
                        type="button"
                        data-testid="v2-money-save-journal-btn"
                        disabled={savingJournal}
                        onClick={() => void handleSaveToJournal()}
                        className="btn primary"
                        style={{fontSize: '12px', padding: '10px 8px'}}
                      >
                        {savedToJournal
                          ? isHi
                            ? 'डायरी में सहेजा गया'
                            : 'Saved to journal'
                          : isHi
                            ? 'डायरी में सहेजें'
                            : 'Save to journal'}
                      </button>
                      <button
                        type="button"
                        data-testid="v2-money-remind-btn"
                        disabled={remindingBusy}
                        onClick={() => void handleRemindOnBestWindow()}
                        className="btn ghost"
                        style={{
                          fontSize: '12px',
                          padding: '10px 8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '5px',
                          borderColor: remindedDateShort ? 'var(--accent)' : 'var(--ink)',
                        }}
                      >
                        <BellAlertIcon size={14} />
                        <span>
                          {remindedDateShort
                            ? isHi
                              ? `रिमाइंडर: ${remindedDateShort}`
                              : `Reminding ${remindedDateShort}`
                            : isHi
                              ? `${bestDateShort} को याद दिलाएँ`
                              : `Remind me on ${bestDateShort}`}
                        </span>
                      </button>
                    </div>
                    <button
                      type="button"
                      data-testid="v2-money-guide-call-btn"
                      onClick={() => {
                        closeOverlay();
                        setTab('guide');
                      }}
                      className="btn ghost"
                      style={{
                        width: '100%',
                        fontSize: '12px',
                        padding: '8px 10px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <GuidePersonIcon size={14} />
                      {isHi ? 'गाइड से बात करें' : 'Request guide call'}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* M4: 14-Day Money Windows Strip */}
        {section === 'windows' && (
          <div className="v2-card" data-testid="v2-money-14day-strip" style={{display: 'grid', gap: '10px'}}>
            <div style={{fontSize: '13.5px', fontWeight: 700, color: 'var(--ink)'}}>
              {isHi ? 'अगले 14 दिन · पैसे के समय' : 'Next 14 days · Money windows'}
            </div>
            <div style={{display: 'grid', gap: '7px'}}>
              {money14Days.map((day) => (
                <div
                  key={day.dateIst}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '9px 11px',
                    borderRadius: '12px',
                    background: 'var(--bg)',
                    border: '1px solid var(--line)',
                  }}
                >
                  <div style={{display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0}}>
                    <span className={`v2-signal-dot ${day.level}`} />
                    <div>
                      <div className="tnum" style={{fontSize: '13px', fontWeight: 700, color: 'var(--ink)'}}>
                        {day.dateShort}
                      </div>
                      <div className="tnum" style={{fontSize: '11.5px', color: 'var(--mut)'}}>
                        {day.level === 'good'
                          ? `${isHi ? 'साइन/भुगतान' : 'Sign / pay'} · ${day.goodArc.label}`
                          : day.level === 'careful'
                            ? `${isHi ? 'बचें' : 'Avoid big commits'} · ${day.carefulArc.label}`
                            : `${isHi ? 'स्थिर' : 'Steady'} · ${day.goodArc.label}`}
                      </div>
                      <div style={{fontSize: '11px', color: 'var(--mut2)'}} data-astro-reason="money-day-basis">
                        <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                        {day.basisLine}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`v2-use-window-${day.dateIst}`}
                    onClick={() => {
                      setDecideByDate(day.dateIst);
                      setSection('decision');
                    }}
                    style={{
                      padding: '6px 9px',
                      borderRadius: '999px',
                      border: '1px solid var(--ink)',
                      background: 'var(--card)',
                      color: 'var(--ink)',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {isHi ? 'यह चुनें' : 'Use window'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* M5 Cash Runway + M6/M7 Decision Journal */}
        {section === 'runway' && (
          <div style={{display: 'grid', gap: '12px'}}>
            {/* M5 Plain-math Runway */}
            <form onSubmit={handleSaveRunway} className="v2-card" data-testid="v2-money-runway-card" style={{display: 'grid', gap: '10px'}}>
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                <span style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)'}}>
                  {isHi ? 'कैश रनवे (सरल गणित)' : 'Cash Runway (plain math)'}
                </span>
                {runway && (
                  <span
                    className={`v2-signal-pill ${runway.isLowRunway ? 'careful' : 'good'}`}
                    data-testid="v2-runway-months-pill"
                  >
                    {runway.runwayMonths} {isHi ? 'महीने' : 'months'}
                  </span>
                )}
              </div>
              <div style={{fontSize: '12px', color: 'var(--mut2)'}} data-astro-reason="money-runway-chart">
                <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                {bundle?.homeChartMeta?.dashaPlainLabel || bundle?.todayRing?.basisLine || (isHi ? 'आपका वर्तमान वित्तीय चरण' : 'Paired with your current chart money period')}
              </div>

              {runway && (
                <div>
                  <div className="v2-meter-track">
                    <div
                      className={`v2-meter-fill ${runway.isLowRunway ? 'careful' : ''}`}
                      style={{width: `${Math.min(100, Math.round((runway.runwayMonths / 12) * 100))}%`}}
                    />
                  </div>
                  {runway.isLowRunway && (
                    <div
                      data-testid="v2-runway-low-alert"
                      style={{fontSize: '12px', color: 'var(--vermilion)', fontWeight: 600, marginTop: '5px'}}
                    >
                      {isHi
                        ? '3 महीने से कम बैकअप — अभी बड़े जोखिम रोकना सुरक्षित है।'
                        : 'Under 3 months runway — pause discretionary commitments first.'}
                    </div>
                  )}
                </div>
              )}

              <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px'}}>
                <label style={{display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 600, color: 'var(--mut)'}}>
                  {isHi ? 'बचत (₹)' : 'Savings (₹)'}
                  <input
                    type="number"
                    data-testid="v2-runway-savings-input"
                    min={0}
                    value={savingsInput}
                    onChange={(e) => setSavingsInput(e.target.value)}
                    placeholder="300000"
                    className="tnum"
                    style={{
                      padding: '9px 10px',
                      borderRadius: '10px',
                      border: '1.5px solid var(--line-strong)',
                      background: 'var(--bg)',
                      color: 'var(--ink)',
                    }}
                  />
                </label>
                <label style={{display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 600, color: 'var(--mut)'}}>
                  {isHi ? 'मासिक खर्च (₹)' : 'Monthly spend (₹)'}
                  <input
                    type="number"
                    data-testid="v2-runway-spend-input"
                    min={1}
                    value={spendInput}
                    onChange={(e) => setSpendInput(e.target.value)}
                    placeholder="60000"
                    className="tnum"
                    style={{
                      padding: '9px 10px',
                      borderRadius: '10px',
                      border: '1.5px solid var(--line-strong)',
                      background: 'var(--bg)',
                      color: 'var(--ink)',
                    }}
                  />
                </label>
              </div>
              <button type="submit" disabled={runwayBusy} className="btn primary" style={{width: '100%'}}>
                {isHi ? 'रनवे गणना करें' : 'Calculate runway'}
              </button>
            </form>

            {/* M6/M7 Decision Journal */}
            <div className="v2-card" data-testid="v2-money-journal-card" style={{display: 'grid', gap: '10px'}}>
              <div style={{display: 'flex', alignItems: 'center', gap: '7px'}}>
                <JournalIcon size={17} />
                <span style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)'}}>
                  {isHi ? 'निर्णय डायरी' : 'Decision Journal'}
                </span>
              </div>

              {tentativePattern.eligible && tentativePattern.summary && (
                <div
                  data-testid="v2-journal-tentative-pattern"
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    background: 'var(--marigold-soft)',
                    border: '1px solid var(--marigold)',
                    fontSize: '12.5px',
                    color: 'var(--ink)',
                  }}
                >
                  <div style={{fontWeight: 700}}>{tentativePattern.summary}</div>
                  <div style={{fontSize: '11px', color: 'var(--mut)', marginTop: '2px'}}>
                    {tentativePattern.label}
                  </div>
                </div>
              )}

              {journalEntries.length === 0 ? (
                <div style={{fontSize: '12.5px', color: 'var(--mut)'}}>
                  {isHi
                    ? 'फैसला जाँचने के बाद सहेजें — अगले दिन 1-टैप चेक-इन मिलेगा।'
                    : 'Save a decision after checking it — we will check in the next day.'}
                </div>
              ) : (
                <div style={{display: 'grid', gap: '8px'}}>
                  {journalEntries.slice(0, 6).map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        padding: '10px 11px',
                        borderRadius: '12px',
                        background: 'var(--bg)',
                        border: '1px solid var(--line)',
                        display: 'grid',
                        gap: '6px',
                      }}
                    >
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
                        <span style={{fontSize: '13px', fontWeight: 700, color: 'var(--ink)'}}>
                          {entry.title}
                        </span>
                        <span className={`v2-signal-pill ${entry.inWindow ? 'good' : 'steady'}`}>
                          {entry.inWindow ? (isHi ? 'समय में' : 'in window') : (isHi ? 'बाहर' : 'outside')}
                        </span>
                      </div>

                      <div className="tnum" style={{fontSize: '11.5px', color: 'var(--mut)', display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
                        {entry.decideByDate && (
                          <span>
                            {isHi ? 'तय तारीख़' : 'Decide by'}{' '}
                            {formatShortHumanDate(entry.decideByDate, state.language)}
                          </span>
                        )}
                        {entry.remindOnDate && (
                          <span style={{color: 'var(--accent)', fontWeight: 600}}>
                            · {isHi ? 'रिमाइंडर' : 'Reminder'}{' '}
                            {formatShortHumanDate(entry.remindOnDate, state.language)}
                          </span>
                        )}
                      </div>
                      {entry.timingLabel && (
                        <div style={{fontSize: '11.5px', color: 'var(--mut2)'}} data-astro-reason="money-journal-timing">
                          <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                          {entry.timingLabel}
                        </div>
                      )}

                      {entry.checkInOutcome ? (
                        <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                          {entry.checkInOutcome.replace('_', ' ')} · {entry.checkInFeeling}
                        </div>
                      ) : activeCheckInId === entry.id ? (
                        <div style={{display: 'grid', gap: '6px'}}>
                          <div style={{display: 'flex', flexWrap: 'wrap', gap: '5px'}}>
                            {(['as_planned', 'better', 'worse', 'not_yet'] as const).map((o) => (
                              <button
                                key={o}
                                type="button"
                                onClick={() => setCheckOutcome(o)}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '999px',
                                  border: `1px solid ${checkOutcome === o ? 'var(--ink)' : 'var(--line)'}`,
                                  background: checkOutcome === o ? 'var(--area-tint)' : 'var(--card)',
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                {o.replace('_', ' ')}
                              </button>
                            ))}
                          </div>
                          <div style={{display: 'flex', gap: '6px'}}>
                            {(['lighter', 'heavier'] as const).map((f) => (
                              <button
                                key={f}
                                type="button"
                                onClick={() => setCheckFeeling(f)}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: '999px',
                                  border: `1px solid ${checkFeeling === f ? 'var(--ink)' : 'var(--line)'}`,
                                  background: checkFeeling === f ? 'var(--area-tint)' : 'var(--card)',
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                {f}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleSubmitCheckIn(entry.id)}
                            className="btn primary"
                            style={{fontSize: '12px', padding: '7px'}}
                          >
                            {isHi ? 'सहेजें' : 'Save check-in'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveCheckInId(entry.id)}
                          style={{
                            justifySelf: 'start',
                            padding: '5px 10px',
                            borderRadius: '999px',
                            border: '1px solid var(--ink)',
                            background: 'var(--card)',
                            color: 'var(--ink)',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {isHi ? 'कैसा रहा? (1-टैप)' : '1-tap check-in'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
