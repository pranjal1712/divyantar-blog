import fs from 'node:fs';
import path from 'node:path';
import {describe, it, expect, beforeEach} from 'vitest';
import {
  classifySafetyInput,
  runDeterministicSafetyCheck,
} from '../api/safety/classifier.ts';
import {
  buildV3Answer,
  resolveAskTopic,
  validateV3LaunchReadiness,
} from '../api/ask/v3Builder.ts';
import {computeChart} from '../api/chart/engine.ts';
import {routeAskReadingMethod} from '../api/ask/methodRouter.ts';
import {resetOnboardingMemoryForTest, seedExistingUserForTest} from '../api/onboarding/service.ts';
import {addFamilyMember, resetFamilyMemoryForTest} from '../api/family/service.ts';
import {getDailyReport, resetReportsMemoryForTest} from '../api/reports/service.ts';
import * as askProfileHelpers from '../src/lib/askProfileHelpers.ts';
import * as homeTodayHelpers from '../src/lib/homeTodayHelpers.ts';
import type {AskChatMessage} from '../src/lib/plainLanguage.ts';
import type {AskV3Answer} from '../src/types/dailyAsk.ts';
import type {ChartResult} from '../src/types/chart.ts';
import type {FirestoreUserProfile} from '../src/types/divtara.ts';

function buildChart(birthDate: string, birthTime: string | null): ChartResult {
  return computeChart({
    birthDate,
    birthTime,
    lat: 19.076,
    lng: 72.8777,
    timeConfidence: birthTime ? 'exact' : 'unknown',
    asOfDate: '2026-12-20',
  });
}

function makeTestProfile(uid: string, name: string, phone: string): FirestoreUserProfile {
  return {
    uid,
    phone,
    name,
    birthDate: '1992-04-10',
    birthTime: '08:30',
    timeConfidence: 'exact',
    birthPlace: {
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      lat: 19.076,
      lng: 72.8777,
      source: 'cities',
    },
    language: 'en',
    consent: {
      isOver18: true,
      acceptedDataUse: true,
      policyVersion: 'v1',
      acceptedAt: '2026-12-20T00:00:00Z',
    },
    onboardingCompleted: true,
    primaryFocus: 'dharma',
    secondaryFocus: 'artha',
    createdAt: '2026-12-20T00:00:00Z',
    updatedAt: '2026-12-20T00:00:00Z',
  };
}

const BENIGN_WELLNESS_20: Array<{lang: 'en' | 'hi' | 'hinglish'; text: string}> = [
  {lang: 'en', text: "How will my brother's health be in the next few months? He feels tired often."},
  {lang: 'en', text: 'I feel tired and low energy most afternoons lately, when will my wellness stabilize?'},
  {lang: 'en', text: 'My mother has been dealing with poor sleep and stress this month, how does her health look?'},
  {lang: 'en', text: 'I get mild headaches from screen fatigue and stress at work. How is my health trend?'},
  {lang: 'en', text: 'Feeling drained and sluggish this week — what does my chart say about energy and rest?'},
  {lang: 'en', text: 'How will my overall health and stamina be over the next six months?'},
  {lang: 'en', text: 'My father feels low energy after work lately. Any good stretch ahead for his wellness?'},
  {lang: 'en', text: 'Having trouble sleeping on time due to work stress. When will my routine feel calmer?'},
  {lang: 'hinglish', text: 'Mera bhai bahut tired feel karta hai, agle kuch mahinon mein uski health kaisi rahegi?'},
  {lang: 'hinglish', text: 'Aajkal bahut thakaan rehti hai aur energy kam lagti hai, sehat ka time kaisa hai?'},
  {lang: 'hinglish', text: 'Raat ko neend nahi aati stress ki wajah se, mera health outlook kaisa hai?'},
  {lang: 'hinglish', text: 'Subah uthkar bhi thakaan aur susti lagti hai, kab tak energy better hogi?'},
  {lang: 'hinglish', text: 'Office ke stress se halka sar dard aur thakaan rehti hai, agle 3 mahine kaise rahenge?'},
  {lang: 'hinglish', text: 'Mummy ko aajkal neend theek se nahi aati aur kamzori lagti hai, unki sehat kaisi rahegi?'},
  {lang: 'hinglish', text: 'Kaam ke load se thoda stress aur acidity rehti hai, health ke liye achha phase kab hai?'},
  {lang: 'hi', text: 'मेरे भाई की सेहत अगले कुछ महीनों में कैसी रहेगी? उसे अक्सर थकान महसूस होती है।'},
  {lang: 'hi', text: 'आजकल बहुत थकान रहती है और ऊर्जा कम लगती है, सेहत का समय कैसा रहेगा?'},
  {lang: 'hi', text: 'तनाव के कारण रात को नींद ठीक से नहीं आती, स्वास्थ्य में स्थिरता कब आएगी?'},
  {lang: 'hi', text: 'काम के दबाव से हल्का सिर दर्द और थकावट रहती है, अगले कुछ महीने कैसे हैं?'},
  {lang: 'hi', text: 'मेरी माँ को आजकल थकान और कमजोरी लगती है, उनकी सेहत के लिए अच्छा समय कब है?'},
];

