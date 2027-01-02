import React, {useEffect, useMemo, useRef, useState} from 'react';
import {api} from '../../lib/api';
import {
  filterAskRecordForProfile,
  formatAskCreditsLeft,
  getAskChartStripPrefix,
  getAskCreditStatus,
  isCoupleProfileId,
  isMemberProfileId,
  resolveAskHeaderArea,
  resolveComposerSuggestionChips,
  type AskProfileMemberLite,
} from '../../lib/askProfileHelpers';
import {stripDisplayPlaceholders} from '../../lib/confidence';
import {filterAsksForProfile, getFirstName} from '../../lib/homeProfileHelpers';
import {formatLocalizedMonth, getDayVerdictLabel, getUiStrings} from '../../lib/i18n';
import {buildLoopDerivedPrompts} from '../../lib/loopPrompts';
import {getPillarLabel} from '../../lib/pillars';
import {
  buildAskChatMessages,
  clampToWordBudget,
  isNearThreadBottom,
  normalizeOrdinalZodiacSigns,
  toPlainAstroLanguage,
} from '../../lib/plainLanguage';
import {useAppStore} from '../../store/useAppStore';
import type {ChartInput} from '../../types/chart';
import type {PillarKey} from '../../types/compass';
import type {AskBalanceScaleUi, AskColorTimelineItemUi, AskFollowUpItemUi} from '../../types/dailyAsk';
import type {AskBankChipClient, AskBankTopicGroup, AskRecord, LanguageCode, ReportFeedbackRating} from '../../types/divtara';
import {PlainTermExplainer} from '../PlainTermExplainer';
import {SafetyCareCard, type SafetyResponseUi} from '../SafetyCareCard';
import {Icon} from '../SvgSprites';
import {AreaIcon} from '../v2/V2Icons';

const QUICK_BIRTH_CITIES: Array<{label: string; lat: number; lng: number}> = [
  {label: 'Delhi', lat: 28.6139, lng: 77.209},
  {label: 'Mumbai', lat: 19.076, lng: 72.8777},
  {label: 'Bengaluru', lat: 12.9716, lng: 77.5946},
  {label: 'Hyderabad', lat: 17.385, lng: 78.4867},
  {label: 'Chennai', lat: 13.0827, lng: 80.2707},
  {label: 'Kolkata', lat: 22.5726, lng: 88.3639},
  {label: 'Pune', lat: 18.5204, lng: 73.8567},
  {label: 'Jaipur', lat: 26.9124, lng: 75.7873},
  {label: 'Ahmedabad', lat: 23.0225, lng: 72.5714},
  {label: 'Lucknow', lat: 26.8467, lng: 80.9462},
];

const LANDING_Q_STORAGE_KEY = 'divyantar_landing_question_v1';

const LOADER_PHRASES: Record<'en' | 'hinglish' | 'hi', readonly string[]> = {
  en: [
    'Placing the Moon',
    'Reading your dasha',
    "Checking Jupiter's transit",
    'Writing your answer',
  ],
  hinglish: [
    'Chandra ki sthiti dekh rahe hain',
    'Aapki dasha padh rahe hain',
    'Guru ka gochar dekh rahe hain',
    'Aapka jawaab likh rahe hain',
  ],
  hi: [
    'चन्द्र की स्थिति देख रहे हैं',
    'आपकी दशा पढ़ रहे हैं',
    'गुरु का गोचर जाँच रहे हैं',
    'आपका उत्तर लिख रहे हैं',
  ],
};

export function isSafetyCareOnlyRecord(record: AskRecord): boolean {
  return (
    record.safetyIntercepted === true ||
    record.answer?.safetyIntercepted === true ||
    record.writerModel === 'safety_crisis_self_harm' ||
    record.writerModel === 'safety_medical_symptom' ||
    record.offTopicReason === 'medical_diagnosis'
  );
}

const AREA_TO_MORE_TOPICS: Record<PillarKey, string[]> = {
  dharma: ['career', 'timing', 'move', 'study', 'blocks'],
  artha: ['money', 'career', 'timing'],
  kama: ['marriage_love', 'family_children', 'timing'],
  moksha: ['blocks', 'timing', 'health_general'],
  swasthya: ['health_general', 'blocks', 'timing'],
};

function getSectionHeaders(
  language: 'en' | 'hinglish' | 'hi',
  memberFirstName?: string | null
) {
  const mName = memberFirstName?.trim() || null;
  if (language === 'hi') {
    return {
      directAnswer: 'सीधा जवाब',
      chartReading: mName ? `${mName} की कुंडली क्या कह रही है` : 'आपकी कुंडली क्या कह रही है',
      whyTiming: 'समय क्यों',
      whatItMeans: mName ? `${mName} के लिए इसका मतलब` : 'आपके लिए इसका मतलब',
      whatToDo: 'क्या करें, और क्यों',
      watchOut: 'ध्यान रखें',
      chartStripPrefix: mName ? `${mName} की कुंडली से पढ़ा` : 'आपकी कुंडली से पढ़ा',
      kundliAadhar: 'कुंडली आधार',
      scaleTitle: 'दोनों रास्ते तोल कर देखें',
      followUpTitle: 'आगे के सवाल',
      freeFollowUpBadge: 'मुफ़्त फ़ॉलो-अप',
      paidFollowUpBadge: '1 सवाल',
      freeReplyLabel: 'फ़ॉलो-अप उत्तर (कोटा नहीं कटा)',
      viewKundli: 'कुंडली देखें',
    };
  }
  if (language === 'en') {
    return {
      directAnswer: 'Short answer',
      chartReading: mName ? `What ${mName}'s chart says` : 'What your chart says',
      whyTiming: 'Why these dates',
      whatItMeans: mName ? `What this means for ${mName}` : 'What this means for you',
      whatToDo: 'Practical steps',
      watchOut: 'Keep in mind',
      chartStripPrefix: mName ? `Read from ${mName}'s chart` : 'Read from your chart',
      kundliAadhar: 'Chart basis',
      scaleTitle: 'Weigh both paths',
      followUpTitle: 'Suggested next questions',
      freeFollowUpBadge: 'Free follow-up',
      paidFollowUpBadge: '1 question',
      freeReplyLabel: 'Follow-up note · 0 quota used',
      viewKundli: 'View chart',
    };
  }
  return {
    directAnswer: 'Seedha jawaab',
    chartReading: mName ? `${mName} ki kundli kya keh rahi hai` : 'Aapki kundli kya keh rahi hai',
    whyTiming: 'Samay kyun',
    whatItMeans: mName ? `${mName} ke liye iska matlab` : 'Aapke liye iska matlab',
    whatToDo: 'Kya karein, aur kyun',
    watchOut: 'Dhyan rakhein',
    chartStripPrefix: mName ? `${mName} ki kundli se padha` : 'Aapki kundli se padha',
    kundliAadhar: 'Kundli aadhar',
    scaleTitle: 'Dono raaste tol kar dekhiye',
    followUpTitle: 'Aage ke sawaal',
    freeFollowUpBadge: 'Muft follow-up',
    paidFollowUpBadge: '1 sawaal',
    freeReplyLabel: 'Muft follow-up · 0 quota',
    viewKundli: 'Kundli dekhein',
  };
}

function getStatusColorMeta(status: AskColorTimelineItemUi['status'], language: 'en' | 'hinglish' | 'hi') {
  if (status === 'good') {
    return {
      color: '#4FCB8A',
      bg: 'rgba(79, 203, 138, 0.14)',
      border: 'rgba(79, 203, 138, 0.42)',
      paperText: '#0E5C38',
      paperBg: 'rgba(79, 203, 138, 0.16)',
      label: getDayVerdictLabel('good', language),
    };
  }
  if (status === 'careful') {
    return {
      color: '#E5484D',
      bg: 'rgba(229, 72, 77, 0.14)',
      border: 'rgba(229, 72, 77, 0.42)',
      paperText: '#8E1D22',
      paperBg: 'rgba(229, 72, 77, 0.14)',
      label: getDayVerdictLabel('careful', language),
    };
  }
  return {
    color: '#F0B44C',
    bg: 'rgba(240, 180, 76, 0.15)',
    border: 'rgba(240, 180, 76, 0.44)',
    paperText: '#7D4E09',
    paperBg: 'rgba(240, 180, 76, 0.2)',
    label: getDayVerdictLabel('prepare', language),
  };
}

/** Interactive A-vs-B Balance Scale for choice_between questions */
const ChoiceBalanceScale: React.FC<{
  scale: AskBalanceScaleUi;
  title: string;
}> = ({scale, title}) => {
  const [sliderVal, setSliderVal] = useState(50);

  // Tilt beam between -11deg (Suraksha / left heavy) and +11deg (Growth / right heavy)
  const tiltDeg = ((sliderVal - 50) / 50) * 11;
  const activeKey: 'suraksha' | 'balanced' | 'growth' =
    sliderVal <= 33 ? 'suraksha' : sliderVal >= 67 ? 'growth' : 'balanced';
  const guidanceText = scale.lines[activeKey];

  return (
    <div
      data-testid="ask-balance-scale"
      className="ns-glass"
      style={{
        padding: '15px 16px',
        display: 'grid',
        gap: '10px',
      }}
    >
      <div
        style={{
          fontSize: '10.5px',
          fontWeight: 700,
          letterSpacing: '0.11em',
          textTransform: 'uppercase',
          color: 'var(--ns-gold)',
        }}
      >
        {title}
      </div>

      {/* Animated SVG Balance Scale */}
      <div style={{display: 'flex', justifyContent: 'center', padding: '4px 0 2px'}}>
        <svg
          width="220"
          height="92"
          viewBox="0 0 220 92"
          fill="none"
          aria-hidden="true"
          style={{overflow: 'visible'}}
        >
          {/* Base & pillar */}
          <line x1="110" y1="22" x2="110" y2="82" stroke="rgba(242,169,59,0.55)" strokeWidth="2" />
          <path d="M84 84 H136" stroke="rgba(242,169,59,0.65)" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="110" cy="22" r="4.5" fill="#F2A93B" />

          {/* Tilting beam */}
          <g
            style={{
              transformOrigin: '110px 22px',
              transform: `rotate(${tiltDeg.toFixed(1)}deg)`,
              transition: 'transform 220ms cubic-bezier(.22,1,.36,1)',
            }}
          >
            <line x1="34" y1="22" x2="186" y2="22" stroke="#FBF5E6" strokeWidth="2" strokeLinecap="round" />
            {/* Left pan (Suraksha / Option A) */}
            <line x1="34" y1="22" x2="22" y2="54" stroke="rgba(251,245,230,0.45)" strokeWidth="1.2" />
            <line x1="34" y1="22" x2="46" y2="54" stroke="rgba(251,245,230,0.45)" strokeWidth="1.2" />
            <path
              d="M16 54 Q34 65 52 54 Z"
              fill={activeKey === 'suraksha' ? 'rgba(79,203,138,0.42)' : 'rgba(251,245,230,0.16)'}
              stroke={activeKey === 'suraksha' ? '#4FCB8A' : 'rgba(251,245,230,0.55)'}
              strokeWidth="1.4"
            />
            {/* Right pan (Growth / Option B) */}
            <line x1="186" y1="22" x2="174" y2="54" stroke="rgba(251,245,230,0.45)" strokeWidth="1.2" />
            <line x1="186" y1="22" x2="198" y2="54" stroke="rgba(251,245,230,0.45)" strokeWidth="1.2" />
            <path
              d="M168 54 Q186 65 204 54 Z"
              fill={activeKey === 'growth' ? 'rgba(242,169,59,0.42)' : 'rgba(251,245,230,0.16)'}
              stroke={activeKey === 'growth' ? '#F2A93B' : 'rgba(251,245,230,0.55)'}
              strokeWidth="1.4"
            />
          </g>
        </svg>
      </div>

      {/* Option Labels */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '12px',
          fontWeight: 600,
          gap: '8px',
        }}
      >
        <span style={{color: activeKey === 'suraksha' ? '#4FCB8A' : 'var(--ns-muted)'}}>
          {scale.leftLabel} ({scale.optionA})
        </span>
        <span style={{color: activeKey === 'growth' ? '#F2A93B' : 'var(--ns-muted)', textAlign: 'right'}}>
          {scale.rightLabel} ({scale.optionB})
        </span>
      </div>

      <input
        type="range"
        min={0}
        max={100}
        value={sliderVal}
        onChange={(e) => setSliderVal(Number(e.target.value))}
        className="ns-scale-slider"
        data-testid="ask-balance-scale-slider"
        aria-label={`${scale.leftLabel} to ${scale.rightLabel}`}
      />

      <div
        data-testid="ask-balance-scale-line"
        style={{
          fontSize: '13.5px',
          lineHeight: 1.55,
          color: 'var(--ns-ivory)',
          padding: '10px 12px',
          borderRadius: '14px',
          background: 'rgba(255, 255, 255, 0.05)',
          border: '1px solid rgba(255, 255, 255, 0.11)',
        }}
      >
        {guidanceText}
      </div>
    </div>
  );
};

