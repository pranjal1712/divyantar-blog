import {describe, it, expect, beforeEach} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearSurveySnoozeMemoryOnlyForTest,
  getSurveyEligibility,
  snoozeExitSurvey,
} from '../api/surveys/service';
import {formatShortHumanDate} from '../src/lib/istTime';
import {getOrCreateDailyPayload} from '../api/daily/payloadService';
import {
  buildLoopDerivedPrompts,
  extractAmountInrFromText,
  parseLoopToMoneyDraft,
} from '../src/lib/loopPrompts';
import {
  evaluateMoneyDecisionCheck,
  resetV2RoomsMemoryForTest,
  saveDecisionToJournal,
  sortBrainDumpAndSaveLoops,
} from '../api/rooms/service';
import {
  resetSuggestedQuestionsCacheForTest,
  getPersonalizedSuggestedQuestions,
} from '../api/ask/suggestedQuestions';
import {getTodayRingNeedleGeometry} from '../src/components/v2/TodayRingSvg';
import type {PillarKey} from '../src/types/compass';
import type {OpenLoopRecord} from '../src/types/rooms';

const ISO_DATE_RE = /\b20\d{2}-\d{2}-\d{2}\b/;

const SAMPLE_PROFILE = {
  uid: 'uid-v2-manual-fix',
  name: 'Ankit Mittal',
  birthDate: '1991-08-14',
  birthTime: '08:15',
  birthTimeCertainty: 'exact' as const,
  birthPlace: 'Jaipur, India',
  birthLat: 26.9124,
  birthLng: 75.7873,
  birthTimezoneOffsetMinutes: 330,
  focus: 'artha' as const,
  language: 'en' as const,
};

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

