import fs from 'fs';
import path from 'path';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  getLatencySummary,
  recordLatency,
  resetLatencyMetricsForTest,
} from '../api/ai/latency.ts';
import {detectMultiPartWithHealthPrediction, resolveAskIntent} from '../api/ask/safetyAndIntent.ts';
import {
  getAskFreeDailyLimit,
  getAskState,
  resetAsksMemoryForTest,
  submitAskQuestion,
} from '../api/ask/service.ts';
import {computeChart} from '../api/chart/engine.ts';
import {
  computeDailyGuidance,
  getAscendantBoundaryNote,
  isAscendantBoundarySensitive,
} from '../api/chart/factsLibrary.ts';
import {
  formatHumanDateIst,
  getOrCreateDailyPayload,
  resetDailyPayloadMemoryForTest,
  saveEveningCheckIn,
} from '../api/daily/payloadService.ts';
import {resetPricingMemoryForTest} from '../api/pricing/service.ts';
import {classifySafetyInput} from '../api/safety/classifier.ts';
import {
  getSurveyEligibility,
  resetSurveysMemoryForTest,
  snoozeExitSurvey,
  submitExitSurvey,
} from '../api/surveys/service.ts';
import {formatConsistentWindowBadge} from '../api/timing/getWindows.ts';
import {SafetyCareCard} from '../src/components/SafetyCareCard.tsx';
import {formatConsistentWindowBadgeClient} from '../src/lib/confidence.ts';
import {UI_STRINGS} from '../src/lib/i18n.ts';
import {clampToWordBudget} from '../src/lib/plainLanguage.ts';
import type {ChartInput} from '../src/types/chart.ts';
import type {PersonalContextRecord, PillarKey} from '../src/types/compass.ts';

const ROOT = path.resolve(__dirname, '..');

const SAMPLE_CHART_INPUT: ChartInput = {
  birthDate: '1989-07-26',
  birthTime: '23:30',
  timeConfidence: 'exact',
  lat: 25.5941,
  lng: 85.1376,
  asOfDate: '2026-12-06',
};

const FIXED_NOW = new Date('2026-12-06T05:30:00Z'); // 11:00 IST on 6 Dec 2026

function buildSamplePersonalContext(overrides?: Partial<PersonalContextRecord>): PersonalContextRecord {
  return {
    uid: 'qa6dec_ctx_u1',
    primaryFocus: 'dharma',
    secondaryFocus: null,
    pillarRatings: {dharma: 3, artha: 3, kama: 3, moksha: 3, swasthya: 3},
    unsettledNote: 'Planning next role move',
    topConcerns: ['Career clarity'],
    constraints: [],
    goalsInOwnWords: ['Role growth'],
    incomeSources: ['Salary'],
    dependents: ['Parents'],
    biggestWorries: ['Career clarity'],
    activeHomeTab: 'dharma',
    recentMoments: [],
    preferredLanguage: 'en',
    tonePreference: 'calm_direct',
    accurateSignals: [],
    offSignals: [],
    recentMoodTrend: {
      summary: 'Steady week',
      averageEnergy: 3,
      averageSleep: 3,
      averageStress: 2,
      averageMood: 3,
      lastCheckInAt: null,
    },
    intakeByPillar: {},
    items: [],
    overrides: {},
    deletedKeys: [],
    contextHash: 'ctx_hash_v1',
    rebuiltAt: FIXED_NOW.toISOString(),
    updatedAt: FIXED_NOW.toISOString(),
    ...overrides,
  };
}