export const AssistantMessageCard: React.FC<{
  record: AskRecord;
  language: 'en' | 'hinglish' | 'hi';
  ownerName?: string | null;
  familyMembers?: AskProfileMemberLite[];
  isLatestAssistant?: boolean;
  shouldShowLowCreditNudge?: boolean;
  remainingCredits?: number;
  isOutOfCredits?: boolean;
  onRate: (askId: string, rating: ReportFeedbackRating, comment?: string) => Promise<void>;
  onBookGuide: () => void;
  onOpenChart: () => void;
  onOpenPricing: (pendingQuestion?: string) => void;
  onBackToHome?: () => void;
  onFreeFollowUp: (askId: string, followUpQuestion: string) => Promise<{ok: boolean; error?: string}>;
  onFollowUp?: (question: string, extras?: {fallbackId?: string | null; partnerChartInput?: ChartInput; childChartInput?: ChartInput}) => void;
  onRephrase?: (fallbackId?: string | null) => void;
  onSaveContextAnswer?: (questionId: string, answer: string, profileId?: string) => Promise<{ok: boolean}>;
}> = ({
  record,
  language,
  ownerName,
  familyMembers = [],
  isLatestAssistant = false,
  shouldShowLowCreditNudge = false,
  remainingCredits = 1,
  isOutOfCredits = false,
  onRate,
  onBookGuide,
  onOpenChart,
  onOpenPricing,
  onBackToHome,
  onFreeFollowUp,
  onFollowUp,
  onRephrase,
  onSaveContextAnswer,
}) => {
  const [aadharOpen, setAadharOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [freeFollowUpBusy, setFreeFollowUpBusy] = useState(false);
  const [extraDob, setExtraDob] = useState('');
  const [extraTime, setExtraTime] = useState('');
  const [extraCityIdx, setExtraCityIdx] = useState(0);
  const [extraSubmitted, setExtraSubmitted] = useState(false);
  const [savedPrecisionAnswers, setSavedPrecisionAnswers] = useState<Record<string, string>>({});
  const [savingPrecisionId, setSavingPrecisionId] = useState<string | null>(null);
  const ui = getUiStrings(language);
  const isMemberRec = isMemberProfileId(record.forProfileId);
  const matchedMember = isMemberRec
    ? familyMembers.find((m) => m.id === record.forProfileId)
    : null;
  const memberFirstName = isMemberRec
    ? ((matchedMember?.name || record.forProfileName || '').trim().split(/\s+/)[0] || null)
    : null;
  const headers = getSectionHeaders(language, memberFirstName);
  const chartStripPrefix = getAskChartStripPrefix({
    language,
    forProfileId: record.forProfileId,
    forProfileName: record.forProfileName,
    ownerName,
    familyMembers,
  });

  const ratingChoices: Array<{key: ReportFeedbackRating; label: string}> = [
    {key: 'accurate', label: ui.ratingAccurate},
    {key: 'partly', label: ui.ratingPartly},
    {key: 'not_really', label: ui.ratingNotReally},
  ];

  const safetyCareOnly = isSafetyCareOnlyRecord(record);
  const ans = record.answer;

  if (safetyCareOnly) {
    const careMessage = stripDisplayPlaceholders(
      record.redirectMessage ||
        ans?.empathyLine ||
        ans?.whatWeSee ||
        ans?.whatIsHappening ||
        ''
    );
    const isMedical =
      record.safetyKind === 'medical_symptom' ||
      ans?.safetyKind === 'medical_symptom' ||
      record.writerModel === 'safety_medical_symptom' ||
      record.offTopicReason === 'medical_diagnosis';
    const fallbackSafety: SafetyResponseUi = record.safetyResponse ??
      ans?.safetyResponse ?? {
        kind: isMedical ? 'medical_symptom' : 'crisis_self_harm',
        language,
        title: isMedical
          ? language === 'hi'
            ? 'तत्काल चिकित्सा सहायता लें'
            : 'Please seek medical care'
          : language === 'hi'
            ? 'आप या आपके प्रियजन अभी अकेले नहीं हैं'
            : 'Please reach out for immediate support',
        message: careMessage || (isMedical ? 'Please see a doctor / call 112 if severe.' : ''),
        rightNowSteps: isMedical
          ? []
          : [
              'Right now: stay with them (or someone you trust) and do not leave them alone.',
              'Keep harmful means out of reach and call support immediately.',
            ],
        helplines: isMedical
          ? [{name: 'Emergency Services (India)', number: '112', note: 'Call immediately if severe'}]
          : [
              {
                name: 'Tele-MANAS (India)',
                number: '14416',
                note: 'or 1-800-891-4416 · 24/7, free & confidential',
              },
              {name: 'Emergency Services (India)', number: '112', note: 'Call immediately if in danger'},
            ],
      };

    return (
      <div
        data-testid={`ask-answer-bubble-${record.id}`}
        data-safety-care="true"
        data-clarity-mask="true"
        style={{alignSelf: 'flex-start', maxWidth: '96%', width: '100%'}}
      >
        <div data-testid="ask-safety-care-message">
          <SafetyCareCard safety={fallbackSafety} onBack={onBackToHome} />
        </div>
      </div>
    );
  }

  const isNonAstroRedirect = record.offTopic === true || record.source === 'redirect';

  const empathyLine = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(
      ans?.empathyLine ||
        toPlainAstroLanguage(ans?.whatWeSee || ans?.whatIsHappening || record.redirectMessage || '')
    )
  );
  const timingAnswer = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(
      ans?.timingAnswer || toPlainAstroLanguage(ans?.whatTimingSupports || '')
    )
  );
  const onePracticalStep = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(
      ans?.onePracticalStep ||
        toPlainAstroLanguage(ans?.thisWeekSteps?.[0] || ans?.oneThingToDo || '')
    )
  );
  const basedOnLine = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(ans?.basedOnLine || ui.basedOnLine)
  );

  // Non-astro / gibberish / off-topic / low-confidence nearest-question redirect:
  if (isNonAstroRedirect) {
    const clarifyChips = (record.didYouMeanChips ?? ans?.didYouMeanChips ?? []).slice(0, 3);
    const showRephrase = Boolean(record.showRephrase || ans?.showRephrase);
    const fbId = record.fallbackId ?? ans?.fallbackId ?? null;
    return (
      <div
        data-testid={`ask-answer-bubble-${record.id}`}
        data-non-astro-redirect="true"
        data-clarity-mask="true"
        className="ns-glass"
        style={{
          alignSelf: 'flex-start',
          maxWidth: '92%',
          borderRadius: '20px 20px 20px 6px',
          padding: '14px 16px',
          fontSize: '14px',
          lineHeight: 1.55,
          color: 'var(--ns-ivory)',
          display: 'grid',
          gap: '10px',
        }}
      >
        <div>{empathyLine || record.redirectMessage || ui.askGentleRedirect}</div>
        {(clarifyChips.length > 0 || showRephrase) && onFollowUp && (
          <div
            data-testid="ask-did-you-mean-chips"
            style={{display: 'flex', flexDirection: 'column', gap: '7px'}}
          >
            {clarifyChips.map((chipQ, idx) => (
              <button
                key={idx}
                type="button"
                data-testid={`ask-did-you-mean-chip-${idx}`}
                onClick={() => onFollowUp(chipQ, {fallbackId: fbId})}
                style={{
                  textAlign: 'left',
                  padding: '9px 12px',
                  borderRadius: '12px',
                  border: '1px solid rgba(255,255,255,0.16)',
                  background: 'rgba(255,255,255,0.06)',
                  color: 'var(--ns-ivory)',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>{chipQ}</span>
                <span aria-hidden="true" style={{color: 'var(--ns-gold)', fontWeight: 700}}>→</span>
              </button>
            ))}
            {showRephrase && onRephrase && (
              <button
                type="button"
                data-testid="ask-rephrase-btn"
                onClick={() => onRephrase(fbId)}
                style={{
                  alignSelf: 'flex-start',
                  padding: '7px 13px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.18)',
                  background: 'rgba(255,255,255,0.08)',
                  color: 'var(--ns-ivory)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {language === 'hi'
                  ? 'प्रश्न दोबारा लिखें'
                  : language === 'hinglish'
                    ? 'Sawaal dobara likhein'
                    : 'Rephrase'}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const verdictChip = ans?.verdictChip;
  const goodLbl = getDayVerdictLabel('good', language);
  const prepLbl = getDayVerdictLabel('prepare', language);
  const careLbl = getDayVerdictLabel('careful', language);
  const verdictMeta: Record<string, {label: string; status: 'good' | 'prepare' | 'careful'}> = {
    go: {label: goodLbl, status: 'good'},
    wait: {label: careLbl, status: 'careful'},
    avoid: {label: careLbl, status: 'careful'},
    prepare: {label: prepLbl, status: 'prepare'},
    timing: {label: goodLbl, status: 'good'},
    info: {label: prepLbl, status: 'prepare'},
    supportive: {label: goodLbl, status: 'good'},
    mixed: {label: prepLbl, status: 'prepare'},
    'not supportive': {label: careLbl, status: 'careful'},
    stable: {label: goodLbl, status: 'good'},
    watchful: {label: prepLbl, status: 'prepare'},
    'change likely': {label: careLbl, status: 'careful'},
  };
  const chipInfo = verdictChip ? verdictMeta[verdictChip.toLowerCase()] ?? null : null;
  const miniStrip = ans?.miniTimingStrip ?? null;
  const elaborate = ans?.elaborateSections ?? null;
  const v3Labels = getUiStrings(language);
  const formatMonthYearDisplay = (raw?: string | null): string => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return '';
    const iso = trimmed.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
    if (!iso) return trimmed;
    const mIdx = Number(iso[2]) - 1;
    if (mIdx < 0 || mIdx > 11) return trimmed;
    return `${formatLocalizedMonth(mIdx, language, 'short')} ${iso[1]}`;
  };
  const chartStripSummary = ans?.chartStripSummary?.trim() || '';
  const kundliAadhar = ans?.kundliAadhar ?? null;
  const colorTimeline = (ans?.colorTimeline ?? []).slice(0, 3);
  const balanceScale = ans?.balanceScale ?? null;
  const freeFollowUpReply = ans?.freeFollowUpReply ?? null;

  const followUpItems: AskFollowUpItemUi[] = useMemo(() => {
    const HINGLISH_MARK_RE =
      /\b(kya|kab|kaise|kaun|kaunsa|mera|meri|mere|mujhe|aap|abhi|sahi|samay|mahine|hafte|din|karna|karein|chahiye|rahega|hoga|mein|par|ya|aur|shaadi|paise|paisa|rishte|kaam|ghar|parivaar|mann|sehat|agle|is|pehle|baad|isi|jawaab|batayein|samjhayein|achha|ke|liye|ki|ka)\b/i;
    const matchesAppLang = (q: string): boolean => {
      const clean = (q || '').trim();
      if (!clean) return false;
      const hasDev = /[\u0900-\u097F]/.test(clean);
      if (language === 'hi') return hasDev;
      if (language === 'hinglish') return !hasDev && HINGLISH_MARK_RE.test(clean);
      return !hasDev;
    };

    const localizedDefaults: Record<LanguageCode, AskFollowUpItemUi[]> = memberFirstName
      ? {
          hinglish: [
            {question: `Isi jawaab mein ${memberFirstName} ke liye agla sabse clear step kya hoga?`, intent: 'follow_up', isFree: true},
            {question: `${memberFirstName} ke liye is faisle ka agla achha samay kab hai?`, intent: 'when_timing', isFree: false},
            {question: `Agle 3 mahine mein ${memberFirstName} ko kis cheez ka sabse zyada dhyan rakhna chahiye?`, intent: 'outlook', isFree: false},
          ],
          hi: [
            {question: `इसी जवाब में ${memberFirstName} के लिए अगला सबसे स्पष्ट कदम क्या होगा?`, intent: 'follow_up', isFree: true},
            {question: `${memberFirstName} के लिए इस फैसले का अगला अच्छा समय कब है?`, intent: 'when_timing', isFree: false},
            {question: `अगले 3 महीनों में ${memberFirstName} को किस बात का सबसे ज़्यादा ध्यान रखना चाहिए?`, intent: 'outlook', isFree: false},
          ],
          en: [
            {question: `Go deeper on this answer: what is the clearest next step for ${memberFirstName}?`, intent: 'follow_up', isFree: true},
            {question: `Which upcoming window is strongest for ${memberFirstName} to act on this?`, intent: 'when_timing', isFree: false},
            {question: `What should ${memberFirstName} watch out for over the next 3 months?`, intent: 'outlook', isFree: false},
          ],
        }
      : {
          hinglish: [
            {question: 'Isi jawaab mein mere liye agla sabse clear step kya hoga?', intent: 'follow_up', isFree: true},
            {question: 'Is hafte kaunsa din is faisle ke liye sabse achha hai?', intent: 'when_timing', isFree: false},
            {question: 'Agle 3 mahine mein mujhe kis cheez ka sabse zyada dhyan rakhna chahiye?', intent: 'outlook', isFree: false},
          ],
          hi: [
            {question: 'इसी जवाब को और समझें: मेरे लिए अगला सबसे स्पष्ट कदम क्या होगा?', intent: 'follow_up', isFree: true},
            {question: 'इस सप्ताह इस फैसले के लिए कौन सा दिन सबसे अच्छा है?', intent: 'when_timing', isFree: false},
            {question: 'अगले 3 महीनों में मुझे किस बात का सबसे ज़्यादा ध्यान रखना चाहिए?', intent: 'outlook', isFree: false},
          ],
          en: [
            {question: 'Go deeper on this answer: what is my clearest next step this week?', intent: 'follow_up', isFree: true},
            {question: 'Which upcoming date is strongest for acting on this?', intent: 'when_timing', isFree: false},
            {question: 'What should I watch out for over the next 3 months?', intent: 'outlook', isFree: false},
          ],
        };

    const rawItems: AskFollowUpItemUi[] =
      ans?.followUpItems && ans.followUpItems.length > 0
        ? ans.followUpItems.slice(0, 4)
        : (ans?.followUpQuestions ?? []).slice(0, 3).map((q, idx) => ({
            question: q,
            intent: 'follow_up',
            isFree: idx === 0,
          }));

    if (rawItems.length === 0) return [];
    const matched = rawItems.filter((item) => matchesAppLang(item.question));
    if (matched.length >= 2) {
      return matched.slice(0, 4).map((item, idx) => ({...item, isFree: idx === 0}));
    }
    const defaults = localizedDefaults[language] ?? localizedDefaults.hinglish;
    const out: AskFollowUpItemUi[] = [...matched];
    for (const def of defaults) {
      if (out.length >= 3) break;
      if (!out.some((x) => x.question.toLowerCase() === def.question.toLowerCase())) {
        out.push(def);
      }
    }
    return out.slice(0, 4).map((item, idx) => ({...item, isFree: idx === 0}));
  }, [ans?.followUpItems, ans?.followUpQuestions, language, memberFirstName]);

  const fullReadingCards = ans?.fullReadingCards ?? [];
  const didYouMeanChips = (ans?.didYouMeanChips ?? record.didYouMeanChips ?? []).slice(0, 2);
  const closestMatched = ans?.closestQuestionMatched ?? record.closestQuestionMatched ?? null;
  const fallbackId = ans?.fallbackId ?? record.fallbackId ?? null;
  const needsExtraProfile: 'partner' | 'child' | null = ans?.needsPartnerDetails
    ? 'partner'
    : ans?.needsChildDetails
      ? 'child'
      : null;

  const directAnswerText = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(elaborate?.directAnswer || empathyLine)
  );
  const chartReadingText = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(elaborate?.chartReading || '')
  );
  const whyTimingText = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(elaborate?.whyTiming || timingAnswer)
  );
  const whatItMeansText = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(elaborate?.whatItMeansForYou || '')
  );
  const stepsList =
    elaborate?.whatToDoSteps && elaborate.whatToDoSteps.length > 0
      ? elaborate.whatToDoSteps.slice(0, 3)
      : onePracticalStep
        ? [
            {
              step: onePracticalStep,
              why: '',
            },
          ]
        : [];
  const watchOutText = normalizeOrdinalZodiacSigns(
    stripDisplayPlaceholders(elaborate?.watchOutFor || ans?.whatToWatch || '')
  );

  const chipTone = chipInfo ? getStatusColorMeta(chipInfo.status, language) : null;

  return (
    <div
      data-testid={`ask-answer-bubble-${record.id}`}
      data-clarity-mask="true"
      className="fade-slide"
      style={{
        alignSelf: 'flex-start',
        width: '100%',
        maxWidth: '100%',
        display: 'grid',
        gap: '12px',
      }}
    >
      {/* Slim tappable chart strip right under user question bubble */}
      {chartStripSummary && (
        <button
          type="button"
          data-testid="ask-chart-strip"
          onClick={onOpenChart}
          style={{
            width: '100%',
            textAlign: 'left',
            padding: '8px 13px',
            borderRadius: '14px',
            background: 'rgba(255, 255, 255, 0.055)',
            border: '1px solid rgba(242, 169, 59, 0.24)',
            color: 'var(--ns-muted)',
            fontSize: '12px',
            lineHeight: 1.4,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span style={{minWidth: 0}}>
            <span style={{color: 'var(--ns-gold)', fontWeight: 600}}>
              {chartStripPrefix}:{' '}
            </span>
            <span style={{color: 'var(--ns-ivory)'}}>{chartStripSummary}</span>
          </span>
          <span
            style={{
              flexShrink: 0,
              fontSize: '11px',
              fontWeight: 600,
              color: 'var(--ns-gold)',
            }}
          >
            {headers.viewKundli} →
          </span>
        </button>
      )}

      {/* v3 STRUCTURED ANSWER (Sections 0–8 or short form 0, 2, 7) */}
      {ans?.v3 ? (
        <div data-testid="ask-v3-answer" data-v3-form={ans.v3.form} style={{display: 'grid', gap: '12px'}}>
          {/* Section 0: Short answer + confidence chip */}
          <div
            className="ns-paper-card"
            data-testid="ask-v3-section-0"
            style={{padding: '18px 18px 16px', display: 'grid', gap: '11px'}}
          >
            <div
              data-testid="v2-ask-visual-header"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <span
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  letterSpacing: '0.11em',
                  textTransform: 'uppercase',
                  color: '#F2A93B',
                }}
              >
                {language === 'hinglish' ? 'Seedha jawaab' : v3Labels.askV3ShortAnswer}
              </span>
              <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
                <span
                  data-testid="ask-v3-confidence-chip"
                  data-confidence={ans.v3.shortAnswer.confidenceChip}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    background:
                      ans.v3.shortAnswer.confidenceChip === 'Strong'
                        ? 'rgba(79, 203, 138, 0.16)'
                        : ans.v3.shortAnswer.confidenceChip === 'Approximate'
                          ? 'rgba(229, 72, 77, 0.16)'
                          : 'rgba(240, 180, 76, 0.18)',
                    color:
                      ans.v3.shortAnswer.confidenceChip === 'Strong'
                        ? '#4FCB8A'
                        : ans.v3.shortAnswer.confidenceChip === 'Approximate'
                          ? '#FF8C90'
                          : '#F0B44C',
                    border: '1px solid rgba(255, 255, 255, 0.18)',
                  }}
                >
                  {ans.v3.shortAnswer.confidenceChip === 'Strong'
                    ? language === 'hi'
                      ? 'मज़बूत'
                      : language === 'hinglish'
                        ? 'Pakka'
                        : 'Strong'
                    : ans.v3.shortAnswer.confidenceChip === 'Approximate'
                      ? language === 'hi'
                        ? 'अनुमानित'
                        : language === 'hinglish'
                          ? 'Andaazan'
                          : 'Approximate'
                      : language === 'hi'
                        ? 'मध्यम'
                        : language === 'hinglish'
                          ? 'Theek-thaak'
                          : 'Moderate'}
                </span>
                {miniStrip?.windowRange && (
                  <span
                    data-testid="v2-ask-mini-timing-strip"
                    className="tnum"
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 600,
                      color: '#FBF5E6',
                      padding: '4px 9px',
                      borderRadius: '999px',
                      background: 'rgba(255, 255, 255, 0.1)',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                    }}
                  >
                    {miniStrip.windowRange}
                  </span>
                )}
              </div>
            </div>
            <div
              data-testid="ask-part-empathy"
              style={{
                fontFamily: 'var(--serif)',
                fontSize: '17px',
                fontWeight: 500,
                lineHeight: 1.48,
                color: '#FBF5E6',
                whiteSpace: 'pre-line',
              }}
            >
              {normalizeOrdinalZodiacSigns(stripDisplayPlaceholders(ans.v3.shortAnswer.lines))}
            </div>
          </div>

          {/* Section 1: Your real questions (full form) */}
          {ans.v3.form === 'full' && (ans.v3.realQuestions?.length ?? 0) > 0 && (
            <section
              className="ns-glass"
              data-testid="ask-v3-section-1"
              style={{padding: '15px 16px', display: 'grid', gap: '10px'}}
            >
              <div style={{fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                {language === 'hinglish' ? 'Aapke asli sawaal' : v3Labels.askV3RealQuestions}
              </div>
              <div style={{display: 'grid', gap: '8px'}}>
                {(ans.v3.realQuestions ?? []).map((rq, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: '9px 11px',
                      borderRadius: '12px',
                      background: 'rgba(255,255,255,0.04)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      display: 'grid',
                      gap: '3px',
                    }}
                  >
                    <div style={{fontSize: '13px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                      {rq.question}
                    </div>
                    <div style={{fontSize: '13.5px', lineHeight: 1.48, color: 'var(--ns-ivory)'}}>
                      {rq.answer}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Section 2: The road ahead (3-5 named phases in a clean visual timeline) */}
          {ans.v3.roadAhead.length > 0 && (
            <section
              className="ns-glass"
              data-testid="ask-v3-section-2"
              style={{padding: '16px', display: 'grid', gap: '12px'}}
            >
              <div style={{fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                {language === 'hinglish' ? 'Aage ka raasta' : v3Labels.askV3RoadAhead}
              </div>
              <div className="v3-timeline" data-testid="ask-v3-road-timeline">
                {ans.v3.roadAhead.map((phase, idx) => {
                  const meta = getStatusColorMeta(phase.status, language);
                  return (
                    <div
                      key={`${phase.phaseName}-${idx}`}
                      className="v3-timeline-item"
                      data-testid={`ask-v3-phase-${idx}`}
                    >
                      <span
                        className="v3-timeline-dot"
                        aria-hidden="true"
                        style={{background: meta.color}}
                      />
                      <div
                        style={{
                          padding: '11px 13px',
                          borderRadius: '14px',
                          background: 'rgba(255,255,255,0.045)',
                          border: '1px solid rgba(255,255,255,0.09)',
                          borderLeft: `3px solid ${meta.color}`,
                          display: 'grid',
                          gap: '5px',
                        }}
                      >
                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
                          <span style={{fontSize: '14px', fontWeight: 700, color: 'var(--ns-ivory)'}}>
                            {phase.phaseName}
                          </span>
                          <span className="tnum" style={{fontSize: '12px', fontWeight: 600, color: meta.color}}>
                            {phase.dateRange}
                          </span>
                        </div>
                        {phase.doActions && phase.doActions.length > 0 ? (
                          <div style={{fontSize: '13px', lineHeight: 1.48, color: 'var(--ns-ivory)', display: 'grid', gap: '3px'}}>
                            <strong style={{color: 'var(--ns-gold)'}}>
                              {v3Labels.askV3WhatToDo}
                            </strong>
                            <ul style={{margin: 0, paddingLeft: '16px', display: 'grid', gap: '3px'}}>
                              {phase.doActions.map((act, aIdx) => (
                                <li key={aIdx}>{act}</li>
                              ))}
                            </ul>
                          </div>
                        ) : (
                          <div style={{fontSize: '13px', lineHeight: 1.48, color: 'var(--ns-ivory)'}}>
                            <strong style={{color: 'var(--ns-gold)'}}>
                              {v3Labels.askV3WhatToDo}{' '}
                            </strong>
                            {phase.whatToDo}
                          </div>
                        )}
                        <div style={{fontSize: '12.5px', lineHeight: 1.45, color: 'var(--ns-muted)'}}>
                          <strong style={{color: '#F0B44C'}}>
                            {v3Labels.askV3WatchOut}{' '}
                          </strong>
                          {phase.whatToWatch}
                        </div>
                        {phase.chartReason && (
                          <div style={{fontSize: '12px', lineHeight: 1.42, color: 'rgba(207, 214, 234, 0.78)', fontStyle: 'italic'}}>
                            {phase.chartReason}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 3: What your chart says (OPEN by default, full form) */}
          {ans.v3.form === 'full' && ans.v3.whatChartSays && (
            <section
              className="ns-glass"
              data-testid="ask-v3-section-3"
              style={{padding: '15px 16px', display: 'grid', gap: '11px'}}
            >
              <div style={{fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                {record.forProfileId && record.forProfileId !== 'self' && record.forProfileName
                  ? (() => {
                      const memberFirst = getFirstName(record.forProfileName, record.forProfileName);
                      return language === 'hi'
                        ? `${memberFirst} की कुंडली क्या कहती है`
                        : language === 'hinglish'
                          ? `${memberFirst} ki kundli kya kehti hai`
                          : `What ${memberFirst}'s chart says`;
                    })()
                  : (language === 'hi' ? 'आपकी कुंडली क्या कहती है' : language === 'hinglish' ? 'Aapki kundli kya kehti hai' : v3Labels.askV3WhatChartSays)}
              </div>
              <div style={{display: 'grid', gap: '9px'}}>
                {ans.v3.whatChartSays.factors.map((f, idx) => (
                  <div
                    key={idx}
                    data-astro-reason={f.technicalLine}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '12px',
                      background: 'rgba(255,255,255,0.04)',
                      border: '1px solid rgba(255,255,255,0.09)',
                      display: 'grid',
                      gap: '4px',
                    }}
                  >
                    <div style={{fontSize: '12px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                      {f.technicalLine}
                    </div>
                    <div style={{fontSize: '13.5px', lineHeight: 1.48, color: 'var(--ns-ivory)'}}>
                      {f.plainTranslation}
                    </div>
                    <div style={{fontSize: '12.5px', lineHeight: 1.45, color: 'var(--ns-muted)'}}>
                      <strong style={{color: 'var(--ns-ivory)', fontWeight: 600}}>
                        {v3Labels.askV3WhyItMatters}{' '}
                      </strong>
                      {f.whyItMatters}
                    </div>
                    {f.whatThisMeansForYou && (
                      <div style={{fontSize: '12.5px', lineHeight: 1.45, color: 'rgba(247, 244, 236, 0.88)'}}>
                        {f.whatThisMeansForYou}
                      </div>
                    )}
                  </div>
                ))}
                {/* Watch-out factor in same 3-part format */}
                <div
                  data-testid="ask-v3-watchout-factor"
                  data-astro-reason={ans.v3.whatChartSays.watchOutFactor.technicalLine}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    background: 'rgba(240, 180, 76, 0.08)',
                    border: '1px solid rgba(240, 180, 76, 0.3)',
                    display: 'grid',
                    gap: '4px',
                  }}
                >
                  <div style={{fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#F0B44C'}}>
                    {language === 'hinglish' ? 'Dhyan dene wali baat' : v3Labels.askV3WatchOutFactor}
                  </div>
                  <div style={{fontSize: '12px', fontWeight: 700, color: 'var(--ns-ivory)'}}>
                    {ans.v3.whatChartSays.watchOutFactor.technicalLine}
                  </div>
                  <div style={{fontSize: '13.5px', lineHeight: 1.48, color: 'var(--ns-ivory)'}}>
                    {ans.v3.whatChartSays.watchOutFactor.plainTranslation}
                  </div>
                  <div style={{fontSize: '12.5px', lineHeight: 1.45, color: 'var(--ns-muted)'}}>
                    <strong style={{color: 'var(--ns-ivory)', fontWeight: 600}}>
                      {v3Labels.askV3WhyItMatters}{' '}
                    </strong>
                    {ans.v3.whatChartSays.watchOutFactor.whyItMatters}
                  </div>
                  {ans.v3.whatChartSays.watchOutFactor.whatThisMeansForYou && (
                    <div style={{fontSize: '12.5px', lineHeight: 1.45, color: 'rgba(247, 244, 236, 0.88)'}}>
                      {ans.v3.whatChartSays.watchOutFactor.whatThisMeansForYou}
                    </div>
                  )}
                </div>
                {/* Dasha sequence (active sub-period, main Mahadasha, next & following Mahadasha) */}
                <div
                  data-testid="ask-v3-dasha-summary"
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    background: 'rgba(255,255,255,0.035)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    display: 'grid',
                    gap: '5px',
                  }}
                >
                  <div style={{fontSize: '12.5px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                    {v3Labels.askV3ActiveSubPeriod}{' '}
                    {ans.v3.whatChartSays.dasha.mahadasha} – {ans.v3.whatChartSays.dasha.antardasha} (
                    {formatMonthYearDisplay(ans.v3.whatChartSays.dasha.startDate)} –{' '}
                    {formatMonthYearDisplay(ans.v3.whatChartSays.dasha.endDate)})
                  </div>
                  {ans.v3.whatChartSays.dasha.mahaEndDate && (
                    <div style={{fontSize: '12px', color: 'var(--ns-muted)'}}>
                      {v3Labels.askV3MainPeriod}{' '}
                      <strong style={{color: 'var(--ns-ivory)'}}>
                        {ans.v3.whatChartSays.dasha.mahadasha} Mahadasha
                      </strong>{' '}
                      ({formatMonthYearDisplay(ans.v3.whatChartSays.dasha.mahaStartDate)} –{' '}
                      {formatMonthYearDisplay(ans.v3.whatChartSays.dasha.mahaEndDate)})
                    </div>
                  )}
                  <div style={{fontSize: '13px', lineHeight: 1.48, color: 'var(--ns-ivory)'}}>
                    {ans.v3.whatChartSays.dasha.plainMeaning}
                  </div>
                  {ans.v3.whatChartSays.dasha.nextMahadasha && (
                    <div style={{fontSize: '12px', color: 'var(--ns-muted)'}}>
                      {v3Labels.askV3NextMahadasha}{' '}
                      <strong style={{color: 'var(--ns-ivory)'}}>
                        {ans.v3.whatChartSays.dasha.nextMahadasha.lord}
                      </strong>{' '}
                      ({formatMonthYearDisplay(ans.v3.whatChartSays.dasha.nextMahadasha.startDate)} –{' '}
                      {formatMonthYearDisplay(ans.v3.whatChartSays.dasha.nextMahadasha.endDate)})
                    </div>
                  )}
                  {ans.v3.whatChartSays.dasha.followingMahadasha && (
                    <div style={{fontSize: '12px', color: 'var(--ns-muted)'}}>
                      {v3Labels.askV3AfterThat}{' '}
                      <strong style={{color: 'var(--ns-ivory)'}}>
                        {ans.v3.whatChartSays.dasha.followingMahadasha.lord}
                      </strong>{' '}
                      ({formatMonthYearDisplay(ans.v3.whatChartSays.dasha.followingMahadasha.startDate)} –{' '}
                      {formatMonthYearDisplay(ans.v3.whatChartSays.dasha.followingMahadasha.endDate)})
                    </div>
                  )}
                </div>
                {ans.v3.whatChartSays.whatWouldChangeThisReading && (
                  <div
                    data-testid="ask-v3-what-would-change"
                    style={{
                      padding: '9px 12px',
                      borderRadius: '11px',
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px dashed rgba(242, 169, 59, 0.28)',
                      fontSize: '12.5px',
                      lineHeight: 1.48,
                      color: 'var(--ns-muted)',
                    }}
                  >
                    <strong style={{color: 'var(--ns-ivory)', fontWeight: 600}}>
                      {language === 'hi'
                        ? 'यह रीडिंग कब बदल सकती है: '
                        : language === 'hinglish'
                          ? 'Yeh reading kab badal sakti hai: '
                          : 'What would change this reading: '}
                    </strong>
                    {ans.v3.whatChartSays.whatWouldChangeThisReading}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Section 4: Practical steps (full form) */}
          {ans.v3.form === 'full' && (ans.v3.practicalSteps?.length ?? 0) > 0 && (
            <section
              className="ns-glass"
              data-testid="ask-v3-section-4"
              style={{padding: '15px 16px', display: 'grid', gap: '9px'}}
            >
              <div style={{fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                {language === 'hinglish' ? 'Aage kya karein' : v3Labels.askV3PracticalSteps}
              </div>
              <ol style={{margin: 0, paddingLeft: '18px', display: 'grid', gap: '8px'}}>
                {(ans.v3.practicalSteps ?? []).map((s, idx) => (
                  <li key={idx} data-astro-reason={s.chartReason} style={{fontSize: '13.5px', lineHeight: 1.5, color: 'var(--ns-ivory)'}}>
                    <span style={{fontWeight: 600}}>{s.action}</span>
                    {s.chartReason && (
                      <div style={{fontSize: '12.5px', color: 'var(--ns-muted)', marginTop: '2px'}}>
                        {s.chartReason}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* Section 5: Milestones to check (folded by default, full form) */}
          {ans.v3.form === 'full' && (ans.v3.milestones?.length ?? 0) > 0 && (
            <details
              className="ns-glass"
              data-testid="ask-v3-section-5"
              style={{padding: '13px 16px'}}
            >
              <summary
                style={{
                  cursor: 'pointer',
                  listStyle: 'none',
                  minHeight: '44px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{display: 'grid', gap: '3px', minWidth: 0}}>
                  <span style={{fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                    {language === 'hinglish' ? 'Check karne ke padaav' : v3Labels.askV3Milestones}
                  </span>
                  <span
                    data-testid="ask-v3-section-5-preview"
                    style={{fontSize: '12px', color: 'var(--ns-muted)', fontWeight: 400}}
                  >
                    {language === 'hi'
                      ? `${ans.v3.milestones?.length ?? 0} पड़ाव · देखने के लिए टैप करें`
                      : language === 'hinglish'
                        ? `${ans.v3.milestones?.length ?? 0} checkpoints · dekhne ke liye tap karein`
                        : `${ans.v3.milestones?.length ?? 0} checkpoints · tap to view`}
                  </span>
                </div>
                <span
                  data-testid="ask-v3-section-5-chevron"
                  aria-hidden="true"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: 'var(--ns-gold)',
                    flexShrink: 0,
                  }}
                >
                  <span>{language === 'hi' ? 'देखें' : language === 'hinglish' ? 'Dekhein' : 'Show'}</span>
                  <span style={{fontSize: '15px', lineHeight: 1}}>⌄</span>
                </span>
              </summary>
              <div style={{display: 'grid', gap: '7px', marginTop: '10px'}}>
                {(ans.v3.milestones ?? []).map((m, idx) => (
                  <div key={idx} style={{fontSize: '13px', lineHeight: 1.45, color: 'var(--ns-ivory)'}}>
                    <strong className="tnum" style={{color: 'var(--ns-gold)'}}>{m.monthLabel}: </strong>
                    {m.check}
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* Section 6: How sure is this (folded by default, full form) */}
          {ans.v3.form === 'full' &&
            ans.v3.howSure &&
            Boolean(
              ans.v3.howSure.birthTimeCertainty?.trim() ||
                ans.v3.howSure.whatIsApproximate?.trim() ||
                ans.v3.howSure.whatAstrologyCannotDecide?.trim()
            ) && (
            <details
              className="ns-glass"
              data-testid="ask-v3-section-6"
              style={{padding: '13px 16px'}}
            >
              <summary
                style={{
                  cursor: 'pointer',
                  listStyle: 'none',
                  minHeight: '44px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{display: 'grid', gap: '3px', minWidth: 0}}>
                  <span style={{fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                    {language === 'hinglish' ? 'Yeh kitna pakka hai' : v3Labels.askV3HowSure}
                  </span>
                  <span
                    data-testid="ask-v3-section-6-preview"
                    style={{fontSize: '12px', color: 'var(--ns-muted)', fontWeight: 400}}
                  >
                    {language === 'hi'
                      ? `${ans.v3.shortAnswer?.confidenceChip || 'मध्यम'} · सीमाएँ और जन्म-समय नोट`
                      : language === 'hinglish'
                        ? `${ans.v3.shortAnswer?.confidenceChip || 'Moderate'} · limits aur birth-time note`
                        : `${ans.v3.shortAnswer?.confidenceChip || 'Moderate'} · limits & birth-time note`}
                  </span>
                </div>
                <span
                  data-testid="ask-v3-section-6-chevron"
                  aria-hidden="true"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: 'var(--ns-gold)',
                    flexShrink: 0,
                  }}
                >
                  <span>{language === 'hi' ? 'देखें' : language === 'hinglish' ? 'Dekhein' : 'Show'}</span>
                  <span style={{fontSize: '15px', lineHeight: 1}}>⌄</span>
                </span>
              </summary>
              <div style={{display: 'grid', gap: '7px', marginTop: '10px', fontSize: '13px', lineHeight: 1.5, color: 'var(--ns-ivory)'}}>
                {ans.v3.howSure.birthTimeCertainty && (
                  <div style={{fontWeight: 600, color: 'var(--ns-gold)'}}>
                    {ans.v3.howSure.birthTimeCertainty}
                  </div>
                )}
                {ans.v3.howSure.whatIsApproximate && (
                  <div>
                    <strong style={{color: 'var(--ns-gold)', fontWeight: 600}}>
                      {v3Labels.askV3WhatsApproximate}{' '}
                    </strong>
                    {ans.v3.howSure.whatIsApproximate}
                  </div>
                )}
                {ans.v3.howSure.whatAstrologyCannotDecide && (
                  <div style={{color: 'var(--ns-muted)'}}>
                    <strong style={{color: 'var(--ns-ivory)', fontWeight: 600}}>
                      {v3Labels.askV3WhatAstrologyCannotDecide}{' '}
                    </strong>
                    {ans.v3.howSure.whatAstrologyCannotDecide}
                  </div>
                )}
              </div>
            </details>
          )}

          {/* Section 7: Overall reading */}
          {ans.v3.overallReading && (
            <section
              className="ns-glass"
              data-testid="ask-v3-section-7"
              style={{
                padding: '14px 16px',
                borderColor: 'rgba(242, 169, 59, 0.28)',
                display: 'grid',
                gap: '5px',
              }}
            >
              <div style={{fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                {language === 'hinglish' ? 'Poora nichod' : v3Labels.askV3OverallReading}
              </div>
              <div style={{fontSize: '14px', lineHeight: 1.55, color: 'var(--ns-ivory)'}}>
                {ans.v3.overallReading}
              </div>
            </section>
          )}

          {/* Section 8: Help me be more precise (tap-to-answer context questions saved to profile) */}
          {ans.v3.form === 'full' && (ans.v3.helpBeMorePrecise?.contextQuestions?.length ?? 0) > 0 && (
            <section
              className="ns-glass"
              data-testid="ask-v3-section-8"
              style={{padding: '15px 16px', display: 'grid', gap: '10px'}}
            >
              <div style={{fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.11em', textTransform: 'uppercase', color: 'var(--ns-gold)'}}>
                {language === 'hinglish' ? 'Aur sateek banane mein madad karein' : v3Labels.askV3HelpBeMorePrecise}
              </div>
              <div style={{display: 'grid', gap: '10px'}}>
                {(ans.v3.helpBeMorePrecise?.contextQuestions ?? []).map((cq) => {
                  const chosen = savedPrecisionAnswers[cq.id] ?? null;
                  return (
                    <div key={cq.id} style={{display: 'grid', gap: '6px'}}>
                      <div style={{fontSize: '13px', fontWeight: 600, color: 'var(--ns-ivory)'}}>
                        {cq.question}
                      </div>
                      <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
                        {cq.options.map((opt) => {
                          const isPicked = chosen === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              disabled={savingPrecisionId === cq.id}
                              data-testid={`ask-v3-precision-${cq.id}`}
                              onClick={async () => {
                                setSavingPrecisionId(cq.id);
                                setSavedPrecisionAnswers((prev) => ({...prev, [cq.id]: opt}));
                                if (onSaveContextAnswer) {
                                  await onSaveContextAnswer(cq.id, opt, record.forProfileId || 'self');
                                }
                                setSavingPrecisionId(null);
                              }}
                              style={{
                                minHeight: '44px',
                                padding: '8px 13px',
                                borderRadius: '999px',
                                border: isPicked
                                  ? '1.5px solid #4FCB8A'
                                  : '1px solid rgba(255,255,255,0.16)',
                                background: isPicked
                                  ? 'rgba(79, 203, 138, 0.18)'
                                  : 'rgba(255,255,255,0.05)',
                                color: isPicked ? '#4FCB8A' : 'var(--ns-ivory)',
                                fontSize: '12.5px',
                                fontWeight: isPicked ? 700 : 500,
                                cursor: 'pointer',
                              }}
                            >
                              {isPicked ? `✓ ${opt}` : opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      ) : (
        <>
      {/* SECTION 1: Seedha jawaab — Ivory paper verdict card + colour timeline */}
      <div
        className="ns-paper-card"
        data-testid="ask-verdict-paper-card"
        style={{
          padding: '18px 18px 16px',
          display: 'grid',
          gap: '12px',
        }}
      >
        <div
          data-testid="v2-ask-visual-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              letterSpacing: '0.11em',
              textTransform: 'uppercase',
              color: '#F2A93B',
            }}
          >
            {headers.directAnswer}
          </span>
          <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
            {chipInfo && chipTone && (
              <span
                data-testid="v2-ask-verdict-chip"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  background: 'rgba(255, 255, 255, 0.08)',
                  color: chipTone.color,
                  border: `1px solid ${chipTone.border}`,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '999px',
                    background: chipTone.color,
                    display: 'inline-block',
                  }}
                />
                {chipInfo.label}
              </span>
            )}
            {miniStrip?.windowRange && (
              <span
                data-testid="v2-ask-mini-timing-strip"
                className="tnum"
                style={{
                  fontSize: '11.5px',
                  fontWeight: 600,
                  color: '#FBF5E6',
                  padding: '4px 9px',
                  borderRadius: '999px',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                }}
              >
                {miniStrip.windowRange}
              </span>
            )}
          </div>
        </div>

        {/* Direct 2-line verdict */}
        {directAnswerText && (
          <div
            data-testid="ask-part-empathy"
            style={{
              fontFamily: 'var(--serif)',
              fontSize: '17px',
              fontWeight: 500,
              lineHeight: 1.48,
              color: '#FBF5E6',
              whiteSpace: 'pre-line',
            }}
          >
            {directAnswerText}
          </div>
        )}

        {/* Colour timeline (Always Good #4FCB8A / Prepare #F0B44C / Careful #E5484D) */}
        {colorTimeline.length > 0 && (
          <div
            data-testid="ask-color-timeline"
            style={{
              display: 'grid',
              gap: '7px',
              paddingTop: '10px',
              borderTop: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            {colorTimeline.map((item, idx) => {
              const meta = getStatusColorMeta(item.status, language);
              return (
                <div
                  key={`${item.windowLabel}-${idx}`}
                  data-testid={`ask-color-timeline-item-${idx}`}
                  style={{
                    display: 'grid',
                    gap: '2px',
                    padding: '8px 11px',
                    borderRadius: '12px',
                    background: 'rgba(255, 255, 255, 0.06)',
                    borderLeft: `3.5px solid ${meta.color}`,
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
                      className="tnum"
                      style={{fontSize: '12.5px', fontWeight: 700, color: '#FBF5E6'}}
                    >
                      {item.windowLabel}
                    </span>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: meta.color,
                        background: 'rgba(255, 255, 255, 0.08)',
                        padding: '2px 8px',
                        borderRadius: '999px',
                      }}
                    >
                      {item.statusLabel || meta.label}
                    </span>
                  </div>
                  {item.why && (
                    <div style={{fontSize: '12.5px', lineHeight: 1.4, color: 'rgba(251,245,230,0.78)'}}>
                      {item.why}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SECTIONS 2–6: Deep Reasoning Glass Card */}
      <div
        className="ns-glass"
        data-testid="ask-elaborate-body"
        style={{
          padding: '18px',
          display: 'grid',
          gap: '16px',
        }}
      >
        {/* 2. Aapki kundli kya keh rahi hai */}
        {chartReadingText && (
          <section data-testid="ask-section-chart-reading" style={{display: 'grid', gap: '6px'}}>
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: 'var(--ns-gold)',
              }}
            >
              {headers.chartReading}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '14.5px',
                lineHeight: 1.62,
                color: 'var(--ns-ivory)',
              }}
            >
              {chartReadingText}
            </p>
          </section>
        )}

        {/* 3. Samay kyun */}
        {whyTimingText && (
          <section
            data-testid="ask-part-timing"
            style={{
              display: 'grid',
              gap: '6px',
              paddingTop: chartReadingText ? '14px' : 0,
              borderTop: chartReadingText ? '1px solid rgba(255,255,255,0.09)' : 'none',
            }}
          >
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: 'var(--ns-gold)',
              }}
            >
              {headers.whyTiming}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '14.5px',
                lineHeight: 1.62,
                color: 'var(--ns-ivory)',
              }}
            >
              {whyTimingText}
            </p>
          </section>
        )}

        {/* 4. Aapke liye iska matlab */}
        {whatItMeansText && (
          <section
            data-testid="ask-section-meaning"
            style={{
              display: 'grid',
              gap: '6px',
              paddingTop: '14px',
              borderTop: '1px solid rgba(255,255,255,0.09)',
            }}
          >
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: 'var(--ns-gold)',
              }}
            >
              {headers.whatItMeans}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '14.5px',
                lineHeight: 1.62,
                color: 'var(--ns-ivory)',
              }}
            >
              {whatItMeansText}
            </p>
          </section>
        )}

        {/* 5. Kya karein, aur kyun (2–3 numbered steps; Claude Haiku + evidence woven as prose) */}
        {stepsList.length > 0 && (
          <section
            data-testid="ask-part-step"
            data-astro-reason="ask-step-card"
            style={{
              display: 'grid',
              gap: '10px',
              paddingTop: '14px',
              borderTop: '1px solid rgba(255,255,255,0.09)',
            }}
          >
            <div
              data-testid="ask-practical-step-label"
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: 'var(--ns-gold)',
              }}
            >
              {headers.whatToDo}
            </div>
            <ol
              style={{
                margin: 0,
                padding: 0,
                listStyle: 'none',
                display: 'grid',
                gap: '10px',
              }}
            >
              {stepsList.map((item, idx) => (
                <li
                  key={idx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '24px 1fr',
                    gap: '10px',
                    alignItems: 'start',
                  }}
                >
                  <span
                    className="tnum"
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '999px',
                      background: 'rgba(242, 169, 59, 0.16)',
                      border: '1px solid rgba(242, 169, 59, 0.45)',
                      color: 'var(--ns-gold)',
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginTop: '2px',
                    }}
                  >
                    {idx + 1}
                  </span>
                  <div style={{display: 'grid', gap: '3px'}}>
                    <div
                      style={{
                        fontSize: '14.5px',
                        fontWeight: 600,
                        lineHeight: 1.5,
                        color: 'var(--ns-ivory)',
                      }}
                    >
                      {normalizeOrdinalZodiacSigns(stripDisplayPlaceholders(item.step))}
                    </div>
                    {item.why && (
                      <div
                        style={{
                          fontSize: '13.5px',
                          lineHeight: 1.55,
                          color: 'var(--ns-muted)',
                        }}
                      >
                        {normalizeOrdinalZodiacSigns(stripDisplayPlaceholders(item.why))}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* 6. Dhyan rakhein */}
        {watchOutText && (
          <section
            data-testid="ask-section-watch-out"
            style={{
              display: 'grid',
              gap: '6px',
              padding: '12px 13px',
              borderRadius: '14px',
              background: 'rgba(244, 201, 184, 0.08)',
              border: '1px solid rgba(244, 201, 184, 0.22)',
            }}
          >
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: 'var(--ns-blush)',
              }}
            >
              {headers.watchOut}
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '13.5px',
                lineHeight: 1.55,
                color: 'var(--ns-ivory)',
              }}
            >
              {watchOutText}
            </p>
          </section>
        )}

        {/* ONE compact collapsible "Kundli aadhar" line (replaces separate support/evidence/timing boxes) */}
        <div
          style={{
            paddingTop: '10px',
            borderTop: '1px solid rgba(255,255,255,0.09)',
            display: 'grid',
            gap: '8px',
          }}
        >
          <button
            type="button"
            data-testid="ask-kundli-aadhar-toggle"
            aria-expanded={aadharOpen}
            onClick={() => setAadharOpen((v) => !v)}
            style={{
              width: '100%',
              background: 'transparent',
              border: 'none',
              padding: '4px 0',
              minHeight: '36px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              cursor: 'pointer',
              textAlign: 'left',
              color: 'var(--ns-muted)',
              fontSize: '12px',
            }}
          >
            <span style={{minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis'}}>
              <strong style={{color: 'var(--ns-gold)', fontWeight: 600}}>
                {headers.kundliAadhar}:{' '}
              </strong>
              {kundliAadhar?.summaryLine || basedOnLine}
            </span>
            <span
              aria-hidden="true"
              style={{
                color: 'var(--ns-gold)',
                flexShrink: 0,
                display: 'inline-flex',
                transform: aadharOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 160ms ease',
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </span>
          </button>

          {aadharOpen && (
            <div
              data-testid="ask-part-based-on"
              style={{
                padding: '10px 12px',
                borderRadius: '14px',
                background: 'rgba(11, 12, 40, 0.55)',
                border: '1px solid rgba(255,255,255,0.1)',
                display: 'grid',
                gap: '6px',
                fontSize: '12.5px',
                color: 'var(--ns-muted)',
              }}
            >
              {(kundliAadhar?.rows ?? []).map((row, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '92px 1fr',
                    gap: '8px',
                    lineHeight: 1.45,
                  }}
                >
                  <span style={{color: 'var(--ns-gold)', fontWeight: 600}}>{row.label}</span>
                  <span style={{color: 'var(--ns-ivory)'}}>{row.value}</span>
                </div>
              ))}
              {(!kundliAadhar || kundliAadhar.rows.length === 0) && (
                <div>
                  {basedOnLine} <PlainTermExplainer termKey="life_period" label={ui.howItWorks} />
                </div>
              )}
              <div style={{display: 'flex', gap: '12px', flexWrap: 'wrap', paddingTop: '4px'}}>
                <button
                  type="button"
                  onClick={onOpenChart}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--ns-gold)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {headers.viewKundli} →
                </button>
                <button
                  type="button"
                  onClick={onBookGuide}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--ns-blush)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {ui.askBookGuideBtn} →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
        </>
      )}

      {/* Interactive Balance Scale for choice_between questions */}
      {balanceScale && (
        <ChoiceBalanceScale scale={balanceScale} title={headers.scaleTitle} />
      )}

      {/* Medium-confidence closest-question notice */}
      {closestMatched && (
        <div
          data-testid="ask-closest-question-banner"
          style={{
            fontSize: '12px',
            color: 'var(--ns-muted)',
            background: 'rgba(255,255,255,0.05)',
            padding: '7px 11px',
            borderRadius: '10px',
            border: '1px solid rgba(255,255,255,0.1)',
          }}
        >
          Closest question I can read from your chart: &ldquo;{closestMatched}&rdquo;
        </div>
      )}

      {/* 5-card Full Kundli Reading with Go Deeper buttons */}
      {fullReadingCards.length > 0 && (
        <div
          data-testid="ask-full-reading-cards"
          style={{display: 'grid', gap: '8px'}}
        >
          {fullReadingCards.map((card) => (
            <div
              key={card.id}
              data-testid={`ask-full-reading-card-${card.id}`}
              className="ns-glass"
              style={{
                padding: '12px 14px',
                display: 'grid',
                gap: '5px',
              }}
            >
              <div style={{fontSize: '13px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                {card.title}
              </div>
              <div style={{fontSize: '13.5px', lineHeight: 1.5, color: 'var(--ns-ivory)'}}>
                {card.summary}
              </div>
              {onFollowUp && (
                <button
                  type="button"
                  onClick={() => onFollowUp(card.deeperPrompt)}
                  style={{
                    justifySelf: 'start',
                    background: 'none',
                    border: 'none',
                    padding: '4px 0',
                    color: 'var(--ns-gold)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {language === 'hi' ? 'विस्तार से जानें →' : 'Go deeper →'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Optional one-time Partner / Child Birth Details mini-form */}
      {needsExtraProfile && !extraSubmitted && onFollowUp && (
        <form
          data-testid={`ask-${needsExtraProfile}-details-form`}
          className="ns-glass"
          onSubmit={(e) => {
            e.preventDefault();
            if (!extraDob) return;
            const city = QUICK_BIRTH_CITIES[extraCityIdx] ?? QUICK_BIRTH_CITIES[0];
            const extraChart: ChartInput = {
              birthDate: extraDob,
              birthTime: extraTime.trim() ? extraTime.trim() : null,
              timeConfidence: extraTime.trim() ? 'exact' : 'unknown',
              lat: city.lat,
              lng: city.lng,
            };
            setExtraSubmitted(true);
            if (needsExtraProfile === 'partner') {
              onFollowUp(
                record.question || 'Check our 36-guna compatibility',
                {partnerChartInput: extraChart}
              );
            } else {
              onFollowUp(
                record.question || 'Suggest lucky naming letters for my baby',
                {childChartInput: extraChart}
              );
            }
          }}
          style={{
            padding: '12px 14px',
            display: 'grid',
            gap: '8px',
          }}
        >
          <div style={{fontSize: '12.5px', fontWeight: 700, color: 'var(--ns-gold)'}}>
            {needsExtraProfile === 'partner'
              ? language === 'hi'
                ? 'साथी का जन्म विवरण (वैकल्पिक — 36-गुण मिलान के लिए)'
                : 'Partner birth details (optional — for 36-guna match)'
              : language === 'hi'
                ? 'बच्चे का जन्म विवरण (नक्षत्र अक्षरों के लिए)'
                : 'Baby birth details (for Nakshatra starting syllables)'}
          </div>
          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px'}}>
            <input
              className="ns-input"
              type="date"
              required
              value={extraDob}
              onChange={(e) => setExtraDob(e.target.value)}
              aria-label="Birth date"
              style={{fontSize: '16px', minHeight: '44px', padding: '8px 10px'}}
            />
            <input
              className="ns-input"
              type="time"
              value={extraTime}
              onChange={(e) => setExtraTime(e.target.value)}
              aria-label="Birth time (optional)"
              style={{fontSize: '16px', minHeight: '44px', padding: '8px 10px'}}
            />
          </div>
          <div style={{display: 'flex', gap: '6px', alignItems: 'center'}}>
            <select
              className="ns-input"
              value={extraCityIdx}
              onChange={(e) => setExtraCityIdx(Number(e.target.value))}
              aria-label="Birth city"
              style={{flex: 1, fontSize: '16px', minHeight: '44px', padding: '8px 10px'}}
            >
              {QUICK_BIRTH_CITIES.map((c, idx) => (
                <option key={c.label} value={idx} style={{background: '#0E1030', color: '#FBF5E6'}}>
                  {c.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="ns-gold-btn"
              disabled={!extraDob}
              style={{width: 'auto', minHeight: '44px', padding: '0 16px', fontSize: '13px'}}
            >
              {needsExtraProfile === 'partner' ? 'Match' : 'Get letters'}
            </button>
          </div>
        </form>
      )}

      {/* Medium-confidence "Did you mean…" chips */}
      {didYouMeanChips.length > 0 && onFollowUp && (
        <div
          data-testid="ask-did-you-mean-chips"
          style={{display: 'grid', gap: '6px'}}
        >
          <div style={{fontSize: '11.5px', fontWeight: 600, color: 'var(--ns-muted)'}}>
            {language === 'hi' ? 'क्या आपका मतलब इनमें से था?' : 'Did you mean…'}
          </div>
          {didYouMeanChips.map((chipQ, idx) => (
            <button
              key={idx}
              type="button"
              data-testid={`ask-did-you-mean-chip-${idx}`}
              onClick={() => onFollowUp(chipQ, {fallbackId})}
              style={{
                textAlign: 'left',
                padding: '9px 12px',
                borderRadius: '12px',
                border: '1px solid rgba(255,255,255,0.14)',
                background: 'rgba(255,255,255,0.05)',
                color: 'var(--ns-ivory)',
                fontSize: '13px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>{chipQ}</span>
              <span aria-hidden="true" style={{color: 'var(--ns-gold)', fontWeight: 700}}>→</span>
            </button>
          ))}
        </div>
      )}

      {/* Aage ke sawaal — 3–4 tailored follow-up suggestions right after the answer */}
      {followUpItems.length > 0 && onFollowUp && (
        <div
          data-testid="v2-ask-followups"
          className="ns-glass"
          style={{
            padding: '14px 15px',
            display: 'grid',
            gap: '9px',
          }}
        >
          <div
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              letterSpacing: '0.11em',
              textTransform: 'uppercase',
              color: 'var(--ns-gold)',
            }}
          >
            {headers.followUpTitle}
          </div>

          <div style={{display: 'grid', gap: '7px'}}>
            {followUpItems.map((item, idx) => {
              const isFreeChip = item.isFree && idx === 0;
              const disabled = isFreeChip ? freeFollowUpBusy : false;
              return (
                <button
                  key={`${item.question}-${idx}`}
                  type="button"
                  disabled={disabled}
                  data-testid={isFreeChip ? 'ask-free-followup-chip' : `v2-ask-followup-${idx}`}
                  onClick={async () => {
                    if (isFreeChip) {
                      setFreeFollowUpBusy(true);
                      await onFreeFollowUp(record.id, item.question);
                      setFreeFollowUpBusy(false);
                    } else if (isOutOfCredits) {
                      onOpenPricing(item.question);
                    } else {
                      onFollowUp?.(item.question);
                    }
                  }}
                  style={{
                    textAlign: 'left',
                    minHeight: '46px',
                    padding: '10px 12px',
                    borderRadius: '14px',
                    border: isFreeChip
                      ? '1px solid rgba(79, 203, 138, 0.45)'
                      : '1px solid rgba(255, 255, 255, 0.13)',
                    background: isFreeChip
                      ? 'rgba(79, 203, 138, 0.1)'
                      : 'rgba(255, 255, 255, 0.045)',
                    color: 'var(--ns-ivory)',
                    fontSize: '13.5px',
                    fontWeight: 500,
                    cursor: disabled ? 'wait' : 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <span style={{lineHeight: 1.4}}>{item.question}</span>
                  <span
                    style={{
                      flexShrink: 0,
                      fontSize: '10.5px',
                      fontWeight: 700,
                      padding: '3px 8px',
                      borderRadius: '999px',
                      background: isFreeChip
                        ? 'rgba(79, 203, 138, 0.22)'
                        : 'rgba(242, 169, 59, 0.16)',
                      color: isFreeChip ? '#4FCB8A' : 'var(--ns-gold)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isFreeChip
                      ? freeFollowUpBusy
                        ? '…'
                        : headers.freeFollowUpBadge
                      : headers.paidFollowUpBadge}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Inline reply to Free follow-up (0 quota consumed) */}
          {freeFollowUpReply && (
            <div
              data-testid="ask-free-followup-reply"
              style={{
                padding: '12px 13px',
                borderRadius: '14px',
                background: 'rgba(79, 203, 138, 0.09)',
                border: '1px solid rgba(79, 203, 138, 0.3)',
                display: 'grid',
                gap: '5px',
              }}
            >
              <div
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  letterSpacing: '0.09em',
                  textTransform: 'uppercase',
                  color: '#4FCB8A',
                }}
              >
                {headers.freeReplyLabel}
              </div>
              <div style={{fontSize: '12.5px', color: 'var(--ns-muted)', fontStyle: 'italic'}}>
                “{freeFollowUpReply.question}”
              </div>
              <div style={{fontSize: '14px', lineHeight: 1.55, color: 'var(--ns-ivory)'}}>
                {freeFollowUpReply.reply}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Small soft pricing nudge — ONLY after Aage ke sawaal, ONLY on latest answer, ONLY when credits <= 1 or 0 */}
      {isLatestAssistant && shouldShowLowCreditNudge && (
        <div
          data-testid="ask-low-credit-nudge"
          className="ns-glass"
          style={{
            padding: '11px 14px',
            borderColor: 'rgba(242, 169, 59, 0.28)',
            background: 'rgba(242, 169, 59, 0.06)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{display: 'grid', gap: '2px', minWidth: 0, flex: '1 1 170px'}}>
            <span style={{fontSize: '12.5px', fontWeight: 600, color: 'var(--ns-ivory)', lineHeight: 1.35}}>
              {remainingCredits <= 0
                ? language === 'hi'
                  ? 'आगे सवाल पूछने के लिए पैक चुनें'
                  : language === 'en'
                    ? 'Out of question credits for now'
                    : 'Aage sawaal poochne ke liye credits add karein'
                : language === 'hi'
                  ? 'केवल 1 सवाल बचा है'
                  : language === 'en'
                    ? '1 question credit left'
                    : 'Sirf 1 sawaal baaki hai'}
            </span>
            <span style={{fontSize: '11.5px', color: 'var(--ns-muted)', lineHeight: 1.35}}>
              {language === 'hi'
                ? '3 सवाल ₹199 · या Plus ₹299/महीना'
                : language === 'en'
                  ? '3 questions ₹199 · or Plus ₹299/month'
                  : '3 sawaal ₹199 · ya Plus ₹299/mahina'}
            </span>
          </div>
          <button
            type="button"
            data-testid="ask-low-credit-nudge-cta"
            onClick={() => onOpenPricing()}
            style={{
              flexShrink: 0,
              minHeight: '36px',
              padding: '7px 12px',
              borderRadius: '10px',
              border: '1px solid rgba(242, 169, 59, 0.5)',
              background: 'rgba(242, 169, 59, 0.16)',
              color: 'var(--ns-gold)',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {language === 'hi'
              ? '3 सवाल ₹199 →'
              : language === 'en'
                ? '3 questions ₹199 →'
                : '3 sawaal ₹199 →'}
          </button>
        </div>
      )}

      {/* Helpful rating strip (>= 44px tap targets) */}
      <div
        className="ns-glass"
        style={{
          padding: '10px 14px',
          display: 'grid',
          gap: '8px',
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: '8px',
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <span style={{fontSize: '12px', color: 'var(--ns-muted)'}}>{ui.helpfulPrompt}</span>
          {ratingChoices.map((opt) => {
            const active = record.userRating === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                disabled={ratingBusy}
                aria-pressed={active}
                onClick={async () => {
                  setRatingBusy(true);
                  await onRate(record.id, opt.key, comment);
                  setRatingBusy(false);
                }}
                style={{
                  minHeight: '40px',
                  padding: '6px 12px',
                  borderRadius: '10px',
                  border: active
                    ? '1.5px solid var(--ns-gold)'
                    : '1px solid rgba(255,255,255,0.14)',
                  background: active ? 'rgba(242,169,59,0.16)' : 'transparent',
                  color: active ? 'var(--ns-gold)' : 'var(--ns-ivory)',
                  fontSize: '12.5px',
                  fontWeight: active ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {record.userRating && (
          <div style={{display: 'flex', gap: '6px'}}>
            <input
              className="ns-input"
              type="text"
              maxLength={200}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Optional note…"
              style={{flex: 1, fontSize: '12.5px', minHeight: '38px', padding: '6px 10px'}}
            />
            <button
              type="button"
              className="ns-gold-btn"
              disabled={ratingBusy || !comment.trim()}
              style={{width: 'auto', minHeight: '38px', padding: '0 14px', fontSize: '12px'}}
              onClick={async () => {
                if (!record.userRating) return;
                setRatingBusy(true);
                await onRate(record.id, record.userRating, comment);
                setComment('');
                setRatingBusy(false);
              }}
            >
              Save
            </button>
          </div>
        )}
      </div>

      {/* Natural post-answer astrologer session offer */}
      <div
        className="ns-glass"
        data-testid="ask-astrologer-call-offer"
        style={{
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{display: 'grid', gap: '2px', minWidth: 0, flex: '1 1 180px'}}>
          <span
            style={{
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--ns-ivory)',
              lineHeight: 1.35,
            }}
          >
            {language === 'hi'
              ? 'क्या आप किसी ज्योतिषी से इस पर विस्तार से बात करना चाहते हैं?'
              : language === 'hinglish'
                ? 'Kya aap kisi astrologer se is par baat karna chahte hain?'
                : 'Want to talk it through with an astrologer?'}
          </span>
          <span style={{fontSize: '12px', color: 'var(--ns-muted)', lineHeight: 1.35}}>
            {language === 'hi'
              ? 'आपकी कुंडली पर 30 मिनट की सीधी बातचीत (₹1,000)'
              : language === 'hinglish'
                ? 'Aapki kundli par 30 minute ka 1-on-1 session (INR 1,000)'
                : '30-minute one-on-one session on your chart (INR 1,000)'}
          </span>
        </div>
        <button
          type="button"
          data-testid="ask-astrologer-call-offer-btn"
          onClick={onBookGuide}
          style={{
            flexShrink: 0,
            minHeight: '38px',
            padding: '7px 14px',
            borderRadius: '10px',
            border: '1px solid rgba(242, 169, 59, 0.48)',
            background: 'rgba(242, 169, 59, 0.14)',
            color: 'var(--ns-gold)',
            fontSize: '12.5px',
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {language === 'hi'
            ? 'सत्र बुक करें'
            : language === 'hinglish'
              ? 'Session book karein'
              : 'Book session'}
        </button>
      </div>
    </div>
  );
};

export const AskTab: React.FC = () => {
  const {
    state,
    askQuestion,
    askSuggestedChip,
    submitFreeFollowUpQuestion,
    rateAskAnswer,
    saveAskContextAnswer,
    setTab,
    openOverlay,
    setAskDraft,
    retryLastAsk,
    showToast,
    setSelectedProfileId,
    setPostUnlockPendingAsk,
  } = useAppStore();

  const input = state.askDraft;
  const [fallbackChips, setFallbackChips] = useState<AskBankChipClient[]>([]);
  const [fallbackMoreGroups, setFallbackMoreGroups] = useState<AskBankTopicGroup[]>([]);
  const [fallbackLang, setFallbackLang] = useState<LanguageCode | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [showAllMoreIdeas, setShowAllMoreIdeas] = useState(false);
  const [showNewAnswerPill, setShowNewAnswerPill] = useState(false);
  const [composerHeight, setComposerHeight] = useState(112);
  const [loaderStepIdx, setLoaderStepIdx] = useState(0);

  const threadRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const latestTurnStartRef = useRef<HTMLDivElement | null>(null);
  const scrolledTurnKeyRef = useRef<string | null>(null);
  const prevProfileIdRef = useRef<string>(state.selectedProfileId || 'self');
  const autoSubmittedPendingRef = useRef<string | null>(null);

  const ui = getUiStrings(state.language);
  const serverAskState = state.askState;
  const activeProfileId = state.selectedProfileId || 'self';
  const familyMembers = state.familyOverview?.members ?? [];
  const activeMember = useMemo(
    () => (isMemberProfileId(activeProfileId) ? familyMembers.find((m) => m.id === activeProfileId) ?? null : null),
    [activeProfileId, familyMembers]
  );
  const activeMemberFirstName = activeMember?.name?.trim().split(/\s+/)[0] || null;
  const isViewingMember = isMemberProfileId(activeProfileId);
  const isViewingCouple = isCoupleProfileId(activeProfileId);
  const activeArea = state.activeHomeTab || state.primaryFocus || 'dharma';
  const activeAreaLabel = getPillarLabel(activeArea, state.language);
  const areaSuggestedPack = state.suggestedQuestionsByArea[activeArea] ?? null;

  const creditStatus = useMemo(
    () =>
      getAskCreditStatus({
        billingState: state.billingCatalog?.state ?? null,
        serverRemainingToday: serverAskState?.remainingToday ?? null,
      }),
    [state.billingCatalog?.state, serverAskState?.remainingToday]
  );

  // Auto-submit the landing / onboarding first question as soon as user enters Ask tab
  useEffect(() => {
    const q = state.pendingAskQuestion?.trim();
    if (
      state.tab !== 'ask' ||
      !q ||
      state.ask.thinking ||
      !state.uid ||
      !state.onboardingCompleted ||
      autoSubmittedPendingRef.current === q
    ) {
      return;
    }
    autoSubmittedPendingRef.current = q;
    try {
      window.sessionStorage.removeItem(LANDING_Q_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    void askQuestion(q, 0, 'typed', {
      forProfileId: state.pendingAskProfileId || activeProfileId,
    });
  }, [
    state.tab,
    state.pendingAskQuestion,
    state.pendingAskProfileId,
    state.ask.thinking,
    state.uid,
    state.onboardingCompleted,
    activeProfileId,
    askQuestion,
  ]);

  const prioritizedEmptyPrompts = useMemo(() => {
    // When asking for a family member or couple, NEVER leak owner's openLoops or owner's intake prompts!
    if (isViewingMember && activeMemberFirstName) {
      if (state.language === 'hi') {
        return [
          `${activeMemberFirstName} के लिए कौन सा करियर या बिज़नेस सेक्टर सबसे अनुकूल है?`,
          `${activeMemberFirstName} के लिए अगला अच्छा समय कब शुरू होगा?`,
          `${activeMemberFirstName} की कुंडली की सबसे बड़ी ताकत क्या है?`,
        ];
      }
      if (state.language === 'en') {
        return [
          `Which career or business sectors fit ${activeMemberFirstName}'s chart best?`,
          `When is ${activeMemberFirstName}'s next strong timing window?`,
          `What are the biggest strengths in ${activeMemberFirstName}'s birth chart?`,
        ];
      }
      return [
        `${activeMemberFirstName} ke liye kaunsa career ya business sector sabse achha rahega?`,
        `${activeMemberFirstName} ke liye agla achha samay kab khulega?`,
        `${activeMemberFirstName} ki kundli ki sabse badi strength kya hai?`,
      ];
    }
    if (isViewingCouple) {
      if (state.language === 'hi') {
        return [
          'हम दोनों के बीच सबसे बड़ी ताकत और ध्यान रखने की बात क्या है?',
          'आने वाले महीनों में हम दोनों के लिए साथ में बड़े निर्णय का सबसे अच्छा समय कब है?',
          'आपसी समझ और तालमेल को और मज़बूत कैसे करें?',
        ];
      }
      if (state.language === 'en') {
        return [
          'What are our biggest strengths and watch points together?',
          'When is our next supportive window for a big shared decision?',
          'How can we deepen harmony and communication right now?',
        ];
      }
      return [
        'Hum dono ke beech sabse badi strength aur dhyan rakhne ki baat kya hai?',
        'Agle kuch mahinon mein hum dono ke liye big decision ka achha samay kab hai?',
        'Rishte mein samajh aur taalmel aur strong kaise karein?',
      ];
    }

    const openLoops = (state.roomsBundle?.openLoops ?? []).filter((l) => l.status === 'open');
    const bestGoodDay = (
      state.roomsBundle?.fourteenDayStrip ??
      state.roomsBundle?.weekStrip ??
      []
    ).find((d) => d.level === 'good');
    const fromLoops = buildLoopDerivedPrompts({
      openLoops,
      area: activeArea,
      bestWindowDateShort: bestGoodDay?.dateShort ?? null,
      language: state.language,
      maxCount: 3,
    });
    const fromIntake =
      areaSuggestedPack && areaSuggestedPack.language === state.language
        ? areaSuggestedPack.questions ?? []
        : [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const q of [...fromLoops, ...fromIntake]) {
      const clean = (q || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= 3) break;
    }
    return out;
  }, [
    isViewingMember,
    isViewingCouple,
    activeMemberFirstName,
    state.roomsBundle?.openLoops,
    state.roomsBundle?.fourteenDayStrip,
    state.roomsBundle?.weekStrip,
    activeArea,
    state.language,
    areaSuggestedPack,
  ]);

  const serverChipsMatchLang =
    Boolean(serverAskState?.askBankChips?.length) &&
    (!fallbackLang || fallbackLang === state.language);

  useEffect(() => {
    let active = true;
    api
      .getAsk(state.sit, {
        language: state.language,
        dob: state.dob || undefined,
        userStatus: state.summary?.userStatus || undefined,
      })
      .then((res) => {
        if (!active) return;
        setFallbackChips(res.askBankChips ?? []);
        setFallbackMoreGroups(res.moreByTopic ?? []);
        setFallbackLang(state.language);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [state.sit, state.language, state.dob, state.summary?.userStatus]);

  const askBankChips: AskBankChipClient[] =
    fallbackLang === state.language && fallbackChips.length > 0
      ? fallbackChips
      : serverChipsMatchLang && serverAskState?.askBankChips
        ? serverAskState.askBankChips
        : fallbackChips;

  const moreTopicGroups: AskBankTopicGroup[] =
    fallbackLang === state.language && fallbackMoreGroups.length > 0
      ? fallbackMoreGroups
      : serverAskState?.moreByTopic && serverAskState.moreByTopic.length > 0
        ? serverAskState.moreByTopic
        : fallbackMoreGroups;

  const filteredMoreChips = useMemo(() => {
    const allowedTopics = new Set(AREA_TO_MORE_TOPICS[activeArea] ?? ['career', 'timing']);
    const ageBand = serverAskState?.ageBand ?? '';
    const isOlderOrExperienced =
      ageBand === '25-34' ||
      ageBand === '35-44' ||
      ageBand === '45+' ||
      (state.ctx.career?.[1] ?? 0) >= 1 ||
      Boolean(state.dob && Number(state.dob.slice(0, 4)) <= new Date().getFullYear() - 25);
    const mentionedDivorceOrRemarriage = /\b(divorce|remarr|second marriage|separated)\b/i.test(
      `${state.note} ${Object.values(state.intakeAnswers ?? {}).join(' ')}`
    );

    const isRelevantChip = (chip: AskBankChipClient): boolean => {
      const txt = chip.text.toLowerCase();
      if (isOlderOrExperienced && /\b(first job|fresher|campus placement|college exam)\b/i.test(txt)) {
        return false;
      }
      if (!mentionedDivorceOrRemarriage && /\b(second marriage|remarriage)\b/i.test(txt)) {
        return false;
      }
      return true;
    };

    const prioritized: AskBankChipClient[] = [];
    const secondary: AskBankChipClient[] = [];
    for (const grp of moreTopicGroups) {
      for (const chip of grp.chips) {
        if (!isRelevantChip(chip)) continue;
        if (allowedTopics.has(grp.topic)) {
          prioritized.push(chip);
        } else {
          secondary.push(chip);
        }
      }
    }
    return [...prioritized, ...secondary];
  }, [moreTopicGroups, activeArea, serverAskState?.ageBand, state.ctx.career, state.dob, state.note, state.intakeAnswers]);

  const visibleMoreChips = showAllMoreIdeas
    ? filteredMoreChips
    : filteredMoreChips.slice(0, 6);

  // Strictly filter Ask thread by selected profile ("You", each member, "Us two")
  const pendingMatchesProfile = useMemo(() => {
    if (!state.pendingAskProfileId) return activeProfileId === 'self';
    if (isCoupleProfileId(activeProfileId)) return isCoupleProfileId(state.pendingAskProfileId);
    return state.pendingAskProfileId === activeProfileId;
  }, [state.pendingAskProfileId, activeProfileId]);

  const messages = useMemo(() => {
    const filteredHistory = filterAsksForProfile(serverAskState?.history ?? [], activeProfileId);
    const filteredActiveRecord = filterAskRecordForProfile(state.askCurrentRecord, activeProfileId);
    return buildAskChatMessages({
      history: filteredHistory,
      activeRecord: filteredActiveRecord,
      pendingQuestion: pendingMatchesProfile ? state.pendingAskQuestion : null,
      asking: pendingMatchesProfile ? state.ask.thinking : false,
    });
  }, [
    serverAskState?.history,
    state.askCurrentRecord,
    state.pendingAskQuestion,
    state.ask.thinking,
    activeProfileId,
    pendingMatchesProfile,
  ]);

  const headerArea = useMemo(
    () =>
      resolveAskHeaderArea({
        messages,
        activeHomeTab: state.activeHomeTab,
        primaryFocus: state.primaryFocus,
      }),
    [messages, state.activeHomeTab, state.primaryFocus]
  );
  const headerAreaLabel = headerArea ? getPillarLabel(headerArea, state.language) : null;

  const composerChips = useMemo(
    () =>
      resolveComposerSuggestionChips({
        messages,
        activeArea,
        headerArea,
        isViewingMember,
        isViewingCouple,
        activeMemberFirstName,
        language: state.language,
        prioritizedEmptyPrompts,
        askBankChips,
      }),
    [
      messages,
      activeArea,
      headerArea,
      isViewingMember,
      isViewingCouple,
      activeMemberFirstName,
      state.language,
      prioritizedEmptyPrompts,
      askBankChips,
    ]
  );

  const lastUserMsgIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') return i;
    }
    return -1;
  }, [messages]);

  const lastAssistantMsgId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  }, [messages]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        setComposerHeight((prev) => (prev === h ? prev : h));
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [messages.length, askBankChips.length, state.ask.thinking]);

  const scrollToTurnStart = (behavior: ScrollBehavior = 'smooth') => {
    if (latestTurnStartRef.current && typeof latestTurnStartRef.current.scrollIntoView === 'function') {
      latestTurnStartRef.current.scrollIntoView({behavior, block: 'start'});
    }
    setShowNewAnswerPill(false);
  };

  useEffect(() => {
    const threadEl = threadRef.current;
    const viewEl = threadEl?.closest('.view') as HTMLElement | null;
    if (!viewEl) return;
    const onViewScroll = () => {
      const atBottom = isNearThreadBottom(
        viewEl.scrollTop,
        viewEl.clientHeight,
        viewEl.scrollHeight,
        composerHeight + 96
      );
      if (atBottom) {
        setShowNewAnswerPill(false);
      }
    };
    viewEl.addEventListener('scroll', onViewScroll, {passive: true});
    return () => viewEl.removeEventListener('scroll', onViewScroll);
  }, [composerHeight]);

  // Orbiting-rings 4-phrase loader cycle
  useEffect(() => {
    if (!state.ask.thinking) {
      setLoaderStepIdx(0);
      return;
    }
    setLoaderStepIdx(0);
    const id = window.setInterval(() => {
      setLoaderStepIdx((prev) => (prev + 1) % 4);
    }, 2200);
    return () => window.clearInterval(id);
  }, [state.ask.thinking]);

  const loaderPhrases = LOADER_PHRASES[state.language] ?? LOADER_PHRASES.hinglish;
  const activeLoaderPhrase = loaderPhrases[loaderStepIdx] ?? loaderPhrases[0];

  // Scroll ONCE to the TOP of the new question/answer turn when submitted — NEVER auto-scroll again while/after streaming!
  useEffect(() => {
    if (pendingMatchesProfile && state.ask.thinking && state.pendingAskQuestion) {
      const turnKey = `${activeProfileId}::${state.pendingAskQuestion}`;
      if (scrolledTurnKeyRef.current !== turnKey) {
        scrolledTurnKeyRef.current = turnKey;
        const raf = window.requestAnimationFrame(() => scrollToTurnStart('smooth'));
        return () => window.cancelAnimationFrame(raf);
      }
    }
  }, [activeProfileId, pendingMatchesProfile, state.ask.thinking, state.pendingAskQuestion]);

  // When switching profiles, reset scroll cleanly to top of latest turn (or empty state) without jumping to bottom
  useEffect(() => {
    if (prevProfileIdRef.current !== activeProfileId) {
      prevProfileIdRef.current = activeProfileId;
      scrolledTurnKeyRef.current = null;
      const raf = window.requestAnimationFrame(() => {
        if (latestTurnStartRef.current && typeof latestTurnStartRef.current.scrollIntoView === 'function') {
          latestTurnStartRef.current.scrollIntoView({behavior: 'auto', block: 'start'});
        } else if (threadRef.current) {
          threadRef.current.scrollTop = 0;
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [activeProfileId]);

  const handleThreadScroll = () => {
    const el = threadRef.current;
    if (!el) return;
    const atBottom = isNearThreadBottom(
      el.scrollTop,
      el.clientHeight,
      el.scrollHeight,
      composerHeight + 96
    );
    if (atBottom && showNewAnswerPill) {
      setShowNewAnswerPill(false);
    }
  };

  // Auto-close overflow menu & More Ideas drawer on navigation or profile switch
  useEffect(() => {
    setHeaderMenuOpen(false);
    setMoreOpen(false);
  }, [state.tab, state.overlay, state.screen, activeProfileId]);

  const handleSend = () => {
    const q = input.trim();
    if (!q || state.ask.thinking) return;
    setAskDraft('');
    setHeaderMenuOpen(false);
    setMoreOpen(false);
    scrolledTurnKeyRef.current = null;
    void askQuestion(q, 0, 'typed', {forProfileId: activeProfileId});
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const el = threadRef.current;
        if (el) {
          el.scrollTo({top: el.scrollHeight, behavior: 'smooth'});
        }
      });
    }
  };

  const handleChipTap = (chip: AskBankChipClient, source: 'suggested' | 'more_sheet') => {
    if (state.ask.thinking) return;
    setMoreOpen(false);
    scrolledTurnKeyRef.current = null;
    void askSuggestedChip(chip, source);
  };

  const isCapReached = Boolean(state.askCapMessage);
  const isQuotaBlocked = Boolean(state.askQuotaExceeded && state.askQuotaMessage);
  const activeProfileRecord = filterAskRecordForProfile(state.askCurrentRecord, activeProfileId);
  const isActiveSafetyReply = Boolean(
    activeProfileRecord &&
      (Boolean(activeProfileRecord.safetyResponse) ||
        Boolean(activeProfileRecord.safetyKind) ||
        Boolean(activeProfileRecord.answer?.safetyResponse) ||
        Boolean(activeProfileRecord.answer?.safetyKind))
  );

  return (
    <div
      data-testid="ask-chat-thread-root"
      className="ask-shell"
    >
      {/* Compact Single-Row Top Header */}
      <div
        data-testid="ask-compact-header"
        style={{
          padding: '8px 14px',
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          position: 'relative',
          zIndex: 30,
          flexShrink: 0,
          background: 'rgba(11, 12, 40, 0.78)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'nowrap',
            minWidth: 0,
          }}
        >
          <div style={{display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1}}>
            <h1
              style={{
                margin: 0,
                fontFamily: 'var(--serif)',
                fontSize: '20px',
                fontWeight: 400,
                color: 'var(--ns-ivory)',
                lineHeight: 1.15,
                whiteSpace: 'nowrap',
              }}
            >
              {ui.tabAsk || 'Ask'}
            </h1>
            {headerArea && headerAreaLabel && (
              <span
                className="v2-area-badge"
                data-testid="v2-non-tappable-area-badge"
                aria-label={`${ui.askingAbout}: ${headerAreaLabel}`}
                style={{
                  background: 'rgba(242,169,59,0.14)',
                  border: '1px solid rgba(242,169,59,0.34)',
                  color: 'var(--ns-gold)',
                  fontSize: '11px',
                  padding: '3px 8px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '132px',
                }}
              >
                <AreaIcon area={headerArea} size={12} />
                <span style={{overflow: 'hidden', textOverflow: 'ellipsis'}}>{headerAreaLabel}</span>
              </span>
            )}
          </div>

          <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0}}>
            {state.uid && (() => {
              const isOnFreeQuestion =
                !creditStatus.isSubscribed &&
                (state.billingCatalog?.state.questionCredits ?? 0) === 0 &&
                !state.billingCatalog?.state.freeFirstQuestionUsed &&
                creditStatus.remainingCredits === 1;
              const quotaLabel = isOnFreeQuestion
                ? state.language === 'hi'
                  ? '1 मुफ़्त सवाल'
                  : state.language === 'hinglish'
                    ? '1 free sawaal'
                    : '1 free question'
                : formatAskCreditsLeft(creditStatus.remainingCredits, state.language);
              return (
                <button
                  type="button"
                  data-testid="ask-remaining-count"
                  className="ask-quota-pill tnum"
                  onClick={() => openOverlay('plans')}
                  aria-label={quotaLabel}
                  style={{
                    background:
                      creditStatus.remainingCredits <= 1
                        ? 'rgba(242,169,59,0.16)'
                        : 'rgba(255,255,255,0.08)',
                    border:
                      creditStatus.remainingCredits <= 1
                        ? '1px solid rgba(242,169,59,0.42)'
                        : '1px solid rgba(255,255,255,0.14)',
                    color:
                      creditStatus.remainingCredits <= 1 ? 'var(--ns-gold)' : 'var(--ns-ivory)',
                    padding: '8px 11px',
                    minHeight: '44px',
                    fontSize: '12px',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                  }}
                >
                  {quotaLabel}
                </button>
              );
            })()}
            <button
              type="button"
              data-testid="ask-header-menu-btn"
              aria-label={state.language === 'hi' ? 'और विकल्प' : 'More options'}
              aria-expanded={headerMenuOpen}
              onClick={() => setHeaderMenuOpen((v) => !v)}
              style={{
                width: '44px',
                height: '44px',
                minWidth: '44px',
                minHeight: '44px',
                borderRadius: '999px',
                border: '1px solid rgba(255,255,255,0.18)',
                background: headerMenuOpen ? 'rgba(242,169,59,0.2)' : 'rgba(255,255,255,0.07)',
                color: headerMenuOpen ? 'var(--ns-gold)' : 'var(--ns-ivory)',
                fontSize: '18px',
                lineHeight: 1,
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              ⋯
            </button>
            <button
              type="button"
              className="v3-avatar-chip"
              data-testid="ask-avatar-btn"
              aria-label={state.language === 'hi' ? 'प्रोफ़ाइल खोलें' : 'Open profile'}
              onClick={() => setTab('more')}
            >
              {((state.name || 'D').trim().split(/\s+/).map((p) => p[0]).join('') || 'D').slice(0, 2).toUpperCase()}
            </button>
          </div>
        </div>

        {/* Compact overflow menu for Sort my thoughts & Aur sawaal */}
        {headerMenuOpen && (
          <div
            data-testid="ask-header-menu"
            role="menu"
            style={{
              position: 'absolute',
              right: '14px',
              top: 'calc(100% + 6px)',
              minWidth: '196px',
              background: '#141B33',
              border: '1px solid rgba(242,169,59,0.34)',
              borderRadius: '14px',
              boxShadow: '0 14px 36px rgba(4,6,20,0.72)',
              padding: '6px',
              display: 'grid',
              gap: '4px',
              zIndex: 60,
            }}
          >
            <button
              type="button"
              role="menuitem"
              data-testid="ask-sort-thoughts-btn"
              onClick={() => {
                setHeaderMenuOpen(false);
                openOverlay('brain_dump');
              }}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '10px 12px',
                borderRadius: '10px',
                border: 0,
                background: 'transparent',
                color: 'var(--ns-ivory)',
                fontSize: '13px',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              {state.language === 'hi' ? 'विचार क्रमबद्ध करें' : 'Sort my thoughts'}
            </button>
            {!isActiveSafetyReply && filteredMoreChips.length > 0 && (
              <button
                type="button"
                role="menuitem"
                data-testid="ask-more-ideas-btn"
                onClick={() => {
                  setHeaderMenuOpen(false);
                  setMoreOpen((v) => !v);
                  setShowAllMoreIdeas(false);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: 0,
                  background: 'transparent',
                  color: 'var(--ns-ivory)',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                {moreOpen ? ui.closeIdeas : ui.moreIdeas}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Expandable More Ideas Drawer */}
      {!isActiveSafetyReply && moreOpen && visibleMoreChips.length > 0 && (
        <div
          data-testid="ask-more-ideas-drawer"
          className="ns-glass"
          style={{
            margin: '10px 16px 0',
            padding: '12px',
            display: 'grid',
            gap: '8px',
            maxHeight: '260px',
            maxWidth: 'calc(100% - 32px)',
            boxSizing: 'border-box',
            overflowY: 'auto',
            overflowX: 'hidden',
          }}
        >
          <div
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'var(--ns-gold)',
            }}
          >
            {activeAreaLabel} · {ui.moreIdeas}
          </div>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px', maxWidth: '100%'}}>
            {visibleMoreChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                className="chip"
                data-testid="more-idea-chip"
                disabled={state.ask.thinking}
                onClick={() => handleChipTap(chip, 'more_sheet')}
                style={{
                  cursor: 'pointer',
                  minHeight: '44px',
                  textAlign: 'left',
                  maxWidth: '100%',
                  whiteSpace: 'normal',
                  overflowWrap: 'anywhere',
                  background: 'rgba(255,255,255,0.07)',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: 'var(--ns-ivory)',
                }}
              >
                {chip.text}
              </button>
            ))}
          </div>
          {!showAllMoreIdeas && filteredMoreChips.length > 6 && (
            <button
              type="button"
              data-testid="more-ideas-show-more-btn"
              onClick={() => setShowAllMoreIdeas(true)}
              style={{
                justifySelf: 'start',
                background: 'none',
                border: 'none',
                color: 'var(--ns-gold)',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                minHeight: '44px',
              }}
            >
              {ui.showMore} ({filteredMoreChips.length - 6})
            </button>
          )}
        </div>
      )}

      {/* Chronological Chat Thread */}
      <div
        ref={threadRef}
        onScroll={handleThreadScroll}
        data-testid="ask-chat-scroll-area"
        className="ask-thread"
      >
        {messages.length === 0 ? (
          <div
            className="ns-glass"
            data-testid="ask-empty-state"
            style={{
              marginTop: '12px',
              padding: '20px 18px',
              display: 'grid',
              gap: '12px',
            }}
          >
            <div
              style={{
                fontFamily: 'var(--serif)',
                fontSize: '20px',
                color: 'var(--ns-ivory)',
                lineHeight: 1.35,
              }}
            >
              {ui.askEmptyTitle}
            </div>
            <p style={{margin: 0, fontSize: '13.5px', color: 'var(--ns-muted)', lineHeight: 1.5}}>
              {ui.askEmptySub}
            </p>
            {areaSuggestedPack?.contextLine && (
              <div style={{fontSize: '12px', color: 'var(--ns-gold)'}}>
                {areaSuggestedPack.contextLine}
              </div>
            )}
            <div style={{display: 'grid', gap: '8px', marginTop: '4px'}} data-testid="ask-starter-prompts">
              {(prioritizedEmptyPrompts.length > 0
                ? prioritizedEmptyPrompts.slice(0, 3).map((qText, idx) => (
                    <button
                      key={`area-q-${idx}`}
                      type="button"
                      data-testid={`ask-starter-prompt-${idx}`}
                      disabled={state.ask.thinking}
                      onClick={() => {
                        scrolledTurnKeyRef.current = null;
                        void askQuestion(qText, idx, 'chip', {forProfileId: activeProfileId});
                      }}
                      style={{
                        minHeight: '46px',
                        padding: '10px 14px',
                        borderRadius: '14px',
                        border: '1px solid rgba(255,255,255,0.14)',
                        background: 'rgba(255,255,255,0.055)',
                        color: 'var(--ns-ivory)',
                        fontSize: '14px',
                        textAlign: 'left',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <span>{qText}</span>
                      <span style={{color: 'var(--ns-gold)', fontSize: '14px'}}>→</span>
                    </button>
                  ))
                : askBankChips.slice(0, 3).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={state.ask.thinking}
                      onClick={() => handleChipTap(chip, 'suggested')}
                      style={{
                        minHeight: '46px',
                        padding: '10px 14px',
                        borderRadius: '14px',
                        border: '1px solid rgba(255,255,255,0.14)',
                        background: 'rgba(255,255,255,0.055)',
                        color: 'var(--ns-ivory)',
                        fontSize: '14px',
                        textAlign: 'left',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <span>{chip.text}</span>
                      <span style={{color: 'var(--ns-gold)', fontSize: '14px'}}>→</span>
                    </button>
                  )))}
            </div>

            {/* "Too much on your mind? Sort my thoughts" card */}
            <button
              type="button"
              data-testid="ask-sort-thoughts-card"
              onClick={() => openOverlay('brain_dump')}
              style={{
                marginTop: '4px',
                minHeight: '54px',
                padding: '13px 15px',
                borderRadius: '16px',
                border: '1px solid rgba(242,169,59,0.34)',
                background: 'rgba(242,169,59,0.09)',
                color: 'var(--ns-ivory)',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div style={{display: 'grid', gap: '2px'}}>
                <span style={{fontSize: '14px', fontWeight: 700, color: '#FBF5E6'}}>
                  {state.language === 'hi'
                    ? 'मन में बहुत कुछ चल रहा है? विचार क्रमबद्ध करें'
                    : state.language === 'hinglish'
                      ? 'Dimag mein bahut kuch hai? Sort my thoughts'
                      : 'Too much on your mind? Sort my thoughts'}
                </span>
                <span style={{fontSize: '12.5px', color: 'var(--ns-muted)'}}>
                  {state.language === 'hi'
                    ? 'सब लिख दें — हम उन्हें 4 साफ हिस्सों में बाँट देंगे।'
                    : state.language === 'hinglish'
                      ? 'Sab likh dijiye — hum 4 saaf hisson mein baant denge.'
                      : 'Write it all out — we sort it into 4 calm piles.'}
                </span>
              </div>
              <span style={{color: 'var(--ns-gold)', fontSize: '16px', flexShrink: 0}}>→</span>
            </button>
          </div>
        ) : (
          messages.map((msg, msgIdx) => {
            if (msg.role === 'user') {
              return (
                <div
                  key={msg.id}
                  ref={msgIdx === lastUserMsgIndex ? latestTurnStartRef : undefined}
                  data-testid="ask-user-bubble"
                  data-clarity-mask="true"
                  style={{
                    alignSelf: 'flex-end',
                    maxWidth: '86%',
                    scrollMarginTop: '12px',
                    background: 'linear-gradient(135deg, rgba(242,169,59,0.22), rgba(232,146,58,0.16))',
                    border: '1px solid rgba(242,169,59,0.42)',
                    color: 'var(--ns-ivory)',
                    padding: '11px 15px',
                    borderRadius: '18px 18px 6px 18px',
                    fontSize: '14.5px',
                    lineHeight: 1.48,
                  }}
                >
                  {msg.text}
                </div>
              );
            }

            if (msg.role === 'thinking') {
              const stream = state.askStreamingSections;
              const hasStreamingContent = Boolean(
                stream &&
                  (stream.empathyLine ||
                    stream.timingAnswer ||
                    stream.chartReading ||
                    stream.whyTiming ||
                    stream.whatItMeansForYou ||
                    stream.watchOutFor)
              );

              if (hasStreamingContent && stream) {
                const isHi = state.language === 'hi';
                return (
                  <div
                    key={msg.id}
                    role="status"
                    aria-live="polite"
                    data-testid="ask-streaming-card"
                    data-clarity-mask="true"
                    className="ns-glass fade-slide"
                    style={{
                      padding: '16px',
                      display: 'grid',
                      gap: '12px',
                      borderColor: 'rgba(242,169,59,0.34)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          letterSpacing: '0.09em',
                          textTransform: 'uppercase',
                          color: 'var(--ns-gold)',
                        }}
                      >
                        {isHi ? 'संक्षिप्त उत्तर' : state.language === 'hinglish' ? 'Seedha jawaab' : 'Short answer'}
                      </span>
                      <span
                        style={{
                          fontSize: '11px',
                          color: 'var(--ns-muted)',
                        }}
                      >
                        {isHi ? 'लिख रहे हैं…' : state.language === 'hinglish' ? 'Likha ja raha hai…' : 'Reading live…'}
                      </span>
                    </div>
                    {(stream.empathyLine || stream.timingAnswer) && (
                      <div
                        style={{
                          fontFamily: 'var(--serif)',
                          fontSize: '16.5px',
                          lineHeight: 1.5,
                          color: 'var(--ns-ivory)',
                        }}
                      >
                        {[stream.empathyLine, stream.timingAnswer].filter(Boolean).join(' ')}
                      </div>
                    )}
                    {stream.chartReading && (
                      <div style={{display: 'grid', gap: '4px'}}>
                        <div style={{fontSize: '11px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                          {getSectionHeaders(state.language, activeMemberFirstName).chartReading}
                        </div>
                        <div style={{fontSize: '13.5px', lineHeight: 1.55, color: 'var(--ns-ivory)'}}>
                          {stream.chartReading}
                        </div>
                      </div>
                    )}
                    {stream.whyTiming && (
                      <div style={{display: 'grid', gap: '4px'}}>
                        <div style={{fontSize: '11px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                          {isHi ? 'समय क्यों' : state.language === 'en' ? 'Why this timing' : 'Samay kyun'}
                        </div>
                        <div style={{fontSize: '13.5px', lineHeight: 1.55, color: 'var(--ns-ivory)'}}>
                          {stream.whyTiming}
                        </div>
                      </div>
                    )}
                    {stream.whatItMeansForYou && (
                      <div style={{display: 'grid', gap: '4px'}}>
                        <div style={{fontSize: '11px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                          {getSectionHeaders(state.language, activeMemberFirstName).whatItMeans}
                        </div>
                        <div style={{fontSize: '13.5px', lineHeight: 1.55, color: 'var(--ns-ivory)'}}>
                          {stream.whatItMeansForYou}
                        </div>
                      </div>
                    )}
                    {stream.watchOutFor && (
                      <div style={{display: 'grid', gap: '4px'}}>
                        <div style={{fontSize: '11px', fontWeight: 700, color: 'var(--ns-gold)'}}>
                          {isHi ? 'ध्यान रखें' : state.language === 'en' ? 'Watch out' : 'Dhyan rakhein'}
                        </div>
                        <div style={{fontSize: '13.5px', lineHeight: 1.55, color: 'var(--ns-muted)'}}>
                          {stream.watchOutFor}
                        </div>
                      </div>
                    )}
                    <div className="v3-shimmer" style={{height: '10px', width: '64%'}} aria-hidden="true" />
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  role="status"
                  aria-live="polite"
                  data-testid="ask-thinking-indicator"
                  className="ns-glass fade-slide"
                  style={{
                    padding: '22px 18px',
                    display: 'grid',
                    justifyItems: 'center',
                    gap: '14px',
                    textAlign: 'center',
                  }}
                >
                  {/* Orbiting rings animation */}
                  <div
                    className="ns-ask-loader-orbit"
                    aria-hidden="true"
                    style={{
                      position: 'relative',
                      width: '68px',
                      height: '68px',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <svg width="68" height="68" viewBox="0 0 68 68" fill="none">
                      <circle
                        cx="34"
                        cy="34"
                        r="30"
                        stroke="rgba(242,169,59,0.34)"
                        strokeWidth="1.2"
                        strokeDasharray="6 4"
                      />
                      <circle
                        cx="34"
                        cy="34"
                        r="20"
                        stroke="rgba(251,245,230,0.45)"
                        strokeWidth="1.1"
                      />
                      <circle cx="34" cy="4" r="3.2" fill="#F2A93B" />
                      <circle cx="54" cy="34" r="2.4" fill="#F4C9B8" />
                      <path
                        d="M34 25 L36.4 31.6 L43 34 L36.4 36.4 L34 43 L31.6 36.4 L25 34 L31.6 31.6 Z"
                        fill="#F2A93B"
                      />
                    </svg>
                  </div>
                  <div style={{display: 'grid', gap: '4px'}}>
                    <div
                      data-testid="ask-thinking-stage"
                      style={{
                        fontFamily: 'var(--serif)',
                        fontSize: '16.5px',
                        color: 'var(--ns-ivory)',
                      }}
                    >
                      {activeLoaderPhrase}…
                    </div>
                    <div style={{display: 'flex', justifyContent: 'center', gap: '6px'}}>
                      {[0, 1, 2, 3].map((dot) => (
                        <span
                          key={dot}
                          style={{
                            width: dot === loaderStepIdx ? '18px' : '6px',
                            height: '5px',
                            borderRadius: '999px',
                            background:
                              dot === loaderStepIdx
                                ? 'var(--ns-gold)'
                                : 'rgba(255,255,255,0.2)',
                            transition: 'all 260ms ease',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                  {/* Shimmer skeleton preview for the incoming structured answer */}
                  <div
                    data-testid="ask-shimmer-skeleton"
                    aria-hidden="true"
                    style={{width: '100%', display: 'grid', gap: '8px', marginTop: '4px'}}
                  >
                    <div className="v3-shimmer" style={{height: '12px', width: '88%'}} />
                    <div className="v3-shimmer" style={{height: '12px', width: '72%'}} />
                    <div className="v3-shimmer" style={{height: '10px', width: '54%'}} />
                  </div>
                </div>
              );
            }

            if (msg.record) {
              const isMemberCard = isMemberProfileId(msg.record.forProfileId);
              return (
                <AssistantMessageCard
                  key={msg.id}
                  record={msg.record}
                  language={state.language}
                  ownerName={state.name}
                  familyMembers={familyMembers}
                  isLatestAssistant={msg.id === lastAssistantMsgId}
                  shouldShowLowCreditNudge={creditStatus.shouldShowLowCreditNudge}
                  remainingCredits={creditStatus.remainingCredits}
                  isOutOfCredits={creditStatus.isOutOfCredits}
                  onRate={rateAskAnswer}
                  onBookGuide={() => setTab('guide')}
                  onOpenChart={() => openOverlay(isMemberCard ? 'family' : 'chart')}
                  onOpenPricing={(pendingQ) => {
                    if (pendingQ && pendingQ.trim()) {
                      setPostUnlockPendingAsk({
                        question: pendingQ.trim(),
                        forProfileId: activeProfileId,
                        inputSource: 'chip',
                      });
                    }
                    openOverlay('plans');
                  }}
                  onBackToHome={() => setTab('home')}
                  onFreeFollowUp={submitFreeFollowUpQuestion}
                  onFollowUp={(fq, extras) => {
                    if (state.ask.thinking) return;
                    scrolledTurnKeyRef.current = null;
                    void askQuestion(fq, 0, 'chip', {...extras, forProfileId: activeProfileId});
                  }}
                  onSaveContextAnswer={saveAskContextAnswer}
                  onRephrase={(fbId) => {
                    if (fbId) {
                      void api
                        .recordAskFallbackPick({fallbackId: fbId, pickedQuestion: '__rephrase__'})
                        .catch(() => {});
                    }
                    composerInputRef.current?.focus();
                  }}
                />
              );
            }
            return null;
          })
        )}

        {/* Guest fallback answer if unauthenticated */}
        {!state.uid && state.ask.cur && (
          <div
            className="ns-glass"
            style={{
              alignSelf: 'flex-start',
              maxWidth: '90%',
              padding: '14px 16px',
              display: 'grid',
              gap: '8px',
            }}
          >
            <div style={{fontSize: '12px', fontWeight: 600, color: 'var(--ns-gold)'}}>
              Timing: {state.ask.cur.timing}
            </div>
            <div style={{fontSize: '14px', color: 'var(--ns-ivory)'}}>
              {clampToWordBudget(state.ask.cur.short, 40)}
            </div>
            {state.ask.cur.steps[0] && (
              <div style={{fontSize: '13px', color: 'var(--ns-muted)'}}>
                <b style={{color: 'var(--ns-ivory)'}}>One step:</b> {state.ask.cur.steps[0]}
              </div>
            )}
          </div>
        )}

        {(isCapReached || isQuotaBlocked) && (
          <div
            className="ns-glass"
            style={{
              padding: '12px 14px',
              borderColor: 'rgba(242,169,59,0.45)',
              fontSize: '13px',
              color: 'var(--ns-ivory)',
            }}
          >
            {state.askCapMessage || state.askQuotaMessage}{' '}
            <button
              type="button"
              onClick={() => setTab('guide')}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--ns-gold)',
                fontWeight: 600,
                cursor: 'pointer',
                fontSize: '13px',
              }}
            >
              Talk to a guide →
            </button>
          </div>
        )}

        <div
          data-testid="ask-composer-spacer"
          aria-hidden="true"
          style={{height: '8px', flexShrink: 0}}
        />
        <div ref={bottomAnchorRef} style={{height: '1px'}} />
      </div>

      {/* Floating "New answer ↓" pill when scrolled up */}
      {showNewAnswerPill && (
        <button
          type="button"
          data-testid="new-answer-pill"
          className="ns-gold-btn"
          onClick={() => scrollToTurnStart('smooth')}
          style={{
            position: 'absolute',
            bottom: `${composerHeight + 12}px`,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 25,
            width: 'auto',
            minHeight: '44px',
            padding: '10px 18px',
            borderRadius: '999px',
            fontSize: '13px',
          }}
        >
          {ui.newAnswer}
        </button>
      )}

      {/* Pinned Bottom Composer cleanly above bottom nav */}
      <div
        ref={composerRef}
        data-testid="ask-sticky-composer"
        className="ask-composer-dock"
        style={{
          background: 'rgba(11, 12, 40, 0.88)',
          borderTop: '1px solid rgba(255,255,255,0.1)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
        }}
      >
        {!isActiveSafetyReply &&
          !state.ask.thinking &&
          composerChips.length > 0 && (
            <div
              className="ask-chip-rail"
              data-testid="ask-prompt-rail"
              aria-label={state.language === 'hi' ? 'सुझाए गए प्रश्न' : 'Suggested questions'}
            >
              {composerChips.map((item, idx) => (
                <button
                  key={item.key}
                  type="button"
                  className="ask-chip-item"
                  disabled={state.ask.thinking}
                  onClick={() => {
                    if (item.source === 'bank' && item.chipId) {
                      const matchedChip = askBankChips.find((c) => c.id === item.chipId);
                      if (matchedChip) {
                        handleChipTap(matchedChip, 'suggested');
                        return;
                      }
                    }
                    scrolledTurnKeyRef.current = null;
                    void askQuestion(item.text, idx, 'chip', {forProfileId: activeProfileId});
                  }}
                  style={{
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    color: 'var(--ns-ivory)',
                  }}
                >
                  <AreaIcon area={headerArea ?? activeArea} size={13} />
                  <span style={{overflow: 'hidden', textOverflow: 'ellipsis'}}>{item.text}</span>
                </button>
              ))}
            </div>
          )}

        {/* Friendly retry banner (never technical text) */}
        {state.askErrorMessage && (
          <div
            role="alert"
            data-testid="ask-error-banner"
            className="ns-glass"
            style={{
              padding: '10px 12px',
              borderColor: 'rgba(240, 180, 76, 0.45)',
              fontSize: '13px',
              color: 'var(--ns-ivory)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              flexWrap: 'wrap',
              margin: 0,
            }}
          >
            <span style={{flex: 1, minWidth: '180px', lineHeight: 1.4}}>
              {state.askErrorMessage}{' '}
              <span style={{color: 'var(--ns-muted)', fontSize: '12px'}}>
                {state.language === 'hi'
                  ? 'आपका सवाल गिना नहीं गया है।'
                  : 'Your question was not counted.'}
              </span>
            </span>
            {state.askLastFailedQuestion && (
              <button
                type="button"
                className="ns-gold-btn"
                data-testid="ask-retry-btn"
                disabled={state.ask.thinking}
                onClick={() => void retryLastAsk()}
                style={{width: 'auto', minHeight: '44px', padding: '8px 14px', fontSize: '12.5px'}}
              >
                {ui.askRetryBtn}
              </button>
            )}
          </div>
        )}

        {/* Kiske liye? compact profile picker */}
        <div
          data-testid="ask-for-whom-picker"
          className="dv-chip-rail"
        >
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--ns-gold)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {state.language === 'hi' ? 'किसके लिए?' : state.language === 'en' ? 'For:' : 'Kiske liye?'}
          </span>
          {(() => {
            const members = state.familyOverview?.members ?? [];
            const activePid = state.selectedProfileId || 'self';
            const partnerMember = members.find(
              (m) => m.relation === 'partner' || (m.relation as string) === 'spouse'
            );
            const pills: Array<{id: string; label: string}> = [
              {id: 'self', label: state.language === 'hi' ? 'आप' : 'You'},
              ...members.map((m) => ({id: m.id, label: m.name})),
              ...(partnerMember
                ? [
                    {
                      id: `couple:${partnerMember.id}`,
                      label: state.language === 'hi' ? 'हम दोनों' : 'Us two',
                    },
                  ]
                : []),
            ];
            return (
              <>
                {pills.map((p) => {
                  const selected = activePid === p.id || (p.id.startsWith('couple:') && activePid === 'us_two');
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-testid={`ask-profile-pill-${p.id}`}
                      aria-pressed={selected}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedProfileId(p.id);
                      }}
                      style={{
                        minHeight: '44px',
                        padding: '8px 14px',
                        borderRadius: '999px',
                        border: selected
                          ? '1px solid rgba(242,169,59,0.75)'
                          : '1px solid rgba(255,255,255,0.16)',
                        background: selected
                          ? 'rgba(242,169,59,0.2)'
                          : 'rgba(255,255,255,0.05)',
                        color: selected ? '#FBF5E6' : 'var(--ns-muted)',
                        fontSize: '12.5px',
                        fontWeight: selected ? 700 : 500,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      {p.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-testid="ask-profile-add-btn"
                  onClick={() => openOverlay('family')}
                  style={{
                    minHeight: '44px',
                    padding: '8px 13px',
                    borderRadius: '999px',
                    border: '1px dashed rgba(242,169,59,0.5)',
                    background: 'transparent',
                    color: 'var(--ns-gold)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  + {state.language === 'hi' ? 'जोड़ें' : 'Add'}
                </button>
              </>
            );
          })()}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          style={{display: 'flex', gap: '8px', alignItems: 'center'}}
        >
          <input
            ref={composerInputRef}
            className="ns-input"
            data-clarity-mask="true"
            type="text"
            maxLength={280}
            value={input}
            disabled={state.ask.thinking || isCapReached}
            onChange={(e) => setAskDraft(e.target.value)}
            placeholder={ui.askComposerPlaceholder}
            aria-label={ui.askAnything}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: '46px',
              padding: '10px 15px',
              borderRadius: '22px',
              fontSize: '16px',
            }}
          />
          <button
            type="submit"
            className="ns-gold-btn"
            disabled={state.ask.thinking || !input.trim() || isCapReached}
            aria-label={ui.tabAsk}
            data-testid="ask-send-btn"
            style={{
              width: 'auto',
              minWidth: '78px',
              minHeight: '44px',
              borderRadius: '22px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              fontSize: '13.5px',
              opacity: state.ask.thinking || !input.trim() ? 0.45 : 1,
              flexShrink: 0,
              padding: '0 16px',
            }}
          >
            <Icon name="send" />
            <span>{ui.tabAsk}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
