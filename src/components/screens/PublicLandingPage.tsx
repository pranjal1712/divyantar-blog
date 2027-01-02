import React, {useEffect, useRef, useState} from 'react';
import {HOME_FAQS_EN} from '../../../config/contentPages';
import {trackAnalyticsEvent} from '../../lib/analytics';
import {getPublicAuthConfig, trackPublicFunnelEvent} from '../../lib/publicApi';
import {
  buildStartUrlWithQuestion,
  getOrCreateVisitorKey,
  resolveInitialFunnelQuestion,
  saveFunnelDraft,
} from '../../lib/funnelDraft';
import {
  QUESTION_PACK_PRICES,
  REPORT_PRICES,
} from '../../lib/pricingCatalog';
import {
  PrecisionReadout,
  RevealOnScroll,
  StarfieldCanvas,
  VedicChartWheel,
  usePrefersReducedMotion,
} from '../public/CosmicVisuals';
import {
  AppPhoneMockup,
  AskAnythingMockCard,
  DecisionCalendarCard,
  Disha15DaysCard,
  PracticalStepsCard,
  VisualThreeStepStrip,
  YearAtAGlanceCard,
} from '../public/LandingFeatureCards';
import {LiveSampleAnswerCard} from '../public/LiveSampleAnswerCard';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

export interface PublicLandingPageProps {
  onStartApp?: (mode?: 'start' | 'login', question?: string) => void;
  initialPaywallMode?: 'beta' | 'live';
}

export const HERO_PLACEHOLDER_QUESTIONS = [
  'Should I switch jobs this year?',
  'Is 2027 good for marriage?',
  'When should I start my business?',
  'Kya is saal ghar lena sahi hai?',
] as const;

export const HERO_QUICK_CHIPS: ReadonlyArray<{label: string; question: string}> = [
  {label: 'Career switch', question: 'Should I switch jobs this year?'},
  {label: 'Marriage timing', question: 'Is 2027 good for marriage?'},
  {label: 'Money & business', question: 'When should I start my business?'},
];

export function shouldShowStickyMobileCta(heroInputVisible: boolean): boolean {
  return !heroInputVisible;
}

const FAQ_ITEMS = HOME_FAQS_EN;

