import React, {useRef, useState} from 'react';
import {useAppStore} from '../../store/useAppStore';
import {getPillarDisplayName} from '../../lib/pillars';
import {formatShortHumanDate} from '../../lib/istTime';
import {SafetyCareCard} from '../SafetyCareCard';
import {PlanetIcon} from '../public/AstroGlyphIcons';
import {
  AreaIcon,
  BrainDumpIcon,
  MicIcon,
} from './V2Icons';
import type {BrainDumpSortResponse, OpenLoopPile, OpenLoopRecord} from '../../types/rooms';
import type {SafetyResponseUi} from '../../types/dailyAsk';

const PILE_META: Array<{
  key: OpenLoopPile;
  titleEn: string;
  titleHi: string;
  hintEn: string;
  hintHi: string;
  tone: 'good' | 'steady' | 'careful';
}> = [
  {
    key: 'decide_week',
    titleEn: 'Act on this week',
    titleHi: 'इस सप्ताह कदम उठाएँ',
    hintEn: 'Things you can decide or do now',
    hintHi: 'जो आप अभी तय या शुरू कर सकते हैं',
    tone: 'good',
  },
  {
    key: 'wait_date',
    titleEn: 'Wait for the right date',
    titleHi: 'सही तारीख का इंतज़ार करें',
    hintEn: "We'll remind you when timing opens",
    hintHi: 'अनुकूल समय खुलने पर हम याद दिलाएँगे',
    tone: 'steady',
  },
  {
    key: 'needs_person',
    titleEn: 'Talk to someone',
    titleHi: 'किसी से बात करें',
    hintEn: 'Needs a conversation with a person',
    hintHi: 'इसमें किसी व्यक्ति से सीधी बातचीत ज़रूरी है',
    tone: 'steady',
  },
  {
    key: 'not_in_hands',
    titleEn: 'Let it go for now',
    titleHi: 'अभी के लिए छोड़ दें',
    hintEn: 'Outside your control — park it',
    hintHi: 'अभी आपके हाथ में नहीं — इसे पार्क कर दें',
    tone: 'careful',
  },
];

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const BrainDumpOverlay: React.FC = () => {
  const {
    state,
    closeOverlay,
    setTab,
    submitBrainDump,
    updateOpenLoopAction,
    askQuestion,
    setAskDraft,
    showToast,
  } = useAppStore();

  const isHi = state.language === 'hi';
  const area = state.activeHomeTab || state.primaryFocus || 'dharma';
  const areaLabel = getPillarDisplayName(area, state.language);

  const [rawText, setRawText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [safetyResponse, setSafetyResponse] = useState<SafetyResponseUi | null>(null);
  const [sortResult, setSortResult] = useState<BrainDumpSortResponse | null>(null);
  const [parkedIds, setParkedIds] = useState<Record<string, boolean>>({});
  const [remindedIds, setRemindedIds] = useState<Record<string, boolean>>({});
  const [expandedTalkIds, setExpandedTalkIds] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);

  const existingOpenLoops = (state.roomsBundle?.openLoops ?? []).filter((l) => l.status === 'open');

  const hasSpeechApi =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  const toggleVoice = () => {
    if (!hasSpeechApi) return;
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor = ((window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as new () => SpeechRecognitionInstance;
    try {
      const rec = new Ctor();
      rec.lang = isHi ? 'hi-IN' : 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setRawText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleSort = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    setSafetyResponse(null);
    setSortResult(null);
    setParkedIds({});
    setRemindedIds({});
    setExpandedTalkIds({});

    const res = await submitBrainDump(rawText.trim());
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (res.safetyResponse) {
      setSafetyResponse(res.safetyResponse);
      return;
    }
    if (res.result) {
      setSortResult(res.result);
    }
  };

  /** Act / Takeaway CTA: opens Ask with the question pre-filled and auto-runs it */
  const handleGetMyAnswer = (questionText: string) => {
    const cleaned = questionText.trim();
    if (!cleaned) return;
    setAskDraft(cleaned);
    closeOverlay();
    setTab('ask');
    void askQuestion(cleaned, -1, 'typed', {
      forProfileId: state.selectedProfileId || 'self',
    });
  };

  /** Wait CTA: enables reminder on the target date / chart window */
  const handleRemindMeOnDate = async (loop: OpenLoopRecord, dateDisplay: string) => {
    await updateOpenLoopAction(loop.id, {action: 'toggle_alert', alertEnabled: true});
    setRemindedIds((prev) => ({...prev, [loop.id]: true}));
    showToast(
      isHi ? `${dateDisplay} के लिए रिमाइंडर सेट हो गया।` : `Reminder set for ${dateDisplay}.`
    );
  };

  /** Talk CTA: expands "Who to talk to" suggestion inline */
  const handleToggleWhoToTalkTo = (loopId: string) => {
    setExpandedTalkIds((prev) => ({...prev, [loopId]: !prev[loopId]}));
  };

  /** Let go CTA: parks the item and moves it greyed under "Parked" */
  const handleParkSingleLoop = async (loop: OpenLoopRecord) => {
    await updateOpenLoopAction(loop.id, {action: 'park'});
    setParkedIds((prev) => ({...prev, [loop.id]: true}));
    showToast(isHi ? 'पार्क सूची में रखा गया।' : 'Parked for now — off your plate.');
  };

  const handleBackToHome = () => {
    closeOverlay();
    setTab('home');
  };

  const allLoops = sortResult?.loops ?? [];
  const parkedLoops = allLoops.filter((l) => Boolean(parkedIds[l.id]));
  const actCount = (sortResult?.piles.decide_week ?? []).filter((l) => !parkedIds[l.id]).length;
  const waitCount = (sortResult?.piles.wait_date ?? []).filter((l) => !parkedIds[l.id]).length;
  const talkCount = (sortResult?.piles.needs_person ?? []).filter((l) => !parkedIds[l.id]).length;
  const parkedCount = parkedLoops.length;

  const summarySegments: string[] = [];
  if (actCount > 0) summarySegments.push(isHi ? `${actCount} अभी करने हैं` : `${actCount} to act on`);
  if (waitCount > 0) summarySegments.push(isHi ? `${waitCount} सही तारीख पर` : `${waitCount} waiting for timing`);
  if (talkCount > 0) summarySegments.push(isHi ? `${talkCount} बातचीत के लिए` : `${talkCount} to talk through`);
  if (parkedCount > 0) summarySegments.push(isHi ? `${parkedCount} पार्क` : `${parkedCount} parked`);
  const summaryLine =
    summarySegments.length > 0
      ? `${summarySegments.join(' · ')} — ${isHi ? 'होम पर सहेजा गया' : 'saved to Home'}`
      : isHi
        ? 'होम पर सहेजा गया'
        : 'Saved to Home';

  return (
    <div
      className="ov ns-screen-enter"
      data-testid="v2-brain-dump-overlay"
      role="dialog"
      aria-modal="true"
      style={{background: '#0E1030', color: '#FBF5E6'}}
    >
      <div className="ovtop">
        <button
          type="button"
          className="back dv-back-btn"
          data-testid="brain-dump-back-btn"
          onClick={closeOverlay}
          aria-label={isHi ? 'वापस' : 'Back'}
        >
          <span aria-hidden="true">←</span>
          <span>{isHi ? 'वापस' : 'Back'}</span>
        </button>
        <div style={{display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0}}>
          <BrainDumpIcon size={17} />
          <b
            style={{
              fontFamily: 'var(--serif)',
              fontSize: '16px',
              color: '#FBF5E6',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {isHi ? 'मन की बातें व्यवस्थित करें' : 'Sort my thoughts'}
          </b>
        </div>
        <span className="v2-area-badge" data-testid="v2-non-tappable-area-badge" style={{flexShrink: 0}}>
          <AreaIcon area={area} size={13} />
          {areaLabel}
        </span>
      </div>

      <div
        className="ov-bd"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          padding: '16px 16px 88px',
          maxWidth: '540px',
          margin: '0 auto',
          width: '100%',
        }}
      >
        {safetyResponse ? (
          <div data-testid="v2-brain-dump-safety">
            <SafetyCareCard safety={safetyResponse} onBack={handleBackToHome} />
          </div>
        ) : (
          <>
            <form onSubmit={handleSort} className="ns-glass" style={{display: 'grid', gap: '14px', padding: '18px'}}>
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px'}}>
                <label
                  htmlFor="v2-brain-dump-textarea"
                  data-testid="v2-brain-dump-intro"
                  style={{fontSize: '14px', fontWeight: 500, lineHeight: 1.5, color: '#FBF5E6'}}
                >
                  {isHi
                    ? 'मन में जो भी चल रहा है लिखें — हम आपके चार्ट के समय के अनुसार तय करेंगे कि किस पर अभी कदम उठाएँ और किसे छोड़ दें।'
                    : "Write what's on your mind — we'll split it into what to act on and what to let go, using your chart's timing."}
                </label>
                {hasSpeechApi && (
                  <button
                    type="button"
                    data-testid="v2-brain-dump-mic-btn"
                    onClick={toggleVoice}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '8px 12px',
                      minHeight: '44px',
                      borderRadius: '999px',
                      border: `1px solid ${listening ? '#E5484D' : 'rgba(255,255,255,0.22)'}`,
                      background: listening ? 'rgba(229,72,77,0.16)' : 'rgba(255,255,255,0.06)',
                      color: '#FBF5E6',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <MicIcon size={14} />
                    {listening ? (isHi ? 'सुन रहे हैं…' : 'Listening…') : (isHi ? 'बोलें' : 'Speak')}
                  </button>
                )}
              </div>

              <textarea
                id="v2-brain-dump-textarea"
                data-testid="v2-brain-dump-input"
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={
                  isHi
                    ? 'जैसे: मुझे डर लग रहा है। क्या मुझे नौकरी जारी रखनी चाहिए या अभी स्टार्टअप शुरू करूँ? फ्लैट का डिपॉज़िट 5 दिन में है…'
                    : 'e.g. I am scared. Should I continue with my job or start up now? Flat deposit due in 5 days…'
                }
                className="ns-input"
                style={{
                  width: '100%',
                  padding: '13px',
                  borderRadius: '16px',
                  fontSize: '16px',
                  lineHeight: 1.5,
                  resize: 'vertical',
                }}
              />

              {error && (
                <div style={{fontSize: '12.5px', color: 'var(--careful)', fontWeight: 600}}>
                  {error}
                </div>
              )}

              <button
                type="submit"
                data-testid="v2-brain-dump-submit-btn"
                disabled={submitting || rawText.trim().length < 3}
                className="btn primary"
                style={{width: '100%', minHeight: '46px', borderRadius: '999px'}}
              >
                {submitting
                  ? isHi
                    ? 'आपके चार्ट से व्यवस्थित कर रहे हैं…'
                    : 'Sorting with your chart…'
                  : isHi
                    ? 'मेरे विचार व्यवस्थित करें'
                    : 'Sort my thoughts'}
              </button>
            </form>

            {/* Sorted Result: 1) Takeaway Card + Feeling Note, 2) Non-empty Piles, 3) Parked, 4) Summary + Back to Home */}
            {sortResult && (
              <div data-testid="v2-brain-dump-piles" style={{display: 'grid', gap: '14px'}}>
                {/* 1. Takeaway Card (ALWAYS present above piles) */}
                <div
                  data-testid="v2-brain-dump-takeaway"
                  style={{
                    background: 'var(--hero-bg, #1B2340)',
                    color: 'var(--hero-ink, #FFFDF9)',
                    borderRadius: '24px',
                    padding: '18px 20px',
                    display: 'grid',
                    gap: '10px',
                    boxShadow: '0 10px 28px rgba(27, 35, 64, 0.16)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        color: 'var(--gold)',
                      }}
                    >
                      {isHi ? 'मुख्य निष्कर्ष' : 'YOUR TAKEAWAY'}
                    </span>
                    <span
                      data-testid="v2-brain-dump-takeaway-chart-reason"
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 500,
                        color: 'rgba(247, 243, 236, 0.8)',
                      }}
                    >
                      <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                      {sortResult.takeaway.chartReason}
                    </span>
                  </div>

                  <div
                    style={{
                      fontFamily: 'var(--serif)',
                      fontSize: '18px',
                      fontWeight: 500,
                      lineHeight: 1.4,
                      color: 'var(--hero-ink)',
                    }}
                  >
                    {sortResult.takeaway.headline}
                  </div>

                  {sortResult.feelingNote && (
                    <div
                      data-testid="v2-brain-dump-feeling-note"
                      style={{
                        fontSize: '13px',
                        lineHeight: 1.45,
                        color: '#F2C98A',
                        paddingTop: '4px',
                        borderTop: '1px solid rgba(247, 243, 236, 0.14)',
                      }}
                    >
                      {sortResult.feelingNote}
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid="v2-brain-dump-see-full-answer-btn"
                    onClick={() => handleGetMyAnswer(sortResult.takeaway.actionPrompt)}
                    style={{
                      alignSelf: 'flex-start',
                      minHeight: '44px',
                      padding: '10px 16px',
                      borderRadius: '999px',
                      border: '1px solid rgba(227, 184, 102, 0.55)',
                      background: 'rgba(227, 184, 102, 0.14)',
                      color: '#F2C98A',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {sortResult.takeaway.actionLabel || (isHi ? 'पूरा उत्तर देखें' : 'See full answer')} →
                  </button>
                </div>

                {/* 2. Non-empty Piles ONLY (hide empty piles instead of showing "0") */}
                {PILE_META.map((pile) => {
                  const items = (sortResult.piles[pile.key] ?? []).filter((l) => !parkedIds[l.id]);
                  if (items.length === 0) return null;

                  return (
                    <div
                      key={pile.key}
                      data-testid={`v2-pile-${pile.key}`}
                      className="ns-glass"
                      style={{padding: '18px 16px', borderRadius: '22px', display: 'grid', gap: '12px'}}
                    >
                      <div>
                        <div style={{display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 700, color: '#FBF5E6'}}>
                          <span className={`v2-signal-dot ${pile.tone}`} />
                          <span>{isHi ? pile.titleHi : pile.titleEn}</span>
                        </div>
                        <div style={{fontSize: '12.5px', color: 'rgba(251,245,230,0.72)', marginTop: '3px'}}>
                          {isHi ? pile.hintHi : pile.hintEn}
                        </div>
                      </div>

                      <div style={{display: 'grid', gap: '10px'}}>
                        {items.map((loop) => {
                          const dateLabel = loop.dueDate
                            ? formatShortHumanDate(loop.dueDate, state.language)
                            : loop.chartWindowLabel || (isHi ? 'अगले समय' : 'next window');
                          const isReminded = Boolean(remindedIds[loop.id]);
                          const talkOpen = Boolean(expandedTalkIds[loop.id]);

                          return (
                            <div
                              key={loop.id}
                              data-testid={`v2-pile-item-${pile.key}`}
                              style={{
                                display: 'grid',
                                gap: '9px',
                                padding: '14px',
                                borderRadius: '16px',
                                background: 'rgba(255,255,255,0.045)',
                                border: '1px solid rgba(255,255,255,0.12)',
                              }}
                            >
                              <div style={{fontSize: '14.5px', fontWeight: 600, color: '#FBF5E6', lineHeight: 1.45}}>
                                {loop.text}
                              </div>

                              {/* One-line chart reason chip on EVERY item (F1 + F3) */}
                              {loop.chartReason && (
                                <div
                                  data-testid="v2-brain-dump-item-chart-reason"
                                  style={{
                                    fontSize: '12.5px',
                                    color: '#F4C9B8',
                                    lineHeight: 1.45,
                                  }}
                                >
                                  <PlanetIcon code="Sa" size={13} color="#F7B84F" className="mr-1 align-[-2px]" />
                                  {loop.chartReason}
                                </div>
                              )}

                              {loop.dueDate && (
                                <div className="tnum" style={{fontSize: '12px', color: '#F2A93B', fontWeight: 600}}>
                                  {formatShortHumanDate(loop.dueDate, state.language, true)}
                                </div>
                              )}

                              {/* Specific CTA per pile */}
                              <div style={{display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center'}}>
                                {pile.key === 'decide_week' && (
                                  <button
                                    type="button"
                                    data-testid="v2-pile-item-get-answer-btn"
                                    className="ns-gold-btn"
                                    onClick={() => handleGetMyAnswer(loop.text)}
                                    style={{
                                      minHeight: '44px',
                                      padding: '8px 16px',
                                      borderRadius: '999px',
                                      fontSize: '13px',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {isHi ? 'मेरा उत्तर पाएं →' : 'Get my answer →'}
                                  </button>
                                )}

                                {pile.key === 'wait_date' && (
                                  <button
                                    type="button"
                                    data-testid="v2-pile-item-remind-btn"
                                    disabled={isReminded}
                                    onClick={() => void handleRemindMeOnDate(loop, dateLabel)}
                                    style={{
                                      minHeight: '44px',
                                      padding: '8px 15px',
                                      borderRadius: '999px',
                                      border: isReminded
                                        ? '1px solid rgba(79,203,138,0.45)'
                                        : '1px solid rgba(242,169,59,0.48)',
                                      background: isReminded
                                        ? 'rgba(79,203,138,0.14)'
                                        : 'rgba(242,169,59,0.14)',
                                      color: isReminded ? '#6FE3A5' : '#FBF5E6',
                                      fontSize: '13px',
                                      fontWeight: 600,
                                      cursor: isReminded ? 'default' : 'pointer',
                                    }}
                                  >
                                    {isReminded
                                      ? isHi
                                        ? `रिमाइंडर सेट · ${dateLabel}`
                                        : `Reminder set · ${dateLabel}`
                                      : isHi
                                        ? `${dateLabel} को याद दिलाएं`
                                        : `Remind me on ${dateLabel}`}
                                  </button>
                                )}

                                {pile.key === 'needs_person' && (
                                  <button
                                    type="button"
                                    data-testid="v2-pile-item-talk-btn"
                                    onClick={() => handleToggleWhoToTalkTo(loop.id)}
                                    style={{
                                      minHeight: '44px',
                                      padding: '8px 15px',
                                      borderRadius: '999px',
                                      border: '1px solid rgba(255,255,255,0.22)',
                                      background: 'rgba(255,255,255,0.08)',
                                      color: '#FBF5E6',
                                      fontSize: '13px',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {isHi ? 'किससे बात करें' : 'Who to talk to'}
                                  </button>
                                )}

                                {pile.key === 'not_in_hands' && (
                                  <button
                                    type="button"
                                    data-testid="v2-pile-item-park-btn"
                                    onClick={() => void handleParkSingleLoop(loop)}
                                    style={{
                                      minHeight: '44px',
                                      padding: '8px 15px',
                                      borderRadius: '999px',
                                      border: '1px solid rgba(255,255,255,0.2)',
                                      background: 'rgba(255,255,255,0.07)',
                                      color: '#FBF5E6',
                                      fontSize: '13px',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {isHi ? 'पार्क करें' : 'Park it'}
                                  </button>
                                )}
                              </div>

                              {pile.key === 'needs_person' && talkOpen && (
                                <div
                                  data-testid="v2-pile-item-talk-detail"
                                  style={{
                                    padding: '12px',
                                    borderRadius: '14px',
                                    background: 'rgba(255,255,255,0.06)',
                                    border: '1px solid rgba(255,255,255,0.12)',
                                    fontSize: '13px',
                                    color: '#FBF5E6',
                                    display: 'grid',
                                    gap: '8px',
                                  }}
                                >
                                  <div>
                                    {loop.whoToTalkTo ||
                                      (isHi
                                        ? 'इस विषय से जुड़े प्रमुख व्यक्ति से शांत बातचीत करें।'
                                        : 'Reach out to the key person involved for a calm 15-minute talk.')}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleGetMyAnswer(`How should I approach this conversation: ${loop.text}`)}
                                    style={{
                                      justifySelf: 'start',
                                      minHeight: '44px',
                                      background: 'none',
                                      border: 'none',
                                      padding: '6px 0',
                                      color: '#F2A93B',
                                      textDecoration: 'underline',
                                      fontSize: '13px',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {isHi ? 'बातचीत की तैयारी पूछें →' : 'Prep this talk in Ask →'}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {/* 3. Parked items shown greyed under "Parked" */}
                {parkedLoops.length > 0 && (
                  <div
                    data-testid="v2-brain-dump-parked"
                    className="ns-glass"
                    style={{padding: '14px 16px', borderRadius: '20px', opacity: 0.78, display: 'grid', gap: '8px'}}
                  >
                    <div style={{fontSize: '11.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: 'rgba(251,245,230,0.62)'}}>
                      {isHi ? 'पार्क किए गए' : 'PARKED'}
                    </div>
                    {parkedLoops.map((loop) => (
                      <div
                        key={loop.id}
                        style={{
                          fontSize: '13px',
                          color: 'rgba(251,245,230,0.68)',
                          textDecoration: 'line-through',
                        }}
                      >
                        {loop.text}
                      </div>
                    ))}
                  </div>
                )}

                {/* 4. Summary line + Back to Home button */}
                <div
                  data-testid="v2-dump-footer-actions"
                  style={{display: 'grid', gap: '10px', paddingTop: '4px'}}
                >
                  <div
                    data-testid="v2-dump-summary-line"
                    style={{
                      textAlign: 'center',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: 'var(--mut-strong)',
                    }}
                  >
                    {summaryLine}
                  </div>
                  <button
                    type="button"
                    data-testid="v2-dump-done-btn"
                    onClick={handleBackToHome}
                    className="btn primary"
                    style={{width: '100%', minHeight: '46px', borderRadius: '999px', fontSize: '14px'}}
                  >
                    {isHi ? 'होम पर वापस जाएं' : 'Back to Home'}
                  </button>
                </div>
              </div>
            )}

            {/* Pre-listed existing open loops */}
            {existingOpenLoops.length > 0 && !sortResult && (
              <div className="v2-card" style={{padding: '14px 16px', borderRadius: '24px'}}>
                <div style={{fontSize: '12px', fontWeight: 700, color: 'var(--mut)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '10px'}}>
                  {isHi ? 'पहले से खुले काम' : 'WAITING ON YOU'}
                </div>
                <div style={{display: 'grid', gap: '8px'}}>
                  {existingOpenLoops.slice(0, 5).map((l) => (
                    <div key={l.id} style={{fontSize: '13.5px', color: 'var(--ink)', display: 'flex', justifyContent: 'space-between', gap: '8px'}}>
                      <span>{l.text}</span>
                      {l.dueDate && (
                        <span className="tnum" style={{color: 'var(--mut)', fontSize: '12px', flexShrink: 0}}>
                          {formatShortHumanDate(l.dueDate, state.language)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
