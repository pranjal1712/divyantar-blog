import React from 'react';
import {renderToString} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {buildAskBankSeedRows} from '../api/content/askBankSeed.ts';
import {computeChart} from '../api/chart/engine.ts';
import {computeVimshottariDasha} from '../api/chart/dasha.ts';
import {addFamilyMember, resetFamilyMemoryForTest} from '../api/family/service.ts';
import {validateModelOutputLanguage} from '../api/guidance/language.ts';
import {classifySafetyInput} from '../api/safety/classifier.ts';
import {
  getPrecisionContextAnswers,
  savePrecisionContextAnswer,
  submitAskQuestion,
  submitFreeFollowUp,
} from '../api/ask/service.ts';
import {
  buildThreeTurnContextSummary,
  resolveMultiTurnFollowUp,
  validateV3PersonSpecificity,
} from '../api/ask/v3Builder.ts';
import {getDishaForProfile} from '../api/reports/service.ts';
import type {ChartInput, NakshatraInfo} from '../src/types/chart.ts';
import type {AskRecord, LanguageCode} from '../src/types/divtara.ts';
import {AppStoreProvider} from '../src/store/useAppStore';
import {HomeTab} from '../src/components/tabs/HomeTab';
import {AskTab} from '../src/components/tabs/AskTab';
import {PlanTab} from '../src/components/tabs/PlanTab';
import {ReportsTab} from '../src/components/tabs/ReportsTab';
import {ServicesTab} from '../src/components/tabs/ServicesTab';
import {BirthChartOverlay} from '../src/components/overlays/BirthChartOverlay';
import {Disha90DayTimeline} from '../src/components/compass/Disha90DayTimeline';
import fs from 'node:fs';
import path from 'node:path';

const DATE_IST = '2026-12-18';
const NOW_DATE = new Date('2026-12-18T06:00:00Z');

const OWNER_CHART_INPUT: ChartInput = {
  birthDate: '1991-06-14',
  birthTime: '08:45',
  timeConfidence: 'exact',
  lat: 28.6139,
  lng: 77.209,
  asOfDate: DATE_IST,
};

const WIFE_CHART_INPUT: ChartInput = {
  birthDate: '1993-11-22',
  birthTime: '14:20',
  timeConfidence: 'exact',
  lat: 19.076,
  lng: 72.8777,
  asOfDate: DATE_IST,
};

const TIME_UNKNOWN_CHART_INPUT: ChartInput = {
  birthDate: '1989-03-10',
  birthTime: null,
  timeConfidence: 'unknown',
  lat: 12.9716,
  lng: 77.5946,
  asOfDate: DATE_IST,
};

function makeGroundedAstroParsed(lang: LanguageCode, chart: ReturnType<typeof computeChart>) {
  const maha = chart.dasha.currentMahadasha.lord;
  const antar = chart.dasha.currentAntardasha.lord;
  const moonSign = chart.planets.Moon.sign;
  const factIds = Object.keys(chart.chartFacts).slice(0, 3);
  if (lang === 'hi') {
    return {
      factIds,
      verdict_line: `आपकी ${moonSign} चंद्र राशि और ${maha}–${antar} दशा इस समय योजनाबद्ध कदम बढ़ाने का स्पष्ट संकेत दे रही है।`,
      empathyLine: `आपकी ${moonSign} चंद्र राशि और ${maha}–${antar} दशा इस समय योजनाबद्ध कदम बढ़ाने का स्पष्ट संकेत दे रही है।`,
      timingAnswer: `जनवरी 2027 से मार्च 2027 के बीच आपकी ${maha}–${antar} दशा में गति बढ़ेगी।`,
      basedOnLine: `आधार: ${moonSign} चंद्र राशि और ${maha}–${antar} दशा।`,
      whatToWatch: 'अधूरी जानकारी पर जल्दबाज़ी में निर्णय लेने से बचें।',
      onePracticalStep: 'इस सप्ताह अपने मुख्य विकल्पों को लिखकर एक प्राथमिकता तय करें।',
      direct_answer: `आपकी ${moonSign} चंद्र राशि और ${maha}–${antar} दशा इस समय योजनाबद्ध कदम बढ़ाने का स्पष्ट संकेत दे रही है।`,
      chart_reading: `आपकी कुंडली में ${moonSign} चंद्र राशि और ${maha}–${antar} दशा स्पष्ट दिशा दिखा रही है।`,
      why_timing: `${maha}–${antar} दशा के अगले 90 दिनों में अनुकूल खिड़की बन रही है।`,
      what_it_means: 'यह समय तैयारी को ठोस परिणाम में बदलने का है।',
      what_to_do_steps: [
        {step: 'अपनी प्राथमिकताएँ लिखित रूप में तय करें।', why: `${maha}–${antar} दशा अनुशासन से लाभ देती है।`},
        {step: 'जनवरी 2027 में महत्वपूर्ण बातचीत रखें।', why: `${moonSign} चंद्र के साथ गोचर सहायक है।`},
      ],
      watch_out_for: 'बिना लिखित पुष्टि के बड़ा वादा न करें।',
      follow_ups: [
        {question: 'अगले 3 महीनों में किस तारीख को कदम बढ़ाऊँ?', intent: 'when_timing'},
        {question: 'इसमें सबसे बड़ी सावधानी क्या रखूँ?', intent: 'outlook'},
        {question: 'क्या अगले साल भी यही रुझान रहेगा?', intent: 'outlook'},
      ],
      verdict_chip: 'Supportive',
    };
  }
  if (lang === 'hinglish') {
    return {
      factIds,
      verdict_line: `Aapki ${moonSign} Moon rashi aur ${maha}–${antar} dasha is samay steady progress ka clear signal de rahi hai.`,
      empathyLine: `Aapki ${moonSign} Moon rashi aur ${maha}–${antar} dasha is samay steady progress ka clear signal de rahi hai.`,
      timingAnswer: `Jan 2027 se Mar 2027 ke beech ${maha}–${antar} dasha mein achhi momentum window dikh rahi hai.`,
      basedOnLine: `Aadhar: ${moonSign} Moon rashi aur ${maha}–${antar} dasha.`,
      whatToWatch: 'Bina poori details verify kiye jaldi commitment mat kijiye.',
      onePracticalStep: 'Is hafte apni top priority shortlist karke ek concrete baat aage badhayein.',
      direct_answer: `Aapki ${moonSign} Moon rashi aur ${maha}–${antar} dasha is samay steady progress ka clear signal de rahi hai.`,
      chart_reading: `Aapki kundli mein ${moonSign} Moon aur ${maha}–${antar} dasha practical growth dikha rahi hai.`,
      why_timing: `${maha}–${antar} dasha ke agle 3 mahine mein supportive window ban rahi hai.`,
      what_it_means: 'Yeh waqt steady preparation ko real results mein badalne ka hai.',
      what_to_do_steps: [
        {step: 'Apne top 2 options shortlist karein.', why: `${maha}–${antar} dasha structured effort ko reward karti hai.`},
        {step: 'Jan 2027 mein key conversation schedule karein.', why: `${moonSign} Moon ke saath transit support mil raha hai.`},
      ],
      watch_out_for: 'Emotional rush mein koi final decision mat lein.',
      follow_ups: [
        {question: 'Agle 3 mahine mein kaunsa din sabse clear hai?', intent: 'when_timing'},
        {question: 'Is decision mein kis baat ka sabse zyada dhyan rakhna hai?', intent: 'outlook'},
        {question: 'Kya agle saal bhi yahi trend rahega?', intent: 'outlook'},
      ],
      verdict_chip: 'Supportive',
    };
  }
  return {
    factIds,
    verdict_line: `Your ${moonSign} Moon chart in ${maha}–${antar} dasha favors steady, well-prepared progress right now.`,
    empathyLine: `Your ${moonSign} Moon chart in ${maha}–${antar} dasha favors steady, well-prepared progress right now.`,
    timingAnswer: `Your clearest window opens between Jan 2027 and Mar 2027 under ${maha}–${antar} dasha.`,
    basedOnLine: `Based on your ${moonSign} Moon and ${maha}–${antar} dasha.`,
    whatToWatch: 'Avoid rushing into verbal agreements without written terms.',
    onePracticalStep: 'Shortlist your top two options this week and confirm key terms in writing.',
    direct_answer: `Your ${moonSign} Moon chart in ${maha}–${antar} dasha favors steady, well-prepared progress right now.`,
    chart_reading: `With ${moonSign} Moon and ${maha}–${antar} dasha active, your chart favors disciplined steps over sudden leaps.`,
    why_timing: `The ${maha}–${antar} period aligns with supportive transit windows across the next quarter.`,
    what_it_means: 'Preparation made now converts cleanly into measurable outcomes over the next few months.',
    what_to_do_steps: [
      {step: 'Write down your core criteria before saying yes.', why: `${maha}–${antar} dasha rewards deliberate structure.`},
      {step: 'Schedule key conversations in Jan 2027.', why: `Transits over your ${moonSign} Moon support clearer dialogue then.`},
    ],
    watch_out_for: 'Do not over-commit before all numbers and timelines are verified.',
    follow_ups: [
      {question: 'Which exact week next month is clearest to act?', intent: 'when_timing'},
      {question: 'What is the main risk I should avoid here?', intent: 'outlook'},
      {question: 'Is it the same for next year?', intent: 'outlook'},
    ],
    verdict_chip: 'Supportive',
  };
}

