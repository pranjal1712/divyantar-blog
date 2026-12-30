import React, {useState} from 'react';
import {resolveInitialFunnelQuestion, saveFunnelDraft} from '../../lib/funnelDraft';
import type {LanguageCode} from '../../types/divtara';
import {useAppStore} from '../../store/useAppStore';

const LANDING_QUESTION_KEY = 'divyantar_landing_question_v1';

interface LandingCopy {
  headlineBefore: string;
  headlineEm: string;
  valueLine: string;
  freeLabel: string;
  placeholder: string;
  cta: string;
  chipsLabel: string;
  chips: [string, string, string];
  trust: string;
  loginPrompt: string;
}

const LANDING_COPY: Record<LanguageCode, LandingCopy> = {
  en: {
    headlineBefore: 'Clarity for the decisions ',
    headlineEm: 'that matter.',
    valueLine:
      'Calm Vedic timing and practical guidance built from your real birth chart.',
    freeLabel: 'Your first question is free',
    placeholder: 'Ask about relationships, career, or a big decision…',
    cta: 'See my answer',
    chipsLabel: 'Or start with one of these',
    chips: [
      'When is marriage or a lasting relationship likely for me?',
      'Should I switch jobs or stay where I am this year?',
      'When will my money and savings feel steadier?',
    ],
    trust: 'Private · Never sold · Delete anytime',
    loginPrompt: 'Already with us? Log in',
  },
  hinglish: {
    headlineBefore: 'Zindagi ke bade faislon mein ',
    headlineEm: 'saaf clarity.',
    valueLine:
      'Aapki asli kundli aur chal rahi dasha se shaant, practical guidance.',
    freeLabel: 'Aapka pehla sawaal free hai',
    placeholder: 'Rishte, career ya kisi bade faisle par poochiye…',
    cta: 'Mera jawaab dekhein',
    chipsLabel: 'Ya inmein se koi sawaal chunein',
    chips: [
      'Meri shaadi ya serious relationship kab tak pakki hogi?',
      'Is saal job badlun ya abhi rukna behtar rahega?',
      'Paise aur savings kab zyada stable hongi?',
    ],
    trust: 'Private · Kabhi nahi becha jaata · Kabhi bhi delete karein',
    loginPrompt: 'Pehle se saath hain? Log in karein',
  },
  hi: {
    headlineBefore: 'जीवन के अहम फ़ैसलों में ',
    headlineEm: 'स्पष्ट दिशा।',
    valueLine:
      'आपकी असली कुंडली और वर्तमान दशा पर आधारित शांत, व्यावहारिक मार्गदर्शन।',
    freeLabel: 'आपका पहला सवाल मुफ़्त है',
    placeholder: 'रिश्तों, करियर या किसी बड़े फ़ैसले के बारे में पूछें…',
    cta: 'मेरा जवाब देखें',
    chipsLabel: 'या इनमें से कोई सवाल चुनें',
    chips: [
      'मेरा विवाह या स्थायी रिश्ता कब तक बनने के योग हैं?',
      'क्या इस साल नौकरी बदलना ठीक रहेगा या अभी रुकें?',
      'मेरी आर्थिक स्थिति और बचत कब मजबूत होगी?',
    ],
    trust: 'निजी · कभी बेचा नहीं जाता · कभी भी हटाएँ',
    loginPrompt: 'पहले से जुड़े हैं? लॉग इन करें',
  },
};

