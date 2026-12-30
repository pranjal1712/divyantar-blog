import React, {useEffect, useState} from 'react';
import {
  formatDdmmyyyyAutoSlash,
  isFutureBirthDate,
  isValidBirthDateFormat,
  isValidBirthPlace,
  isValidBirthTime,
  isValidName,
  isoToDdmmyyyy,
  parseDdmmyyyyToIso,
} from '../../lib/validation';
import {trackAnalyticsEvent} from '../../lib/analytics';
import {api} from '../../lib/api';
import {
  clearFunnelDraft,
  getOrCreateVisitorKey,
  readFunnelDraft,
  saveFunnelDraft,
} from '../../lib/funnelDraft';
import {useAppStore} from '../../store/useAppStore';
import {FunnelStepBar} from '../FunnelStepBar';
import {PlaceAutocomplete} from '../PlaceAutocomplete';
import {ChartGenerationLoader} from './ChartGenerationLoader';

const LANDING_QUESTION_KEY = 'divyantar_landing_question_v1';

export const AboutScreen: React.FC = () => {
  const {
    state,
    setName,
    setDob,
    setTob,
    setTimeConfidence,
    setPob,
    setBirthPlace,
    completePhase4Onboarding,
    goScreen,
    goBack,
  } = useAppStore();

  const lang = state.language ?? 'en';
  const isHi = lang === 'hi';
  const isHinglish = lang === 'hinglish';

  const [dobDisplay, setDobDisplay] = useState<string>(() => isoToDdmmyyyy(state.dob));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [placeDropdownOpen, setPlaceDropdownOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingTick, setLoadingTick] = useState(0);
  const dontKnowTime = state.timeConfidence === 'unknown';

  useEffect(() => {
    if (state.dob && !dobDisplay) {
      setDobDisplay(isoToDdmmyyyy(state.dob));
    }
  }, [state.dob, dobDisplay]);

  useEffect(() => {
    if (!saving) {
      setLoadingTick(0);
      return;
    }
    const t1 = window.setTimeout(() => setLoadingTick(1), 350);
    const t2 = window.setTimeout(() => setLoadingTick(2), 950);
    const t3 = window.setTimeout(() => setLoadingTick(3), 1550);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [saving]);

  const handleDobInput = (raw: string) => {
    const formatted = formatDdmmyyyyAutoSlash(raw);
    setDobDisplay(formatted);
    const iso = parseDdmmyyyyToIso(formatted);
    if (iso) {
      setDob(iso);
    } else if (formatted.length < 10) {
      setDob('');
    }
  };

  const handleToggleDontKnow = () => {
    if (dontKnowTime) {
      setTimeConfidence('exact');
    } else {
      setTimeConfidence('unknown');
      setTob('');
    }
  };

  const handleContinueToAnswer = async () => {
    setErrorMsg(null);
    if (!isValidName(state.name)) {
      setErrorMsg(
        isHi ? 'कृपया अपना नाम लिखें।' : isHinglish ? 'Kripya apna naam likhein.' : 'Please enter your name.'
      );
      return;
    }

    const resolvedIso =
      parseDdmmyyyyToIso(dobDisplay) ?? (isValidBirthDateFormat(state.dob) ? state.dob : null);
    if (!resolvedIso) {
      setErrorMsg(
        isHi
          ? 'कृपया जन्म तिथि DD/MM/YYYY प्रारूप में दर्ज करें।'
          : isHinglish
            ? 'Janm tithi DD/MM/YYYY format mein daalein.'
            : 'Please enter your date of birth in DD/MM/YYYY format.'
      );
      return;
    }
    if (isFutureBirthDate(resolvedIso)) {
      setErrorMsg(
        isHi
          ? 'जन्म तिथि भविष्य की नहीं हो सकती।'
          : isHinglish
            ? 'Date of birth future ki nahi ho sakti.'
            : 'Date of birth cannot be in the future.'
      );
      return;
    }
    if (resolvedIso !== state.dob) {
      setDob(resolvedIso);
    }

    const effectiveConfidence = !dontKnowTime && !state.tob.trim() ? 'unknown' : state.timeConfidence;
    const birthTimeVal = effectiveConfidence === 'unknown' ? null : state.tob;
    if (effectiveConfidence === 'unknown' && !dontKnowTime) {
      setTimeConfidence('unknown');
    } else if (!isValidBirthTime(birthTimeVal, effectiveConfidence)) {
      setErrorMsg(
        isHi
          ? 'सही जन्म समय दर्ज करें या "सही समय नहीं पता" चुनें।'
          : isHinglish
            ? 'Sahi birth time daalein ya "Mujhe exact time nahi pata" chunein.'
            : 'Please enter a valid birth time, or choose "I don\'t know my exact time".'
      );
      return;
    }

    if (!isValidBirthPlace(state.birthPlace)) {
      setErrorMsg(
        isHi
          ? 'कृपया सुझाव सूची से अपना जन्म स्थान चुनें।'
          : isHinglish
            ? 'List mein se apna birth place select karein.'
            : 'Please pick your birth place from the suggestions list.'
      );
      return;
    }

    let landingQ = state.pendingAskQuestion?.trim() ?? '';
    if (!landingQ) {
      try {
        landingQ = (window.sessionStorage.getItem(LANDING_QUESTION_KEY) ?? '').trim();
      } catch {
        // ignore storage errors
      }
    }
    if (!landingQ) {
      landingQ = readFunnelDraft()?.question?.trim() ?? '';
    }
    const questionToAsk = landingQ;

    // Persist locally so drop-offs resume right at Step 3 (OTP) with all birth details intact
    saveFunnelDraft({
      question: questionToAsk,
      name: state.name.trim(),
      dob: resolvedIso,
      tob: effectiveConfidence === 'unknown' ? '' : state.tob.trim(),
      timeConfidence: effectiveConfidence,
      pob: state.pob.trim(),
      birthPlace: state.birthPlace,
      step: 'phone',
    });

    trackAnalyticsEvent('birth_details_saved', {time_confidence: effectiveConfidence});
    void api.trackFunnelEvent('birth_details_done', getOrCreateVisitorKey()).catch(() => {});

    // New conversion funnel order: Step 1 Question -> Step 2 Birth details -> Step 3 Phone OTP
    if (!state.uid) {
      goScreen('phone');
      return;
    }

    setSaving(true);
    try {
      const res = await completePhase4Onboarding({
        initialQuestion: questionToAsk,
        primaryFocus: 'dharma',
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        setSaving(false);
        return;
      }
      clearFunnelDraft();
      try {
        window.sessionStorage.removeItem(LANDING_QUESTION_KEY);
      } catch {
        // ignore
      }
    } catch {
      setErrorMsg(
        isHi
          ? 'अभी विवरण सहेजे नहीं जा सके। कृपया फिर से कोशिश करें।'
          : isHinglish
            ? 'Abhi birth details save nahi ho paayi. Dobara try karein.'
            : 'Unable to save your birth details right now. Please try again.'
      );
      setSaving(false);
    }
  };

  if (saving) {
    let hasTypedQuestion = Boolean(state.pendingAskQuestion?.trim());
    if (!hasTypedQuestion) {
      try {
        hasTypedQuestion = Boolean((window.sessionStorage.getItem(LANDING_QUESTION_KEY) ?? '').trim());
      } catch {
        hasTypedQuestion = false;
      }
    }
    const tickLines = isHi
      ? [
          'ग्रह स्थापित हो गए',
          'वर्तमान दशा मिल गई',
          hasTypedQuestion ? 'आपके सवाल से मिलान पूरा' : 'आपका मार्गदर्शन तैयार है',
        ]
      : isHinglish
        ? [
            'Planets set ho gaye',
            'Current period mil gaya',
            hasTypedQuestion ? 'Aapke sawaal se match ho gaya' : 'Aapki guidance tayyar hai',
          ]
        : [
            'Planets placed',
            'Current period found',
            hasTypedQuestion ? 'Your question matched' : 'Your guidance is ready',
          ];

    const birthSeed = `${state.dob || dobDisplay}:${state.tob}:${state.name}`;
    const title = isHi
      ? 'आपकी कुंडली पढ़ी जा रही है'
      : isHinglish
        ? 'Aapki kundli padh rahe hain'
        : 'Reading your chart';
    const subtitle = isHi
      ? 'कुछ ही पल लगेंगे।'
      : isHinglish
        ? 'Bas kuch pal lagenge.'
        : 'Just a quiet moment.';

    return (
      <div data-loading-ticks="loading-tick-">
        <ChartGenerationLoader
          title={title}
          subtitle={subtitle}
          steps={tickLines}
          completedCount={loadingTick}
          language={lang}
          birthSeed={birthSeed}
        />
      </div>
    );
  }

  return (
    <div className="flow flow-step ns-screen-enter" data-testid="onboarding-birth-details">
      <div className="flow-inner">
        <div className="sth" style={{display: 'grid', gap: '10px'}}>
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
            <button
              type="button"
              className="back dv-back-btn"
              data-testid="about-back-btn"
              disabled={saving}
              onClick={goBack}
            >
              <span aria-hidden="true">←</span>
              <span>{isHi ? 'वापस' : 'Back'}</span>
            </button>
            <span className="ns-label" data-testid="about-step-indicator">
              2/3
            </span>
          </div>
          <FunnelStepBar currentStep={2} language={lang} />
        </div>

        <div className="flow-pad" style={{display: 'grid', gap: '18px', alignContent: 'start'}}>
          {state.pendingAskQuestion?.trim() && (
            <div
              data-testid="about-queued-question"
              data-clarity-mask="true"
              style={{
                padding: '10px 14px',
                borderRadius: '14px',
                border: '1px solid rgba(242, 169, 59, 0.3)',
                background: 'rgba(242, 169, 59, 0.08)',
                fontSize: '13px',
                color: '#FBF5E6',
                lineHeight: 1.4,
              }}
            >
              <span style={{color: '#F7B84F', fontWeight: 600, marginRight: '6px'}}>
                {isHi ? 'आपका सवाल:' : 'Your question:'}
              </span>
              <span>“{state.pendingAskQuestion.trim()}”</span>
            </div>
          )}
          <div>
            <div className="ns-label">
              {isHi ? 'आपकी असली कुंडली' : isHinglish ? 'Aapki asli kundli' : 'Your birth details'}
            </div>
            <h1 className="ns-heading" style={{fontSize: '26px', lineHeight: 1.22, margin: '8px 0 6px'}}>
              {isHi ? (
                <>
                  अपने <em>जन्म विवरण</em> लिखें
                </>
              ) : isHinglish ? (
                <>
                  Apne <em>birth details</em> batayein
                </>
              ) : (
                <>
                  Tell us your <em>birth details</em>
                </>
              )}
            </h1>
            <p className="cs" style={{margin: 0, color: '#B9BBDD', fontSize: '14px'}}>
              {isHi
                ? 'हम आपकी कुंडली और वर्तमान दशा निकालकर आपका पहला मुफ़्त जवाब तैयार करेंगे।'
                : isHinglish
                  ? 'Hum aapki kundli aur current period nikaal kar aapka pehla free jawaab tayyar karenge.'
                  : 'We build your real chart and current period right away to answer your first question free.'}
            </p>
          </div>

          <div
            className="ns-glass"
            style={{padding: '18px', display: 'grid', gap: '16px', position: 'relative', zIndex: 30}}
          >
            <div className="fld" style={{margin: 0}}>
              <label htmlFor="f-name" style={{color: '#FBF5E6'}}>
                {isHi ? 'आपका नाम' : isHinglish ? 'Aapka naam' : 'Your name'}
              </label>
              <input
                className="ns-input"
                id="f-name"
                data-clarity-mask="true"
                value={state.name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                placeholder={isHi ? 'जैसे अनन्या' : 'e.g. Ananya'}
                autoComplete="name"
                disabled={saving}
              />
            </div>

            <div className="fld" style={{margin: 0}}>
              <label htmlFor="f-dob" style={{color: '#FBF5E6'}}>
                {isHi ? 'जन्म तिथि' : isHinglish ? 'Date of birth' : 'Date of birth'}{' '}
                <span style={{color: '#F2A93B', fontWeight: 500}}>(DD/MM/YYYY)</span>
              </label>
              <input
                className="ns-input"
                id="f-dob"
                data-testid="dob-ddmmyyyy-input"
                data-clarity-mask="true"
                type="text"
                inputMode="numeric"
                placeholder="DD/MM/YYYY"
                maxLength={10}
                value={dobDisplay}
                onChange={(e) => handleDobInput(e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="fld" style={{margin: 0}}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '6px',
                  flexWrap: 'wrap',
                }}
              >
                <label htmlFor="f-tob" style={{margin: 0, color: '#FBF5E6'}}>
                  {isHi ? 'जन्म समय' : isHinglish ? 'Birth time' : 'Birth time'}
                </label>
                <button
                  type="button"
                  data-testid="birth-time-dont-know-btn"
                  aria-pressed={dontKnowTime}
                  onClick={handleToggleDontKnow}
                  disabled={saving}
                  style={{
                    minHeight: '44px',
                    padding: '8px 12px',
                    borderRadius: '999px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    border: dontKnowTime
                      ? '1px solid #F2A93B'
                      : '1px solid rgba(255, 255, 255, 0.18)',
                    background: dontKnowTime
                      ? 'rgba(242, 169, 59, 0.18)'
                      : 'rgba(255, 255, 255, 0.06)',
                    color: dontKnowTime ? '#F7B84F' : '#FBF5E6',
                    cursor: 'pointer',
                  }}
                >
                  {dontKnowTime
                    ? isHi
                      ? '✓ सही समय नहीं पता'
                      : isHinglish
                        ? '✓ Exact time nahi pata'
                        : "✓ I don't know my exact time"
                    : isHi
                      ? 'सही समय नहीं पता'
                      : isHinglish
                        ? 'Exact time nahi pata'
                        : "I don't know my exact time"}
                </button>
              </div>
              {!dontKnowTime ? (
                <input
                  className="ns-input"
                  id="f-tob"
                  data-clarity-mask="true"
                  type="time"
                  value={state.tob}
                  onChange={(e) => {
                    setTob(e.target.value);
                    if (state.timeConfidence === 'unknown') setTimeConfidence('exact');
                  }}
                  disabled={saving}
                />
              ) : (
                <div
                  style={{
                    padding: '11px 13px',
                    borderRadius: '14px',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    background: 'rgba(11, 12, 40, 0.45)',
                    fontSize: '13px',
                    color: '#B9BBDD',
                  }}
                >
                  {isHi
                    ? 'कोई बात नहीं — हम आपकी जन्म तिथि और स्थान से चंद्र राशि, नक्षत्र और दशा निकाल लेंगे।'
                    : isHinglish
                      ? 'Koi baat nahi — hum date aur place se Moon sign, nakshatra aur dasha calculate kar lenge.'
                      : 'No problem — we calculate your Moon sign, nakshatra, and dasha from your birth date and place.'}
                </div>
              )}
            </div>

            <div className="fld" style={{margin: 0}}>
              <label htmlFor="f-pob" style={{color: '#FBF5E6'}}>
                {isHi ? 'जन्म स्थान' : isHinglish ? 'Birth place' : 'Birth place'}
              </label>
              <PlaceAutocomplete
                id="f-pob"
                value={state.pob}
                selectedPlace={state.birthPlace}
                onTextChange={(txt) => {
                  setPob(txt);
                  if (errorMsg) setErrorMsg(null);
                }}
                onSelectPlace={(p) => {
                  setBirthPlace(p);
                  if (errorMsg) setErrorMsg(null);
                }}
                onOpenChange={setPlaceDropdownOpen}
              />
            </div>
          </div>

          {errorMsg && !placeDropdownOpen && (
            <div className="errbox" role="alert" style={{position: 'relative', zIndex: 1}}>
              {errorMsg}
            </div>
          )}
        </div>

        <div className="fixed">
          <button
            type="button"
            data-testid="about-submit-btn"
            className="btn ns-gold-btn"
            style={{width: '100%', minHeight: '48px'}}
            disabled={saving}
            onClick={() => void handleContinueToAnswer()}
          >
            {!state.uid
              ? isHi
                ? 'आगे बढ़ें — जवाब पाएं →'
                : isHinglish
                  ? 'Aage badhein — jawaab paayein →'
                  : 'Continue to get my answer →'
              : isHi
                ? 'मेरा जवाब देखें →'
                : isHinglish
                  ? 'Mera jawaab dekhein →'
                  : 'See my answer →'}
          </button>
        </div>
      </div>
    </div>
  );
};