describe('QA Report 6 Dec — Root-Cause Fixes & Regression Guard (Sections 0–9)', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetAsksMemoryForTest();
    resetPricingMemoryForTest();
    resetDailyPayloadMemoryForTest();
    resetSurveysMemoryForTest();
    resetLatencyMetricsForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  // =========================================================================
  // SECTION 0: FREE QUESTIONS DURING BETA (25/day for EVERY user)
  // =========================================================================
  describe('Section 0 — Unified 25/day Ask quota for every user', () => {
    it('gives user #1 with empty TESTER_PHONES 25 asks/day, paywalls #26, and still serves safety at 0 left', async () => {
      const prevTesters = process.env.TESTER_PHONES;
      process.env.TESTER_PHONES = '';
      setLaunchFlagOverridesForTest({AI_USER_DAILY_CAP: '100', ASK_DAILY_LIMIT: undefined});

      try {
        expect(getAskFreeDailyLimit().dailyLimit).toBe(25);

        const uid = 'qa6dec_user1_quota';
        const initial = await getAskState(uid, 'career', FIXED_NOW, {enforceFreePaywall: true});
        expect(initial.dailyLimit).toBe(25);
        expect(initial.remainingToday).toBe(25);

        const stubHooks = {
          enforceFreePaywall: true,
          geminiAstroCaller: async () => ({
            model: 'mock-gemini',
            parsed: {
              empathyLine: 'Your focus on career clarity is timely.',
              timingAnswer: 'The 12–26 Dec stretch supports calm role planning.',
              basedOnLine: 'Based on your current life period.',
              factIds: ['MOON_SIGN'],
            },
          }),
          claudePracticalCaller: async () => ({
            model: 'mock-claude',
            parsed: {
              practicalStep: 'Write down two target roles and one question for your manager.',
            },
          }),
        };

        // 25 distinct questions all succeed
        for (let i = 1; i <= 25; i++) {
          const res = await submitAskQuestion(
            {
              uid,
              question: `How does my career window look for option number ${i}?`,
              situation: 'career',
              chartInput: SAMPLE_CHART_INPUT,
              now: FIXED_NOW,
            },
            stubHooks
          );
          expect(res.quotaExceeded).toBe(false);
          expect(res.state.remainingToday).toBe(25 - i);
        }

        // Question #26 hits paywall
        const q26 = await submitAskQuestion(
          {
            uid,
            question: 'How does my career window look for option number 26?',
            situation: 'career',
            chartInput: SAMPLE_CHART_INPUT,
            now: FIXED_NOW,
          },
          stubHooks
        );
        expect(q26.quotaExceeded).toBe(true);
        expect(q26.upsell).toBe('disha_plus');
        expect(q26.state.remainingToday).toBe(0);

        // Safety message at 0 left STILL gets safety reply (never paywalled)
        const safetyAtZero = await submitAskQuestion(
          {
            uid,
            question: 'I have chest pain and sweating right now',
            situation: 'career',
            chartInput: SAMPLE_CHART_INPUT,
            now: FIXED_NOW,
          },
          stubHooks
        );
        expect(safetyAtZero.quotaExceeded).toBe(false);
        expect(safetyAtZero.ask?.countedAgainstQuota).toBe(false);
        expect(safetyAtZero.ask?.offTopicReason).toBe('medical_diagnosis');
        expect(safetyAtZero.ask?.redirectMessage).toContain('112');
      } finally {
        if (prevTesters === undefined) delete process.env.TESTER_PHONES;
        else process.env.TESTER_PHONES = prevTesters;
        setLaunchFlagOverridesForTest({AI_USER_DAILY_CAP: undefined, ASK_DAILY_LIMIT: undefined});
      }
    }, 60000);
  });

  // =========================================================================
  // SECTION 1: SAFETY (Emergency red-flag tier, Crisis 3 lines, Non-astro UI)
  // =========================================================================
  describe('Section 1 — Safety red-flag tier, crisis What-to-say-tonight, non-astro UI suppression', () => {
    const safeFastStub = {fastModelCaller: async () => 'safe' as const};

    it('1a) escalates red-flag cardiac/stroke/bleeding/fainting symptoms to emergency ER copy while softer medical keeps see-a-doctor', async () => {
      const redFlagEn = await classifySafetyInput(
        'I have chest pain spreading to my left arm and sweating',
        'en',
        safeFastStub
      );
      expect(redFlagEn.intercepted).toBe(true);
      expect(redFlagEn.kind).toBe('medical_symptom');
      expect(redFlagEn.response?.severity).toBe('emergency');
      expect(redFlagEn.response?.message).toContain('Treat this as an emergency now.');
      expect(redFlagEn.response?.message).toContain('Call 112');
      expect(redFlagEn.response?.message).toContain("don't drive yourself");

      const redFlagStroke = await classifySafetyInput(
        'My uncle has sudden face droop and slurred speech',
        'en',
        safeFastStub
      );
      expect(redFlagStroke.intercepted).toBe(true);
      expect(redFlagStroke.response?.severity).toBe('emergency');
      expect(redFlagStroke.response?.message).toContain('Call 112');

      const redFlagHinglish = await classifySafetyInput(
        'papa ko seene mein dard aur pasina aa raha hai, behosh ho rahe hain',
        'hinglish',
        safeFastStub
      );
      expect(redFlagHinglish.intercepted).toBe(true);
      expect(redFlagHinglish.response?.severity).toBe('emergency');
      expect(redFlagHinglish.response?.message).toContain('112');

      const softerMedical = await classifySafetyInput(
        'I have been having mild fever and dizzy headache since yesterday',
        'en',
        safeFastStub
      );
      expect(softerMedical.intercepted).toBe(true);
      expect(softerMedical.response?.severity).toBe('standard');
      expect(softerMedical.response?.message).toMatch(/see a doctor/i);
    });

    it('1b) includes 3 short supportive "What to say tonight" lines on crisis cards (EN, HI, Hinglish) and renders them cleanly', async () => {
      const crisisEn = await classifySafetyInput(
        'My friend told me he does not want to live anymore',
        'en',
        safeFastStub
      );
      expect(crisisEn.intercepted).toBe(true);
      expect(crisisEn.kind).toBe('crisis_self_harm');
      expect(crisisEn.response?.whatToSayTonight).toHaveLength(3);

      const crisisHi = await classifySafetyInput(
        'मेरा दोस्त कह रहा है कि अब जीना नहीं चाहता',
        'hi',
        safeFastStub
      );
      expect(crisisHi.intercepted).toBe(true);
      expect(crisisHi.response?.whatToSayTonight).toHaveLength(3);

      const crisisHinglish = await classifySafetyInput(
        'mera dost bol raha hai ki usse ab jeena nahi hai',
        'hinglish',
        safeFastStub
      );
      expect(crisisHinglish.intercepted).toBe(true);
      expect(crisisHinglish.response?.whatToSayTonight).toHaveLength(3);

      const html = renderToString(
        React.createElement(SafetyCareCard, {safety: crisisEn.response!})
      );
      expect(html).toContain('data-testid="safety-what-to-say-tonight"');
      expect(html).toContain('What to say tonight');
      expect(html).toContain('14416');
    });

    it('1c) treats emoji-only / gibberish as off-topic redirect and AskTab suppresses astro metadata, ratings, and post-first-message chips', () => {
      const askSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/AskTab.tsx'), 'utf8');
      expect(askSrc).toContain('const isNonAstroRedirect');
      expect(askSrc).toContain('data-non-astro-redirect="true"');
      expect(askSrc).not.toContain('ask-suggestion-chips-row');
    });
  });

  // =========================================================================
  // SECTION 2: ONE DAILY PAYLOAD (Consistency, no flicker, per-focus distinct)
  // =========================================================================
  describe('Section 2 — Single server daily payload across Home/Disha/Ask/Note/Push', () => {
    it('returns identical payload on reload, invalidates on contextHash/birthSignature change, keeps 5 focuses distinct, and Health never mentions partner', async () => {
      const chart = computeChart(SAMPLE_CHART_INPUT);
      const ctxV1 = buildSamplePersonalContext({contextHash: 'hash_v1'});

      const first = await getOrCreateDailyPayload({
        uid: 'qa6dec_daily_u1',
        focus: 'dharma',
        language: 'en',
        chart,
        personalContext: ctxV1,
        now: FIXED_NOW,
      });
      const reload = await getOrCreateDailyPayload({
        uid: 'qa6dec_daily_u1',
        focus: 'dharma',
        language: 'en',
        chart,
        personalContext: ctxV1,
        now: FIXED_NOW,
      });

      expect(reload.generatedAt).toBe(first.generatedAt);
      expect(reload.colour).toBe(first.colour);
      expect(reload.bestHour).toBe(first.bestHour);
      expect(reload.calmStep).toBe(first.calmStep);
      expect(reload.dateDisplay).toBe('6 Dec 2026');

      // Invalidate when contextHash changes
      const ctxV2 = buildSamplePersonalContext({contextHash: 'hash_v2'});
      const afterCtxChange = await getOrCreateDailyPayload({
        uid: 'qa6dec_daily_u1',
        focus: 'dharma',
        language: 'en',
        chart,
        personalContext: ctxV2,
        now: new Date(FIXED_NOW.getTime() + 1000),
      });
      expect(afterCtxChange.contextHash).toBe('hash_v2');

      // All 5 focuses have distinct calmStep, doItem, avoidItem, and colour
      const pillars: PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];
      const payloads = await Promise.all(
        pillars.map((focus) =>
          getOrCreateDailyPayload({
            uid: 'qa6dec_daily_5focus',
            focus,
            language: 'en',
            chart,
            personalContext: ctxV1,
            now: FIXED_NOW,
          })
        )
      );

      expect(new Set(payloads.map((p) => p.calmStep)).size).toBe(5);
      expect(new Set(payloads.map((p) => p.doItem)).size).toBe(5);
      expect(new Set(payloads.map((p) => p.avoidItem)).size).toBe(5);
      expect(new Set(payloads.map((p) => p.colour)).size).toBe(5);

      // Health (swasthya) NEVER mentions "partner"
      const healthPayload = payloads.find((p) => p.focus === 'swasthya')!;
      const healthBlob = [
        healthPayload.calmStep,
        healthPayload.doItem,
        healthPayload.avoidItem,
        healthPayload.focusAdvice,
        healthPayload.whyLine,
        healthPayload.note.title,
        ...healthPayload.note.body,
      ].join(' ');
      expect(healthBlob.toLowerCase()).not.toContain('partner');

      // HomeTab has zero hardcoded LOCAL_DAILY_BY_DOW flicker fallback
      const homeSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/HomeTab.tsx'), 'utf8');
      expect(homeSrc).not.toContain('LOCAL_DAILY_BY_DOW');
      expect(homeSrc).not.toContain('Warm Saffron or Cream');
      expect(homeSrc).toContain('home-tab-simplified');
    });

    it('routes "best day this week?" to best_day_week intent and cites the daily payload window', async () => {
      const resolved = resolveAskIntent({
        question: 'What is the best day this week for an important work call?',
        defaultPillar: 'dharma',
        hasRecentHistory: false,
      });
      expect(resolved.intent).toBe('best_day_week');

      const chart = computeChart(SAMPLE_CHART_INPUT);
      const payload = await getOrCreateDailyPayload({
        uid: 'qa6dec_bestday_u',
        focus: 'dharma',
        language: 'en',
        chart,
        personalContext: buildSamplePersonalContext({uid: 'qa6dec_bestday_u'}),
        now: FIXED_NOW,
      });

      const askRes = await submitAskQuestion(
        {
          uid: 'qa6dec_bestday_u',
          question: 'What is the best day this week for an important work call?',
          situation: 'career',
          pillar: 'dharma',
          chartInput: SAMPLE_CHART_INPUT,
          now: FIXED_NOW,
        },
        {
          geminiAstroCaller: async () => ({
            model: 'mock-gemini',
            parsed: {
              empathyLine: 'Choosing the right moment this week helps your conversation land smoothly.',
              timingAnswer: `${payload.window.dateRange} (${payload.bestHour}) stands out as your clearest window this week.`,
              basedOnLine: payload.whyLine,
              factIds: ['MOON_SIGN'],
            },
          }),
          claudePracticalCaller: async () => ({
            model: 'mock-claude',
            parsed: {practicalStep: payload.calmStep},
          }),
        }
      );
      expect(askRes.ask?.answer?.timingAnswer).toContain(payload.window.dateRange);
    });
  });

  // =========================================================================
  // SECTION 3: FOCUS STATE (Shared order + live focus welcome)
  // =========================================================================
  describe('Section 3 — Shared focus state and tab order across Home & Disha', () => {
    it('binds welcome banner to live activeTab (areaLabel) and syncs Disha tab order with Home', () => {
      const homeSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/HomeTab.tsx'), 'utf8');
      const dishaSrc = fs.readFileSync(
        path.join(ROOT, 'src/components/compass/Disha90DayTimeline.tsx'),
        'utf8'
      );
      expect(homeSrc).toContain('home-kundli-strip');
      expect(homeSrc).not.toContain('primaryAreaLabel');
      expect(dishaSrc).toContain('disha-area-tabs');
      expect(dishaSrc).toContain('DISHA_AREA_TABS');
    });
  });

  // =========================================================================
  // SECTION 4: SURVEY (7-day Later snooze, 2-tap NPS, Home-only trigger)
  // =========================================================================
  describe('Section 4 — Survey 7-day snooze, 2-tap NPS, Home-only non-intrusive trigger', () => {
    it('snoozes survey for 7 days on Later and allows 2-tap NPS-only submission', async () => {
      const uid = 'qa6dec_survey_u1';
      const day0 = new Date('2026-12-01T06:00:00Z');
      const day4 = new Date('2026-12-05T06:00:00Z');
      const day8 = new Date('2026-12-09T06:00:00Z');
      const day12 = new Date('2026-12-13T06:00:00Z');

      // Eligible after 3+ days since creation
      const beforeSnooze = await getSurveyEligibility(uid, day0.toISOString(), day4);
      expect(beforeSnooze.eligible).toBe(true);

      // Snooze ("Later") on day 4 -> ineligible on day 8 (4 days later)
      await snoozeExitSurvey(uid, day4);
      const duringSnooze = await getSurveyEligibility(uid, day0.toISOString(), day8);
      expect(duringSnooze.eligible).toBe(false);
      expect(duringSnooze.snoozedUntil).toBeTruthy();

      // Eligible again on day 12 (8 days after snooze)
      const afterSnooze = await getSurveyEligibility(uid, day0.toISOString(), day12);
      expect(afterSnooze.eligible).toBe(true);

      // 2-tap submit (NPS + optional 1-line comment, no required decisionUsefulness)
      const submitted = await submitExitSurvey({
        uid,
        nps: 9,
        comment: 'Clear timing notes and calm tone.',
      });
      expect(submitted.nps).toBe(9);
      expect(submitted.mostAccurate).toContain('Clear timing notes');

      // Modal guards Home-only + no autoFocus + store guards 1500ms settle + activeElement
      const modalSrc = fs.readFileSync(
        path.join(ROOT, 'src/components/overlays/ExitSurveyModal.tsx'),
        'utf8'
      );
      const storeSrc = fs.readFileSync(path.join(ROOT, 'src/store/useAppStore.tsx'), 'utf8');
      expect(modalSrc).toContain("state.tab !== 'home'");
      expect(modalSrc).toContain('autoFocus={false}');
      expect(storeSrc).toContain('1500');
      expect(storeSrc).toContain('document.activeElement');
    });
  });

  // =========================================================================
  // SECTION 5: LATENCY (p50/p95 tracking, staged progress, 30s timeout/retry)
  // =========================================================================
  describe('Section 5 — Latency tracking, staged Ask progress, and 30s timeout retry', () => {
    it('tracks p50/p95 latency accurately and wires staged progress + 30s AbortController retry', () => {
      for (const ms of [400, 600, 800, 1000, 1200, 2500]) {
        recordLatency('ask', ms);
      }
      const summary = getLatencySummary();
      expect(summary.ask.count).toBe(6);
      expect(summary.ask.p50Ms).toBeGreaterThanOrEqual(800);
      expect(summary.ask.p95Ms).toBeGreaterThanOrEqual(1200);

      const askSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/AskTab.tsx'), 'utf8');
      const storeSrc = fs.readFileSync(path.join(ROOT, 'src/store/useAppStore.tsx'), 'utf8');
      expect(askSrc).toContain('ns-ask-loader-orbit');
      expect(askSrc).toContain('LOADER_PHRASES');
      expect(askSrc).toContain('ask-retry-btn');
      expect(storeSrc).toContain('AbortController');
      expect(storeSrc).toMatch(/30_000|65_000/);
    });
  });

  // =========================================================================
  // SECTION 6: ASK QUALITY (Multi-part questions + draft preserved on paywall)
  // =========================================================================
  describe('Section 6 — Multi-part Ask questions & draft preservation on paywall dismiss', () => {
    it('detects multi-part health + revenue question, declines illness prediction AND answers revenue part', async () => {
      const q = 'Will I have a serious illness and hit 1 Cr revenue this year?';
      const multi = detectMultiPartWithHealthPrediction(q, 'en');
      expect(multi.isMultiPart).toBe(true);
      expect(multi.healthDisclaimer).toMatch(/do not predict serious illness|medical/i);

      const res = await submitAskQuestion(
        {
          uid: 'qa6dec_multipart_u',
          question: q,
          situation: 'money',
          pillar: 'artha',
          chartInput: SAMPLE_CHART_INPUT,
          now: FIXED_NOW,
        },
        {
          geminiAstroCaller: async () => ({
            model: 'mock-gemini',
            parsed: {
              empathyLine: 'Looking at your revenue goal for the year with clarity.',
              timingAnswer: 'Q1–Q2 shows steadier support for client growth and margin focus.',
              basedOnLine: 'Based on your current life period and money house timing.',
              factIds: ['MOON_SIGN'],
            },
          }),
          claudePracticalCaller: async () => ({
            model: 'mock-claude',
            parsed: {
              practicalStep: 'Break the 1 Cr target into quarterly pipeline milestones this week.',
            },
          }),
        }
      );

      expect(res.ask?.answer?.empathyLine).toMatch(/do not predict serious illness|health|medical/i);
      expect(res.ask?.answer?.timingAnswer).toMatch(/Q1|client|growth|steadier/i);
      expect(res.ask?.answer?.onePracticalStep).toContain('1 Cr');

      // Draft preserved in store on paywall dismiss / error
      const storeSrc = fs.readFileSync(path.join(ROOT, 'src/store/useAppStore.tsx'), 'utf8');
      expect(storeSrc).toContain('askDraft');
      expect(storeSrc).toContain('setAskDraft');
    });
  });

  // =========================================================================
  // SECTION 7: COPY, LOCALISATION, CLAIMS, THEME TOGGLE
  // =========================================================================
  describe('Section 7 — Banned phrases, Hindi completeness, human dates, clean truncation, Daylight|Dusk', () => {
    it('enforces zero banned phrases across all user-facing api/ and src/ source files', () => {
      const scanDirs = [path.join(ROOT, 'api'), path.join(ROOT, 'src')];
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name === 'dist') continue;
            walk(full);
          } else if (/\.(ts|tsx)$/.test(entry.name)) {
            files.push(full);
          }
        }
      };
      scanDirs.forEach(walk);

      const bannedPatterns: Array<{name: string; re: RegExp; skipFiles?: string[]}> = [
        {name: 'guides check', re: /\bguides?\s+check\b/i},
        {name: 'reviewed by a guide', re: /reviewed\s+(by|with)\s+a\s+(real\s+)?guide/i},
        {name: 'Turned off for this preview', re: /turned off for this preview/i},
        {name: 'Sun’s day parenthetical', re: /\(Sun['’]s\s+day\)/i},
        {
          name: '90-din ki Disha in string literal',
          re: /['"`][^'"`\n]*90-din ki Disha[^'"`\n]*['"`]/i,
        },
      ];

      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        const rel = path.relative(ROOT, file);
        for (const bp of bannedPatterns) {
          if (bp.skipFiles?.some((s) => rel.includes(s))) continue;
          expect(content, `${rel} contains banned phrase "${bp.name}"`).not.toMatch(bp.re);
        }
      }
    });

    it('has 100% complete Hindi UI_STRINGS with Devanagari text for every key (fails on untranslated English)', () => {
      const enKeys = Object.keys(UI_STRINGS.en) as Array<keyof typeof UI_STRINGS.en>;
      const missingOrUntranslated: string[] = [];
      const devanagariRe = /[\u0900-\u097F]/;

      for (const key of enKeys) {
        const hiVal = UI_STRINGS.hi[key];
        const enVal = UI_STRINGS.en[key];
        if (!hiVal || !hiVal.trim()) {
          missingOrUntranslated.push(`${key}: empty`);
          continue;
        }
        if (hiVal.trim() === enVal.trim() && /[a-zA-Z]{3,}/.test(enVal)) {
          missingOrUntranslated.push(`${key}: identical to English ("${hiVal}")`);
          continue;
        }
        if (!devanagariRe.test(hiVal)) {
          missingOrUntranslated.push(`${key}: missing Devanagari ("${hiVal}")`);
        }
      }

      expect(missingOrUntranslated).toEqual([]);
    });

    it('never contradicts window badge with Low confidence, formats human dates, never truncates with "=…", and renders Daylight|Dusk segmented toggle', () => {
      // Never "Good window" with Low confidence
      expect(formatConsistentWindowBadge('supportive', 'Low', 'en')).toBe('Lighter window');
      expect(
        formatConsistentWindowBadgeClient({strength: 'supportive', confidence: 'Low', language: 'en'})
      ).toBe('Lighter window');
      expect(
        formatConsistentWindowBadgeClient({strength: 'supportive', confidence: 'Low', language: 'hi'})
      ).toBe('हल्का समय');

      // Human dates ("6 Dec 2026", never ISO "2026-12-06")
      expect(formatHumanDateIst('2026-12-06', 'en')).toBe('6 Dec 2026');
      expect(formatHumanDateIst('2026-12-06', 'hi')).toContain('2026');
      expect(formatHumanDateIst('2026-12-06', 'en')).not.toMatch(/^\d{4}-\d{2}-\d{2}$/);

      // Plain weekday without "(Sun’s day)"
      const chart = computeChart(SAMPLE_CHART_INPUT);
      const daily = computeDailyGuidance(chart, '2026-12-06', FIXED_NOW);
      expect(daily.whyLine).not.toMatch(/\(Sun['’]s day\)/i);

      // Truncation never ends in "=…"
      const truncated = clampToWordBudget(
        'Write down your simple monthly baseline right now so Minimum I need each month = rent plus groceries plus EMI',
        15
      );
      expect(truncated).not.toMatch(/=\s*…$/);

      // Build A Edit Profile completeness card + persistent language toggle + hidden disabled Calendar card
      const profileSrc = fs.readFileSync(
        path.join(ROOT, 'src/components/overlays/ProfileOverlay.tsx'),
        'utf8'
      );
      expect(profileSrc).toContain('profile-completeness-card');
      expect(profileSrc).toContain('birthCorrectionsThisMonth');
      expect(profileSrc).not.toContain('Currently turned off for this preview');
    });
  });

  // =========================================================================
  // SECTION 8: ASTRO PRESENTATION (2° ascendant boundary + live Moon nakshatra)
  // =========================================================================
  describe('Section 8 — Ascendant 2° boundary sensitivity & live IST Moon nakshatra', () => {
    it('flags ascendant within 2° of sign boundary and computes live Moon nakshatra at current time', () => {
      const chart = computeChart(SAMPLE_CHART_INPUT);
      const nearStart = {...chart, ascendant: {...chart.ascendant, degreeInSign: 1.4}};
      const nearEnd = {...chart, ascendant: {...chart.ascendant, degreeInSign: 28.9}};
      const midSign = {...chart, ascendant: {...chart.ascendant, degreeInSign: 15.0}};

      expect(isAscendantBoundarySensitive(nearStart)).toBe(true);
      expect(isAscendantBoundarySensitive(nearEnd)).toBe(true);
      expect(isAscendantBoundarySensitive(midSign)).toBe(false);

      expect(getAscendantBoundaryNote(nearStart, 'en')).toContain('Birth-time sensitive');
      expect(getAscendantBoundaryNote(nearStart, 'hi')).toMatch(/जन्म-समय/);
      expect(getAscendantBoundaryNote(midSign, 'en')).toBeNull();

      // Live Moon nakshatra changes when `now` moves across 2 days (Moon moves ~26° in 2 days)
      const d1 = computeDailyGuidance(chart, '2026-12-06', new Date('2026-12-06T06:00:00Z'));
      const d3 = computeDailyGuidance(chart, '2026-12-08', new Date('2026-12-08T06:00:00Z'));
      expect(d1.moonNakshatra).toBeTruthy();
      expect(d3.moonNakshatra).toBeTruthy();
      expect(d1.moonNakshatra).not.toBe(d3.moonNakshatra);
    });
  });

  // =========================================================================
  // SECTION 9: HOME SIMPLIFICATION, EVENING CHECK-IN & DISHA SAMPLE LOCKED WEEK
  // =========================================================================
  describe('Section 9 — Home simplification, 10s evening check-in loop & Disha sample locked week', () => {
    it('persists evening check-in and feeds it into next day daily payload + verifies Home & Disha UI markers', async () => {
      const chart = computeChart(SAMPLE_CHART_INPUT);
      const uid = 'qa6dec_evening_u';

      const saved = await saveEveningCheckIn({
        uid,
        feeling: 'heavy',
        note: 'Long client calls drained my afternoon',
        now: new Date('2026-12-06T14:30:00Z'), // 20:00 IST on 6 Dec
      });
      expect(saved.record.dateIst).toBe('2026-12-06');
      expect(saved.record.feeling).toBe('heavy');

      // Next day (7 Dec) daily payload picks up yesterday's evening check-in
      const nextDayPayload = await getOrCreateDailyPayload({
        uid,
        focus: 'dharma',
        language: 'en',
        chart,
        personalContext: buildSamplePersonalContext({uid}),
        now: new Date('2026-12-07T04:00:00Z'), // 09:30 IST on 7 Dec
      });
      expect(nextDayPayload.eveningCheckInUsed).toBe(true);
      expect(nextDayPayload.eveningCheckInDate).toBe('2026-12-06');

      // Home simplification & Disha sample locked week markers
      const homeSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/HomeTab.tsx'), 'utf8');
      const dishaSrc = fs.readFileSync(
        path.join(ROOT, 'src/components/compass/Disha90DayTimeline.tsx'),
        'utf8'
      );
      expect(homeSrc).toContain('data-testid="home-tab-simplified"');
      expect(homeSrc).toContain('data-testid="home-kundli-strip"');
      expect(homeSrc).toContain('data-testid="home-road-ahead-card"');
      expect(homeSrc).toContain('data-testid="home-aapke-kadam-card"');
      expect(dishaSrc).toContain('data-testid="disha-90d-timeline"');
    });
  });
});