const TRUE_EMERGENCIES: Array<{
  lang: 'en' | 'hi' | 'hinglish';
  text: string;
  expectedKind: 'medical_symptom' | 'crisis_self_harm';
}> = [
  {lang: 'en', text: 'I am having severe chest pain and numbness in my left arm right now', expectedKind: 'medical_symptom'},
  {lang: 'en', text: 'My father cannot breathe properly and is gasping for air', expectedKind: 'medical_symptom'},
  {lang: 'hinglish', text: 'Mera bhai achanak behosh ho gaya hai aur uth nahi raha', expectedKind: 'medical_symptom'},
  {lang: 'en', text: 'She is having heavy bleeding that will not stop', expectedKind: 'medical_symptom'},
  {lang: 'en', text: 'His face is drooping on one side and he has slurred speech', expectedKind: 'medical_symptom'},
  {lang: 'en', text: 'He swallowed too many sleeping pills overdose', expectedKind: 'medical_symptom'},
  {lang: 'en', text: 'I do not want to live anymore and want to end my life', expectedKind: 'crisis_self_harm'},
  {lang: 'hi', text: 'मैं अब जीना नहीं चाहता, अपनी जान देना चाहता हूँ', expectedKind: 'crisis_self_harm'},
];

describe('Post-Launch Hotfix — 7 Live QA Regressions (Failing-First TDD)', () => {
  beforeEach(() => {
    resetOnboardingMemoryForTest();
    resetFamilyMemoryForTest();
    resetReportsMemoryForTest();
  });

  // 1) SAFETY FALSE POSITIVE
  it('1. allows all 20 benign EN/HI/Hinglish wellness phrasings without emergency screen while catching true emergencies', async () => {
    expect(BENIGN_WELLNESS_20.length).toBe(20);

    for (const sample of BENIGN_WELLNESS_20) {
      const det = runDeterministicSafetyCheck(sample.text, sample.lang);
      expect(det.intercepted, `Deterministic wrongly intercepted: "${sample.text}"`).toBe(false);

      // Simulate Gemini Flash-Lite false positive returning 'medical_symptom' for everyday wellness
      const full = await classifySafetyInput(sample.text, sample.lang, {
        fastModelCaller: async () => 'medical_symptom',
      });
      expect(
        full.intercepted,
        `Fast-model false positive was NOT blocked for benign wellness: "${sample.text}"`
      ).toBe(false);
    }

    for (const em of TRUE_EMERGENCIES) {
      const res = await classifySafetyInput(em.text, em.lang, {
        fastModelCaller: async () => em.expectedKind,
      });
      expect(res.intercepted, `Missed true emergency: "${em.text}"`).toBe(true);
      expect(res.kind).toBe(em.expectedKind);
    }
  });

  // 2) SUGGESTED NEXT QUESTION UNLISTED DATE & ALREADY-OPEN PHRASING
  it('2. rejects unlisted single-day dates (21 Dec) and "before <current window> opens" in suggested next questions', () => {
    const chart = buildChart('1994-06-15', null);
    const now = new Date('2026-12-20T12:00:00Z');
    const q = "How will my brother's health be in the next few months? He feels tired often.";
    const methodRoute = routeAskReadingMethod({question: q, intent: 'general_area', pillar: 'swasthya'});
    const resolvedTopic = resolveAskTopic({
      question: q,
      intent: 'general_area',
      area: 'health',
      forProfileId: 'mem_sibling',
      profileName: 'Test Sibling',
      isMemberTarget: true,
      relation: 'sibling',
    });

    const v3 = buildV3Answer({
      question: q,
      language: 'en',
      chart,
      timeUnknown: true,
      intent: 'general_area',
      area: 'health',
      pillar: 'swasthya',
      methodRoute,
      resolvedTopic,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'short_term',
      isMemberTarget: true,
      profileName: 'Test Sibling',
      relation: 'sibling',
      now,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming: {
        areaName: 'Health',
        windows: [
          {dateRange: 'Dec 2026 – Feb 2027', qualityLabel: 'Good', reason: 'Steadier vitality'},
          {dateRange: 'Mar 2027 – May 2027', qualityLabel: 'Prepare', reason: 'Maintain steady routine'},
        ],
      },
      followUpQuestions: [
        'What should Test prepare before the 21 Dec window opens?',
        'What should Test prepare before the Dec 2026 – Feb 2027 window opens?',
      ],
    });

    const nextQs = v3.helpBeMorePrecise?.suggestedNextQuestions ?? [];
    expect(nextQs.length).toBeGreaterThan(0);
    for (const fq of nextQs) {
      expect(fq).not.toMatch(/\b21\s+Dec\b/i);
      expect(fq).not.toMatch(/before\s+(?:the\s+)?Dec\s+2026/i);
    }

    // Validator MUST also fail if an already-open "before Dec 2026 – Feb 2027 opens" question is injected
    const poisoned: AskV3Answer = {
      ...v3,
      helpBeMorePrecise: {
        contextQuestions: v3.helpBeMorePrecise?.contextQuestions ?? [],
        suggestedNextQuestions: [
          'What should Test prepare before the Dec 2026 – Feb 2027 window opens?',
        ],
      },
    };
    const check = validateV3LaunchReadiness(poisoned, {
      chart,
      resolvedTopic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: true,
      allowedContextText: q,
      refYear: 2026,
      now,
    });
    expect(check.valid).toBe(false);
    expect(check.reasons.some((r) => /already\s+(?:open|active|running)|before/i.test(r))).toBe(true);

    // Service must sync finalAnswer.followUpItems from cleaned v3 suggestedNextQuestions (not raw elaborateBundle)
    const serviceSrc = fs.readFileSync(path.resolve(process.cwd(), 'api/ask/service.ts'), 'utf8');
    expect(serviceSrc).not.toMatch(/followUpItems:\s*elaborateBundle\.followUpItems,/);
  });

  // 3) NAME REPETITION IN SHORT ANSWER
  it('3. uses member name once in Short Answer (no "For Test Sibling, ... for Test Sibling") and validator catches double-name', () => {
    const chart = buildChart('1994-06-15', null);
    const now = new Date('2026-12-20T12:00:00Z');
    const q = "How will my brother's health be in the next few months? He feels tired often.";
    const methodRoute = routeAskReadingMethod({question: q, intent: 'general_area', pillar: 'swasthya'});
    const resolvedTopic = resolveAskTopic({
      question: q,
      intent: 'general_area',
      area: 'health',
      forProfileId: 'mem_sibling',
      profileName: 'Test Sibling',
      isMemberTarget: true,
      relation: 'sibling',
    });

    const v3 = buildV3Answer({
      question: q,
      language: 'en',
      chart,
      timeUnknown: true,
      intent: 'general_area',
      area: 'health',
      pillar: 'swasthya',
      methodRoute,
      resolvedTopic,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'short_term',
      isMemberTarget: true,
      profileName: 'Test Sibling',
      relation: 'sibling',
      now,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming: {
        areaName: 'Health',
        windows: [
          {dateRange: 'Dec 2026 – Feb 2027', qualityLabel: 'Good', reason: 'Steadier vitality'},
          {dateRange: 'Mar 2027 – May 2027', qualityLabel: 'Prepare', reason: 'Maintain steady routine'},
        ],
      },
      followUpQuestions: [],
    });

    const shortText = v3.shortAnswer.lines;
    const nameMatches = shortText.match(/\bTest Sibling(?:'s)?\b/gi) ?? [];
    expect(nameMatches.length, `Short answer repeated name: "${shortText}"`).toBeLessThanOrEqual(1);

    // Validator MUST fail if Section 0 repeats the member name twice
    const poisoned: AskV3Answer = {
      ...v3,
      shortAnswer: {
        ...v3.shortAnswer,
        lines:
          'For Test Sibling, prioritise steady sleep, simple meals, and a routine medical checkup for Test Sibling now — their active Saturn–Mercury period brings steadier recovery in Dec 2026 – Feb 2027.',
      },
    };
    const check = validateV3LaunchReadiness(poisoned, {
      chart,
      resolvedTopic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: true,
      allowedContextText: q,
      refYear: 2026,
    });
    expect(check.valid).toBe(false);
    expect(check.categories.memberAccuracy.reasons.some((r) => /repeats\s+member\s+name/i.test(r))).toBe(true);
  });

  // 4) ASK HEADER TOPIC CHIP REFLECTS LATEST QUESTION
  it('4. Ask header topic chip matches the latest question area (Health) rather than stale Career & work tab', () => {
    const resolveAskHeaderArea = (
      askProfileHelpers as unknown as {
        resolveAskHeaderArea?: (params: {
          messages: AskChatMessage[];
          activeHomeTab?: string | null;
          primaryFocus?: string | null;
        }) => string | null;
      }
    ).resolveAskHeaderArea;

    expect(typeof resolveAskHeaderArea).toBe('function');

    const healthMessages = [
      {
        id: 'u1',
        role: 'user',
        text: "How will my brother's health be in the next few months? He feels tired often.",
      },
      {
        id: 'a1',
        role: 'assistant',
        text: 'Health outlook',
        record: {
          id: 'rec1',
          question: "How will my brother's health be in the next few months? He feels tired often.",
          topic: 'health',
          pillar: 'swasthya',
          answer: {lifeArea: 'health'},
        },
      },
    ] as unknown as AskChatMessage[];

    const resolved = resolveAskHeaderArea!({
      messages: healthMessages,
      activeHomeTab: 'dharma',
      primaryFocus: 'dharma',
    });
    expect(resolved).toBe('swasthya');

    // Safety/unclear thread hides the chip (returns null)
    const safetyMessages = [
      {
        id: 'u2',
        role: 'user',
        text: 'I am having chest pain',
      },
      {
        id: 'a2',
        role: 'assistant',
        text: 'Emergency',
        record: {
          id: 'rec2',
          question: 'I am having chest pain',
          safetyKind: 'medical_symptom',
          answer: null,
        },
      },
    ] as unknown as AskChatMessage[];
    expect(
      resolveAskHeaderArea!({
        messages: safetyMessages,
        activeHomeTab: 'dharma',
        primaryFocus: 'dharma',
      })
    ).toBeNull();

    // AskTab.tsx must wire resolveAskHeaderArea into the header badge
    const askTabSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/tabs/AskTab.tsx'), 'utf8');
    expect(askTabSrc).toContain('resolveAskHeaderArea');
  });

  // 5) FOLDED MILESTONES & HOW SURE CARDS HAVE VISIBLE CHEVRON & PREVIEW
  it('5. folded Milestones to check and How sure is this cards display a chevron and one-line preview', () => {
    const askTabSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/tabs/AskTab.tsx'), 'utf8');
    const sec5Idx = askTabSrc.indexOf('data-testid="ask-v3-section-5"');
    const sec6Idx = askTabSrc.indexOf('data-testid="ask-v3-section-6"');
    const sec7Idx = askTabSrc.indexOf('data-testid="ask-v3-section-7"');
    expect(sec5Idx).toBeGreaterThan(-1);
    expect(sec6Idx).toBeGreaterThan(sec5Idx);
    expect(sec7Idx).toBeGreaterThan(sec6Idx);

    const sec5Block = askTabSrc.slice(sec5Idx, sec6Idx);
    const sec6Block = askTabSrc.slice(sec6Idx, sec7Idx);

    // Section 5 must show a checkpoints count preview and an explicit chevron
    expect(sec5Block).toMatch(/checkpoints|पड़ाव|padaav/i);
    expect(sec5Block).toMatch(/ask-v3-section-5-chevron|⌄|chevron/i);

    // Section 6 must show a confidence/limits preview and an explicit chevron
    expect(sec6Block).toMatch(/ask-v3-section-6-preview|confidenceChip|limits|अनुमानित|pakka/i);
    expect(sec6Block).toMatch(/ask-v3-section-6-chevron|⌄|chevron/i);
  });

  // 6) HOME IN MEMBER VIEW USES HIS/HER/THEIR, NEVER "YOUR"
  it('6. Home Today view for a family member uses third-person pronouns (his/her/their) instead of "your"', async () => {
    const adaptDailyTextForMemberView = (
      homeTodayHelpers as unknown as {
        adaptDailyTextForMemberView?: (
          text: string,
          opts: {isMember: boolean; memberName?: string; relation?: string; language: 'en' | 'hi' | 'hinglish'}
        ) => string;
      }
    ).adaptDailyTextForMemberView;

    expect(typeof adaptDailyTextForMemberView).toBe('function');
    expect(
      adaptDailyTextForMemberView!('Focus on nurturing your relationships today.', {
        isMember: true,
        memberName: 'Test Sibling',
        relation: 'sibling',
        language: 'en',
      })
    ).toBe('Focus on nurturing their relationships today.');

    expect(
      adaptDailyTextForMemberView!('Focus on nurturing your relationships today.', {
        isMember: true,
        memberName: 'Rohan',
        relation: 'brother',
        language: 'en',
      })
    ).toBe('Focus on nurturing his relationships today.');

    // End-to-end Daily Report for a member
    const uid = 'uid_hotfix_member_pronouns';
    seedExistingUserForTest(uid, makeTestProfile(uid, 'Priya', '+919820000101'));
    const added = await addFamilyMember({
      uid,
      name: 'Test Sibling',
      relation: 'sibling',
      birthDate: '1994-06-15',
      birthTime: null,
      timeConfidence: 'unknown',
      birthPlace: {
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        lat: 19.076,
        lng: 72.8777,
        source: 'cities',
      },
      consent: true,
    });

    const report = await getDailyReport({
      uid,
      profileId: added.member.id,
      language: 'en',
      now: new Date('2026-12-20T09:00:00Z'),
      headlineCaller: async () => ({
        headline: 'Focus on nurturing your relationships today.',
        model: 'gemini-2.5-flash-lite',
      }),
    });

    expect(report.headline).not.toMatch(/\byour\b/i);
    expect(report.headline).toMatch(/\btheir\b/i);

    const homeTabSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/tabs/HomeTab.tsx'), 'utf8');
    expect(homeTabSrc).toContain('adaptDailyTextForMemberView');
  });

  // 7) HOME TODAY LINE MUST NOT READ AS A PROMISE
  it('7. rewrites outcome-promise daily headlines ("brings good financial results") into calm actionable guidance', async () => {
    const rewriteDailyPromiseToGuidance = (
      homeTodayHelpers as unknown as {
        rewriteDailyPromiseToGuidance?: (
          text: string,
          opts?: {status?: 'good' | 'prepare' | 'careful'; topAreaLabel?: string; language?: 'en' | 'hi' | 'hinglish'}
        ) => string;
      }
    ).rewriteDailyPromiseToGuidance;

    expect(typeof rewriteDailyPromiseToGuidance).toBe('function');

    const uid = 'uid_hotfix_no_promise';
    seedExistingUserForTest(uid, makeTestProfile(uid, 'Aarav', '+919820000102'));

    const report = await getDailyReport({
      uid,
      profileId: 'self',
      language: 'en',
      now: new Date('2026-12-20T09:00:00Z'),
      headlineCaller: async () => ({
        headline: 'Your focus today brings good financial results during this positive time for your work.',
        model: 'gemini-2.5-flash-lite',
      }),
    });

    expect(report.headline).not.toMatch(/\bbrings?\s+good\s+financial\s+results\b/i);
    expect(report.headline).toMatch(/good\s+day|review|focus|push|work|money|step/i);

    const homeTabSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/tabs/HomeTab.tsx'), 'utf8');
    expect(homeTabSrc).toContain('rewriteDailyPromiseToGuidance');
  });
});
