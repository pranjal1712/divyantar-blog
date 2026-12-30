import React, {useState} from 'react';
import {useAppStore} from '../../store/useAppStore';
import {formatShortHumanDate} from '../../lib/istTime';
import {SafetyCareCard} from '../SafetyCareCard';
import {PlanetIcon} from '../public/AstroGlyphIcons';
import {
  AreaIcon,
  DayRankerIcon,
  OfferCompareIcon,
  PipelineIcon,
} from './V2Icons';
import type {
  CareerPipelineStage,
  OfferCompareResponse,
  OfferCompareRowInput,
  RankedCareerDate,
} from '../../types/rooms';
import type {SafetyResponseUi} from '../../types/dailyAsk';

type CareerSection = 'ranker' | 'offers' | 'pipeline';

function addDaysIso(baseIso: string, delta: number): string {
  const d = new Date(`${baseIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export const CareerRoomOverlay: React.FC = () => {
  const {
    state,
    closeOverlay,
    rankCareerDatesAction,
    lockCareerDateAction,
    compareCareerOffersAction,
    saveDecisionToJournalAction,
    addCareerPipelineItemAction,
    updateCareerPipelineStageAction,
    showToast,
  } = useAppStore();

  const isHi = state.language === 'hi';
  const bundle = state.roomsBundle;
  const todayIso = bundle?.dateIst ?? new Date().toISOString().slice(0, 10);

  const [section, setSection] = useState<CareerSection>('ranker');
  const [safetyResponse, setSafetyResponse] = useState<SafetyResponseUi | null>(null);

  // K4 Day Ranker state
  const [eventLabel, setEventLabel] = useState(isHi ? 'इंटरव्यू / अहम मीटिंग' : 'Interview / key discussion');
  const [candidateDates, setCandidateDates] = useState<string[]>([
    addDaysIso(todayIso, 2),
    addDaysIso(todayIso, 4),
    addDaysIso(todayIso, 6),
  ]);
  const [ranking, setRanking] = useState(false);
  const [rankedDates, setRankedDates] = useState<RankedCareerDate[]>([]);

  // K6 Offer Compare state
  const [offers, setOffers] = useState<OfferCompareRowInput[]>([
    {id: 'opt_1', label: 'Offer A', pay: '18 LPA', growth: '4', commute: '3', manager: '4'},
    {id: 'opt_2', label: 'Offer B', pay: '21 LPA', growth: '3', commute: '2', manager: '3'},
  ]);
  const [regretAnswer, setRegretAnswer] = useState('');
  const [comparing, setComparing] = useState(false);
  const [offerResult, setOfferResult] = useState<OfferCompareResponse | null>(null);

  // K5 Pipeline state
  const [company, setCompany] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [addingPipe, setAddingPipe] = useState(false);

  const pipeline = bundle?.careerPipeline ?? [];
  const locks = bundle?.careerLocks ?? [];
  const stageCounts: Record<CareerPipelineStage, number> = {
    applied: pipeline.filter((p) => p.stage === 'applied').length,
    talking: pipeline.filter((p) => p.stage === 'talking').length,
    offer: pipeline.filter((p) => p.stage === 'offer').length,
    closed: pipeline.filter((p) => p.stage === 'closed').length,
  };

  const handleRankDates = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = candidateDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    if (valid.length < 2) {
      showToast(isHi ? 'कृपया 2 से 4 तारीखें चुनें।' : 'Pick 2 to 4 candidate dates.');
      return;
    }
    setRanking(true);
    setSafetyResponse(null);
    const res = await rankCareerDatesAction(valid, eventLabel);
    setRanking(false);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    if (res.safetyResponse) {
      setSafetyResponse(res.safetyResponse);
      return;
    }
    setRankedDates(res.ranked ?? []);
  };

  const handleLock = async (item: RankedCareerDate) => {
    await lockCareerDateAction({
      title: eventLabel.trim() || 'Career milestone',
      dateIso: item.dateIst,
      badge: item.rank,
      slotLabel: item.bestSlot,
    });
  };

  const handleCompareOffers = async (e: React.FormEvent) => {
    e.preventDefault();
    setComparing(true);
    setSafetyResponse(null);
    const res = await compareCareerOffersAction(offers, regretAnswer);
    setComparing(false);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    if (res.safetyResponse) {
      setSafetyResponse(res.safetyResponse);
      return;
    }
    if (res.result) setOfferResult(res.result);
  };

  const handleSaveOfferDecision = async () => {
    if (!offerResult) return;
    await saveDecisionToJournalAction({
      area: 'dharma',
      decisionType: 'offer_compare',
      title: `${offers[0]?.label ?? 'Offer A'} vs ${offers[1]?.label ?? 'Offer B'}`,
      decideByDate: todayIso,
      verdictChip: 'Go',
      inGoodWindow: offerResult.hrCallTimingChip.level === 'good',
      saferVersion: regretAnswer.trim() || offerResult.regretTestQuestion,
      timingLine: offerResult.hrCallTimingChip.reason,
      checkInAfterDays: 30,
    });
  };

  const handleAddPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim() && !roleTitle.trim()) return;
    setAddingPipe(true);
    setSafetyResponse(null);
    const res = await addCareerPipelineItemAction({
      company: company.trim() || roleTitle.trim(),
      roleTitle: roleTitle.trim() || company.trim(),
      stage: 'applied',
    });
    setAddingPipe(false);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    if (res.safetyResponse) {
      setSafetyResponse(res.safetyResponse);
      return;
    }
    setCompany('');
    setRoleTitle('');
  };

  return (
    <div className="ov ns-screen-enter" data-testid="v2-career-room-overlay" role="dialog" aria-modal="true">
      <div className="ovtop" style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px'}}>
        <button type="button" className="back dv-back-btn" data-testid="career-room-back-btn" onClick={closeOverlay} aria-label={isHi ? 'वापस' : 'Back'}>
          <span aria-hidden="true">←</span>
          <span>{isHi ? 'वापस' : 'Back'}</span>
        </button>
        <b style={{fontFamily: 'var(--serif)', fontSize: '16px'}}>
          {isHi ? 'करियर रूम' : 'Career Room'}
        </b>
        <span className="v2-area-badge" data-testid="v2-non-tappable-area-badge">
          <AreaIcon area="dharma" size={13} />
          {isHi ? 'करियर' : 'Career'}
        </span>
      </div>

      <div className="ov-bd" style={{display: 'flex', flexDirection: 'column', gap: '14px'}}>
        {/* K1 Summary */}
        <div className="v2-card" style={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', padding: '12px'}}>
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
              {isHi ? 'लॉक तारीखें' : 'Locked dates'}
            </div>
            <div className="tnum" style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)', marginTop: '2px'}}>
              {locks.length}
            </div>
          </div>
          <div>
            <div style={{fontSize: '10.5px', color: 'var(--mut)', fontWeight: 700, textTransform: 'uppercase'}}>
              {isHi ? 'सक्रिय आवेदन' : 'Active roles'}
            </div>
            <div className="tnum" style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)', marginTop: '2px'}}>
              {stageCounts.applied + stageCounts.talking + stageCounts.offer}
            </div>
          </div>
          <div style={{gridColumn: '1 / -1', paddingTop: '6px', borderTop: '1px solid var(--line)', fontSize: '12px', color: 'var(--mut2)'}} data-astro-reason="career-summary-chart">
            <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
            {bundle?.homeChartMeta?.dashaPlainLabel
              ? `${bundle.homeChartMeta.dashaPlainLabel} · ${bundle?.todayRing?.basisLine ?? ''}`
              : bundle?.todayRing?.basisLine ?? (isHi ? 'चंद्र गोचर आधारित समय' : 'Grounded in your active chart timing')}
          </div>
        </div>

        {/* Sub-tool Switcher */}
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px'}}>
          {(
            [
              {id: 'ranker', label: isHi ? 'दिन चुनें' : 'Day Ranker', icon: <DayRankerIcon size={15} />},
              {id: 'offers', label: isHi ? 'ऑफ़र तुलना' : 'Offers', icon: <OfferCompareIcon size={15} />},
              {id: 'pipeline', label: isHi ? 'आवेदन' : 'Pipeline', icon: <PipelineIcon size={15} />},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`v2-career-tab-${t.id}`}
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

        {/* K4 Day Ranker */}
        {section === 'ranker' && (
          <div style={{display: 'grid', gap: '12px'}}>
            <form onSubmit={handleRankDates} className="v2-card" data-testid="v2-career-ranker-form" style={{display: 'grid', gap: '10px'}}>
              <input
                type="text"
                value={eventLabel}
                onChange={(e) => setEventLabel(e.target.value)}
                placeholder={isHi ? 'किस काम के लिए दिन चुनना है?' : 'What is the discussion or interview?'}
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
                {candidateDates.map((d, idx) => (
                  <input
                    key={idx}
                    type="date"
                    data-testid={`v2-career-date-${idx}`}
                    value={d}
                    onChange={(e) => {
                      const next = [...candidateDates];
                      next[idx] = e.target.value;
                      setCandidateDates(next);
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
                ))}
              </div>

              {candidateDates.length < 4 && (
                <button
                  type="button"
                  onClick={() => setCandidateDates([...candidateDates, addDaysIso(todayIso, 8)])}
                  style={{
                    background: 'transparent',
                    border: 0,
                    textAlign: 'left',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: 'var(--saffron-ink)',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  + {isHi ? 'एक और तारीख जोड़ें (अधिकतम 4)' : 'Add 4th candidate date'}
                </button>
              )}

              <button
                type="submit"
                data-testid="v2-career-rank-submit-btn"
                disabled={ranking}
                className="btn primary"
                style={{width: '100%'}}
              >
                {ranking
                  ? isHi
                    ? 'तारीखों की तुलना हो रही है…'
                    : 'Ranking dates…'
                  : isHi
                    ? 'तारीखें रैंक करें'
                    : 'Rank these dates'}
              </button>
            </form>

            {rankedDates.length > 0 && (
              <div data-testid="v2-career-ranked-results" style={{display: 'grid', gap: '8px'}}>
                {rankedDates.map((r) => {
                  const tone = r.rank === 'Best' ? 'good' : r.rank === 'Avoid' ? 'careful' : 'steady';
                  const badgeText =
                    r.rank === 'Best'
                      ? isHi
                        ? 'सर्वोत्तम'
                        : 'Best'
                      : r.rank === 'Avoid'
                        ? isHi
                          ? 'बचें'
                          : 'Avoid'
                        : isHi
                          ? 'ठीक'
                          : 'Fine';
                  return (
                    <div key={r.dateIst} className="v2-card" style={{padding: '12px 14px', display: 'grid', gap: '6px'}}>
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
                        <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                          <span className={`v2-signal-pill ${tone}`}>
                            <span className={`v2-signal-dot ${tone}`} />
                            {badgeText}
                          </span>
                          <span className="tnum" style={{fontSize: '13.5px', fontWeight: 700, color: 'var(--ink)'}}>
                            {r.dateShort}
                          </span>
                        </div>
                        <button
                          type="button"
                          data-testid={`v2-career-lock-${r.dateIst}`}
                          onClick={() => void handleLock(r)}
                          style={{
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
                          {isHi ? 'लॉक करें' : 'Lock'}
                        </button>
                      </div>
                      <div style={{fontSize: '12.5px', color: 'var(--ink)'}} data-astro-reason="career-ranker-reason">
                        <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                        {r.reason}
                      </div>
                      <div className="tnum" style={{fontSize: '11.5px', color: 'var(--mut)'}}>
                        {r.bestSlot}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* K6 Offer Compare */}
        {section === 'offers' && (
          <div style={{display: 'grid', gap: '12px'}}>
            <form onSubmit={handleCompareOffers} className="v2-card" data-testid="v2-career-offer-form" style={{display: 'grid', gap: '10px'}}>
              {offers.map((offer, idx) => (
                <div
                  key={offer.id || idx}
                  style={{
                    padding: '10px',
                    borderRadius: '12px',
                    background: 'var(--bg)',
                    border: '1px solid var(--line)',
                    display: 'grid',
                    gap: '7px',
                  }}
                >
                  <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px'}}>
                    <input
                      type="text"
                      value={offer.label}
                      onChange={(e) => {
                        const next = [...offers];
                        next[idx] = {...offer, label: e.target.value};
                        setOffers(next);
                      }}
                      placeholder={`Option ${idx + 1}`}
                      style={{padding: '7px 9px', borderRadius: '9px', border: '1px solid var(--line-strong)', background: 'var(--card)', fontSize: '13px'}}
                    />
                    <input
                      type="text"
                      value={offer.pay}
                      onChange={(e) => {
                        const next = [...offers];
                        next[idx] = {...offer, pay: e.target.value};
                        setOffers(next);
                      }}
                      placeholder="Pay (e.g. 20 LPA)"
                      style={{padding: '7px 9px', borderRadius: '9px', border: '1px solid var(--line-strong)', background: 'var(--card)', fontSize: '13px'}}
                    />
                  </div>
                  <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', fontSize: '11px', color: 'var(--mut)'}}>
                    {(['growth', 'commute', 'manager'] as const).map((field) => (
                      <label key={field} style={{display: 'grid', gap: '2px', textTransform: 'capitalize'}}>
                        {field} (1–5)
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={offer[field]}
                          onChange={(e) => {
                            const next = [...offers];
                            next[idx] = {...offer, [field]: String(e.target.value || '3')};
                            setOffers(next);
                          }}
                          className="tnum"
                          style={{padding: '6px', borderRadius: '8px', border: '1px solid var(--line-strong)', background: 'var(--card)'}}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}

              <input
                type="text"
                value={regretAnswer}
                onChange={(e) => setRegretAnswer(e.target.value)}
                placeholder={
                  isHi
                    ? '1 साल बाद किस विकल्प को न चुनने का सबसे ज़्यादा मलाल होगा?'
                    : '1 year from now, which offer would you regret turning down?'
                }
                style={{
                  padding: '10px 12px',
                  borderRadius: '11px',
                  border: '1.5px solid var(--line-strong)',
                  background: 'var(--bg)',
                  color: 'var(--ink)',
                  fontSize: '13px',
                }}
              />

              <button type="submit" disabled={comparing} className="btn primary" style={{width: '100%'}}>
                {comparing ? (isHi ? 'तुलना हो रही है…' : 'Comparing…') : (isHi ? 'तुलना करें' : 'Compare offers')}
              </button>
            </form>

            {offerResult && (
              <div className="v2-card" data-testid="v2-career-offer-result" style={{display: 'grid', gap: '10px'}}>
                <div style={{fontSize: '13px', fontWeight: 700, color: 'var(--ink)'}}>
                  {offerResult.regretTestQuestion}
                </div>
                <div
                  data-astro-reason="career-offer-timing"
                  style={{
                    padding: '9px 11px',
                    borderRadius: '11px',
                    background: 'var(--marigold-soft)',
                    border: '1px solid var(--marigold)',
                    fontSize: '12.5px',
                    color: 'var(--ink)',
                  }}
                >
                  <b>
                    <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                    {isHi ? 'HR को कॉल करने का समय: ' : 'Best HR call slot: '}
                  </b>
                  <span className="tnum">{offerResult.hrCallTimingChip.slot}</span> — {offerResult.hrCallTimingChip.reason}
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveOfferDecision()}
                  className="btn primary"
                  style={{width: '100%', fontSize: '12.5px'}}
                >
                  {isHi ? 'निर्णय सहेजें (30-दिन चेक-इन)' : 'Save decision (30-day check-in)'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* K5 Pipeline */}
        {section === 'pipeline' && (
          <div style={{display: 'grid', gap: '12px'}}>
            {/* Stage Counts */}
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px'}}>
              {(
                [
                  {key: 'applied', label: isHi ? 'आवेदन' : 'Applied'},
                  {key: 'talking', label: isHi ? 'बातचीत' : 'Talking'},
                  {key: 'offer', label: isHi ? 'ऑफ़र' : 'Offer'},
                  {key: 'closed', label: isHi ? 'बंद' : 'Closed'},
                ] as const
              ).map((st) => (
                <div
                  key={st.key}
                  className="v2-card"
                  style={{padding: '10px 6px', textAlign: 'center'}}
                >
                  <div className="tnum" style={{fontSize: '18px', fontWeight: 700, color: 'var(--ink)'}}>
                    {stageCounts[st.key]}
                  </div>
                  <div style={{fontSize: '11px', color: 'var(--mut)', fontWeight: 600}}>{st.label}</div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddPipeline} className="v2-card" data-testid="v2-career-pipeline-form" style={{display: 'grid', gap: '8px'}}>
              <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px'}}>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder={isHi ? 'कंपनी' : 'Company'}
                  style={{padding: '9px 10px', borderRadius: '10px', border: '1.5px solid var(--line-strong)', background: 'var(--bg)', fontSize: '13px'}}
                />
                <input
                  type="text"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder={isHi ? 'पद' : 'Role'}
                  style={{padding: '9px 10px', borderRadius: '10px', border: '1.5px solid var(--line-strong)', background: 'var(--bg)', fontSize: '13px'}}
                />
              </div>
              <button type="submit" disabled={addingPipe} className="btn primary" style={{width: '100%'}}>
                {isHi ? 'जोड़ें (6 दिन बाद फ़ॉलो-अप)' : 'Add role (sets day-6 follow-up)'}
              </button>
            </form>

            {pipeline.length > 0 && (
              <div style={{display: 'grid', gap: '8px'}}>
                {pipeline.map((item) => (
                  <div key={item.id} className="v2-card" style={{padding: '11px 13px', display: 'grid', gap: '7px'}}>
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                      <div>
                        <div style={{fontSize: '13.5px', fontWeight: 700, color: 'var(--ink)'}}>{item.company}</div>
                        <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                          {item.role} · {isHi ? 'फ़ॉलो-अप' : 'Follow-up'}{' '}
                          {formatShortHumanDate(item.followUpDateIst, state.language)}
                        </div>
                        <div style={{fontSize: '11.5px', color: 'var(--mut2)', marginTop: '2px'}} data-astro-reason="career-pipeline-timing">
                          <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                          {bundle?.todayRing?.basisLine ?? (isHi ? 'फ़ॉलो-अप के लिए शांत समय' : 'Follow-up aligned with your week’s rhythm')}
                        </div>
                      </div>
                    </div>
                    <div style={{display: 'flex', gap: '5px', flexWrap: 'wrap'}}>
                      {(['applied', 'talking', 'offer', 'closed'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => void updateCareerPipelineStageAction(item.id, st)}
                          style={{
                            padding: '4px 9px',
                            borderRadius: '999px',
                            border: `1px solid ${item.stage === st ? 'var(--ink)' : 'var(--line)'}`,
                            background: item.stage === st ? 'var(--ink)' : 'var(--bg)',
                            color: item.stage === st ? 'var(--ink-on-dark)' : 'var(--ink)',
                            fontSize: '11px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            textTransform: 'capitalize',
                          }}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