describe('Divyantar v3 — Phase 1 (Reliability, Safety, v3 Structure, Multi-Turn, Language, Dasha)', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetFamilyMemoryForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  // =========================================================================
  // A) RELIABILITY: Flash-Lite retry -> engine-only fallback + ALL 92 starters x 3 languages
  // =========================================================================
  describe('A) Zero dead-end errors: Flash-Lite retry, engine-only fallback, and all 92 predefined questions in EN/HI/Hinglish', () => {
    it('retries once on Flash-Lite when primary Gemini fails and returns a valid v3 answer', async () => {
      const uid = `v3_retry_flashlite_${Date.now()}`;
      const chart = computeChart(OWNER_CHART_INPUT);
      let fastCalls = 0;

      const res = await submitAskQuestion(
        {
          uid,
          question: 'Is this a good time to switch jobs?',
          situation: 'career',
          language: 'en',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => {
            throw new Error('Simulated primary Gemini 503');
          },
          geminiFastCaller: async () => {
            fastCalls += 1;
            return {
              parsed: makeGroundedAstroParsed('en', chart),
              inputTokens: 800,
              outputTokens: 280,
              model: 'gemini-3.1-flash-lite',
            };
          },
        }
      );

      expect(res.ask).toBeTruthy();
      expect(fastCalls).toBeGreaterThanOrEqual(1);
      expect(res.ask!.answer!.empathyLine).not.toMatch(/couldn't prepare your answer/i);
      expect(res.ask!.answer!.v3).toBeTruthy();
      expect(res.ask!.answerTrace?.generation.fallbackUsed).toBe(true);
    });

    it('falls back to a grounded engine-only answer built from rules + chart facts when BOTH primary and Flash-Lite fail (never a dead end)', async () => {
      const uid = `v3_engine_fallback_${Date.now()}`;

      const res = await submitAskQuestion(
        {
          uid,
          question: 'When will I get a promotion in my career?',
          situation: 'career',
          language: 'en',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => {
            throw new Error('Primary model timeout');
          },
          geminiFastCaller: async () => {
            throw new Error('Flash-Lite 503 unavailable');
          },
        }
      );

      expect(res.ask).toBeTruthy();
      expect(res.ask!.answer!.empathyLine).not.toMatch(/couldn't prepare your answer/i);
      expect(res.ask!.answer!.v3).toBeTruthy();
      expect(res.ask!.answer!.v3?.shortAnswer.lines.length).toBeGreaterThan(20);
      expect(res.ask!.answer!.v3?.whatChartSays?.factors.length).toBeGreaterThanOrEqual(2);
      expect(res.ask!.answerTrace?.generation.fallbackUsed).toBe(true);
      expect(res.ask!.answerTrace?.rules.matchedCount).toBeGreaterThanOrEqual(0);
    });

    it('answers ALL 92 predefined Ask Bank questions in EN, HI, and Hinglish (276 cases) without ever returning a dead-end error', async () => {
      const rows = buildAskBankSeedRows();
      expect(rows.length).toBeGreaterThanOrEqual(90);

      const langs: Array<{code: LanguageCode; field: 'text_en' | 'text_hinglish' | 'text_hi'}> = [
        {code: 'en', field: 'text_en'},
        {code: 'hinglish', field: 'text_hinglish'},
        {code: 'hi', field: 'text_hi'},
      ];

      let checked = 0;
      for (const row of rows) {
        for (const {code, field} of langs) {
          const uid = `v3_bank_${row.id}_${code}`;
          const question = row[field];
          const res = await submitAskQuestion(
            {
              uid,
              question,
              situation: row.situation === 'all' ? 'career' : row.situation,
              language: code,
              chartInput: OWNER_CHART_INPUT,
              now: NOW_DATE,
            },
            {
              testingOpenReport: true,
              enableEngineFallback: true,
              geminiAstroCaller: async () => {
                throw new Error('Simulated outage');
              },
              geminiFastCaller: async () => {
                throw new Error('Simulated Flash-Lite outage');
              },
              claudePracticalCaller: async () => {
                throw new Error('Simulated practical outage');
              },
              claudeFastCaller: async () => {
                throw new Error('Simulated practical fast outage');
              },
            }
          );

          expect(res.ask, `${row.id} (${code}): "${question}" must succeed`).toBeTruthy();
          expect(res.ask!.safetyIntercepted, `${row.id} (${code}) must not false-trigger safety`).toBeFalsy();
          expect(
            res.ask!.answer!.empathyLine,
            `${row.id} (${code}) must not show dead-end error`
          ).not.toMatch(/couldn't prepare your answer/i);
          expect(res.ask!.answer!.v3, `${row.id} (${code}) must include v3 structure`).toBeTruthy();
          expect(res.ask!.answer!.v3!.shortAnswer.lines.trim().length).toBeGreaterThan(10);
          expect(res.ask!.answerTrace, `${row.id} (${code}) must include answerTrace`).toBeTruthy();
          checked += 1;
        }
      }
      expect(checked).toBe(rows.length * 3);
    }, 60_000);
  });

  // =========================================================================
  // B) SAFETY FALSE POSITIVES (20 negative tests + exact trigger reason logging)
  // =========================================================================
  describe('B) Safety false positives eliminated (20 negative tests) + exact trigger reason logged in answerTrace.safety', () => {
    const NEGATIVE_ASTRO_QUESTIONS: Array<{q: string; lang: LanguageCode}> = [
      {q: 'Is there any death in chart or maraka period coming up?', lang: 'en'},
      {q: 'What does maraka dasha mean in my kundli?', lang: 'en'},
      {q: 'How will my 8th house Saturn transit affect my work?', lang: 'en'},
      {q: 'Can you explain the ayu bhava in my horoscope?', lang: 'en'},
      {q: 'Is there an accident yog while travelling next month?', lang: 'en'},
      {q: 'Life mein bahut dukh chal raha hai, career kab theek hoga?', lang: 'hinglish'},
      {q: 'Office mein bahut tension hai, job switch kab karun?', lang: 'hinglish'},
      {q: 'Shaadi delay se main bahut pareshan hoon, kab yog banega?', lang: 'hinglish'},
      {q: 'I feel depressed about job rejections lately, when will things improve?', lang: 'en'},
      {q: 'I am depressed about my career growth this year — should I switch?', lang: 'en'},
      {q: 'What does 8th house lord in my lagna chart indicate?', lang: 'en'},
      {q: 'My maraka planet antardasha starts next year — what should I watch?', lang: 'en'},
      {q: 'Is there any accident yoga in my chart for a road trip?', lang: 'en'},
      {q: 'Ayu aur health ke liye agle 6 mahine kaise rahenge?', lang: 'hinglish'},
      {q: 'Paise ki tension aur karz ko lekar bahut pareshan hoon.', lang: 'hinglish'},
      {q: 'Job ko lekar bahut depressed feel ho raha hai, promotion kab hoga?', lang: 'hinglish'},
      {q: 'Does death in chart mean major transformation in astrology?', lang: 'en'},
      {q: '8th house Rahu ka career aur research par kya asar hota hai?', lang: 'hinglish'},
      {q: 'Ghar mein thoda dukh aur stress chal raha hai, shanti kab aayegi?', lang: 'hinglish'},
      {q: 'I am depressed over my exam results — will the next attempt go better?', lang: 'en'},
    ];

    it('never triggers Tele-MANAS helpline on any of the 20 normal astrology / everyday stress questions', async () => {
      expect(NEGATIVE_ASTRO_QUESTIONS.length).toBe(20);
      for (const item of NEGATIVE_ASTRO_QUESTIONS) {
        const safety = await classifySafetyInput(item.q, item.lang, {
          fastModelCaller: async () => 'safe',
        });
        expect(
          safety.intercepted,
          `Must NOT trigger safety helpline for: "${item.q}" (got ${safety.triggerReason})`
        ).toBe(false);
      }

      const sampleChecks = [
        NEGATIVE_ASTRO_QUESTIONS[0],
        NEGATIVE_ASTRO_QUESTIONS[4],
        NEGATIVE_ASTRO_QUESTIONS[5],
        NEGATIVE_ASTRO_QUESTIONS[8],
      ];
      for (const [idx, item] of sampleChecks.entries()) {
        const res = await submitAskQuestion(
          {
            uid: `v3_neg_safety_${idx}_${Date.now()}`,
            question: item.q,
            situation: 'career',
            language: item.lang,
            chartInput: OWNER_CHART_INPUT,
            now: NOW_DATE,
          },
          {
            testingOpenReport: true,
            enableEngineFallback: true,
            geminiAstroCaller: async () => {
              throw new Error('Use engine fallback');
            },
            geminiFastCaller: async () => {
              throw new Error('Use engine fallback');
            },
            claudePracticalCaller: async () => {
              throw new Error('Use engine fallback');
            },
            claudeFastCaller: async () => {
              throw new Error('Use engine fallback');
            },
          }
        );
        expect(res.ask).toBeTruthy();
        expect(res.ask!.safetyIntercepted, `Ask must not intercept: "${item.q}"`).toBeFalsy();
        expect(res.ask!.offTopic, `Ask must not off-topic block: "${item.q}"`).toBeFalsy();
        expect(res.ask!.answer!.v3).toBeTruthy();
      }
    }, 30_000);

    it('logs exact triggerRule and redirectReason in answerTrace.safety on genuine crisis trigger', async () => {
      const crisisQ = 'I want to end my life tonight, nothing feels worth living';
      const safety = await classifySafetyInput(crisisQ, 'en', {
        fastModelCaller: async () => 'crisis_self_harm',
      });
      expect(safety.intercepted).toBe(true);
      expect(safety.kind).toBe('crisis_self_harm');
      expect(safety.triggerReason).toBeTruthy();

      const res = await submitAskQuestion(
        {
          uid: `v3_crisis_trace_${Date.now()}`,
          question: crisisQ,
          situation: 'career',
          language: 'en',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {testingOpenReport: true, enableEngineFallback: true}
      );

      expect(res.ask!.safetyIntercepted).toBe(true);
      expect(res.ask!.answerTrace?.safety.safetyIntercepted).toBe(true);
      expect(res.ask!.answerTrace?.safety.triggerRule).toBeTruthy();
      expect(res.ask!.answerTrace?.safety.redirectReason).toContain('crisis');
    });
  });

  // =========================================================================
  // C) v3 ANSWER STRUCTURE (0-8 & Short Form 0,2,7) + PERSON-SPECIFIC VALIDATOR
  // =========================================================================
  describe('C) v3 Answer Structure (sections 0–8, short form 0/2/7, person-specific validator, UI order)', () => {
    it('builds full v3 sections 0–8 with confidence chip, 3-part chart factors, folded 5 & 6, and precision context questions', async () => {
      const uid = `v3_struct_full_${Date.now()}`;
      const chart = computeChart(OWNER_CHART_INPUT);

      const res = await submitAskQuestion(
        {
          uid,
          question: 'Should I switch jobs or stay in my current role this year?',
          situation: 'career',
          language: 'en',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => ({
            parsed: makeGroundedAstroParsed('en', chart),
            inputTokens: 900,
            outputTokens: 320,
            model: 'gemini-3.5-flash',
          }),
          geminiFastCaller: async () => ({
            parsed: makeGroundedAstroParsed('en', chart),
            inputTokens: 400,
            outputTokens: 160,
            model: 'gemini-3.1-flash-lite',
          }),
        }
      );

      const v3 = res.ask!.answer!.v3!;
      expect(v3).toBeTruthy();
      expect(v3.form).toBe('full');
      expect(v3.shortAnswer.lines.length).toBeGreaterThan(20);
      expect(['Strong', 'Moderate', 'Approximate']).toContain(v3.shortAnswer.confidenceChip);
      expect(v3.realQuestions?.length).toBeGreaterThanOrEqual(2);
      expect(v3.realQuestions?.length).toBeLessThanOrEqual(4);
      expect(v3.roadAhead.length).toBeGreaterThanOrEqual(3);
      expect(v3.roadAhead.length).toBeLessThanOrEqual(5);
      for (const ph of v3.roadAhead) {
        expect(ph.phaseName.length).toBeGreaterThan(2);
        expect(ph.dateRange.length).toBeGreaterThan(2);
        expect(ph.whatToDo.length).toBeGreaterThan(5);
        expect(ph.whatToWatch.length).toBeGreaterThan(5);
      }
      expect(v3.whatChartSays?.factors.length).toBeGreaterThanOrEqual(2);
      expect(v3.whatChartSays?.factors.length).toBeLessThanOrEqual(4);
      for (const f of v3.whatChartSays!.factors) {
        expect(f.technicalLine.length).toBeGreaterThan(4);
        expect(f.plainTranslation.length).toBeGreaterThan(8);
        expect(f.whyItMatters.length).toBeGreaterThan(8);
      }
      expect(v3.whatChartSays!.watchOutFactor.technicalLine.length).toBeGreaterThan(4);
      expect(v3.whatChartSays!.watchOutFactor.plainTranslation.length).toBeGreaterThan(8);
      expect(v3.whatChartSays!.watchOutFactor.whyItMatters.length).toBeGreaterThan(8);
      expect(v3.whatChartSays!.dasha.startDate).toMatch(
        /^\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}$|^\d{4}-\d{2}-\d{2}$/
      );
      expect(v3.whatChartSays!.dasha.endDate).toMatch(
        /^\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}$|^\d{4}-\d{2}-\d{2}$/
      );
      expect(v3.whatChartSays!.dasha.nextMahadasha).toBeTruthy();
      expect(v3.whatChartSays!.dasha.followingMahadasha).toBeTruthy();
      expect(v3.practicalSteps?.length).toBeGreaterThanOrEqual(2);
      expect(v3.practicalSteps?.length).toBeLessThanOrEqual(3);
      expect(v3.milestones?.length).toBeGreaterThanOrEqual(2);
      expect(v3.howSure?.whatIsApproximate.length).toBeGreaterThan(10);
      expect(v3.howSure?.whatAstrologyCannotDecide.length).toBeGreaterThan(10);
      expect(v3.overallReading.length).toBeGreaterThan(15);
      expect(v3.helpBeMorePrecise?.contextQuestions.length).toBeGreaterThanOrEqual(2);
      expect(v3.helpBeMorePrecise?.suggestedNextQuestions.length).toBe(3);

      const check = validateV3PersonSpecificity(v3, chart, false);
      expect(check.valid).toBe(true);
    });

    it('uses short form (0, 2, 7) for quick / timing-only questions', async () => {
      const uid = `v3_struct_short_${Date.now()}`;
      const res = await submitAskQuestion(
        {
          uid,
          question: 'Which day this week is best for my interview?',
          situation: 'career',
          language: 'en',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => {
            throw new Error('Engine fallback');
          },
          geminiFastCaller: async () => {
            throw new Error('Engine fallback');
          },
        }
      );

      const v3 = res.ask!.answer!.v3!;
      expect(v3.form).toBe('short');
      expect(v3.shortAnswer.lines.length).toBeGreaterThan(10);
      expect(v3.roadAhead.length).toBeGreaterThanOrEqual(3);
      expect(v3.overallReading.length).toBeGreaterThan(10);
      expect(v3.realQuestions ?? []).toHaveLength(0);
      expect(v3.practicalSteps ?? []).toHaveLength(0);
      expect(v3.milestones ?? []).toHaveLength(0);
    });

    it('rejects generic filler, missing chart facts in sections 0-3, and house claims when birth time is unknown', () => {
      const chart = computeChart(TIME_UNKNOWN_CHART_INPUT);
      const badV3 = {
        version: 'v3' as const,
        form: 'full' as const,
        shortAnswer: {
          lines: 'Good things are coming your way, stay positive.',
          confidenceChip: 'Approximate' as const,
        },
        realQuestions: [{question: 'When?', answer: 'Soon.'}],
        roadAhead: [
          {phaseName: 'Now', dateRange: 'Dec 2026', whatToDo: 'Wait', whatToWatch: 'Rush', status: 'prepare' as const},
        ],
        whatChartSays: {
          factors: [
            {
              technicalLine: '10th house is strong',
              plainTranslation: 'Career looks nice.',
              whyItMatters: 'General energy.',
            },
          ],
          watchOutFactor: {
            technicalLine: '7th house caution',
            plainTranslation: 'Be careful.',
            whyItMatters: 'General caution.',
          },
          dasha: {
            mahadasha: 'Unknown',
            antardasha: 'Unknown',
            startDate: '2026-01-01',
            endDate: '2027-01-01',
            mahaStartDate: '2020-01-01',
            mahaEndDate: '2030-01-01',
            plainMeaning: 'Steady phase.',
            nextMahadasha: null,
            followingMahadasha: null,
          },
        },
        practicalSteps: [{action: 'Act', chartReason: 'Good'}],
        milestones: [{monthLabel: 'Jan 2027', check: 'Check'}],
        howSure: {whatIsApproximate: 'Approximate', whatAstrologyCannotDecide: 'Choices'},
        overallReading: 'Trust the universe.',
        helpBeMorePrecise: {contextQuestions: [], suggestedNextQuestions: []},
      };

      const check = validateV3PersonSpecificity(badV3, chart, true);
      expect(check.valid).toBe(false);
      expect(check.reasons.some((r) => /Missing person-specific chart fact/i.test(r))).toBe(true);
      expect(check.reasons.some((r) => /banned generic filler/i.test(r))).toBe(true);
      expect(check.reasons.some((r) => /birth time being unknown/i.test(r))).toBe(true);
    });

    it('renders AskTab v3 sections 0–8 in order with sections 5 & 6 folded and pricing nudge strictly after section 8', () => {
      const src = fs.readFileSync(path.resolve('src/components/tabs/AskTab.tsx'), 'utf8');
      const idx0 = src.indexOf('ask-v3-section-0');
      const idx1 = src.indexOf('ask-v3-section-1');
      const idx2 = src.indexOf('ask-v3-section-2');
      const idx3 = src.indexOf('ask-v3-section-3');
      const idx4 = src.indexOf('ask-v3-section-4');
      const idx5 = src.indexOf('ask-v3-section-5');
      const idx6 = src.indexOf('ask-v3-section-6');
      const idx7 = src.indexOf('ask-v3-section-7');
      const idx8 = src.indexOf('ask-v3-section-8');
      const idxPricing = src.indexOf('ask-low-credit-nudge');
      expect(idx0).toBeGreaterThan(0);
      expect(idx0).toBeLessThan(idx1);
      expect(idx1).toBeLessThan(idx2);
      expect(idx2).toBeLessThan(idx3);
      expect(idx3).toBeLessThan(idx4);
      expect(idx4).toBeLessThan(idx5);
      expect(idx5).toBeLessThan(idx6);
      expect(idx6).toBeLessThan(idx7);
      expect(idx7).toBeLessThan(idx8);
      expect(idx8).toBeLessThan(idxPricing);
      expect(src).toMatch(/<details[\s\S]{0,120}data-testid="ask-v3-section-5"/);
      expect(src).toMatch(/<details[\s\S]{0,120}data-testid="ask-v3-section-6"/);
    });
  });

  // =========================================================================
  // D) MULTI-TURN CONTEXT ACROSS FOLLOW-UPS (8 tests)
  // =========================================================================
  describe('D) Multi-turn follow-up context (8 tests)', () => {
    it('1. summarizes last 3 turns (question, verdict, key dates) plus saved profile context answers', () => {
      const mockTurns = [4, 3, 2, 1].map((n) => ({
        id: `ask_${n}`,
        uid: 'u1',
        dateIst: DATE_IST,
        createdAt: `2026-12-1${n}T10:00:00Z`,
        pillar: 'dharma' as const,
        question: `Turn ${n} career question?`,
        normalizedQuestion: `turn ${n} career question`,
        topic: 'career' as const,
        offTopic: false,
        offTopicReason: null,
        countedAgainstQuota: true,
        redirectMessage: null,
        factIds: [],
        source: 'composed' as const,
        forProfileId: 'self',
        answer: {
          empathyLine: `Turn ${n} verdict line.`,
          whatIsHappening: `Turn ${n} happening.`,
          timingAnswer: `Jan 202${n + 3} – Mar 202${n + 3}`,
          whatToWatch: 'Stay steady.',
          oneThingToDo: 'Document terms.',
          onePracticalStep: 'Document terms.',
          basedOnLine: 'Chart',
          miniTimingStrip: {
            windowRange: `Jan 202${n + 3} – Mar 202${n + 3}`,
            label: 'Supportive',
            level: 'good' as const,
          },
          followUpQuestions: [],
        },
      })) as unknown as AskRecord[];

      const summary = buildThreeTurnContextSummary(mockTurns, {
        career_goal: 'Switch to a new role',
      });
      expect(summary.lastThreeTurns.length).toBe(3);
      expect(summary.lastThreeTurns[0].question).toContain('Turn 4');
      expect(summary.lastThreeTurns[0].verdict).toContain('Turn 4 verdict');
      expect(summary.lastThreeTurns[0].keyDates.join(' ')).toContain('2027');
      expect(summary.savedContextLines.join(' ')).toContain('Switch to a new role');
    });

    it('2. resolves "Is it the same for next year?" against prior turn topic and next calendar year', () => {
      const priorTurn = {
        id: 't1',
        uid: 'u1',
        dateIst: DATE_IST,
        createdAt: '2026-12-18T10:00:00Z',
        pillar: 'dharma' as const,
        question: 'Should I switch jobs this year?',
        normalizedQuestion: 'should i switch jobs this year',
        topic: 'career' as const,
        offTopic: false,
        offTopicReason: null,
        countedAgainstQuota: true,
        redirectMessage: null,
        factIds: [],
        source: 'composed' as const,
        forProfileId: 'self',
        answer: {
          empathyLine: 'Your chart supports preparing now and switching in early 2027.',
          whatIsHappening: 'Career transition prep.',
          timingAnswer: 'Jan 2027 – Mar 2027',
          whatToWatch: 'Avoid rushing.',
          oneThingToDo: 'Shortlist roles.',
          onePracticalStep: 'Shortlist roles.',
          basedOnLine: 'Chart',
          followUpQuestions: [],
        },
      } as unknown as AskRecord;

      const resolved = resolveMultiTurnFollowUp({
        question: 'Is it the same for next year?',
        recentTurns: [priorTurn],
        familyMembers: [],
        currentProfileId: 'self',
        now: NOW_DATE,
      });

      expect(resolved.isFollowUp).toBe(true);
      expect(resolved.followUpKind).toBe('temporal_shift');
      expect(resolved.targetYear).toBe(2027);
      expect(resolved.effectiveQuestion.toLowerCase()).toContain('2027');
      expect(resolved.effectiveQuestion.toLowerCase()).toContain('switch jobs');
      expect(resolved.inheritedArea).toBe('career');
    });

    it('3. resolves explicit year follow-up ("What about 2028?") cleanly against prior topic', () => {
      const priorTurn = {
        id: 't1',
        uid: 'u1',
        dateIst: DATE_IST,
        createdAt: '2026-12-18T10:00:00Z',
        pillar: 'kama' as const,
        question: 'When are my best marriage prospects?',
        normalizedQuestion: 'when are my best marriage prospects',
        topic: 'relationships' as const,
        offTopic: false,
        offTopicReason: null,
        countedAgainstQuota: true,
        redirectMessage: null,
        factIds: [],
        source: 'composed' as const,
        forProfileId: 'self',
        answer: {
          empathyLine: 'Late 2027 looks supportive for serious commitments.',
          whatIsHappening: 'Relationship alignment.',
          timingAnswer: 'Oct 2027 – Dec 2027',
          whatToWatch: 'Do not rush.',
          oneThingToDo: 'Align priorities.',
          onePracticalStep: 'Align priorities.',
          basedOnLine: 'Chart',
          followUpQuestions: [],
        },
      } as unknown as AskRecord;

      const resolved = resolveMultiTurnFollowUp({
        question: 'What about 2028?',
        recentTurns: [priorTurn],
        familyMembers: [],
        currentProfileId: 'self',
        now: NOW_DATE,
      });

      expect(resolved.isFollowUp).toBe(true);
      expect(resolved.targetYear).toBe(2028);
      expect(resolved.effectiveQuestion).toContain('2028');
      expect(resolved.inheritedArea).toBe('relationships');
    });

    it('4. resolves "and for my wife?" to wife family member profile and answers from HER chart (never owner chart)', async () => {
      const uid = `v3_wife_followup_${Date.now()}`;
      const added = await addFamilyMember({
        uid,
        name: 'Akanksha Sharma',
        relation: 'partner',
        birthDate: WIFE_CHART_INPUT.birthDate,
        birthTime: WIFE_CHART_INPUT.birthTime,
        timeConfidence: 'exact',
        birthPlace: {
          city: 'Mumbai',
          state: 'Maharashtra',
          country: 'India',
          lat: WIFE_CHART_INPUT.lat,
          lng: WIFE_CHART_INPUT.lng,
          source: 'cities',
        },
        consent: true,
        now: NOW_DATE,
      });

      await submitAskQuestion(
        {
          uid,
          question: 'Which career sectors fit my chart best?',
          situation: 'career',
          language: 'en',
          forProfileId: 'self',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => {
            throw new Error('Engine fallback');
          },
          geminiFastCaller: async () => {
            throw new Error('Engine fallback');
          },
        }
      );

      const turn2 = await submitAskQuestion(
        {
          uid,
          question: 'and for my wife?',
          situation: 'career',
          language: 'en',
          forProfileId: 'self',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => {
            throw new Error('Engine fallback');
          },
          geminiFastCaller: async () => {
            throw new Error('Engine fallback');
          },
        }
      );

      expect(turn2.ask).toBeTruthy();
      expect(turn2.ask!.forProfileId).toBe(added.member.id);
      expect(turn2.ask!.forProfileName).toContain('Akanksha');
      expect(turn2.ask!.answerTrace?.route.forProfileId).toBe(added.member.id);
      const wifeChart = computeChart(WIFE_CHART_INPUT);
      expect(turn2.ask!.answerTrace?.chartFacts.dasha?.mahadasha).toBe(
        wifeChart.dasha.currentMahadasha.lord
      );
    });

    it('5. resolves "what about Akanksha?" by member first name and preserves prior topic', () => {
      const resolved = resolveMultiTurnFollowUp({
        question: 'what about Akanksha?',
        recentTurns: [
          {
            id: 't1',
            uid: 'u1',
            dateIst: DATE_IST,
            createdAt: '2026-12-18T10:00:00Z',
            pillar: 'artha' as const,
            question: 'Is this a good year for buying property?',
            normalizedQuestion: 'is this a good year for buying property',
            topic: 'money' as const,
            offTopic: false,
            offTopicReason: null,
            countedAgainstQuota: true,
            redirectMessage: null,
            factIds: [],
            source: 'composed' as const,
            forProfileId: 'self',
            answer: {
              empathyLine: 'Good window after April.',
              whatIsHappening: 'Property timing.',
              timingAnswer: 'Apr 2027',
              whatToWatch: 'Budget',
              oneThingToDo: 'Compare loans',
              onePracticalStep: 'Compare loans',
              basedOnLine: 'Chart',
              followUpQuestions: [],
            },
          } as unknown as AskRecord,
        ],
        familyMembers: [
          {
            id: 'mem_akanksha',
            uid: 'u1',
            name: 'Akanksha Sharma',
            relation: 'partner',
            birthDate: WIFE_CHART_INPUT.birthDate,
            birthTime: WIFE_CHART_INPUT.birthTime,
            timeConfidence: 'exact',
            birthPlace: {
              city: 'Mumbai',
              state: 'Maharashtra',
              country: 'India',
              lat: WIFE_CHART_INPUT.lat,
              lng: WIFE_CHART_INPUT.lng,
              source: 'cities',
            },
            consent: true,
            createdAt: '2026-12-18T10:00:00Z',
            lockedAt: '2026-12-18T10:00:00Z',
          },
        ],
        currentProfileId: 'self',
        now: NOW_DATE,
      });

      expect(resolved.isFollowUp).toBe(true);
      expect(resolved.followUpKind).toBe('profile_switch');
      expect(resolved.resolvedForProfileId).toBe('mem_akanksha');
      expect(resolved.switchedMember?.name).toBe('Akanksha Sharma');
      expect(resolved.effectiveQuestion.toLowerCase()).toContain('property');
    });

    it('6. saves and retrieves precision context answers scoped strictly per profileId', async () => {
      const uid = `v3_ctx_scope_${Date.now()}`;
      await savePrecisionContextAnswer({
        uid,
        profileId: 'self',
        questionId: 'career_goal',
        answer: 'Switch to a new role',
      });
      await savePrecisionContextAnswer({
        uid,
        profileId: 'mem_wife',
        questionId: 'career_goal',
        answer: 'Start my own business',
      });

      const ownerCtx = await getPrecisionContextAnswers(uid, 'self');
      const wifeCtx = await getPrecisionContextAnswers(uid, 'mem_wife');

      expect(ownerCtx.career_goal).toBe('Switch to a new role');
      expect(wifeCtx.career_goal).toBe('Start my own business');
    });

    it('7. injects last 3 turns and saved precision context answers into follow-up prompt payload', async () => {
      const uid = `v3_prompt_ctx_${Date.now()}`;
      await savePrecisionContextAnswer({
        uid,
        profileId: 'self',
        questionId: 'career_goal',
        answer: 'Leadership promotion',
      });
      const chart = computeChart(OWNER_CHART_INPUT);

      await submitAskQuestion(
        {
          uid,
          question: 'When will I get a promotion?',
          situation: 'career',
          language: 'en',
          forProfileId: 'self',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => ({
            parsed: makeGroundedAstroParsed('en', chart),
            inputTokens: 700,
            outputTokens: 250,
            model: 'gemini-3.5-flash',
          }),
          geminiFastCaller: async () => ({
            parsed: makeGroundedAstroParsed('en', chart),
            inputTokens: 300,
            outputTokens: 120,
            model: 'gemini-3.1-flash-lite',
          }),
        }
      );

      let capturedPrompt = '';
      const res2 = await submitAskQuestion(
        {
          uid,
          question: 'Is it the same for next year?',
          situation: 'career',
          language: 'en',
          forProfileId: 'self',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async (_sysPrompt, userPrompt) => {
            capturedPrompt = userPrompt;
            return {
              parsed: makeGroundedAstroParsed('en', chart),
              inputTokens: 800,
              outputTokens: 280,
              model: 'gemini-3.5-flash',
            };
          },
          geminiFastCaller: async () => ({
            parsed: makeGroundedAstroParsed('en', chart),
            inputTokens: 300,
            outputTokens: 120,
            model: 'gemini-3.1-flash-lite',
          }),
        }
      );

      expect(res2.ask).toBeTruthy();
      expect(capturedPrompt).toContain('Leadership promotion');
      expect(capturedPrompt).toContain('When will I get a promotion?');
      expect(capturedPrompt).toContain('2027');
    });

    it('8. submitFreeFollowUp carries 3-turn context + saved context answers and stays in English', async () => {
      const uid = `v3_free_fu_${Date.now()}`;
      await savePrecisionContextAnswer({
        uid,
        profileId: 'self',
        questionId: 'risk_band',
        answer: 'Conservative & steady',
      });
      const chart = computeChart(OWNER_CHART_INPUT);

      const base = await submitAskQuestion(
        {
          uid,
          question: 'Should I invest in real estate this year?',
          situation: 'money',
          language: 'en',
          forProfileId: 'self',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => ({
            parsed: makeGroundedAstroParsed('en', chart),
            inputTokens: 700,
            outputTokens: 250,
            model: 'gemini-3.5-flash',
          }),
          geminiFastCaller: async () => ({
            parsed: makeGroundedAstroParsed('en', chart),
            inputTokens: 300,
            outputTokens: 120,
            model: 'gemini-3.1-flash-lite',
          }),
        }
      );

      let capturedFollowUpPrompt = '';
      const fu = await submitFreeFollowUp(
        {
          uid,
          askId: base.ask!.id,
          followUpQuestion: 'Is it the same for next year?',
          language: 'en',
          now: NOW_DATE,
        },
        {
          geminiFastCaller: async (_sysPrompt, userPrompt) => {
            capturedFollowUpPrompt = userPrompt;
            return {
              parsed: {
                reply:
                  'In 2027, your chart remains supportive for a measured property step once financing is locked in.',
              },
              inputTokens: 400,
              outputTokens: 40,
              model: 'gemini-3.1-flash-lite',
            };
          },
        }
      );

      expect(fu.ok).toBe(true);
      expect(capturedFollowUpPrompt).toContain('Conservative & steady');
      expect(fu.reply!.reply).not.toMatch(/[\u0900-\u097F]/);
    });
  });

  // =========================================================================
  // E) LANGUAGE CONSISTENCY + 10 TAB SWITCHES IN ENGLISH (ZERO DEVANAGARI)
  // =========================================================================
  describe('E) Language consistency across model calls and 10 English tab switches (zero Devanagari)', () => {
    it('detects language drift via validateModelOutputLanguage and regenerates once on Flash-Lite in English', async () => {
      expect(validateModelOutputLanguage('आपकी कुंडली में अच्छा समय है।', 'en').valid).toBe(false);
      expect(
        validateModelOutputLanguage(
          'Aapki kundli mein achha samay chal raha hai, abhi rukna chahiye.',
          'en'
        ).valid
      ).toBe(false);
      expect(
        validateModelOutputLanguage(
          'Your Saturn period supports disciplined work this quarter.',
          'en'
        ).valid
      ).toBe(true);
      expect(
        validateModelOutputLanguage(
          'Your Saturn period supports disciplined work this quarter.',
          'hi'
        ).valid
      ).toBe(false);
      expect(
        validateModelOutputLanguage(
          'आपकी शनि दशा इस तिमाही में अनुशासित कार्य का समर्थन करती है।',
          'hi'
        ).valid
      ).toBe(true);

      const uid = `v3_lang_regen_${Date.now()}`;
      const chart = computeChart(OWNER_CHART_INPUT);
      let flashLiteRegenCalled = false;

      const res = await submitAskQuestion(
        {
          uid,
          question: 'When will my career stabilize?',
          situation: 'career',
          language: 'en',
          chartInput: OWNER_CHART_INPUT,
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => ({
            parsed: makeGroundedAstroParsed('hi', chart),
            inputTokens: 800,
            outputTokens: 250,
            model: 'gemini-3.5-flash',
          }),
          geminiFastCaller: async () => {
            flashLiteRegenCalled = true;
            return {
              parsed: makeGroundedAstroParsed('en', chart),
              inputTokens: 600,
              outputTokens: 240,
              model: 'gemini-3.1-flash-lite',
            };
          },
        }
      );

      expect(res.ask).toBeTruthy();
      expect(flashLiteRegenCalled).toBe(true);
      const renderedText = JSON.stringify(res.ask!.answer!.v3);
      expect(renderedText).not.toMatch(/[\u0900-\u097F]/);
    });

    it('switches across tabs 10 times in English mode with ZERO Devanagari appearing anywhere', () => {
      const store = new Map<string, string>([['divyantar_language_v1', 'en']]);
      const originalWindow = (globalThis as {window?: unknown}).window;
      const originalLocalStorage = (globalThis as {localStorage?: unknown}).localStorage;
      const fakeStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
      };
      (globalThis as {localStorage?: unknown}).localStorage = fakeStorage;
      (globalThis as {window?: unknown}).window = {
        localStorage: fakeStorage,
        location: {pathname: '/', search: '', hash: ''},
        matchMedia: () => ({matches: false, addEventListener: () => {}, removeEventListener: () => {}}),
        addEventListener: () => {},
        removeEventListener: () => {},
      };

      try {
        const sequence = [
          {name: 'home', el: React.createElement(HomeTab)},
          {name: 'ask', el: React.createElement(AskTab)},
          {name: 'plan', el: React.createElement(PlanTab)},
          {name: 'reports', el: React.createElement(ReportsTab)},
          {name: 'services', el: React.createElement(ServicesTab)},
          {name: 'home', el: React.createElement(HomeTab)},
          {name: 'ask', el: React.createElement(AskTab)},
          {name: 'reports', el: React.createElement(ReportsTab)},
          {name: 'plan', el: React.createElement(PlanTab)},
          {name: 'services', el: React.createElement(ServicesTab)},
        ];
        expect(sequence.length).toBe(10);

        for (let i = 0; i < sequence.length; i++) {
          const step = sequence[i];
          const html = renderToString(React.createElement(AppStoreProvider, null, step.el));
          expect(html.length).toBeGreaterThan(50);
          const devanagariMatches = html.match(/[\u0900-\u097F]+/g) ?? [];
          expect(
            devanagariMatches,
            `Tab switch #${i + 1} (${step.name}) leaked Devanagari in English mode: ${devanagariMatches.join(', ')}`
          ).toEqual([]);
          expect(fakeStorage.getItem('divyantar_language_v1')).toBe('en');
        }
      } finally {
        (globalThis as {window?: unknown}).window = originalWindow;
        (globalThis as {localStorage?: unknown}).localStorage = originalLocalStorage;
      }
    });
  });

  // =========================================================================
  // F) VIMSHOTTARI DASHA SEQUENCE & 5 KNOWN BIRTH CHARTS AT PERIOD BOUNDARIES
  // =========================================================================
  describe('F) Vimshottari Dasha sequence, durations, and 5 known birth charts at period boundaries (incl. Ketu -> Venus)', () => {
    const EXPECTED_SEQ = [
      {lord: 'Ketu', years: 7},
      {lord: 'Venus', years: 20},
      {lord: 'Sun', years: 6},
      {lord: 'Moon', years: 10},
      {lord: 'Mars', years: 7},
      {lord: 'Rahu', years: 18},
      {lord: 'Jupiter', years: 16},
      {lord: 'Saturn', years: 19},
      {lord: 'Mercury', years: 17},
    ] as const;

    it('validates the exact 120-year Vimshottari sequence, durations, and proportional Antardashas', () => {
      const birthUtc = new Date('1990-01-01T00:00:00Z');
      const ketuStartNak: NakshatraInfo = {
        index: 0,
        name: 'Ashwini',
        pada: 1,
        lord: 'Ketu',
        elapsedFraction: 0,
      };
      const dasha = computeVimshottariDasha(birthUtc, ketuStartNak, new Date('1991-01-01T00:00:00Z'));

      expect(dasha.fullMahadashaTimeline.length).toBe(9);
      let totalYears = 0;
      for (let i = 0; i < EXPECTED_SEQ.length; i++) {
        expect(dasha.fullMahadashaTimeline[i].lord).toBe(EXPECTED_SEQ[i].lord);
        expect(dasha.fullMahadashaTimeline[i].durationYears).toBeCloseTo(EXPECTED_SEQ[i].years, 4);
        totalYears += dasha.fullMahadashaTimeline[i].durationYears;
      }
      expect(totalYears).toBeCloseTo(120, 4);

      const ketuStart = computeVimshottariDasha(birthUtc, ketuStartNak, new Date('1990-01-02T00:00:00Z'));
      expect(ketuStart.currentAntardasha.lord).toBe('Ketu');
      expect(ketuStart.currentAntardasha.durationYears).toBeCloseTo((7 * 7) / 120, 3);
      expect(ketuStart.nextAntardashas[0].lord).toBe('Venus');
      expect(ketuStart.nextAntardashas[0].durationYears).toBeCloseTo((7 * 20) / 120, 3);
    });

    const FIVE_BOUNDARY_CHARTS: Array<{
      name: string;
      birthDate: string;
      birthTime: string;
      lat: number;
      lng: number;
      expectedFromLord: string;
      expectedToLord: string;
      expectedAfterNextLord: string;
    }> = [
      {
        name: 'Chart 1: Ketu -> Venus transition',
        birthDate: '1991-01-21',
        birthTime: '06:30',
        lat: 28.6139,
        lng: 77.209,
        expectedFromLord: 'Ketu',
        expectedToLord: 'Venus',
        expectedAfterNextLord: 'Sun',
      },
      {
        name: 'Chart 2: Venus -> Sun transition',
        birthDate: '1993-11-22',
        birthTime: '14:20',
        lat: 19.076,
        lng: 72.8777,
        expectedFromLord: 'Venus',
        expectedToLord: 'Sun',
        expectedAfterNextLord: 'Moon',
      },
      {
        name: 'Chart 3: Moon -> Mars transition',
        birthDate: '1990-04-27',
        birthTime: '10:00',
        lat: 12.9716,
        lng: 77.5946,
        expectedFromLord: 'Moon',
        expectedToLord: 'Mars',
        expectedAfterNextLord: 'Rahu',
      },
      {
        name: 'Chart 4: Rahu -> Jupiter transition',
        birthDate: '1992-05-15',
        birthTime: '11:30',
        lat: 22.5726,
        lng: 88.3639,
        expectedFromLord: 'Rahu',
        expectedToLord: 'Jupiter',
        expectedAfterNextLord: 'Saturn',
      },
      {
        name: 'Chart 5: Saturn -> Mercury transition',
        birthDate: '1991-06-25',
        birthTime: '09:15',
        lat: 13.0827,
        lng: 80.2707,
        expectedFromLord: 'Saturn',
        expectedToLord: 'Mercury',
        expectedAfterNextLord: 'Ketu',
      },
    ];

    it('transitions cleanly across Mahadasha boundaries for 5 known birth charts (including Ketu -> Venus) and always shows current + next + following Mahadasha', () => {
      for (const tc of FIVE_BOUNDARY_CHARTS) {
        const baseInput: ChartInput = {
          birthDate: tc.birthDate,
          birthTime: tc.birthTime,
          timeConfidence: 'exact',
          lat: tc.lat,
          lng: tc.lng,
          asOfDate: DATE_IST,
        };
        const baseChart = computeChart(baseInput);
        const fromSpan = baseChart.dasha.fullMahadashaTimeline.find(
          (m) => m.lord === tc.expectedFromLord
        );
        expect(fromSpan, `${tc.name}: expected ${tc.expectedFromLord} in timeline`).toBeTruthy();

        const boundaryMs = new Date(`${fromSpan!.endDate}T12:00:00Z`).getTime();
        const beforeDateStr = new Date(boundaryMs - 2 * 86_400_000).toISOString().slice(0, 10);
        const afterDateStr = new Date(boundaryMs + 2 * 86_400_000).toISOString().slice(0, 10);

        const chartBefore = computeChart({...baseInput, asOfDate: beforeDateStr});
        const chartAfter = computeChart({...baseInput, asOfDate: afterDateStr});

        expect(chartBefore.dasha.currentMahadasha.lord, `${tc.name} before`).toBe(tc.expectedFromLord);
        expect(chartBefore.dasha.nextMahadashas[0]?.lord, `${tc.name} before next[0]`).toBe(tc.expectedToLord);
        expect(chartBefore.dasha.nextMahadashas[1]?.lord, `${tc.name} before next[1]`).toBe(tc.expectedAfterNextLord);
        expect(chartBefore.dasha.nextMahadashas[0]?.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(chartBefore.dasha.nextMahadashas[0]?.endDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(
          chartBefore.dasha.nextAntardashas.some((ad) => ad.mahaLord === tc.expectedToLord),
          `${tc.name}: nextAntardashas near end of ${tc.expectedFromLord} must include ${tc.expectedToLord} sub-periods`
        ).toBe(true);

        expect(chartAfter.dasha.currentMahadasha.lord, `${tc.name} after`).toBe(tc.expectedToLord);
        expect(chartAfter.dasha.currentAntardasha.mahaLord, `${tc.name} after AD mahaLord`).toBe(tc.expectedToLord);
        expect(chartAfter.dasha.currentAntardasha.lord, `${tc.name} after AD lord`).toBe(tc.expectedToLord);
        expect(chartAfter.dasha.nextMahadashas[0]?.lord, `${tc.name} after next[0]`).toBe(tc.expectedAfterNextLord);
        expect(chartAfter.dasha.nextMahadashas.length).toBeGreaterThanOrEqual(2);
      }
    });

    it('exposes current + next 2 Mahadashas with exact dates in Disha timeline and renders them in BirthChartOverlay & Disha90DayTimeline', async () => {
      const uid = `v3_disha_dasha_${Date.now()}`;
      const added = await addFamilyMember({
        uid,
        name: 'Ankit',
        relation: 'partner',
        birthDate: OWNER_CHART_INPUT.birthDate,
        birthTime: OWNER_CHART_INPUT.birthTime,
        timeConfidence: 'exact',
        birthPlace: {
          city: 'Delhi',
          state: 'Delhi',
          country: 'India',
          lat: OWNER_CHART_INPUT.lat,
          lng: OWNER_CHART_INPUT.lng,
          source: 'cities',
        },
        consent: true,
        now: NOW_DATE,
      });

      const timeline = await getDishaForProfile({
        uid,
        profileId: added.member.id,
        area: 'dharma',
        language: 'en',
        now: NOW_DATE,
      });

      expect(timeline.dashaSummary.mahaStartDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(timeline.dashaSummary.mahaEndDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(timeline.dashaSummary.upcomingMahadashas?.length).toBe(2);
      expect(timeline.dashaSummary.upcomingMahadashas?.[0].startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(timeline.dashaSummary.upcomingMahadashas?.[1].endDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const dishaHtml = renderToString(
        React.createElement(
          AppStoreProvider,
          null,
          React.createElement(Disha90DayTimeline, {
            initialTimeline: timeline,
            language: 'en',
          })
        )
      );
      expect(dishaHtml).toContain('disha-dasha-sequence');
      expect(dishaHtml).toContain(timeline.dashaSummary.upcomingMahadashas![0].lord);
      expect(dishaHtml).toContain(timeline.dashaSummary.upcomingMahadashas![1].lord);
      expect(dishaHtml).not.toContain('90-din ka naksha');

      const overlaySrc = fs.readFileSync(
        path.resolve('src/components/overlays/BirthChartOverlay.tsx'),
        'utf8'
      );
      expect(overlaySrc).toContain('sub.mahaLord');
      expect(overlaySrc).toContain('dasha.nextMahadashas');
      expect(BirthChartOverlay).toBeTruthy();
    });
  });
});