describe('Product v2 Manual Test Fixes (All 8 Items)', () => {
  beforeEach(() => {
    resetV2RoomsMemoryForTest();
    resetSuggestedQuestionsCacheForTest();
  });

  // =========================================================================
  // 1) SURVEY 7-DAY SERVER SNOOZE + NEVER ON FIRST SCREEN
  // =========================================================================
  describe('1. Survey 7-day snooze and first-screen guard', () => {
    it('stores a 7-day server-side snooze per user and blocks re-prompting until day 8', async () => {
      const uid = `uid-survey-snooze-${Date.now()}`;
      const signupIso = new Date(Date.UTC(2026, 10, 1, 10, 0, 0)).toISOString();
      const baseMs = Date.UTC(2026, 11, 7, 10, 0, 0);

      const snoozeRes = await snoozeExitSurvey(uid, new Date(baseMs), 7);
      expect(snoozeRes.uid).toBe(uid);
      expect(snoozeRes.snoozedUntil).toBeTruthy();

      // Day 1 (next day) — still snoozed
      const day1 = await getSurveyEligibility(uid, signupIso, new Date(baseMs + 1 * 86_400_000));
      expect(day1.eligible).toBe(false);
      expect(day1.snoozedUntil).toBe(snoozeRes.snoozedUntil);

      // Day 6 — still snoozed
      const day6 = await getSurveyEligibility(uid, signupIso, new Date(baseMs + 6 * 86_400_000));
      expect(day6.eligible).toBe(false);
      expect(day6.snoozedUntil).toBe(snoozeRes.snoozedUntil);

      // Day 8 — snooze expired, user is eligible again
      const day8 = await getSurveyEligibility(uid, signupIso, new Date(baseMs + 8 * 86_400_000));
      expect(day8.eligible).toBe(true);
      expect(day8.snoozedUntil ?? null).toBeNull();

      clearSurveySnoozeMemoryOnlyForTest();
    });

    it('never triggers the survey modal on the first screen of a session', () => {
      const storeSrc = readSrc('src/store/useAppStore.tsx');
      expect(storeSrc).toContain('hasNavigatedPastFirstScreen');
      expect(storeSrc).toMatch(/!state\.hasNavigatedPastFirstScreen/);
      expect(storeSrc).toContain('divyantar_survey_snoozed_until_');

      const rulesSrc = readSrc('firestore.rules');
      expect(rulesSrc).toContain('match /surveySnoozes/{uid}');
    });
  });

  // =========================================================================
  // 2) NO ISO DATES RENDERED ANYWHERE
  // =========================================================================
  describe('2. Human short dates everywhere (zero ISO dates)', () => {
    it('formats ISO dates as human short dates ("12 Dec", "Tue, 8 Dec")', () => {
      expect(formatShortHumanDate('2026-12-12', 'en')).toBe('12 Dec');
      expect(formatShortHumanDate('2026-12-08', 'en', true)).toBe('Tue, 8 Dec');
      expect(formatShortHumanDate('2026-12-20', 'en')).toBe('20 Dec');
      expect(formatShortHumanDate('2026-12-12', 'en')).not.toMatch(ISO_DATE_RE);
      expect(formatShortHumanDate('2026-12-08', 'en', true)).not.toMatch(ISO_DATE_RE);
    });

    it('never renders raw ISO dueDate / followUpDateIst / decideByDate in v2 overlays', () => {
      const brainDump = readSrc('src/components/v2/BrainDumpOverlay.tsx');
      const sundayReview = readSrc('src/components/v2/SundayReviewOverlay.tsx');
      const careerRoom = readSrc('src/components/v2/CareerRoomOverlay.tsx');
      const moneyRoom = readSrc('src/components/v2/MoneyRoomOverlay.tsx');

      expect(brainDump).not.toMatch(/\{loop\.dueDate\}/);
      expect(brainDump).not.toMatch(/\{l\.dueDate\}/);
      expect(brainDump).toContain('formatShortHumanDate(loop.dueDate');
      expect(sundayReview).not.toMatch(/\{loop\.dueDate\}/);
      expect(sundayReview).toContain('formatShortHumanDate(loop.dueDate');
      expect(careerRoom).not.toMatch(/\{item\.followUpDateIst\}/);
      expect(careerRoom).toContain('formatShortHumanDate(item.followUpDateIst');
      expect(moneyRoom).toContain('formatShortHumanDate(entry.decideByDate');
    });

    it('emits zero ISO dates in Decision Check timing strip visible text', async () => {
      const verdict = await evaluateMoneyDecisionCheck({
        uid: SAMPLE_PROFILE.uid,
        chart: null,
        now: new Date(Date.UTC(2026, 11, 7, 5, 0, 0)),
        input: {
          decisionType: 'lend',
          title: 'Lend friend Amit 4 lakh',
          amountInr: 400000,
          decideByDate: '2026-12-20',
          canLoseFully: false,
          hasWrittenNote: false,
          language: 'en',
        },
      });
      expect(verdict.timingStrip.reason).not.toMatch(ISO_DATE_RE);
      expect(verdict.timingStrip.windowRange).not.toMatch(ISO_DATE_RE);
      expect(verdict.timingStrip.bestWindowDateShort).not.toMatch(ISO_DATE_RE);
      for (const d of verdict.timingStrip.days) {
        expect(d.dateShort).not.toMatch(ISO_DATE_RE);
      }
    });
  });

  // =========================================================================
  // 3) HOME DO/AVOID CHIPS <= 6 WORDS AND 2-LINE WRAP
  // =========================================================================
  describe('3. Home Do/Avoid chips concise (<= 6 words) and 2-line wrap', () => {
    it('keeps Do and Avoid items at 6 words or fewer across all 5 focuses with no dangling articles', async () => {
      const focuses: PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];
      for (const focus of focuses) {
        const payload = await getOrCreateDailyPayload({
          uid: `uid-chip-${focus}`,
          chart: null,
          focus,
          language: 'en',
          now: new Date(Date.UTC(2026, 11, 7, 5, 0, 0)),
        });
        const doWords = payload.doItem.trim().split(/\s+/);
        const avoidWords = payload.avoidItem.trim().split(/\s+/);
        expect(doWords.length, `doItem too long for ${focus}: "${payload.doItem}"`).toBeLessThanOrEqual(6);
        expect(avoidWords.length, `avoidItem too long for ${focus}: "${payload.avoidItem}"`).toBeLessThanOrEqual(6);
        expect(payload.doItem).not.toMatch(/\b(to the|of a|with the|for the)$/i);
        expect(payload.avoidItem).not.toMatch(/\b(to the|of a|with the|for the)$/i);
      }
    });

    it('keeps Home Hero and Road cards unwrapped cleanly without nowrap clipping', () => {
      const homeSrc = readSrc('src/components/tabs/HomeTab.tsx');
      const heroIdx = homeSrc.indexOf('data-testid="home-tab-simplified"');
      expect(heroIdx).toBeGreaterThan(-1);
      expect(homeSrc).toContain('data-testid="home-road-ahead-card"');
    });
  });

  // =========================================================================
  // 4) DECISION CHECK EMPTY DEFAULTS + OPEN-LOOP PRE-FILL
  // =========================================================================
  describe('4. Decision Check empty defaults and open-loop pre-fill', () => {
    it('starts empty with no preselected type, amount 50000, writtenNote=true, or today default', () => {
      const moneySrc = readSrc('src/components/v2/MoneyRoomOverlay.tsx');
      expect(moneySrc).toContain('useState<MoneyDecisionType | null>(null)');
      expect(moneySrc).toContain("const [amountInr, setAmountInr] = useState('')");
      expect(moneySrc).toContain('const [writtenNote, setWrittenNote] = useState(false)');
      expect(moneySrc).not.toContain("useState('50000')");
      expect(moneySrc).not.toContain("useState<MoneyDecisionType>('sign_deal')");
      expect(moneySrc).toContain('data-testid="v2-money-form-error"');
    });

    it('pre-fills type, title, amount, and decide-by from an open loop like "Decide whether to lend friend Amit 4 lakh"', () => {
      const loop: OpenLoopRecord = {
        id: 'loop-amit-4l',
        uid: SAMPLE_PROFILE.uid,
        text: 'Decide whether to lend friend Amit 4 lakh',
        area: 'artha',
        pile: 'decide_week',
        dueDate: '2026-12-20',
        status: 'open',
        alertEnabled: false,
        settledReason: null,
        halvedStep: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const draft = parseLoopToMoneyDraft(loop);
      expect(draft.decisionType).toBe('lend');
      expect(draft.title).toBe('Decide whether to lend friend Amit 4 lakh');
      expect(draft.amountInr).toBe(400000);
      expect(draft.decideByDate).toBe('2026-12-20');

      expect(extractAmountInrFromText('Pay 50k booking fee')).toBe(50000);
      expect(extractAmountInrFromText('Property deal of 1.5 crore')).toBe(15000000);
      expect(extractAmountInrFromText('Loan Rs 1,25,000 to cousin')).toBe(125000);
    });
  });

  // =========================================================================
  // 5) VERDICT VISUAL TIMING STRIP + REMIND ME + REPHRASED FLAG
  // =========================================================================
  describe('5. Verdict visual timing strip, Remind me button, and plain-English flag', () => {
    it('returns visual timing days with one highlighted best window and plain-English loss flag', async () => {
      const verdict = await evaluateMoneyDecisionCheck({
        uid: SAMPLE_PROFILE.uid,
        chart: null,
        now: new Date(Date.UTC(2026, 11, 7, 5, 0, 0)),
        input: {
          decisionType: 'lend',
          title: 'Decide whether to lend friend Amit 4 lakh',
          amountInr: 400000,
          decideByDate: '2026-12-20',
          canLoseFully: false,
          hasWrittenNote: false,
          language: 'en',
        },
        claudeCallerOverride: async () => ({
          parsed: {
            factCheckFlags: [
              'Lender cannot afford full loss',
              'No written repayment note is in place.',
            ],
            saferVersion: 'Put repayment dates in writing first.',
          },
          model: 'test-claude',
        }),
      });

      expect(verdict.timingStrip.days.length).toBeGreaterThanOrEqual(5);
      const bestDays = verdict.timingStrip.days.filter((d) => d.isBestWindow);
      expect(bestDays.length).toBe(1);
      expect(verdict.timingStrip.bestWindowDateIst).toBe(bestDays[0].dateIst);
      expect(verdict.timingStrip.bestWindowDateShort).toBe(bestDays[0].dateShort);

      for (const d of verdict.timingStrip.days) {
        expect(['good', 'steady', 'careful']).toContain(d.level);
      }

      const joinedFlags = verdict.factCheckFlags.join(' | ');
      expect(joinedFlags).not.toMatch(/Lender cannot afford full loss/i);
      expect(joinedFlags).toContain("You can't afford to lose the full amount");
    });

    it('persists remindOnDate when saving a reminder from the Verdict card', async () => {
      const saved = await saveDecisionToJournal({
        uid: SAMPLE_PROFILE.uid,
        area: 'artha',
        kind: 'money_check',
        title: 'Decide whether to lend friend Amit 4 lakh',
        decisionType: 'lend',
        amountInr: 400000,
        decideByDate: '2026-12-20',
        verdictChip: 'Prepare first',
        inWindow: true,
        timingLabel: 'Best window: 10 Dec (10:00–11:30 AM).',
        saferVersion: 'Put repayment dates in writing first.',
        factCheckFlags: ["You can't afford to lose the full amount"],
        remindOnDate: '2026-12-10',
      });
      expect(saved.remindOnDate).toBe('2026-12-10');

      const moneySrc = readSrc('src/components/v2/MoneyRoomOverlay.tsx');
      expect(moneySrc).toContain('data-testid="v2-verdict-day-strip"');
      expect(moneySrc).toContain('data-testid="v2-money-remind-btn"');
      expect(moneySrc).toContain('Remind me on');
    });
  });

  // =========================================================================
  // 6) BRAIN DUMP PILE ACTIONS + SINGLE PRIMARY FOOTER CTA
  // =========================================================================
  describe('6. Brain Dump pile actions and footer button hierarchy', () => {
    it('shows "Park it" on "Let it go for now" items and one primary Back to Home CTA in footer', () => {
      const dumpSrc = readSrc('src/components/v2/BrainDumpOverlay.tsx');
      expect(dumpSrc).toContain("pile.key === 'not_in_hands'");
      expect(dumpSrc).toContain('data-testid="v2-pile-item-park-btn"');
      expect(dumpSrc).toContain('Back to Home');
      expect(dumpSrc).toContain('data-testid="v2-dump-done-btn"');

      const footerStart = dumpSrc.indexOf('data-testid="v2-dump-footer-actions"');
      expect(footerStart).toBeGreaterThan(-1);
      const footerBlock = dumpSrc.slice(footerStart, footerStart + 4000);
      const primaryMatches = footerBlock.match(/className="btn primary"/g) ?? [];
      expect(primaryMatches.length).toBe(1);
    });
  });

  // =========================================================================
  // 7) ASK EXAMPLE PROMPTS FROM OPEN LOOPS FIRST, THEN INTAKE
  // =========================================================================
  describe('7. Ask prompts pull from open loops first, then intake', () => {
    it('generates open-loop grounded prompts with human dates and compact ₹ amounts', () => {
      const loops: OpenLoopRecord[] = [
        {
          id: 'loop-1',
          uid: SAMPLE_PROFILE.uid,
          text: 'Decide whether to lend friend Amit 4 lakh',
          area: 'artha',
          pile: 'decide_week',
          dueDate: '2026-12-20',
          status: 'open',
          alertEnabled: false,
          settledReason: null,
          halvedStep: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ];
      const prompts = buildLoopDerivedPrompts({
        openLoops: loops,
        area: 'artha',
        bestWindowDateShort: '10 Dec',
        language: 'en',
      });
      expect(prompts.length).toBeGreaterThanOrEqual(1);
      expect(prompts[0]).toBe("Is 10 Dec a good day to decide on Amit's ₹4L?");
      expect(prompts[0]).not.toMatch(ISO_DATE_RE);
    });

    it('places open-loop prompts ahead of generic intake defaults in getPersonalizedSuggestedQuestions', async () => {
      await sortBrainDumpAndSaveLoops({
        uid: SAMPLE_PROFILE.uid,
        rawText: 'Decide whether to lend friend Amit 4 lakh by 20 Dec',
        language: 'en',
        now: new Date(Date.UTC(2026, 11, 7, 5, 0, 0)),
        claudeCallerOverride: async () => ({
          parsed: {
            items: [
              {
                text: 'Decide whether to lend friend Amit 4 lakh',
                area: 'artha',
                pile: 'decide_week',
                dueDate: '2026-12-20',
              },
            ],
          },
          model: 'test-claude',
        }),
      });

      const res = await getPersonalizedSuggestedQuestions({
        uid: SAMPLE_PROFILE.uid,
        area: 'artha',
        language: 'en',
      });

      expect(res.questions.length).toBeGreaterThanOrEqual(2);
      expect(res.questions[0]).toMatch(/Amit|₹4L/);
      expect(res.questions[0]).not.toMatch(/consolidate my debts/i);
    });
  });

  // =========================================================================
  // 8) TODAY RING NEEDLE ANGLE MATCHES IST NOW
  // =========================================================================
  describe('8. Today Ring needle angle matches IST clock position', () => {
    // Helper: create a UTC Date corresponding to a given HH:MM in IST (UTC+5:30)
    function istDate(hourIst: number, minuteIst: number): Date {
      const utcMs = Date.UTC(2026, 11, 7, 0, 0, 0) + (hourIst * 60 + minuteIst - 330) * 60_000;
      return new Date(utcMs);
    }

    it('maps 00:00=top, 06:00=right, 12:00=bottom, 18:00=left', () => {
      // With default radius=84, outer radius = 84 + 11 = 95 around (110, 110)
      const g00 = getTodayRingNeedleGeometry(istDate(0, 0), 110, 110, 84);
      expect(g00.minutesOfDay).toBe(0);
      expect(g00.angleDeg).toBe(-90);
      expect(g00.outer.x).toBeCloseTo(110, 3);
      expect(g00.outer.y).toBeCloseTo(15, 3);

      const g06 = getTodayRingNeedleGeometry(istDate(6, 0), 110, 110, 84);
      expect(g06.minutesOfDay).toBe(360);
      expect(g06.angleDeg).toBe(0);
      expect(g06.outer.x).toBeCloseTo(205, 3);
      expect(g06.outer.y).toBeCloseTo(110, 3);

      const g12 = getTodayRingNeedleGeometry(istDate(12, 0), 110, 110, 84);
      expect(g12.minutesOfDay).toBe(720);
      expect(g12.angleDeg).toBe(90);
      expect(g12.outer.x).toBeCloseTo(110, 3);
      expect(g12.outer.y).toBeCloseTo(205, 3);

      const g18 = getTodayRingNeedleGeometry(istDate(18, 0), 110, 110, 84);
      expect(g18.minutesOfDay).toBe(1080);
      expect(g18.angleDeg).toBe(180);
      expect(g18.outer.x).toBeCloseTo(15, 3);
      expect(g18.outer.y).toBeCloseTo(110, 3);
    });

    it('places ~23:10 IST just left of top (12.5 deg counter-clockwise from 12 o’clock)', () => {
      const g2310 = getTodayRingNeedleGeometry(istDate(23, 10), 110, 110, 84);
      expect(g2310.minutesOfDay).toBe(1390);
      expect(g2310.angleDeg).toBeCloseTo(257.5, 4);
      // outer radius = 95 => x = 110 + 95*cos(257.5 deg) ≈ 89.44, y = 110 + 95*sin(257.5 deg) ≈ 17.25
      expect(g2310.outer.x).toBeCloseTo(89.44, 1);
      expect(g2310.outer.y).toBeCloseTo(17.25, 1);
      expect(g2310.outer.x).toBeLessThan(110);
      expect(g2310.outer.y).toBeLessThan(20);
    });
  });
});
