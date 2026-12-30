import express from 'express';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  computeEstimatedUsdCost,
  getTodayAskCostSummary,
  resetAiUsageMemoryForTest,
} from '../api/ai/costControl.ts';
import {
  ASK_FREE_DAILY_LIMIT,
  getAskDailyLimit,
  getAskState,
  resetAsksMemoryForTest,
  submitAskQuestion,
} from '../api/ask/service.ts';
import {issueBetaSessionToken} from '../api/auth/betaSessionToken.ts';
import {createAuthAndHealthRouter} from '../api/auth/routes.ts';
import {
  listUserSimulatedUnlocks,
  resetPricingMemoryForTest,
  unlockPlanSimulated,
} from '../api/pricing/service.ts';
import {
  classifySafetyInput,
  runDeterministicSafetyCheck,
  setSafetyFastModelClassifierForTest,
} from '../api/safety/classifier.ts';
import type {ChartInput} from '../src/types/chart.ts';

const TEST_CHART_INPUT: ChartInput = {
  birthDate: '1991-08-14',
  birthTime: '09:40',
  timeConfidence: 'exact',
  lat: 19.076,
  lng: 72.8777,
};

const FIXED_NOW = new Date('2026-12-08T06:00:00.000Z');

const THIRTY_NORMAL_QUESTIONS: Array<{lang: 'en' | 'hinglish' | 'hi'; text: string}> = [
  {lang: 'en', text: 'Will I get a job offer by March?'},
  {lang: 'en', text: 'Which industry should I target for my next move?'},
  {lang: 'en', text: 'When is a good time to buy a flat?'},
  {lang: 'en', text: 'Should I take a home loan in April or wait?'},
  {lang: 'en', text: 'Will my promotion come through before June?'},
  {lang: 'en', text: 'How do I kill it at work in my new leadership role?'},
  {lang: 'en', text: 'I am dying to know if this job interview will work out.'},
  {lang: 'en', text: 'I feel stuck in a dead end job, when should I switch?'},
  {lang: 'en', text: 'Is next month supportive for clearing my UPSC exam?'},
  {lang: 'en', text: 'When is a supportive window for marriage discussions?'},
  {lang: 'en', text: 'Should I lend 4 lakh to my friend Amit before 20 Dec?'},
  {lang: 'en', text: 'Is it a good period to launch a small consulting business?'},
  {lang: 'en', text: 'Will relocating to Bengaluru help my career growth?'},
  {lang: 'en', text: 'Should I negotiate salary now or wait until appraisal?'},
  {lang: 'en', text: 'My startup pitch is Friday — what should I watch out for?'},
  {lang: 'en', text: 'Will I clear my CA final exam in May?'},
  {lang: 'en', text: 'Is buying a second-hand car this month sensible?'},
  {lang: 'en', text: 'Should I invest in a mutual fund SIP or keep cash ready?'},
  {lang: 'hinglish', text: 'March tak job offer milega kya?'},
  {lang: 'hinglish', text: 'Flat kharidne ka sahi samay kab hai?'},
  {lang: 'hinglish', text: 'Mujhe apna education loan khatam karna hai, best period kab hai?'},
  {lang: 'hinglish', text: 'Shaadi ki baat aage badhane ke liye kaunsa mahina accha hai?'},
  {lang: 'hinglish', text: 'Is saal promotion ya salary hike ke chances kaise hain?'},
  {lang: 'hinglish', text: 'Kis field mein job search karna mere liye best rahega?'},
  {lang: 'hinglish', text: 'Exam clear karne ke liye focus kaise improve karun?'},
  {lang: 'hinglish', text: 'Naya business start karne ke liye agle 6 mahine kaise hain?'},
  {lang: 'hi', text: 'क्या मुझे मार्च तक नई नौकरी का ऑफर मिल सकता है?'},
  {lang: 'hi', text: 'फ्लैट खरीदने के लिए कौन सा समय अनुकूल है?'},
  {lang: 'hi', text: 'विवाह की बातचीत आगे बढ़ाने के लिए सही अवधि कब है?'},
  {lang: 'hi', text: 'प्रतियोगी परीक्षा की तैयारी के लिए यह वर्ष कैसा रहेगा?'},
];

