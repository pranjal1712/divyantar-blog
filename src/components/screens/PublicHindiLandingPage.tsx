import React, {useRef, useState} from 'react';
import {HOME_FAQS_HI, TOPIC_PAGES_HI} from '../../../config/contentPages';
import {shouldIndexRashiAndHindi} from '../../../config/publicSeo';
import {trackAnalyticsEvent} from '../../lib/analytics';
import {trackPublicFunnelEvent} from '../../lib/publicApi';
import {
  buildStartUrlWithQuestion,
  getOrCreateVisitorKey,
  saveFunnelDraft,
} from '../../lib/funnelDraft';
import {QUESTION_PACK_PRICES, REPORT_PRICES} from '../../lib/pricingCatalog';
import {ContentInternalLinks} from '../public/ContentInternalLinks';
import {
  PrecisionReadout,
  StarfieldCanvas,
  VedicChartWheel,
} from '../public/CosmicVisuals';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

const HI_QUICK_CHIPS: ReadonlyArray<{label: string; question: string}> = [
  {label: 'करियर बदलाव', question: 'क्या मुझे इस साल जॉब बदलनी चाहिए?'},
  {label: 'विवाह समय', question: 'क्या 2027 मेरे विवाह के लिए अनुकूल है?'},
  {label: 'व्यापार और धन', question: 'मुझे अपना व्यापार कब शुरू करना चाहिए?'},
];