export const PublicLandingPage: React.FC<PublicLandingPageProps> = ({
  onStartApp,
  initialPaywallMode = 'live',
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [paywallMode, setPaywallMode] = useState<'beta' | 'live'>(initialPaywallMode);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [question, setQuestion] = useState<string>(() => resolveInitialFunnelQuestion() ?? '');
  const [animatedPlaceholder, setAnimatedPlaceholder] = useState<string>(
    HERO_PLACEHOLDER_QUESTIONS[0]
  );
  const [heroInputVisible, setHeroInputVisible] = useState<boolean>(true);

  const heroBoxRef = useRef<HTMLDivElement | null>(null);
  const heroInputRef = useRef<HTMLTextAreaElement | null>(null);
  const trackedHeroFocusRef = useRef<boolean>(false);
  const trackedQuestionTypedRef = useRef<boolean>(false);

  // Track hero_view once on mount
  useEffect(() => {
    void trackPublicFunnelEvent('hero_view', getOrCreateVisitorKey());
  }, []);

  // Fetch paywall mode quietly
  useEffect(() => {
    let active = true;
    void getPublicAuthConfig()
      .then((cfg) => {
        if (active && (cfg.paywallMode === 'beta' || cfg.paywallMode === 'live')) {
          setPaywallMode(cfg.paywallMode);
        }
      })
      .catch(() => {
        // Keep initialPaywallMode when offline or in static preview
      });
    return () => {
      active = false;
    };
  }, []);

  // Animated typing placeholder cycling through real questions (disabled under prefers-reduced-motion)
  useEffect(() => {
    if (reducedMotion || question.length > 0 || typeof window === 'undefined') {
      setAnimatedPlaceholder(HERO_PLACEHOLDER_QUESTIONS[0]);
      return;
    }

    let qIdx = 0;
    let charIdx = 0;
    let deleting = false;
    let timerId = 0;

    const step = () => {
      const target = HERO_PLACEHOLDER_QUESTIONS[qIdx];
      if (!deleting) {
        charIdx += 1;
        setAnimatedPlaceholder(target.slice(0, charIdx));
        if (charIdx >= target.length) {
          deleting = true;
          timerId = window.setTimeout(step, 1700);
          return;
        }
        timerId = window.setTimeout(step, 46);
      } else {
        charIdx -= 2;
        if (charIdx <= 0) {
          charIdx = 0;
          deleting = false;
          qIdx = (qIdx + 1) % HERO_PLACEHOLDER_QUESTIONS.length;
          setAnimatedPlaceholder('');
          timerId = window.setTimeout(step, 260);
          return;
        }
        setAnimatedPlaceholder(target.slice(0, charIdx));
        timerId = window.setTimeout(step, 24);
      }
    };

    timerId = window.setTimeout(step, 520);
    return () => window.clearTimeout(timerId);
  }, [reducedMotion, question.length]);

  // Show slim sticky mobile CTA only after visitor scrolls past the hero input
  useEffect(() => {
    const el = heroBoxRef.current;
    if (!el || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      setHeroInputVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        setHeroInputVisible(Boolean(entries[0]?.isIntersecting));
      },
      {threshold: 0.08}
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  void paywallMode;
  const showStickyMobileBar = shouldShowStickyMobileCta(heroInputVisible);

  const launchFunnelWithQuestion = (rawQ: string) => {
    const cleaned = rawQ.trim().slice(0, 280);
    saveFunnelDraft({
      ...(cleaned ? {question: cleaned} : {}),
      step: cleaned ? 'about' : 'question',
    });
    trackAnalyticsEvent('start_free_click', {source: 'hero', has_question: Boolean(cleaned)});
    void trackPublicFunnelEvent('hero_submit', getOrCreateVisitorKey());

    if (onStartApp) {
      onStartApp('start', cleaned || undefined);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.href = buildStartUrlWithQuestion(cleaned);
    }
  };

  const handleHeroSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    launchFunnelWithQuestion(question);
  };

  const handleHeroInputFocus = () => {
    if (!trackedHeroFocusRef.current) {
      trackedHeroFocusRef.current = true;
      void trackPublicFunnelEvent('hero_input_focus', getOrCreateVisitorKey());
    }
  };

  const handleHeroQuestionChange = (nextVal: string) => {
    setQuestion(nextVal);
    if (!trackedQuestionTypedRef.current && nextVal.trim().length > 0) {
      trackedQuestionTypedRef.current = true;
      trackAnalyticsEvent('question_typed', {source: 'hero'});
    }
  };

  const handleChipTap = (chipQuestion: string) => {
    setQuestion(chipQuestion);
    saveFunnelDraft({question: chipQuestion});
    if (!trackedQuestionTypedRef.current) {
      trackedQuestionTypedRef.current = true;
      trackAnalyticsEvent('question_typed', {source: 'hero_chip'});
    }
    void trackPublicFunnelEvent('chip_tap', getOrCreateVisitorKey());
    heroInputRef.current?.focus();
  };

  const scrollToHeroInput = () => {
    heroBoxRef.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });
    window.setTimeout(() => {
      heroInputRef.current?.focus();
    }, reducedMotion ? 0 : 280);
  };

  const handleStartLink = (e: React.MouseEvent<HTMLAnchorElement>) => {
    trackAnalyticsEvent('start_free_click', {source: 'closing_cta'});
    if (onStartApp) {
      e.preventDefault();
      onStartApp('start', question.trim() || undefined);
    }
  };

  return (
    <PublicSiteLayout activePath="/" onStartApp={onStartApp} fullBleed testId="public-landing-page">
      {/* ====================================================================
       * BAND 1: MOBILE-FIRST CONVERSION HERO (Everything above the fold on 390x844)
       * ==================================================================== */}
      <section className="relative overflow-hidden bg-[#0B0D29] pb-8 pt-4 sm:pb-14 sm:pt-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 72% 58% at 50% 28%, rgba(72, 74, 184, 0.28), transparent 72%), radial-gradient(ellipse 52% 44% at 78% 45%, rgba(242, 169, 59, 0.11), transparent 70%)',
          }}
        />
        <StarfieldCanvas />
        {/* Observatory Zodiac + Orbital Instrument: frames headline partly off-screen right on mobile */}
        <VedicChartWheel className="absolute -right-[148px] -top-4 h-[390px] w-[390px] opacity-90 sm:-right-[90px] sm:top-1/2 sm:h-[540px] sm:w-[540px] sm:-translate-y-1/2 lg:left-1/2 lg:right-auto lg:h-[600px] lg:w-[600px] lg:-translate-x-1/2" />
        {/* Measured contrast scrim behind headline so text stays WCAG AA over wheel lines */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 54% at 50% 42%, rgba(11, 13, 41, 0.72) 0%, rgba(11, 13, 41, 0.22) 62%, transparent 100%)',
          }}
        />

        <div className="relative z-10 mx-auto max-w-[720px] px-4 text-center sm:px-6">
          <div className="mb-2.5 flex justify-center sm:mb-3">
            <PrecisionReadout testId="hero-precision-readout" />
          </div>

          <h1
            data-testid="hero-headline"
            className="mx-auto max-w-[16ch] text-balance text-[1.75rem] font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:max-w-[20ch] sm:text-[3rem] lg:text-[3.4rem]"
          >
            Know WHEN to act, from your kundli.
          </h1>

          <p
            data-testid="hero-subline"
            className="mx-auto mt-3 max-w-[540px] text-[14.5px] leading-snug text-[#D4D5EE] sm:mt-4 sm:text-[17px] sm:leading-relaxed"
          >
            From your birth chart, we tell you the best months for work, marriage or money, and what
            to do next. First answer free.
          </p>

          {/* Hero Question Input Box (directly inside hero, static at first paint for LCP) */}
          <div ref={heroBoxRef} className="mx-auto mt-5 max-w-[560px] sm:mt-6">
            <form
              onSubmit={handleHeroSubmit}
              data-testid="hero-question-form"
              className="rounded-[20px] border border-white/18 bg-[#12163D]/92 p-2.5 text-left shadow-[0_20px_54px_rgba(4,5,24,0.62)] backdrop-blur-xl transition-colors focus-within:border-[#F7B84F]/65 sm:p-3"
            >
              <label htmlFor="hero-question-input" className="sr-only">
                Ask your free birth-chart question
              </label>
              <textarea
                ref={heroInputRef}
                id="hero-question-input"
                data-testid="hero-question-input"
                data-clarity-mask="true"
                rows={2}
                maxLength={280}
                value={question}
                onFocus={handleHeroInputFocus}
                onChange={(e) => handleHeroQuestionChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    launchFunnelWithQuestion(question);
                  }
                }}
                placeholder={animatedPlaceholder}
                className="w-full resize-none rounded-xl border-0 bg-transparent px-2.5 py-2 text-[16px] leading-snug text-[#FBF5E6] placeholder-[#9EA2CC] focus:outline-none sm:px-3 sm:py-2.5"
              />
              <div className="mt-1.5 flex items-center justify-end">
                <button
                  type="submit"
                  data-testid="landing-primary-cta"
                  className="dv-btn-sheen inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center whitespace-nowrap rounded-xl bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-5 py-2.5 text-[15px] font-semibold text-[#0E1030] shadow-[0_10px_26px_rgba(242,169,59,0.34)] transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0 sm:w-auto sm:rounded-full sm:px-6"
                >
                  Get my free answer →
                </button>
              </div>
            </form>

            {/* 3 Tappable Quick-Question Chips below box */}
            <div
              data-testid="hero-quick-chips"
              className="mt-3 flex flex-wrap items-center justify-center gap-2.5"
            >
              {HERO_QUICK_CHIPS.map((chip, idx) => {
                const isSelected = question.trim() === chip.question;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    data-testid={`hero-chip-${idx}`}
                    aria-pressed={isSelected}
                    onClick={() => handleChipTap(chip.question)}
                    className={`dv-chip-glow inline-flex min-h-[44px] cursor-pointer items-center whitespace-nowrap rounded-full border px-4 py-2 text-xs font-medium transition-all duration-150 sm:text-[13px] ${
                      isSelected
                        ? 'border-[#F7B84F]/80 bg-[#F2A93B]/18 text-[#FBF5E6] shadow-[0_0_20px_rgba(247,184,79,0.24)]'
                        : 'border-white/14 bg-white/[0.05] text-[#D4D5EE] hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {/* Tiny muted trust line + small text link for sample answer */}
            <div className="mt-3.5 flex flex-col items-center gap-1">
              <p
                data-testid="hero-trust-line"
                className="m-0 text-[12px] tracking-[0.01em] text-[#9EA2CC]"
              >
                No call. No login to start. Private.
              </p>
              <a
                href="/sample"
                data-testid="landing-secondary-cta"
                className="inline-flex min-h-[44px] items-center px-3 text-xs font-medium text-[#F7B84F]/90 no-underline underline-offset-4 hover:text-[#F7B84F] hover:underline"
              >
                See a sample answer →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
       * BAND 2: "HOW WE'RE DIFFERENT" — 3 Compact Icon Tiles + Credibility Line
       * ==================================================================== */}
      <section
        data-testid="how-different-section"
        className="border-y border-white/[0.07] bg-[#0E1030] py-7 sm:py-10"
      >
        <div className="mx-auto max-w-[920px] px-4 sm:px-6">
          <RevealOnScroll className="relative">
            {/* Hairline constellation lines connecting the 3 tiles when entering view */}
            <svg
              data-testid="different-constellation-lines"
              viewBox="0 0 920 64"
              fill="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-1/2 z-0 hidden h-16 w-full -translate-y-1/2 sm:block"
            >
              <line
                x1="160"
                y1="32"
                x2="460"
                y2="24"
                stroke="#F7B84F"
                strokeOpacity="0.34"
                strokeWidth="1"
                strokeDasharray="4 4"
                className="dv-constellation-line"
              />
              <line
                x1="460"
                y1="24"
                x2="760"
                y2="34"
                stroke="#6FE3A5"
                strokeOpacity="0.34"
                strokeWidth="1"
                strokeDasharray="4 4"
                className="dv-constellation-line"
              />
              <circle cx="310" cy="28" r="2" fill="#F7B84F" fillOpacity="0.72" />
              <circle cx="610" cy="29" r="2" fill="#6FE3A5" fillOpacity="0.72" />
            </svg>
            <div className="dv-no-scrollbar relative z-10 -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0">
            {/* Tile 1: Calendar */}
            <div className="flex min-w-[218px] shrink-0 snap-start items-center gap-3 rounded-2xl border border-white/10 bg-[#12163D]/78 px-4 py-3.5 sm:min-w-0">
              <span
                aria-hidden="true"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F2A93B]/14 text-[#F7B84F]"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <rect
                    x="3.5"
                    y="5"
                    width="17"
                    height="15.5"
                    rx="2.5"
                    stroke="currentColor"
                    strokeWidth="1.75"
                  />
                  <path
                    d="M8 3.5V6.5M16 3.5V6.5M3.5 9.5H20.5"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                  <circle cx="12" cy="14.5" r="1.5" fill="currentColor" />
                </svg>
              </span>
              <span className="text-[13.5px] font-medium leading-snug text-[#FBF5E6]">
                Real dates, not vague hints
              </span>
            </div>

            {/* Tile 2: Checklist */}
            <div className="flex min-w-[218px] shrink-0 snap-start items-center gap-3 rounded-2xl border border-white/10 bg-[#12163D]/78 px-4 py-3.5 sm:min-w-0">
              <span
                aria-hidden="true"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#4FCB8A]/14 text-[#6FE3A5]"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M4.5 7.5L6.5 9.5L9.5 6M12.5 8H19.5M4.5 16L6.5 18L9.5 14.5M12.5 16.5H19.5"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="text-[13.5px] font-medium leading-snug text-[#FBF5E6]">
                Concrete steps you can take
              </span>
            </div>

            {/* Tile 3: Shield */}
            <div className="flex min-w-[218px] shrink-0 snap-start items-center gap-3 rounded-2xl border border-white/10 bg-[#12163D]/78 px-4 py-3.5 sm:min-w-0">
              <span
                aria-hidden="true"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#B9BBDD]/14 text-[#FBF5E6]"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 3.5L19 6.5V11.8C19 16.1 16 19.6 12 21C8 19.6 5 16.1 5 11.8V6.5L12 3.5Z"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M9.2 12.2L11.2 14.2L15 10.4"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="text-[13.5px] font-medium leading-snug text-[#FBF5E6]">
                No scare stories. No gemstones to buy.
              </span>
            </div>
            </div>
          </RevealOnScroll>

          <p
            data-testid="credibility-line"
            className="mt-4 text-center text-xs text-[#9EA2CC] sm:text-[13px]"
          >
            Our astrologer comes from three generations of astrologers. The app is built by people
            from IIT and ISB.
          </p>
        </div>
      </section>

      {/* ====================================================================
       * BAND 3: LIVE SAMPLE ANSWER CARD (Animated sequence directly after tiles)
       * ==================================================================== */}
      <section className="bg-[#12163D] py-12 sm:py-18">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
          <RevealOnScroll tiltIn>
            <div className="mb-6 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                SEE IT IN ACTION
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-[#FBF5E6] sm:text-3xl">
                What an answer actually looks like.
              </h2>
            </div>

            <LiveSampleAnswerCard
              onGetYoursClick={() => {
                if (question.trim()) {
                  launchFunnelWithQuestion(question);
                } else {
                  scrollToHeroInput();
                }
              }}
            />
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 4: VISUAL 3-STEP STRIP
       * ==================================================================== */}
      <section id="how-it-works" className="scroll-mt-20 bg-[#0E1030] py-12 sm:py-16">
        <div className="mx-auto max-w-[1120px] space-y-6 px-4 sm:px-6">
          <RevealOnScroll>
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                  HOW IT WORKS
                </p>
                <h2 className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-[#FBF5E6] sm:text-3xl">
                  Ask a question. Get your dates in under a minute.
                </h2>
              </div>
              <p className="text-sm text-[#B9BBDD]">
                We run your real chart math and write out plain next steps.
              </p>
            </div>
            <div className="mt-6">
              <VisualThreeStepStrip />
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 5: PHONE MOCKUP SHOWCASE
       * ==================================================================== */}
      <section className="bg-[#12163D] py-14 sm:py-20">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
          <RevealOnScroll>
            <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="lg:col-span-6">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                  THE APP
                </p>
                <h2 className="mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
                  Your timing dashboard, in your pocket.
                </h2>
                <p className="mt-3 max-w-md text-base text-[#D4D5EE]">
                  Today’s read, your next 15 days of Disha, and your saved answers in one place.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-4 text-xs font-medium text-[#B9BBDD]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#4FCB8A]" aria-hidden="true" />
                    Good time
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#F0B44C]" aria-hidden="true" />
                    Prepare
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#E5484D]" aria-hidden="true" />
                    Be careful
                  </span>
                </div>
              </div>
              <div className="lg:col-span-6">
                <AppPhoneMockup />
              </div>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 6: 01 · YEAR AT A GLANCE
       * ==================================================================== */}
      <section className="bg-[#0E1030] py-14 sm:py-20">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
          <RevealOnScroll tiltIn>
            <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
              <div className="lg:col-span-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                  01 · YEAR AT A GLANCE
                </p>
                <h2 className="mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-[2.2rem]">
                  See your entire year at once.
                </h2>
                <p className="mt-3 text-sm text-[#B9BBDD]">
                  Switch tabs or tap any month to inspect Career, Money, and Relationships.
                </p>
              </div>
              <div className="lg:col-span-8">
                <YearAtAGlanceCard />
              </div>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 7: 02 · DECISION CALENDAR
       * ==================================================================== */}
      <section className="bg-[#12163D] py-14 sm:py-20">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
          <RevealOnScroll tiltIn>
            <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
              <div className="order-1 lg:order-2 lg:col-span-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                  02 · DECISION CALENDAR
                </p>
                <h2 className="mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-[2.2rem]">
                  Pick the right days to act.
                </h2>
                <p className="mt-3 text-sm text-[#B9BBDD]">
                  Tap highlighted dates to spot strong openings and days to pause.
                </p>
              </div>
              <div className="order-2 lg:order-1 lg:col-span-8">
                <DecisionCalendarCard />
              </div>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 8: 03 · ASK ANYTHING
       * ==================================================================== */}
      <section className="bg-[#0E1030] py-14 sm:py-20">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
          <RevealOnScroll tiltIn>
            <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
              <div className="lg:col-span-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                  03 · ASK ANYTHING
                </p>
                <h2 className="mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-[2.2rem]">
                  Ask anything. Get a straight answer.
                </h2>
                <p className="mt-3 text-sm text-[#B9BBDD]">
                  A direct answer, the next three phases, and what to do first.
                </p>
                <a
                  href="/sample"
                  className="mt-1 inline-flex min-h-[44px] items-center text-sm font-medium text-[#F7B84F] underline underline-offset-4"
                >
                  Read full sample
                </a>
              </div>
              <div className="lg:col-span-8">
                <AskAnythingMockCard />
              </div>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 9: 04 · 15-DAY DISHA
       * ==================================================================== */}
      <section className="bg-[#12163D] py-14 sm:py-20">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
          <RevealOnScroll tiltIn>
            <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
              <div className="order-1 lg:order-2 lg:col-span-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                  04 · 15-DAY DISHA
                </p>
                <h2 className="mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-[2.2rem]">
                  Your next fifteen days, mapped.
                </h2>
                <p className="mt-3 text-sm text-[#B9BBDD]">
                  15 days are free. Upgrade to 90 days if you want to plan a whole quarter.
                </p>
              </div>
              <div className="order-2 lg:order-1 lg:col-span-8">
                <Disha15DaysCard />
              </div>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 10: 05 · PRACTICAL STEPS
       * ==================================================================== */}
      <section className="bg-[#0E1030] py-14 sm:py-20">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
          <RevealOnScroll>
            <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
              <div className="lg:col-span-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                  05 · PRACTICAL STEPS
                </p>
                <h2 className="mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-[2.2rem]">
                  Clear actions, timed to your chart.
                </h2>
                <p className="mt-3 text-sm text-[#B9BBDD]">
                  Simple things to do in each window, instead of generic horoscopes.
                </p>
              </div>
              <div className="lg:col-span-8">
                <PracticalStepsCard />
              </div>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 11: PRICING VISUAL (3 Clean Price Cards)
       * ==================================================================== */}
      <section className="bg-[#12163D] py-14 sm:py-20">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6">
          <RevealOnScroll>
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                  PRICING
                </p>
                <h2 className="mt-2 text-3xl font-semibold tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
                  Start free. Pay only when you need more.
                </h2>
              </div>
            </div>

            <div className="mt-8 grid gap-5 sm:grid-cols-3">
              {/* Card 1: Free Start */}
              <div className="dv-card-lift flex flex-col justify-between rounded-[22px] border border-[#4FCB8A]/35 bg-[#0E1030]/85 p-6">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6FE3A5]">
                    Free start
                  </p>
                  <p className="mt-3 text-3xl font-semibold text-[#FBF5E6] tabular-nums">₹0</p>
                  <p className="mt-2.5 text-sm text-[#D4D5EE]">
                    Your first question and 15 days of Disha, free.
                  </p>
                </div>
              </div>

              {/* Card 2: Question Packs */}
              <div className="dv-card-lift flex flex-col justify-between rounded-[22px] border border-[#F2A93B]/35 bg-[#0E1030]/85 p-6">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F7B84F]">
                    Question packs
                  </p>
                  <p className="mt-3 text-3xl font-semibold text-[#FBF5E6] tabular-nums">
                    {QUESTION_PACK_PRICES.pack1.formatted}
                    <span className="ml-2 text-sm font-medium text-[#9EA2CC]">
                      / {QUESTION_PACK_PRICES.pack3.formatted} /{' '}
                      {QUESTION_PACK_PRICES.pack10.formatted}
                    </span>
                  </p>
                  <p className="mt-2.5 text-sm text-[#D4D5EE]">
                    1, 3, or 10 questions. Valid for 12 months.
                  </p>
                </div>
              </div>

              {/* Card 3: Yearly & Couple Reports */}
              <div className="dv-card-lift flex flex-col justify-between rounded-[22px] border border-white/14 bg-[#0E1030]/85 p-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B9BBDD]">
                      Yearly &amp; Couple Reports
                    </p>
                  </div>
                  <p className="mt-3 text-3xl font-semibold text-[#FBF5E6] tabular-nums">
                    {REPORT_PRICES.yearly.formatted}
                    <span className="ml-2 text-sm font-medium text-[#9EA2CC]">
                      / {REPORT_PRICES.couple.formatted}
                    </span>
                  </p>
                  <p className="mt-2.5 text-sm text-[#D4D5EE]">
                    A full 12-month year report or a couple report. Pay once.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
              <a
                href="/pricing"
                className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#F7B84F] no-underline hover:underline"
              >
                See all prices &amp; refund details →
              </a>
              <a
                href="/about"
                className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#B9BBDD] no-underline hover:text-[#FBF5E6]"
              >
                Why Divyantar →
              </a>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 12: FAQ (4 Questions, Collapsed by Default)
       * ==================================================================== */}
      <section className="bg-[#0E1030] py-14 sm:py-20">
        <div className="mx-auto max-w-[840px] px-4 sm:px-6">
          <RevealOnScroll>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
              FAQ
            </p>
            <h2 className="mt-2 text-3xl font-semibold tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
              Quick answers.
            </h2>

            <div
              data-testid="landing-faq-list"
              className="mt-7 divide-y divide-white/10 rounded-[22px] border border-white/12 bg-[#12163D]/70"
            >
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-[#FBF5E6] transition-colors hover:text-[#F7B84F] sm:px-6 sm:text-[15px]"
                    >
                      <span>{item.q}</span>
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 20 20"
                        fill="none"
                        aria-hidden="true"
                        className={`shrink-0 text-[#9EA2CC] transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#F7B84F]' : ''
                        }`}
                      >
                        <path
                          d="M5 7.5L10 12.5L15 7.5"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-5 text-sm leading-relaxed text-[#D4D5EE] sm:px-6">
                        <p>{item.a}</p>
                        {item.link && (
                          <a
                            href={item.link.href}
                            className="mt-2 inline-flex min-h-[44px] items-center text-xs font-semibold text-[#F7B84F] no-underline hover:underline"
                          >
                            {item.link.label} →
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * BAND 13: CLEAN CLOSING CTA
       * ==================================================================== */}
      <section className="relative overflow-hidden bg-gradient-to-b from-[#161B4D] to-[#0E1030] pb-24 pt-16 text-center sm:py-20">
        <div className="relative z-10 mx-auto max-w-xl px-4 sm:px-6">
          <RevealOnScroll>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F7B84F]">
              GET STARTED
            </p>
            <h2 className="mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
              Know when to move, and when to wait.
            </h2>
            <div className="mt-7 flex justify-center">
              <a
                href="/start"
                onClick={handleStartLink}
                className="dv-btn-sheen inline-flex min-h-[50px] items-center justify-center whitespace-nowrap rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-8 py-3 text-base font-semibold text-[#0E1030] no-underline shadow-[0_14px_34px_rgba(242,169,59,0.34)] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
              >
                Get my free answer →
              </a>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ====================================================================
       * STICKY MOBILE BOTTOM CTA (Only visible after scrolling past hero input; hidden on md+)
       * ==================================================================== */}
      <div
        data-testid="sticky-mobile-cta"
        data-visible={showStickyMobileBar ? 'true' : 'false'}
        aria-hidden={!showStickyMobileBar}
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-white/12 bg-[#0B0D29]/95 px-3 py-2 backdrop-blur-xl transition-transform duration-200 md:hidden ${
          showStickyMobileBar
            ? 'translate-y-0 pointer-events-auto'
            : 'translate-y-full pointer-events-none'
        }`}
      >
        <button
          type="button"
          tabIndex={showStickyMobileBar ? 0 : -1}
          onClick={scrollToHeroInput}
          className="inline-flex min-h-[44px] h-[44px] w-full cursor-pointer items-center justify-center whitespace-nowrap rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-5 text-sm font-semibold text-[#0E1030] shadow-[0_8px_22px_rgba(242,169,59,0.32)]"
        >
          Ask your question free →
        </button>
      </div>
    </PublicSiteLayout>
  );
};
