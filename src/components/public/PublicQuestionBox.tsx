import React, {useRef, useState} from 'react';
import {trackAnalyticsEvent} from '../../lib/analytics';
import {trackPublicFunnelEvent} from '../../lib/publicApi';
import {
  buildStartUrlWithQuestion,
  getOrCreateVisitorKey,
  saveFunnelDraft,
} from '../../lib/funnelDraft';

export interface PublicQuestionBoxProps {
  heading: string;
  subtext: string;
  placeholder: string;
  buttonLabel: string;
  quickChips: ReadonlyArray<{label: string; question: string}>;
  source: string;
  lang?: 'en' | 'hi';
  testId?: string;
}

export const PublicQuestionBox: React.FC<PublicQuestionBoxProps> = ({
  heading,
  subtext,
  placeholder,
  buttonLabel,
  quickChips,
  source,
  lang = 'en',
  testId = 'content-question-box',
}) => {
  const [question, setQuestion] = useState('');
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const typedTrackedRef = useRef(false);

  const launch = (rawQ: string) => {
    const cleaned = rawQ.trim().slice(0, 280);
    saveFunnelDraft({
      ...(cleaned ? {question: cleaned} : {}),
      step: cleaned ? 'about' : 'question',
    });
    trackAnalyticsEvent('start_free_click', {source, lang});
    void trackPublicFunnelEvent('hero_submit', getOrCreateVisitorKey());
    if (typeof window !== 'undefined') {
      window.location.href = buildStartUrlWithQuestion(cleaned);
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    launch(question);
  };

  const handleChange = (val: string) => {
    setQuestion(val);
    if (!typedTrackedRef.current && val.trim().length > 0) {
      typedTrackedRef.current = true;
      trackAnalyticsEvent('question_typed', {source, lang});
    }
  };

  const handleChip = (chipQ: string) => {
    setQuestion(chipQ);
    saveFunnelDraft({question: chipQ});
    if (!typedTrackedRef.current) {
      typedTrackedRef.current = true;
      trackAnalyticsEvent('question_typed', {source: `${source}_chip`, lang});
    }
    void trackPublicFunnelEvent('chip_tap', getOrCreateVisitorKey());
    inputRef.current?.focus();
  };

  return (
    <section
      data-testid={testId}
      className="rounded-[24px] border border-[#F2A93B]/30 bg-gradient-to-br from-[#161B4D]/92 via-[#12163D]/95 to-[#0E1030] p-5 shadow-[0_20px_54px_rgba(4,5,24,0.52)] sm:p-7"
    >
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#F2A93B]">
          {lang === 'hi' ? 'पहला उत्तर मुफ़्त' : 'FIRST ANSWER FREE'}
        </p>
        <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#FBF5E6] sm:text-[1.75rem]">
          {heading}
        </h2>
        <p className="text-sm leading-relaxed text-[#D4D5EE]">{subtext}</p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-4 rounded-[18px] border border-white/16 bg-[#0B0D29]/85 p-2.5 transition-colors focus-within:border-[#F7B84F]/65 sm:p-3"
      >
        <label htmlFor={`${testId}-input`} className="sr-only">
          {heading}
        </label>
        <textarea
          ref={inputRef}
          id={`${testId}-input`}
          data-testid={`${testId}-input`}
          data-clarity-mask="true"
          rows={2}
          maxLength={280}
          value={question}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              launch(question);
            }
          }}
          placeholder={placeholder}
          className="w-full resize-none rounded-xl border-0 bg-transparent px-2.5 py-2 text-[15.5px] leading-snug text-[#FBF5E6] placeholder-[#9EA2CC] focus:outline-none"
        />
        <div className="mt-2 flex items-center justify-end">
          <button
            type="submit"
            data-testid={`${testId}-submit`}
            className="dv-btn-sheen inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center whitespace-nowrap rounded-xl bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-6 py-2.5 text-[15px] font-semibold text-[#0E1030] shadow-[0_10px_26px_rgba(242,169,59,0.3)] transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0 sm:w-auto sm:rounded-full"
          >
            {buttonLabel}
          </button>
        </div>
      </form>

      <div className="mt-3 flex flex-wrap gap-2.5">
        {quickChips.map((chip) => {
          const isSelected = question.trim() === chip.question;
          return (
            <button
              key={chip.label}
              type="button"
              onClick={() => handleChip(chip.question)}
              className={`inline-flex min-h-[44px] cursor-pointer items-center rounded-full border px-4 py-2 text-xs font-medium transition-all ${
                isSelected
                  ? 'border-[#F7B84F]/80 bg-[#F2A93B]/20 text-[#FBF5E6]'
                  : 'border-white/14 bg-white/[0.05] text-[#D4D5EE] hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-xs text-[#9EA2CC]">
        {lang === 'hi'
          ? 'कोई कॉल नहीं। शुरुआत के लिए लॉगिन नहीं। पूर्णतः निजी।'
          : 'No call. No login to start. Private.'}
      </p>
    </section>
  );
};