export const WelcomeScreen: React.FC = () => {
  const {state, goScreen, setTab, setPendingAskQuestion, saveLanguagePreference} = useAppStore();
  const [question, setQuestion] = useState<string>(() => resolveInitialFunnelQuestion() ?? '');

  const lang: LanguageCode = state.language ?? 'en';
  const copy = LANDING_COPY[lang] ?? LANDING_COPY.en;

  const proceedWithQuestion = (qText: string) => {
    const cleaned = qText.trim().slice(0, 280);
    saveFunnelDraft({question: cleaned, step: 'about'});
    try {
      if (cleaned) {
        window.sessionStorage.setItem(LANDING_QUESTION_KEY, cleaned);
      } else {
        window.sessionStorage.removeItem(LANDING_QUESTION_KEY);
      }
    } catch {
      // ignore storage errors
    }
    setPendingAskQuestion(cleaned || null);

    if (!state.uid) {
      goScreen('about');
    } else if (!state.onboardingCompleted) {
      goScreen('about');
    } else {
      goScreen('app');
      setTab('ask');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    proceedWithQuestion(question);
  };

  return (
    <div
      className="flow flow-welcome ns-screen-enter"
      data-testid="landing-screen"
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: '22px',
        padding: '18px 20px 28px',
        maxWidth: '480px',
        margin: '0 auto',
        width: '100%',
        background: 'transparent',
      }}
    >
      {/* Top Bar: Logo + DIVYANTAR wordmark & EN / हिं / Hinglish toggle */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{display: 'inline-flex', alignItems: 'center', gap: '8px'}}>
          <span
            aria-hidden="true"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '999px',
              border: '1px solid rgba(242, 169, 59, 0.55)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#F2A93B',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 1.5l2.4 8.1L22.5 12l-8.1 2.4L12 22.5l-2.4-8.1L1.5 12l8.1-2.4L12 1.5z" />
            </svg>
          </span>
          <span
            data-testid="welcome-wordmark"
            style={{
              fontFamily: 'var(--serif)',
              fontSize: '15px',
              fontWeight: 600,
              letterSpacing: '0.18em',
              textTransform: 'uppercase',
              color: '#FBF5E6',
            }}
          >
            Divyantar
          </span>
        </div>

        <div
          role="group"
          aria-label="Language selector"
          data-testid="landing-lang-toggle"
          style={{
            display: 'inline-flex',
            padding: '3px',
            borderRadius: '999px',
            background: 'rgba(255, 255, 255, 0.075)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
          }}
        >
          {(
            [
              {code: 'en' as const, label: 'EN'},
              {code: 'hi' as const, label: 'हिं'},
              {code: 'hinglish' as const, label: 'Hinglish'},
            ] as const
          ).map((item) => {
            const active = lang === item.code;
            return (
              <button
                key={item.code}
                type="button"
                data-testid={`lang-btn-${item.code}`}
                aria-pressed={active}
                onClick={() => void saveLanguagePreference(item.code)}
                style={{
                  minHeight: '44px',
                  minWidth: '44px',
                  padding: '8px 12px',
                  borderRadius: '999px',
                  border: 0,
                  cursor: 'pointer',
                  fontSize: '12.5px',
                  fontWeight: active ? 700 : 500,
                  background: active
                    ? 'linear-gradient(135deg, #F7B84F 0%, #E8923A 100%)'
                    : 'transparent',
                  color: active ? '#0E1030' : '#D4D5EE',
                  transition: 'all 160ms ease',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero: Orbit visual + Headline + Value line */}
      <div
        style={{
          display: 'grid',
          gap: '16px',
          textAlign: 'center',
          justifyItems: 'center',
        }}
      >
        <div
          className="ns-logo-orbit"
          data-testid="welcome-orbit-visual"
          aria-hidden="true"
          style={{width: '86px', height: '86px'}}
        >
          <span className="ns-logo-ring-outer" />
          <span className="ns-logo-ring-inner" />
          <span
            style={{
              position: 'absolute',
              top: '-3px',
              left: '50%',
              width: '7px',
              height: '7px',
              borderRadius: '999px',
              background: '#F2A93B',
              transform: 'translateX(-50%)',
              boxShadow: '0 0 10px rgba(242, 169, 59, 0.9)',
            }}
          />
          <svg className="ns-logo-star" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 1.5l2.4 8.1L22.5 12l-8.1 2.4L12 22.5l-2.4-8.1L1.5 12l8.1-2.4L12 1.5z" />
          </svg>
        </div>

        <h1
          className="ns-heading"
          data-testid="welcome-headline"
          style={{
            fontSize: 'clamp(28px, 7.6vw, 36px)',
            lineHeight: 1.18,
            margin: 0,
            color: '#FBF5E6',
            fontWeight: 400,
            maxWidth: '340px',
          }}
        >
          {copy.headlineBefore}
          <em>{copy.headlineEm}</em>
        </h1>

        <p
          style={{
            margin: 0,
            fontSize: '15px',
            lineHeight: 1.55,
            color: '#B9BBDD',
            maxWidth: '340px',
          }}
        >
          {copy.valueLine}
        </p>
      </div>

      {/* Single Question Box */}
      <form
        onSubmit={handleSubmit}
        className="ns-glass"
        style={{
          padding: '18px',
          display: 'grid',
          gap: '14px',
          boxShadow: '0 16px 38px rgba(4, 5, 22, 0.44)',
        }}
      >
        <div className="ns-label" data-testid="welcome-free-label">
          {copy.freeLabel}
        </div>

        <textarea
          data-testid="landing-question-input"
          data-clarity-mask="true"
          aria-label="Ask your question"
          rows={3}
          maxLength={280}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={copy.placeholder}
          className="ns-input"
          style={{
            resize: 'none',
            minHeight: '84px',
            lineHeight: 1.45,
            fontSize: '16px',
          }}
        />

        <button
          type="submit"
          data-testid="landing-submit-btn"
          className="btn ns-gold-btn"
          style={{width: '100%', minHeight: '48px'}}
        >
          {copy.cta} →
        </button>
      </form>

      {/* 3 Starter Chips (Relationships First) */}
      <div style={{display: 'grid', gap: '10px'}}>
        <div className="ns-label" style={{textAlign: 'center'}}>
          {copy.chipsLabel}
        </div>
        <div
          data-testid="landing-starter-chips"
          style={{
            display: 'grid',
            gap: '8px',
          }}
        >
          {copy.chips.map((chip, idx) => (
            <button
              key={chip}
              type="button"
              data-testid={`landing-chip-${idx}`}
              onClick={() => {
                setQuestion(chip);
                proceedWithQuestion(chip);
              }}
              style={{
                minHeight: '44px',
                padding: '10px 14px',
                borderRadius: '14px',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                background: 'rgba(255, 255, 255, 0.055)',
                color: '#FBF5E6',
                fontSize: '13.5px',
                lineHeight: 1.35,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* Trust Row & Log In Link */}
      <div style={{textAlign: 'center', display: 'grid', gap: '10px', justifyItems: 'center'}}>
        <p
          data-testid="landing-trust-line"
          style={{
            margin: 0,
            fontSize: '12.5px',
            color: '#B9BBDD',
            letterSpacing: '0.02em',
          }}
        >
          {copy.trust}
        </p>

        {!state.uid && (
          <button
            type="button"
            data-testid="welcome-login-btn"
            onClick={() => goScreen('phone')}
            style={{
              minHeight: '44px',
              padding: '8px 16px',
              background: 'transparent',
              border: 0,
              color: '#F7B84F',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {copy.loginPrompt}
          </button>
        )}
      </div>
    </div>
  );
};
