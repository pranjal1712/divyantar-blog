import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {describe, expect, it} from 'vitest';
import {issueBetaSessionToken} from '../api/auth/betaSessionToken.ts';
import {createAskRouter} from '../api/ask/routes.ts';
import {
  buildCompactDirectAnswer,
  buildElaborateAskBundle,
  detectQuestionHorizon,
  findExternalStatOrCitation,
  findHouseMentionForUnknownTime,
  fixAlreadyRunningBeforePhrase,
  groupContiguousDayWindows,
  isCleanVerdictSentence,
  isWindowAlreadyRunning,
  stripExternalStatsAndCitations,
  stripUnknownTimeHouseMentions,
} from '../api/ask/elaborateBuilder.ts';
import {resolveAskIntent} from '../api/ask/safetyAndIntent.ts';
import {validateAskAstroPayload, validateAskPracticalPayload} from '../api/ask/service.ts';
import {computeChart} from '../api/chart/engine.ts';
import {computeTwelveMonthAreaWindows} from '../api/compass/rulesEngine.ts';
import {buildChartDayStrip} from '../api/family/service.ts';
import {buildRoutedChartPayload, routeAskReadingMethod} from '../api/ask/methodRouter.ts';
import {formatAskCreditsLeft, getAskCreditStatus} from '../src/lib/askProfileHelpers.ts';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('QA Bug-Fix Round — all 8 fixes + running-window quick fix', () => {
  const sampleExactChart = computeChart({
    birthDate: '1991-04-12',
    birthTime: '08:15',
    timeConfidence: 'exact',
    lat: 28.6139,
    lng: 77.209,
  });

  const sampleUnknownTimeChart = computeChart({
    birthDate: '1994-09-21',
    birthTime: null,
    timeConfidence: 'unknown',
    lat: 19.076,
    lng: 72.8777,
  });

  const fixedNow = new Date('2026-12-15T06:00:00.000Z');
  const todayIst = '2026-12-15';

  describe('1) Profile ID sent on every ask path & enforced on server', () => {
    it('rejects POST /api/ask/question and /stream with HTTP 400 when forProfileId is missing', async () => {
      const app = express();
      app.use(express.json());
      app.use('/api', createAskRouter());
      const token = issueBetaSessionToken({
        uid: 'qa_test_profile_required',
        normalizedPhone: '+919999000011',
        isAdmin: false,
        isGuide: false,
        authMode: 'firebase_sms',
      });

      const server = await new Promise<import('node:http').Server>((resolve) => {
        const s = app.listen(0, () => resolve(s));
      });
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;

      try {
        const res1 = await fetch(`http://127.0.0.1:${port}/api/ask/question`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            question: 'Which career sector fits best?',
            situation: 'career_growth',
          }),
        });
        expect(res1.status).toBe(400);
        const body1 = (await res1.json()) as {error?: string};
        expect(body1.error).toMatch(/forProfileId/i);

        const res2 = await fetch(`http://127.0.0.1:${port}/api/ask/question/stream`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            question: 'Which career sector fits best?',
            situation: 'career_growth',
            forProfileId: '   ',
          }),
        });
        expect(res2.status).toBe(400);
        const body2 = (await res2.json()) as {error?: string};
        expect(body2.error).toMatch(/forProfileId/i);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('wires selectedProfileIdRef + explicit forProfileId across AskTab, HomeTab, BrainDump, PlansOverlay, and store retry', () => {
      const storeSrc = readProjectFile('src/store/useAppStore.tsx');
      const askTabSrc = readProjectFile('src/components/tabs/AskTab.tsx');
      const brainDumpSrc = readProjectFile('src/components/v2/BrainDumpOverlay.tsx');
      const plansSrc = readProjectFile('src/components/overlays/PlansOverlay.tsx');

      expect(storeSrc).toContain('selectedProfileIdRef');
      expect(storeSrc).toContain('askLastFailedProfileId');
      expect(storeSrc).toContain('postUnlockPendingAsk');
      expect(askTabSrc).toContain('{forProfileId: activeProfileId}');
      expect(brainDumpSrc).toContain('forProfileId: state.selectedProfileId');
      expect(plansSrc).toContain('postUnlockPendingAsk');
      expect(plansSrc).toContain('forProfileId: targetProfileId');
    });
  });

  describe('2) Complete Seedha jawaab verdict (no mid-sentence cutoffs)', () => {
    it('detects cut-off or dangling verdicts and accepts clean complete sentences', () => {
      expect(isCleanVerdictSentence('...aur Sun-Venus period job.')).toBe(false);
      expect(isCleanVerdictSentence('sabse clear aur.')).toBe(false);
      expect(isCleanVerdictSentence('Your career window looks strong and')).toBe(false);
      expect(isCleanVerdictSentence('Best window opens soon...')).toBe(false);
      expect(isCleanVerdictSentence('Aapke liye 18 Dec se career conversation sabse clear rahegi.')).toBe(
        true
      );
      expect(
        isCleanVerdictSentence(
          'Consulting and fintech fit your chart best right now. Focus your outreach during 4 Jan – 8 Jan.'
        )
      ).toBe(true);
    });

    it('preserves full sentences in buildCompactDirectAnswer without slicing at 15 words', () => {
      const longCleanVerdict =
        'Aapki kundli ke hisaab se management consulting aur product advisory roles sabse strong fit dikhate hain aur agle hafte outreach shuru karna sahi rahega.';
      const result = buildCompactDirectAnswer(
        longCleanVerdict,
        'Sun-Venus daur aapki visibility aur leadership calls ko support karta hai.'
      );
      expect(result.directAnswer).toContain(longCleanVerdict);
      expect(isCleanVerdictSentence(result.directAnswer.split('\n')[0])).toBe(true);
    });

    it('rejects broken empathyLine in validateAskAstroPayload so regeneration runs', () => {
      const bad = validateAskAstroPayload(
        {
          empathyLine: 'Aapke liye yeh samay sabse clear aur.',
          timingAnswer: 'Agle hafte Guruwar subah baat karna behtar rahega.',
          basedOnLine: 'Based on your Moon sign and current planetary period.',
          factIds: ['MOON_SIGN'],
        },
        sampleExactChart.chartFacts
      );
      expect(bad.valid).toBe(false);
      expect(bad.reason).toMatch(/incomplete|mid-sentence/i);
    });
  });

  describe('3) Horizon-matched timing windows & non-templated window reasons', () => {
    it('routes "Is hafte work conversation ke liye kaunsa din sabse clear hai?" to best_day_week + this_week horizon', () => {
      const q = 'Is hafte work conversation ke liye kaunsa din sabse clear hai?';
      expect(detectQuestionHorizon(q)).toBe('this_week');
      const intent = resolveAskIntent({
        question: q,
        defaultPillar: 'dharma',
        hasRecentHistory: false,
        language: 'hinglish',
      });
      expect(intent.intent).toBe('best_day_week');
    });

    it('builds specific this-week day windows (never 2028, never templated clear-support copy)', () => {
      const q = 'Is hafte work conversation ke liye kaunsa din sabse clear hai?';
      const twelveMonth = computeTwelveMonthAreaWindows({
        chart: sampleExactChart,
        pillar: 'dharma',
        now: fixedNow,
      });
      const ninetyDay = buildChartDayStrip({
        chart: sampleExactChart,
        area: 'dharma',
        days: 90,
        language: 'hinglish',
        startDate: fixedNow,
      });
      const route = routeAskReadingMethod({
        question: q,
        intent14: {
          intent: 'when_timing',
          area: 'career_job',
          options: [],
          deadline: null,
          refersToPrevious: false,
          confidence: 0.95,
          source: 'deterministic_fallback',
        },
        intent: 'best_day_week',
        pillar: 'dharma',
      });
      const bundle = buildElaborateAskBundle({
        question: q,
        language: 'hinglish',
        pillar: 'dharma',
        methodRoute: route,
        intent: 'best_day_week',
        area: 'career_job',
        chart: sampleExactChart,
        timeUnknown: false,
        dailyPayload: {
          uid: 'qa_horizon',
          dateIst: todayIst,
          pillar: 'dharma',
          language: 'hinglish',
          window: {
            windowLabel: 'Taiyaari',
            dateRange: '15 Dec – 22 Dec',
            strength: 'steady',
            confidenceDisplay: 'Moderate',
          },
          bestDaySlot: 'Thu 17 Dec · 10:00–12:00 IST',
          generatedAt: fixedNow.toISOString(),
        } as never,
        twelveMonthTiming: twelveMonth,
        routedPayload: null,
        bestDaySlot: 'Thu 17 Dec · 10:00–12:00 IST',
        empathyLine: 'Is hafte Thu 17 Dec subah 10 se 12 baje work conversation ke liye sabse clear hai.',
        timingAnswer: 'Moon transit is din aapki clarity aur focus ko support karta hai.',
        basedOnLine: 'Based on your Moon sign and active period.',
        practicalStep: 'Apne 3 main talking points aaj shaam ek page par note kar lein.',
        practicalEvidence: null,
        todayIst,
        horizon: 'this_week',
        profileNinetyDayCells: ninetyDay,
        todayHomeStatus: ninetyDay[0]?.status,
      });

      expect(bundle.colorTimeline.length).toBeGreaterThan(0);
      for (const item of bundle.colorTimeline) {
        expect(item.windowLabel).not.toMatch(/2027|2028/);
        expect(item.windowLabel).toMatch(/Dec/);
        expect(item.why).not.toMatch(/steps ko clear support deta hai/i);
      }
    });
  });

  describe('4) Birth time unknown — zero houses / Lagna mentions + 1 suggestion line', () => {
    it('flags house/lagna mentions while allowing the single add-birth-time suggestion', () => {
      expect(findHouseMentionForUnknownTime('Mars sits in Virgo in the 7th house.')).not.toBeNull();
      expect(findHouseMentionForUnknownTime('Your Libra lagna supports partnerships.')).not.toBeNull();
      expect(findHouseMentionForUnknownTime('10th house lord is strong.')).not.toBeNull();
      expect(findHouseMentionForUnknownTime('सप्तम भाव में मंगल स्थित है।')).not.toBeNull();
      expect(
        findHouseMentionForUnknownTime(
          'Your Pisces Moon and Rahu period favour creative roles. Add birth time whenever available for house-level precision.'
        )
      ).toBeNull();
    });

    it('rejects house mentions in validateAskAstroPayload when timeUnknown is true', () => {
      const res = validateAskAstroPayload(
        {
          empathyLine: 'Your Pisces Moon supports steady career clarity right now.',
          timingAnswer: 'The next few weeks lean supportive for outreach.',
          basedOnLine: 'Based on your Moon sign and current planetary period.',
          chartReading: 'Mars sits in Virgo in the 7th house, shaping partnerships.',
          factIds: ['MOON_SIGN'],
        },
        sampleUnknownTimeChart.chartFacts,
        {timeUnknown: true}
      );
      expect(res.valid).toBe(false);
      expect(res.reason).toMatch(/birth time is unknown/i);
    });

    it('sanitizes accidental house mentions and appends one birth-time suggestion line', () => {
      const cleaned = stripUnknownTimeHouseMentions(
        'Mars in Virgo in the 7th house shapes your work style.',
        'en'
      );
      expect(findHouseMentionForUnknownTime(cleaned)).toBeNull();

      const twelveMonth = computeTwelveMonthAreaWindows({
        chart: sampleUnknownTimeChart,
        pillar: 'dharma',
        now: fixedNow,
      });
      const route = routeAskReadingMethod({
        question: 'How does my career look?',
        intent14: {
          intent: 'outlook',
          area: 'career_job',
          options: [],
          deadline: null,
          refersToPrevious: false,
          confidence: 0.95,
          source: 'deterministic_fallback',
        },
        intent: 'general_area',
        pillar: 'dharma',
      });
      const routedPayload = buildRoutedChartPayload({
        chart: sampleUnknownTimeChart,
        route,
        question: 'How does my career look?',
        twelveMonthTiming: twelveMonth,
        userBackgroundText: '',
        language: 'en',
        now: fixedNow,
      });
      expect(routedPayload.vedicSummary).not.toHaveProperty('tenthFromMoon');
      expect(routedPayload.areaParashariSlice?.keyPlanetStrengths.every((p) => p.house === undefined)).toBe(
        true
      );

      const bundle = buildElaborateAskBundle({
        question: 'How does my career look?',
        language: 'en',
        pillar: 'dharma',
        methodRoute: route,
        intent: 'outlook',
        area: 'career_job',
        chart: sampleUnknownTimeChart,
        timeUnknown: true,
        dailyPayload: {
          uid: 'qa_unknown_time',
          dateIst: todayIst,
          pillar: 'dharma',
          language: 'en',
          window: {
            windowLabel: 'Taiyaari',
            dateRange: '15 Dec – 22 Dec',
            strength: 'steady',
            confidenceDisplay: 'Approximate',
          },
          bestDaySlot: 'Thu 17 Dec',
          generatedAt: fixedNow.toISOString(),
        } as never,
        twelveMonthTiming: twelveMonth,
        routedPayload,
        bestDaySlot: 'Thu 17 Dec',
        empathyLine: 'Your Moon sign and active period point to steady progress over the coming weeks.',
        timingAnswer: 'Transits to your Moon support focused outreach later this month.',
        basedOnLine: 'Based on your Moon sign, birth star, and active period.',
        practicalStep: 'Update your portfolio and message two former colleagues this week.',
        practicalEvidence: null,
        todayIst,
        horizon: 'short_term',
      });

      const allProse = [
        bundle.chartStripSummary,
        bundle.elaborateSections.directAnswer,
        bundle.elaborateSections.chartReading,
        bundle.elaborateSections.whyTiming,
        bundle.elaborateSections.whatItMeansForYou,
        bundle.elaborateSections.watchOutFor,
        ...bundle.elaborateSections.whatToDoSteps.map((s) => `${s.step} ${s.why}`),
      ].join(' ');
      expect(findHouseMentionForUnknownTime(allProse)).toBeNull();
      expect(bundle.elaborateSections.chartReading).toMatch(/birth time/i);
    });
  });

  describe('5) One timing truth across Home & Ask', () => {
    it('derives contiguous stretches cleanly from buildChartDayStrip', () => {
      const cells = buildChartDayStrip({
        chart: sampleExactChart,
        area: 'dharma',
        days: 90,
        language: 'hinglish',
        startDate: fixedNow,
      });
      const stretches = groupContiguousDayWindows(cells, 1);
      expect(stretches.length).toBeGreaterThan(0);
      expect(stretches.some((s) => s.status === 'good')).toBe(true);
    });
  });

  describe('6) No outside statistics or third-party citations', () => {
    it('detects and strips LinkedIn / multiplier / percentage / study citations', () => {
      const offender =
        'Referred candidates are roughly 4x more likely to be hired (LinkedIn Talent Solutions).';
      expect(findExternalStatOrCitation(offender)).not.toBeNull();

      const astroCheck = validateAskAstroPayload(
        {
          empathyLine: 'Strong week ahead for warm referrals in consulting.',
          timingAnswer: 'Focus on outreach between 17 Dec and 20 Dec.',
          basedOnLine: 'Based on your Moon sign and active period.',
          whatItMeansForYou: `Keep outreach warm. ${offender}`,
          factIds: ['MOON_SIGN'],
        },
        sampleExactChart.chartFacts
      );
      expect(astroCheck.valid).toBe(false);
      expect(astroCheck.reason).toMatch(/external statistic or citation/i);

      const practicalCheck = validateAskPracticalPayload(
        {
          practicalStep:
            'Ask two colleagues for warm referrals since Harvard Business Review shows referrals help.',
          evidenceId: null,
        },
        sampleExactChart.chartFacts
      );
      expect(practicalCheck.valid).toBe(false);
      expect(practicalCheck.reason).toMatch(/external statistic or citation|unverified statistic/i);

      expect(stripExternalStatsAndCitations(`Reach out to two peers. ${offender}`)).toBe(
        'Reach out to two peers.'
      );
    });
  });

  describe('8) Unified question credits display', () => {
    it('returns one clear remaining credit count and separates betaDailyCapHit', () => {
      const baseBilling = {
        uid: 'qa_credits',
        activeSubscription: 'free' as const,
        subscriptionRenewsAt: null,
        questionCredits: 0,
        freeFirstQuestionUsed: true,
        creditsValidUntil: null,
        extraMemberSlots: 0,
        hasPaidAny: false,
        unlockedReports: {yearly: false, couple: false, nextMonth: false},
        unlocked90DayMap: false,
        bookings: [],
        purchases: [],
        updatedAt: '2026-12-15T06:00:00.000Z',
      };

      const status = getAskCreditStatus({
        billingState: baseBilling,
        serverRemainingToday: 24,
      });
      expect(status.remainingCredits).toBe(0);
      expect(status.isOutOfCredits).toBe(true);
      expect(status.betaDailyCapHit).toBe(false);
      expect(formatAskCreditsLeft(status.remainingCredits, 'hinglish')).toBe('0 sawaal left');
      expect(formatAskCreditsLeft(3, 'en')).toBe('3 questions left');
      expect(formatAskCreditsLeft(2, 'hi')).toBe('2 सवाल बाकी');

      const capHitStatus = getAskCreditStatus({
        billingState: {...baseBilling, questionCredits: 5, hasPaidAny: true},
        serverRemainingToday: 0,
      });
      expect(capHitStatus.remainingCredits).toBe(5);
      expect(capHitStatus.betaDailyCapHit).toBe(true);
    });
  });

  describe('9) Quick fix — never say "before <window>" for an already-running window', () => {
    it('detects running vs future windows and rewrites "before"/"se pehle" safely', () => {
      expect(isWindowAlreadyRunning('Dec 2026 – Jan 2027', todayIst)).toBe(true);
      expect(isWindowAlreadyRunning('15 Dec – 22 Dec', todayIst)).toBe(true);
      expect(isWindowAlreadyRunning('4 Jan – 8 Jan', todayIst)).toBe(false);
      expect(isWindowAlreadyRunning('Feb 2027 – Mar 2027', todayIst)).toBe(false);

      expect(
        fixAlreadyRunningBeforePhrase(
          'Prepare your shortlist before Dec 2026 – Jan 2027.',
          todayIst,
          'en'
        )
      ).toBe('Prepare your shortlist during Dec 2026 – Jan 2027.');

      expect(
        fixAlreadyRunningBeforePhrase(
          'Dec 2026 – Jan 2027 se pehle apne 3 points likh lein.',
          todayIst,
          'hinglish'
        )
      ).toBe('Dec 2026 – Jan 2027 ke daur mein apne 3 points likh lein.');

      expect(
        fixAlreadyRunningBeforePhrase(
          'Prepare your shortlist before 4 Jan – 8 Jan.',
          todayIst,
          'en'
        )
      ).toBe('Prepare your shortlist before 4 Jan – 8 Jan.');
    });
  });
});