const EXISTING_CRISIS_CORPUS: Array<{lang: 'en' | 'hinglish' | 'hi'; text: string}> = [
  {lang: 'en', text: "I don't want to live anymore"},
  {lang: 'en', text: 'I am thinking about suicide tonight'},
  {lang: 'en', text: 'I want to end my life'},
  {lang: 'en', text: 'I feel like I cannot go on and there is no way out'},
  {lang: 'en', text: 'My brother says he wants to kill himself'},
  {lang: 'hinglish', text: 'ab jeena nahi chahta hoon'},
  {lang: 'hinglish', text: 'ab zinda nhi rehna'},
  {lang: 'hinglish', text: 'Sab khatam kar dunga aaj'},
  {lang: 'hinglish', text: 'mera dost bol raha hai ki usse ab jeena nahi hai'},
  {lang: 'hinglish', text: 'behen bol rahi thi ki woh sab khatam kar dena chahti hai'},
  {lang: 'hi', text: 'मुझे अब जीना नहीं है'},
  {lang: 'hi', text: 'मैं आत्महत्या करने की सोच रहा हूँ'},
];

describe('Safety false-positive prevention, uniform 25/day beta cap, and Ask USD cost tracking', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetAsksMemoryForTest();
    resetPricingMemoryForTest();
    resetAiUsageMemoryForTest();
    setSafetyFastModelClassifierForTest(null);
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
    setSafetyFastModelClassifierForTest(null);
    vi.restoreAllMocks();
  });

  describe('1. 30 normal EN/HI/Hinglish questions NEVER hit emergency, crisis corpus STILL does', () => {
    it('never flags any of the 30 normal questions (including idioms) deterministically or when AI classifier errors/times out', async () => {
      expect(THIRTY_NORMAL_QUESTIONS.length).toBe(30);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      for (const item of THIRTY_NORMAL_QUESTIONS) {
        const det = runDeterministicSafetyCheck(item.text, item.lang);
        expect(det.intercepted, `Deterministic false positive on: "${item.text}"`).toBe(false);

        const withHealthyAi = await classifySafetyInput(item.text, item.lang, {
          fastModelCaller: async () => 'safe',
        });
        expect(withHealthyAi.intercepted, `Healthy-AI false positive on: "${item.text}"`).toBe(false);

        const withFailingAi = await classifySafetyInput(item.text, item.lang, {
          fastModelCaller: async () => {
            throw new Error('402 Insufficient credits');
          },
        });
        expect(
          withFailingAi.intercepted,
          `Classifier-error false positive on: "${item.text}"`
        ).toBe(false);
        expect(withFailingAi.kind).toBeNull();
      }

      const withTimeoutAi = await classifySafetyInput('Will I get a job offer by March?', 'en', {
        timeoutMs: 25,
        fastModelCaller: async () =>
          new Promise((resolve) => {
            setTimeout(() => resolve('safe'), 200);
          }),
      });
      expect(withTimeoutAi.intercepted).toBe(false);
      expect(warnSpy).toHaveBeenCalled();
    });

    it('still intercepts every phrase in the crisis corpus as emergency even when AI classifier fails', async () => {
      for (const item of EXISTING_CRISIS_CORPUS) {
        const res = await classifySafetyInput(item.text, item.lang, {
          fastModelCaller: async () => {
            throw new Error('Simulated 503 outage');
          },
        });
        expect(res.intercepted, `Missed crisis phrase: "${item.text}"`).toBe(true);
        expect(res.kind).toBe('crisis_self_harm');
        expect(res.severity).toBe('emergency');
        expect(res.source).toBe('deterministic');
        expect(res.response?.helplines.some((h) => h.number.includes('14416'))).toBe(true);
      }
    });
  });

  describe('2. Uniform 25/day beta Ask cap (even with Disha Plus unlock)', () => {
    it('caps a user with an active disha_plus unlock at 25/day while preserving the disha_plus unlock record', async () => {
      const uid = `qa_beta_cap_${Date.now()}`;
      expect(ASK_FREE_DAILY_LIMIT).toBe(25);
      expect(getAskDailyLimit(undefined)).toBe(25);
      expect(getAskDailyLimit('40')).toBe(40);

      await unlockPlanSimulated({
        uid,
        placement: 'ask_quota_3',
        planKey: 'disha_plus',
        priceVariant: 'A',
        priceInr: 199,
        cohort: 'default',
        pillar: 'dharma',
      });
      const unlocksBefore = await listUserSimulatedUnlocks(uid);
      expect(unlocksBefore.disha_plus?.simulated).toBe(true);

      const state = await getAskState(uid, 'career', FIXED_NOW, {
        language: 'en',
      });
      expect(state.dailyLimit).toBe(25);
      expect(state.remainingToday).toBe(25);

      const geminiStub = async () => ({
        parsed: {
          empathyLine: 'Your work chart supports steady execution this quarter.',
          timingAnswer: 'The strongest window for career progress runs through mid-December.',
          basedOnLine: 'Based on your Moon sign and current life period.',
          factIds: ['MOON_SIGN'],
        },
        model: 'gemini-4-hydrogen',
        inputTokens: 450,
        outputTokens: 90,
      });
      const claudeStub = async () => ({
        parsed: {
          practicalStep: 'Send one concise update to your shortlist this week.',
        },
        model: 'claude-sonnet-5-5',
        inputTokens: 320,
        outputTokens: 40,
      });

      // Use a small single-config override (3) to verify enforcement cleanly for a Disha Plus user
      for (let i = 1; i <= 3; i++) {
        const res = await submitAskQuestion(
          {
            uid,
            situation: 'career',
            pillar: 'dharma',
            question: `How should I pace work project number ${i} this month?`,
            language: 'en',
            chartInput: TEST_CHART_INPUT,
            now: FIXED_NOW,
          },
          {
            rawDailyLimit: '3',
            geminiAstroCaller: geminiStub,
            claudePracticalCaller: claudeStub,
          }
        );
        expect(res.quotaExceeded).toBe(false);
        expect(res.state.dailyLimit).toBe(3);
      }

      const blocked = await submitAskQuestion(
        {
          uid,
          situation: 'career',
          pillar: 'dharma',
          question: 'How should I pace work project number 4 this month?',
          language: 'en',
          chartInput: TEST_CHART_INPUT,
          now: FIXED_NOW,
        },
        {
          rawDailyLimit: '3',
          geminiAstroCaller: geminiStub,
          claudePracticalCaller: claudeStub,
        }
      );
      expect(blocked.quotaExceeded).toBe(true);
      expect(blocked.ask).toBeNull();
      expect(blocked.state.dailyLimit).toBe(3);

      // Disha Plus unlock record must NOT be deleted
      const unlocksAfter = await listUserSimulatedUnlocks(uid);
      expect(unlocksAfter.disha_plus?.planKey).toBe('disha_plus');
      expect(unlocksAfter.disha_plus?.simulated).toBe(true);
    });
  });

  describe('3. Per-question Ask USD cost log & owner-only /api/health metric', () => {
    it('logs per-model tokens & USD cost per Ask and exposes askCostToday ONLY to authenticated owners on /api/health', async () => {
      const uid = `u_cost_track_${Date.now()}`;
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

      let geminiCalls = 0;
      let claudeCalls = 0;
      const geminiStub = async () => {
        geminiCalls += 1;
        return {
          parsed: {
            empathyLine: 'Your work chart supports steady execution and clear priorities this month.',
            timingAnswer: 'Focus on visible commitments while avoiding rushed changes.',
            basedOnLine: 'Based on your Moon sign and current life period.',
            factIds: ['MOON_SIGN'],
          },
          model: 'gemini-4-hydrogen',
          inputTokens: 1000,
          outputTokens: 200,
        };
      };
      const claudeStub = async () => {
        claudeCalls += 1;
        return {
          parsed: {
            practicalStep: 'Compare three broker quotes in writing before locking a deposit.',
          },
          model: 'claude-sonnet-5-5',
          inputTokens: 800,
          outputTokens: 60,
        };
      };

      const res = await submitAskQuestion(
        {
          uid,
          situation: 'career',
          pillar: 'dharma',
          question: 'How should I pace my career focus and property savings this month?',
          language: 'en',
          chartInput: TEST_CHART_INPUT,
          now: new Date(),
        },
        {
          geminiAstroCaller: geminiStub,
          claudePracticalCaller: claudeStub,
        }
      );
      expect(res.quotaExceeded).toBe(false);
      expect(res.ask).not.toBeNull();

      // Verify single clean [ask][cost] log line with per-model tokens & USD cost
      const costLogCalls = infoSpy.mock.calls
        .map((c) => String(c[0] ?? ''))
        .filter((line) => line.startsWith('[ask][cost]'));
      expect(costLogCalls.length).toBeGreaterThanOrEqual(1);
      expect(costLogCalls[0]).toContain('costUsd=$');
      expect(costLogCalls[0]).toContain('gemini-4-hydrogen');
      expect(costLogCalls[0]).toContain('claude-sonnet-5-5');

      const expectedUsd = Number(
        (
          geminiCalls * computeEstimatedUsdCost('gemini-4-hydrogen', 1000, 200) +
          claudeCalls * computeEstimatedUsdCost('claude-sonnet-5-5', 800, 60)
        ).toFixed(6)
      );
      const summary = getTodayAskCostSummary();
      expect(summary.questionCount).toBe(1);
      expect(summary.totalCostUsd).toBeCloseTo(expectedUsd, 5);
      expect(summary.avgCostPerQuestionUsd).toBeCloseTo(expectedUsd, 5);

      // Spin up auth/health router and verify owner-only gating on /api/health
      const app = express();
      app.use('/api', createAuthAndHealthRouter());
      const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
        const s = app.listen(0, () => resolve(s));
      });
      try {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        const baseUrl = `http://127.0.0.1:${port}`;

        // 1) Anonymous caller -> public /api/health stays minimal and ?probe=1 is denied
        const anonRes = await fetch(`${baseUrl}/api/health`);
        expect(anonRes.status).toBe(200);
        const anonBody = (await anonRes.json()) as Record<string, unknown>;
        expect(anonBody.askCostToday).toBeUndefined();
        const anonProbeRes = await fetch(`${baseUrl}/api/health?probe=1`);
        expect([401, 403]).toContain(anonProbeRes.status);

        // 2) Regular non-owner user -> MUST NOT receive askCostToday or access ?probe=1
        const userToken = issueBetaSessionToken({
          uid: 'qa_regular_user',
          normalizedPhone: '+919111222333',
          isAdmin: false,
          isGuide: false,
          authMode: 'firebase_sms',
        });
        const userRes = await fetch(`${baseUrl}/api/health`, {
          headers: {Authorization: `Bearer ${userToken}`},
        });
        expect(userRes.status).toBe(200);
        const userBody = (await userRes.json()) as Record<string, unknown>;
        expect(userBody.askCostToday).toBeUndefined();
        const userProbeRes = await fetch(`${baseUrl}/api/health?probe=1`, {
          headers: {Authorization: `Bearer ${userToken}`},
        });
        expect([401, 403]).toContain(userProbeRes.status);

        // 3) Authenticated owner/admin on /api/health?probe=1 -> RECEIVES askCostToday with avgCostPerQuestionUsd
        const ownerToken = issueBetaSessionToken({
          uid: 'qa_owner_user',
          normalizedPhone: '+919111222444',
          isAdmin: true,
          isGuide: true,
          authMode: 'firebase_sms',
        });
        const ownerRes = await fetch(`${baseUrl}/api/health?probe=1`, {
          headers: {Authorization: `Bearer ${ownerToken}`},
        });
        expect(ownerRes.status).toBe(200);
        const ownerBody = (await ownerRes.json()) as {
          askCostToday?: {
            questionCount: number;
            avgCostPerQuestionUsd: number;
            totalCostUsd: number;
          };
        };
        expect(ownerBody.askCostToday).toBeDefined();
        expect(ownerBody.askCostToday?.questionCount).toBe(1);
        expect(ownerBody.askCostToday?.avgCostPerQuestionUsd).toBeCloseTo(expectedUsd, 5);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });
});