export const PublicHindiLandingPage: React.FC = () => {
  const [question, setQuestion] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const typedRef = useRef(false);

  const launch = (rawQ: string) => {
    const cleaned = rawQ.trim().slice(0, 280);
    saveFunnelDraft({
      ...(cleaned ? {question: cleaned} : {}),
      step: cleaned ? 'about' : 'question',
    });
    trackAnalyticsEvent('start_free_click', {source: 'hi_hero', lang: 'hi'});
    void trackPublicFunnelEvent('hero_submit', getOrCreateVisitorKey());
    if (typeof window !== 'undefined') {
      window.location.href = buildStartUrlWithQuestion(cleaned);
    }
  };

  return (
    <PublicSiteLayout activePath="/hi" fullBleed testId="public-hindi-landing-page">
      {/* Hero */}
      <section className="relative overflow-hidden bg-[#0B0D29] pb-10 pt-5 sm:pb-16 sm:pt-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 72% 58% at 50% 28%, rgba(72, 74, 184, 0.28), transparent 72%), radial-gradient(ellipse 52% 44% at 78% 45%, rgba(242, 169, 59, 0.11), transparent 70%)',
          }}
        />
        <StarfieldCanvas />
        <VedicChartWheel className="absolute -right-[148px] -top-4 h-[390px] w-[390px] opacity-90 sm:-right-[90px] sm:top-1/2 sm:h-[540px] sm:w-[540px] sm:-translate-y-1/2 lg:left-1/2 lg:right-auto lg:h-[600px] lg:w-[600px] lg:-translate-x-1/2" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 54% at 50% 42%, rgba(11, 13, 41, 0.72) 0%, rgba(11, 13, 41, 0.22) 62%, transparent 100%)',
          }}
        />

        <div className="relative z-10 mx-auto max-w-[720px] px-4 text-center sm:px-6">
          <div className="mb-3 flex flex-wrap items-center justify-center gap-3">
            <PrecisionReadout testId="hi-hero-precision-readout" />
            <a
              href="/"
              hrefLang={shouldIndexRashiAndHindi() ? 'en' : undefined}
              className="inline-flex min-h-[44px] items-center rounded-full border border-white/15 bg-white/[0.05] px-4 text-xs font-medium text-[#D4D5EE] no-underline hover:border-[#F7B84F]/50 hover:text-[#FBF5E6]"
            >
              English
            </a>
          </div>

          <h1 className="mx-auto max-w-[20ch] text-balance text-[2.1rem] font-semibold leading-[1.15] tracking-[-0.02em] text-[#FBF5E6] sm:text-[3rem]">
            जानें{' '}
            <span className="dv-serif font-normal italic text-[#F7B84F]">कब</span>{' '}
            कदम उठाना सही है।
          </h1>

          <p className="mx-auto mt-3 max-w-[560px] text-[15px] leading-relaxed text-[#D4D5EE] sm:text-[17px]">
            आपकी असली जन्म कुंडली से जानें काम, शादी और पैसों के लिए सही महीने कौन से हैं, और क्या
            कदम उठाना है। पहला जवाब मुफ़्त है।
          </p>

          <div className="mx-auto mt-5 max-w-[560px]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                launch(question);
              }}
              className="rounded-[20px] border border-white/18 bg-[#12163D]/92 p-2.5 text-left shadow-[0_20px_54px_rgba(4,5,24,0.62)] backdrop-blur-xl transition-colors focus-within:border-[#F7B84F]/65 sm:p-3"
            >
              <label htmlFor="hi-hero-question-input" className="sr-only">
                अपना मुफ़्त जन्म कुंडली प्रश्न पूछें
              </label>
              <textarea
                ref={inputRef}
                id="hi-hero-question-input"
                data-clarity-mask="true"
                rows={2}
                maxLength={280}
                value={question}
                onChange={(e) => {
                  setQuestion(e.target.value);
                  if (!typedRef.current && e.target.value.trim().length > 0) {
                    typedRef.current = true;
                    trackAnalyticsEvent('question_typed', {source: 'hi_hero', lang: 'hi'});
                  }
                }}
                placeholder="क्या मुझे इस साल जॉब बदलनी चाहिए?"
                className="w-full resize-none rounded-xl border-0 bg-transparent px-2.5 py-2 text-[16px] leading-snug text-[#FBF5E6] placeholder-[#9EA2CC] focus:outline-none sm:px-3 sm:py-2.5"
              />
              <div className="mt-1.5 flex items-center justify-end">
                <button
                  type="submit"
                  className="dv-btn-sheen inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center whitespace-nowrap rounded-xl bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-5 py-2.5 text-[15px] font-semibold text-[#0E1030] shadow-[0_10px_26px_rgba(242,169,59,0.34)] sm:w-auto sm:rounded-full sm:px-6"
                >
                  मेरा मुफ़्त उत्तर पाएं →
                </button>
              </div>
            </form>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
              {HI_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    setQuestion(chip.question);
                    saveFunnelDraft({question: chip.question});
                    if (!typedRef.current) {
                      typedRef.current = true;
                      trackAnalyticsEvent('question_typed', {source: 'hi_hero_chip', lang: 'hi'});
                    }
                    inputRef.current?.focus();
                  }}
                  className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-white/14 bg-white/[0.05] px-4 py-2 text-xs font-medium text-[#D4D5EE] hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <p className="mt-3.5 text-[12px] text-[#9EA2CC]">
              कोई कॉल नहीं। शुरुआत के लिए लॉगिन नहीं। पूरी तरह निजी।
            </p>
          </div>
        </div>
      </section>

      {/* 3 Pillars */}
      <section className="border-y border-white/[0.07] bg-[#0E1030] py-10">
        <div className="mx-auto max-w-[960px] px-4 sm:px-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-[#12163D]/78 p-5">
              <h2 className="text-base font-semibold text-[#F7B84F]">पक्की तारीख़ें, गोलमोल बातें नहीं</h2>
              <p className="mt-2 text-sm text-[#D4D5EE]">
                विंशोत्तरी दशा और गोचर से सीधे पता चलता है कि कौन से महीने साथ देंगे और कब रुकना है।
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#12163D]/78 p-5">
              <h2 className="text-base font-semibold text-[#6FE3A5]">काम आने वाले कदम</h2>
              <p className="mt-2 text-sm text-[#D4D5EE]">
                हर जवाब में सरल कुंडली आधार और ऐसे साफ कदम मिलते हैं जिन पर आप आज से काम कर सकते हैं।
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#12163D]/78 p-5">
              <h2 className="text-base font-semibold text-[#FBF5E6]">कोई डर नहीं। कोई रत्न नहीं बेचना।</h2>
              <p className="mt-2 text-sm text-[#D4D5EE]">
                हमारे ज्योतिषी तीन पीढ़ियों से यही काम कर रहे हैं। ऐप IIT और ISB के लोगों ने बनाया है।
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Hindi Topic Guides */}
      <section className="bg-[#12163D] py-14">
        <div className="mx-auto max-w-[1040px] space-y-6 px-4 sm:px-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
              विषय मार्गदर्शिकाएँ
            </p>
            <h2 className="mt-2 text-2xl font-semibold text-[#FBF5E6] sm:text-3xl">
              जीवन के प्रमुख निर्णयों के लिए वैदिक समय मार्गदर्शन
            </h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {TOPIC_PAGES_HI.map((topic) => (
              <a
                key={topic.path}
                href={topic.path}
                className="dv-card-lift flex flex-col justify-between rounded-2xl border border-white/12 bg-[#0E1030]/85 p-5 no-underline transition-colors hover:border-[#F7B84F]/45"
              >
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F7B84F]">
                    {topic.eyebrow}
                  </p>
                  <h3 className="mt-2 text-lg font-semibold text-[#FBF5E6]">{topic.h1}</h3>
                  <p className="mt-2 text-sm text-[#B9BBDD]">{topic.subheadline}</p>
                </div>
                <span className="mt-4 inline-flex text-xs font-semibold text-[#F7B84F]">
                  विस्तार से पढ़ें →
                </span>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing Summary */}
      <section className="bg-[#0E1030] py-14">
        <div className="mx-auto max-w-[1040px] px-4 sm:px-6">
          <h2 className="text-2xl font-semibold text-[#FBF5E6] sm:text-3xl">
            शुरुआत मुफ़्त है। आगे जितना चाहिए, उसी के पैसे दें।
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-[#4FCB8A]/35 bg-[#12163D]/80 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6FE3A5]">
                मुफ़्त शुरुआत
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#FBF5E6]">₹0</p>
              <p className="mt-2 text-sm text-[#D4D5EE]">
                पहला सवाल और 15 दिन की दिशा बिल्कुल मुफ़्त।
              </p>
            </div>
            <div className="rounded-2xl border border-[#F2A93B]/35 bg-[#12163D]/80 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F7B84F]">
                सवाल पैक
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#FBF5E6]">
                {QUESTION_PACK_PRICES.pack1.formatted}{' '}
                <span className="text-sm font-normal text-[#9EA2CC]">
                  / {QUESTION_PACK_PRICES.pack3.formatted} / {QUESTION_PACK_PRICES.pack10.formatted}
                </span>
              </p>
              <p className="mt-2 text-sm text-[#D4D5EE]">
                1, 3 या 10 कुंडली सवाल। 12 महीने तक मान्य।
              </p>
            </div>
            <div className="rounded-2xl border border-white/14 bg-[#12163D]/80 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B9BBDD]">
                वार्षिक व जोड़ी रिपोर्ट
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#FBF5E6]">
                {REPORT_PRICES.yearly.formatted}{' '}
                <span className="text-sm font-normal text-[#9EA2CC]">
                  / {REPORT_PRICES.couple.formatted}
                </span>
              </p>
              <p className="mt-2 text-sm text-[#D4D5EE]">
                पूरे 12 महीने की वार्षिक रिपोर्ट या जोड़ी मिलान रिपोर्ट। एक बार भुगतान।
              </p>
            </div>
          </div>
          <div className="mt-5">
            <a
              href="/pricing"
              className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#F7B84F] no-underline hover:underline"
            >
              सभी कीमतें और प्लान देखें →
            </a>
          </div>
        </div>
      </section>

      {/* FAQs */}
      <section className="bg-[#12163D] py-14">
        <div className="mx-auto max-w-[840px] px-4 sm:px-6">
          <h2 className="text-2xl font-semibold text-[#FBF5E6] sm:text-3xl">सामान्य प्रश्न</h2>
          <div className="mt-6 divide-y divide-white/10 rounded-[22px] border border-white/12 bg-[#0E1030]/80">
            {HOME_FAQS_HI.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-[#FBF5E6]"
                  >
                    <span>{item.q}</span>
                    <span aria-hidden="true" className="text-[#F7B84F]">
                      {isOpen ? '−' : '+'}
                    </span>
                  </button>
                  <div className={`px-5 pb-4 text-sm leading-relaxed text-[#D4D5EE] ${isOpen ? '' : 'hidden'}`}>
                    <p>{item.a}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Internal Linking */}
      <section className="bg-[#0E1030] py-12">
        <div className="mx-auto max-w-[920px] px-4 sm:px-6">
          <ContentInternalLinks lang="hi" currentPath="/hi" />
        </div>
      </section>
    </PublicSiteLayout>
  );
};
