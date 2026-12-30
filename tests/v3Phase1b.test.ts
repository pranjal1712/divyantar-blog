import {beforeEach, describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {resetFamilyMemoryForTest} from '../api/family/service.ts';
import {validateModelOutputLanguage} from '../api/guidance/language.ts';
import {submitAskQuestion} from '../api/ask/service.ts';
import {
  buildCanonicalV3Timeline,
  buildV3Answer,
  validateV3ConfidenceReflectsConflicts,
  validateV3LanguagePurity,
  validateV3NoPinpointedDaysInLongForm,
  validateV3Phase1bQuality,
  validateV3RoadAheadQuality,
  validateV3Section3LaypersonReadability,
  validateV3TimingConsistency,
} from '../api/ask/v3Builder.ts';
import type {ChartInput} from '../src/types/chart.ts';
import type {AskV3Answer, LanguageCode} from '../src/types/divtara.ts';
import type {RulesEvaluationResult} from '../src/types/astroRules.ts';

const DATE_IST = '2026-12-18';
const NOW_DATE = new Date('2026-12-18T06:00:00Z');

// Owner chart (Cancer Lagna, Gemini Moon, Saturn in 7th Capricorn — own house for marriage!)
const OWNER_CHART_INPUT: ChartInput = {
  birthDate: '1991-06-14',
  birthTime: '08:45',
  timeConfidence: 'exact',
  lat: 28.6139,
  lng: 77.209,
  asOfDate: DATE_IST,
};

function makeCleanV3Fixture(lang: LanguageCode = 'en'): AskV3Answer {
  if (lang === 'hinglish') {
    return {
      version: 'v3',
      form: 'full',
      shortAnswer: {
        lines:
          'Aapki Mercury–Ketu dasha aur Gemini Moon steady taiyaari ko support karte hain. Sabse clear window Apr–May 2027 mein dikhta hai.',
        confidenceChip: 'Moderate',
      },
      realQuestions: [
        {
          question: 'Kya abhi move karna sahi hai ya thoda wait better rahega?',
          answer: 'Abhi jaldi step lene ke bajay groundwork aur shortlist pakki karna better rahega.',
        },
        {
          question: 'Sabse clear aur supportive window kab khul raha hai?',
          answer: 'Apr–May 2027 sabse clear aur supportive stretch dikhta hai.',
        },
        {
          question: 'Kis cheez se bachna sabse zaroori hai?',
          answer: 'Bina written verification ke jaldi haan bolne se bachein.',
        },
      ],
      roadAhead: [
        {
          phaseName: 'Taiyaari aur shortlist phase',
          dateRange: 'Dec 2026 – Jan 2027',
          whatToDo: 'Apni top 3 priorities likh lein aur trusted contacts se quiet baat shuru karein.',
          whatToWatch: 'Short-term pressure mein bina clarity ke bada decision mat lein.',
          status: 'prepare',
        },
        {
          phaseName: 'Review aur verification phase',
          dateRange: 'Feb–Mar 2027',
          whatToDo: 'Saare practical details aur timelines aaram se verify karein.',
          whatToWatch: 'Chhoti misunderstanding ko bada mudda banne se rokein.',
          status: 'careful',
        },
        {
          phaseName: 'Positive rishta window',
          dateRange: 'Apr–May 2027',
          whatToDo: 'Serious meetings aur family conversations ko clear next step par le jaayein.',
          whatToWatch: 'Sirf surface impression dekhkar practical alignment ignore mat karein.',
          status: 'good',
        },
      ],
      whatChartSays: {
        factors: [
          {
            technicalLine: '7th house (Capricorn) ka lord Saturn apne hi 7th house mein',
            plainTranslation:
              'Yeh lord apne hi house mein baitha hai — matlab shaadi, partnership aur key alliances ko natural aur self-supported strength milti hai.',
            whyItMatters: 'Yeh dikhata hai ki steady aur patient approach sabse solid result dega.',
          },
          {
            technicalLine: 'Do independent chart signals — shaadi aur partnership active hai',
            plainTranslation:
              'Do alag chart signals dikhate hain ki shaadi aur partnership ke liye practical support active hai.',
            whyItMatters: 'Jab chart ke signals ek hi direction mein agree karte hain, toh focused effort ka result zyada steady aata hai.',
          },
        ],
        watchOutFactor: {
          technicalLine: 'Saturn ka Pisces mein transit (aapke 9th house mein)',
          plainTranslation: 'Saturn transit speed ko thoda slow karke strong foundation aur patience test karta hai.',
          whyItMatters:
            'Ek counter-signal shaadi aur partnership mein thodi delay ya friction dikhata hai — final haan bolne se pehle terms aur timelines check karein.',
        },
        dasha: {
          mahadasha: 'Mercury',
          antardasha: 'Ketu',
          startDate: '2026-06-18',
          endDate: '2027-06-16',
          mahaStartDate: '2016-06-18',
          mahaEndDate: '2033-06-18',
          plainMeaning:
            'Mercury main backdrop set kar raha hai aur Ketu Jun 2027 tak immediate results drive kar raha hai.',
          nextMahadasha: null,
          followingMahadasha: null,
        },
      },
      practicalSteps: [
        {
          chartReason: 'Mercury–Ketu period clear values aur unhurried conversations ko reward karta hai.',
          action: 'Is hafte apni top 3 non-negotiable partner values likh lein aur trusted family introductions active karein.',
        },
        {
          chartReason: 'Gemini Moon ke liye calm clarity rakhne se family pressure kam hota hai.',
          action: 'Main family meetings aur commitment talks ko Apr–May 2027 ke clear window mein focus karein.',
        },
      ],
      milestones: [
        {
          monthLabel: 'Dec 2026 – Jan 2027',
          check: 'Check karein: kya groundwork aur key conversations mein real movement dikh rahi hai?',
        },
        {
          monthLabel: 'Feb–Mar 2027',
          check: 'Check karein: kya written terms, timelines aur support aapki expectations se match ho rahe hain?',
        },
        {
          monthLabel: 'Apr–May 2027',
          check: 'Check karein: kya liya gaya step long-term stability aur peace add kar raha hai?',
        },
      ],
      howSure: {
        whatIsApproximate:
          'Yeh reading aapke exact birth chart par based hai, par chart mein support aur caution ke signals ek saath dikhte hain — isliye confidence ko Moderate rakha gaya hai.',
        whatAstrologyCannotDecide:
          'Astrology sirf timing aur patterns dikhati hai — final choice aur effort hamesha aapke haath mein hote hain.',
      },
      overallReading:
        'Mercury–Ketu dasha (Jun 2027 tak) mein steady taiyaari rakhein aur main move ke liye Apr–May 2027 ko target karein.',
      helpBeMorePrecise: {
        contextQuestions: [],
        suggestedNextQuestions: [
          'Agle saal ke liye kya yahi trend rahega?',
          'Is phase mein kaunsa ek step sabse zyada impact karega?',
          'Agle 6 mahinon mein kin windows par zyada dhyan doon?',
        ],
      },
    };
  }

  return {
    version: 'v3',
    form: 'full',
    shortAnswer: {
      lines:
        'Your active Mercury–Ketu period and Gemini Moon favour quiet preparation now, with Apr–May 2027 standing out as your cleanest window to switch.',
      confidenceChip: 'Moderate',
    },
    realQuestions: [
      {
        question: 'Should you act now or pace your timing?',
        answer: 'Prepare quietly right now instead of forcing an early resignation.',
      },
      {
        question: 'When is the cleanest window to move?',
        answer: 'Apr–May 2027 stands out as your cleanest window.',
      },
      {
        question: 'What is the main trap to avoid?',
        answer: 'Avoid accepting verbal promises without written confirmation.',
      },
    ],
    roadAhead: [
      {
        phaseName: 'Positioning & prep phase',
        dateRange: 'Dec 2026 – Jan 2027',
        whatToDo: 'Tighten your resume with concrete metrics and reconnect with five trusted industry contacts.',
        whatToWatch: 'Avoid quitting out of short-term frustration before a stronger offer is ready.',
        status: 'prepare',
      },
      {
        phaseName: 'Consolidation & audit phase',
        dateRange: 'Feb–Mar 2027',
        whatToDo: 'Audit contract clauses, notice periods, and pay bands slowly rather than signing under urgency.',
        whatToWatch: 'Watch out for verbal promises about fast promotions not backed on paper.',
        status: 'careful',
      },
      {
        phaseName: 'Active switch window',
        dateRange: 'Apr–May 2027',
        whatToDo: 'Schedule final interviews, push warm referrals, and actively negotiate role scope and compensation.',
        whatToWatch: 'Do not accept a higher title without verifying team stability and real authority.',
        status: 'good',
      },
    ],
    whatChartSays: {
      factors: [
        {
          technicalLine: 'Moon in Gemini in your 12th house (Ardra)',
          plainTranslation: 'This links your everyday emotional focus directly to rest and quiet reflection.',
          whyItMatters: 'For this question, it shapes what feels sustainable versus stressful when you commit.',
        },
        {
          technicalLine: 'Two independent chart signals — career and work active now',
          plainTranslation: 'Two independent chart signals agree that career and work is actively supported right now.',
          whyItMatters: 'When independent chart signals align, well-timed effort tends to produce steadier traction.',
        },
      ],
      watchOutFactor: {
        technicalLine: 'Saturn transiting Pisces through your 9th house',
        plainTranslation: 'Saturn slows down surface speed so you build something solid rather than rushing.',
        whyItMatters:
          'A counter-signal in your chart points to occasional delays or friction in career and work — verify terms before locking anything in.',
      },
      dasha: {
        mahadasha: 'Mercury',
        antardasha: 'Ketu',
        startDate: '2026-06-18',
        endDate: '2027-06-16',
        mahaStartDate: '2016-06-18',
        mahaEndDate: '2033-06-18',
        plainMeaning: 'Mercury sets the larger theme of communication, while Ketu focuses near-term progress through Jun 2027.',
        nextMahadasha: null,
        followingMahadasha: null,
      },
    },
    practicalSteps: [
      {
        chartReason: 'Your Mercury–Ketu period rewards concrete positioning and documented results.',
        action: 'Refresh your resume with measurable wins and warm up five trusted industry contacts ahead of Apr–May 2027.',
      },
      {
        chartReason: 'With Moon in Gemini, side-by-side written comparison prevents reactive moves.',
        action: 'Target final-round interviews and offer negotiations inside Apr–May 2027.',
      },
    ],
    milestones: [
      {monthLabel: 'Dec 2026 – Jan 2027', check: 'Check whether callbacks and clarity are picking up speed.'},
      {monthLabel: 'Feb–Mar 2027', check: 'Check whether written terms align with your real priorities.'},
      {monthLabel: 'Apr–May 2027', check: 'Check whether the direction you chose is compounding steadily.'},
    ],
    howSure: {
      whatIsApproximate:
        'Grounded in your birth chart and active cycle, but because supportive and caution signals both appear in your chart, confidence is kept Moderate rather than Strong.',
      whatAstrologyCannotDecide:
        'Astrology highlights timing rhythms and tendencies — it never replaces your judgment or qualified advice.',
    },
    overallReading:
      'Pacing key moves through your Mercury–Ketu period (through Jun 2027) and anchoring major decisions in Apr–May 2027 gives the steadiest path forward.',
    helpBeMorePrecise: {
      contextQuestions: [],
      suggestedNextQuestions: [
        'Is the outlook the same for next year?',
        'What single action gives the biggest leverage in this window?',
        'Which upcoming phase over the next 6 months matters most?',
      ],
    },
  };
}

describe('Divyantar v3 Phase 1b — Quality Validators & Fixes', () => {
  beforeEach(() => {
    resetFamilyMemoryForTest();
  });

  // 1) ONE SOURCE OF TRUTH FOR TIMING WINDOWS
  describe('1. Validator: validateV3TimingConsistency (one timing truth)', () => {
    it('passes when Sections 0, 1, 2, 5, and 7 share the exact same timeline and best window', () => {
      const clean = makeCleanV3Fixture('en');
      const res = validateV3TimingConsistency(clean, 2026);
      expect(res.valid).toBe(true);
      expect(res.reasons).toEqual([]);
    });

    it('fails if Section 0 names a window ("Jul 2027 se Nov 2027") missing from Section 2 (roadAhead)', () => {
      const broken = makeCleanV3Fixture('hinglish');
      broken.shortAnswer.lines =
        'Shaadi ke liye sabse strong window Jul 2027 se Nov 2027 ke beech banta hai.';
      const res = validateV3TimingConsistency(broken, 2026);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('Jul 2027 se Nov 2027') && r.includes('missing from Section 2'))).toBe(true);
    });

    it('fails if Section 0 and Section 1 Q2 disagree on the best window', () => {
      const broken = makeCleanV3Fixture('en');
      broken.shortAnswer.lines =
        'Your cleanest window sits in Dec 2026 – Jan 2027 for making the move.';
      // Section 1 Q2 still says Apr–May 2027
      const res = validateV3TimingConsistency(broken, 2026);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.toLowerCase().includes('best window disagreement'))).toBe(true);
    });

    it('fails if Section 7 names a window missing from Section 2', () => {
      const broken = makeCleanV3Fixture('en');
      broken.overallReading = 'Focus your big switch in Oct–Dec 2028 for best results.';
      const res = validateV3TimingConsistency(broken, 2026);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('Section 7') && r.includes('Oct–Dec 2028'))).toBe(true);
    });
  });

  // 2) CHRONOLOGICAL, UNIQUE, JARGON-FREE ROAD AHEAD
  describe('2. Validator: validateV3RoadAheadQuality', () => {
    it('passes on chronological phases with unique concrete actions and zero chart jargon', () => {
      const clean = makeCleanV3Fixture('en');
      const res = validateV3RoadAheadQuality(clean, 2026);
      expect(res.valid).toBe(true);
      expect(res.reasons).toEqual([]);
    });

    it('fails when phases are out of chronological order (Apr–May 2027 before Dec 2026 – Jan 2027)', () => {
      const broken = makeCleanV3Fixture('en');
      broken.roadAhead = [broken.roadAhead[2], broken.roadAhead[0], broken.roadAhead[1]];
      const res = validateV3RoadAheadQuality(broken, 2026);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('out of chronological order'))).toBe(true);
    });

    it('fails when two phases repeat the same whatToDo or whatToWatch template line', () => {
      const broken = makeCleanV3Fixture('en');
      broken.roadAhead[1].whatToDo = broken.roadAhead[0].whatToDo;
      broken.roadAhead[2].whatToWatch = broken.roadAhead[0].whatToWatch;
      const res = validateV3RoadAheadQuality(broken, 2026);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('Duplicate whatToDo'))).toBe(true);
      expect(res.reasons.some((r) => r.includes('Duplicate whatToWatch'))).toBe(true);
    });

    it('fails when raw chart jargon ("Gemini Moon + Mercury–Ketu dasha") leaks into a Road Ahead phase', () => {
      const broken = makeCleanV3Fixture('en');
      broken.roadAhead[0].whatToDo = 'Gemini Moon + Mercury–Ketu dasha supports preparation.';
      const res = validateV3RoadAheadQuality(broken, 2026);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('Raw chart jargon'))).toBe(true);
    });
  });

  // 3) NO PINPOINTED DAYS IN LONG-FORM ANSWERS
  describe('3. Validator: validateV3NoPinpointedDaysInLongForm', () => {
    it('passes on month/phase long-form answers with no exact calendar days', () => {
      const clean = makeCleanV3Fixture('en');
      const res = validateV3NoPinpointedDaysInLongForm(clean, false);
      expect(res.valid).toBe(true);
      expect(res.reasons).toEqual([]);
    });

    it('fails if long-form shortAnswer or practicalSteps pinpoint "today, December 18" or "19 Dec"', () => {
      const broken = makeCleanV3Fixture('en');
      broken.shortAnswer.lines =
        'Avoid finalizing today, December 18; wait until tomorrow, December 19 for better clarity.';
      broken.practicalSteps![0].action = 'Schedule your call on 19 Dec to confirm terms.';
      const res = validateV3NoPinpointedDaysInLongForm(broken, false);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('Section 0'))).toBe(true);
      expect(res.reasons.some((r) => r.includes('Section 4'))).toBe(true);
    });

    it('allows exact calendar days when allowExactDays=true (quick timing / day-level questions)', () => {
      const quick: AskV3Answer = {
        version: 'v3',
        form: 'short',
        shortAnswer: {
          lines: 'Your clearest slot this week is Sat 19 Dec · 11:00 AM – 12:30 PM.',
          confidenceChip: 'Moderate',
        },
        roadAhead: [
          {
            phaseName: 'Supportive day 1',
            dateRange: 'Sat 19 Dec · 11:00 AM – 12:30 PM',
            whatToDo: 'Schedule your key interview inside this slot.',
            whatToWatch: 'Avoid rushing into a final commitment without written details.',
            status: 'good',
          },
        ],
        overallReading: 'Inside your Mercury–Ketu period, Sat 19 Dec offers the cleanest opening this week.',
      };
      const res = validateV3NoPinpointedDaysInLongForm(quick, true);
      expect(res.valid).toBe(true);
    });
  });

  // 4) STRICT LANGUAGE PURITY
  describe('4. Validator: validateV3LanguagePurity', () => {
    it('passes on pure English and pure Hinglish v3 answers', () => {
      expect(validateV3LanguagePurity(makeCleanV3Fixture('en'), 'en').valid).toBe(true);
      expect(validateV3LanguagePurity(makeCleanV3Fixture('hinglish'), 'hinglish').valid).toBe(true);
    });

    it('fails when pure-English template sentences leak inside a Hinglish answer', () => {
      const broken = makeCleanV3Fixture('hinglish');
      broken.roadAhead[0].whatToDo =
        'Ketu sub-period favours careful verification and steady pacing before taking big commitments.';
      broken.practicalSteps![0].action =
        'Review your top priorities carefully and write down clear goals for the upcoming month ahead.';
      const res = validateV3LanguagePurity(broken, 'hinglish');
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('Section 2'))).toBe(true);
      expect(res.reasons.some((r) => r.includes('Section 4'))).toBe(true);
    });

    it('detects pure-English drift in validateModelOutputLanguage(..., "hinglish")', () => {
      const drift = validateModelOutputLanguage(
        'Ketu sub-period favours careful verification and steady pacing before making major commitments.',
        'hinglish'
      );
      expect(drift.valid).toBe(false);
    });
  });

  // 5 & 6) LAYPERSON SECTION 3 + OWN-HOUSE NON-DUPLICATION
  describe('5 & 6. Validator: validateV3Section3LaypersonReadability', () => {
    it('passes when Section 3 uses layperson language and own-house phrasing without duplication', () => {
      expect(validateV3Section3LaypersonReadability(makeCleanV3Fixture('en')).valid).toBe(true);
      expect(validateV3Section3LaypersonReadability(makeCleanV3Fixture('hinglish')).valid).toBe(true);
    });

    it('fails when Section 3 leaks "KP Reader III", "H6/10/11", "8/12", or "sub-lord"', () => {
      const broken = makeCleanV3Fixture('en');
      broken.whatChartSays!.factors[1].technicalLine =
        'KP Reader III (Golden Rule: Sub-Lord -> Star-Lord -> Houses) (KP 10th CSL Moon -> H6/10/11)';
      broken.whatChartSays!.watchOutFactor.whyItMatters =
        '10th sub-lord linked to 8/12 — avoid sudden resignation.';
      const res = validateV3Section3LaypersonReadability(broken);
      expect(res.valid).toBe(false);
      expect(res.reasons.length).toBeGreaterThanOrEqual(2);
    });

    it('fails when Section 3 duplicates own-house domain ("shaadi, partnership aur key alliances ko shaadi, partnership aur key alliances ke saath")', () => {
      const broken = makeCleanV3Fixture('hinglish');
      broken.whatChartSays!.factors[0].plainTranslation =
        'Yeh shaadi, partnership aur key alliances ko shaadi, partnership aur key alliances ke saath connect karta hai.';
      const res = validateV3Section3LaypersonReadability(broken);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('duplicated domain phrase'))).toBe(true);
    });
  });

  // 7) CONFLICT-AWARE CONFIDENCE
  describe('7. Validator: validateV3ConfidenceReflectsConflicts', () => {
    it('passes when conflicting signals cap confidence at Moderate and Section 6 explains the conflict', () => {
      const clean = makeCleanV3Fixture('en');
      const res = validateV3ConfidenceReflectsConflicts(clean, true, false);
      expect(res.valid).toBe(true);
    });

    it('fails if confidenceChip is "Strong" while hasConflict=true', () => {
      const broken = makeCleanV3Fixture('en');
      broken.shortAnswer.confidenceChip = 'Strong';
      const res = validateV3ConfidenceReflectsConflicts(broken, true, false);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('cannot be "Strong"'))).toBe(true);
    });

    it('fails if hasConflict=true and Section 6 omits mention of the conflict/caution signals', () => {
      const broken = makeCleanV3Fixture('en');
      broken.howSure!.whatIsApproximate = 'Grounded in your birth chart and active cycle.';
      const res = validateV3ConfidenceReflectsConflicts(broken, true, false);
      expect(res.valid).toBe(false);
      expect(res.reasons.some((r) => r.includes('Section 6'))).toBe(true);
    });
  });

  // END-TO-END BUILDER & SERVICE VERIFICATION
  describe('End-to-end buildV3Answer & submitAskQuestion Phase 1b guarantees', () => {
    it('buildV3Answer handles own-house 7th lord (Saturn in 7th Capricorn), scrubs KP codes, caps conflict confidence at Moderate, and aligns all sections', () => {
      const chart = computeChart(OWNER_CHART_INPUT);
      const fakeRulesEval: RulesEvaluationResult = {
        mode: 'hybrid',
        area: 'marriage',
        direction: 'supportive',
        confidence: 0.85,
        activeMatchCount: 3,
        positiveScore: 8,
        cautionScore: 3,
        matchedRules: [
          {
            rule: {
              id: 'kp_marr_pos_1',
              name: 'KP 7th CSL',
              system: 'kp',
              area: 'marriage',
              condition: {},
              effect: {
                en: 'KP 7th sub-lord connected to 2/7/11 favours marriage.',
                hinglish: 'KP 7th sub-lord 2/7/11 se connect hai.',
              },
              polarity: 'positive',
              weight: 4,
              timingHint: 'next year',
              classicalBasis: 'KP Reader III (Golden Rule: Sub-Lord -> Star-Lord -> Houses)',
              source: 'seed',
              status: 'active',
            },
            matchedEvidence: 'KP 7th CSL Saturn -> H2/7/11',
            matchedConditions: ['kp_7th_csl'],
            contribution: 4,
          },
          {
            rule: {
              id: 'kp_marr_caut_1',
              name: 'KP 7th caution',
              system: 'kp',
              area: 'marriage',
              condition: {},
              effect: {
                en: '7th sub-lord linked to 6/12 — delays or friction possible.',
                hinglish: '7th sub-lord 6/12 se linked hai — delay possible.',
              },
              polarity: 'caution',
              weight: 3,
              timingHint: 'verify',
              classicalBasis: 'KP Reader III',
              source: 'seed',
              status: 'active',
            },
            matchedEvidence: 'KP 7th CSL -> H6/12',
            matchedConditions: ['kp_caution'],
            contribution: -3,
          },
        ],
        topKundliAadharRules: [],
        verdictSummary: 'Supportive with caution',
      } as unknown as RulesEvaluationResult;

      const twelveMonthTiming = {
        areaName: 'Marriage',
        windows: [
          {dateRange: 'Dec 2026 – Jan 2027', qualityLabel: 'Prepare', reason: 'Ketu sub-period favours quiet prep'},
          {dateRange: 'Feb–Mar 2027', qualityLabel: 'Careful', reason: 'Saturn transit asks for patience'},
          {dateRange: 'Apr–May 2027', qualityLabel: 'Good', reason: 'Supportive alignment opens'},
        ],
        goodWindows: [{dateRange: 'Apr–May 2027', qualityLabel: 'Good', reason: 'Supportive'}],
        carefulWindows: [{dateRange: 'Feb–Mar 2027', qualityLabel: 'Careful', reason: 'Careful'}],
      } as any;

      const canonical = buildCanonicalV3Timeline({
        chart,
        twelveMonthTiming,
        includeExactDays: false,
        now: NOW_DATE,
      });

      // Intentionally pass drifted/dirty inputs (unlisted window, pinpointed day, English practical step)
      const v3 = buildV3Answer({
        question: 'Meri shaadi kab tak hogi aur kaisa partner milega?',
        language: 'hinglish',
        intent: 'marriage',
        area: 'marriage',
        pillar: 'kama',
        methodRoute: {
          method: 'when_timing',
          questionType: 'marriage_timing',
          isTimingQuestion: true,
        } as any,
        chart,
        timeUnknown: false,
        rulesEvaluation: fakeRulesEval,
        routedPayload: null,
        twelveMonthTiming,
        colorTimeline: [
          {windowLabel: 'Apr–May 2027', status: 'good', statusLabel: 'Achha samay', why: 'Gemini Moon + Mercury–Ketu dasha'},
          {windowLabel: 'Dec 2026 – Jan 2027', status: 'prepare', statusLabel: 'Taiyaari', why: 'Gemini Moon + Mercury–Ketu dasha'},
        ],
        empathyLine: 'Aaj 18 Dec ko jaldi na karein — shaadi ke liye Jul 2028 se Nov 2028 strong dikhta hai.',
        timingAnswer: 'Jul 2028 se Nov 2028 sabse strong window hai.',
        practicalStep: 'Create a detailed checklist of your top partner preferences and share it with your family this week.',
        watchOutFor: 'Avoid rushing into a lifelong decision before verifying all practical expectations and family compatibility.',
        whatToDoSteps: [
          {step: 'Schedule a call on 19 Dec with your relatives to discuss marriage timelines.', why: 'Ketu sub-period supports planning.'},
        ],
        followUpQuestions: ['Should I check 19 Dec for an important family call?'],
        horizon: 'year',
        bestDaySlot: 'Sat 19 Dec · 11:00 AM – 12:30 PM',
        profileName: 'Ankit',
        isMemberTarget: false,
        canonicalTimeline: canonical,
        now: NOW_DATE,
      });

      // Every single Phase 1b validator MUST pass with 0 violations!
      const p1b = validateV3Phase1bQuality(v3, {
        targetLanguage: 'hinglish',
        allowExactDays: false,
        hasConflict: true,
        timeUnknown: false,
        refYear: 2026,
      });
      expect(p1b.reasons).toEqual([]);
      expect(p1b.valid).toBe(true);
      expect(v3.shortAnswer.confidenceChip).toBe('Moderate');
      // Own-house Saturn in 7th must NOT duplicate the domain phrase
      const factor7 = v3.whatChartSays?.factors.find((f) => f.technicalLine.includes('7th'));
      expect(factor7?.plainTranslation).toContain('apne hi house');
      expect(factor7?.plainTranslation).not.toMatch(/shaadi.*ko.*shaadi/i);
      // Month-year ranges like "Apr–May 2027" must NEVER be mangled by day scrubbing
      const serialized = JSON.stringify(v3);
      expect(serialized).not.toMatch(/(?:supportive|phase)\s*(?:mein)?\d{2}\b/i);
      expect(v3.milestones?.some((m) => m.monthLabel === 'Apr–May 2027')).toBe(true);
    });

    it('submitAskQuestion produces Phase 1b-clean v3 answers across EN career, Hinglish marriage, and Quick timing', async () => {
      const chart = computeChart(OWNER_CHART_INPUT);

      // 1) EN Career (long-form)
      const enRes = await submitAskQuestion(
        {
          uid: 'p1b-en-career',
          question: 'Should I switch jobs or stay in my current role this year?',
          situation: 'career',
          language: 'en',
          chartInput: OWNER_CHART_INPUT,
          forProfileId: 'self',
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => ({
            parsed: {
              factIds: Object.keys(chart.chartFacts).slice(0, 3),
              empathyLine:
                'Avoid finalizing a switch today, December 18; your Mercury–Ketu period favours steady positioning now before moving.',
              timingAnswer: 'Target Apr–May 2027 as your cleanest window to negotiate and switch.',
              basedOnLine: 'Based on Cancer Lagna, Gemini Moon, and Mercury–Ketu period.',
              chartReading: 'Your Gemini Moon and Mercury–Ketu cycle emphasize structured preparation before making a career leap.',
              whyTiming: 'The current stretch is for preparation while the spring window supports cleaner interviews.',
              whatItMeansForYou: 'Stay anchored in your role while quietly building interview leverage.',
              watchOutFor: 'Avoid resigning impulsively or relying on verbal bonus promises.',
            },
            model: 'gemini-2.5-flash',
          }),
          claudePracticalCaller: async () => ({
            parsed: {
              practicalStep: 'Update your resume with measurable results and reach out to five trusted contacts this week.',
              evidenceId: null,
            },
            model: 'gemini-2.5-flash-lite',
          }),
          geminiFastCaller: async () => ({parsed: null, model: 'gemini-2.5-flash-lite'}),
          claudeFastCaller: async () => ({parsed: null, model: 'gemini-2.5-flash-lite'}),
        }
      );

      expect(enRes.ask?.answer?.v3?.form).toBe('full');
      const enMatched = enRes.ask?.answerTrace?.rules?.matched ?? [];
      const enHasConflict = Boolean(
        enRes.ask?.answerTrace?.rules?.engineVerdict === 'mixed' ||
          (enMatched.some((m) => /positive|\+/.test(m.contribution)) &&
            enMatched.some((m) => /caution|-/.test(m.contribution)))
      );
      const enCheck = validateV3Phase1bQuality(enRes.ask!.answer!.v3!, {
        targetLanguage: 'en',
        allowExactDays: false,
        hasConflict: enHasConflict,
        timeUnknown: false,
        refYear: 2026,
      });
      expect(enCheck.reasons).toEqual([]);
      expect(enCheck.valid).toBe(true);

      // 2) Hinglish Marriage (long-form)
      const hiRes = await submitAskQuestion(
        {
          uid: 'p1b-hinglish-marriage',
          question: 'Meri shaadi kab tak hogi aur kaisa partner milega?',
          situation: 'love',
          language: 'hinglish',
          chartInput: OWNER_CHART_INPUT,
          forProfileId: 'self',
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => ({
            parsed: {
              factIds: Object.keys(chart.chartFacts).slice(0, 3),
              empathyLine:
                'Aapki Mercury–Ketu dasha aur Gemini Moon abhi steady taiyaari aur sahi partner values clear karne ka signal dete hain.',
              timingAnswer: 'Agle saal ka supportive stretch family talks aur serious rishton ke liye sabse clear hai.',
              basedOnLine: 'Basis: Cancer Lagna, Gemini Moon aur Mercury–Ketu dasha.',
              chartReading: 'Aapki kundli mein Gemini Moon aur 7th house ka strong support mature aur loyal partner dikhata hai.',
              whyTiming: 'Abhi ka phase filter karne ka hai aur aage ka window commitment ko support karega.',
              whatItMeansForYou: 'Jaldi pressure mein faisla lene ke bajay values aur family comfort par dhyan dein.',
              watchOutFor: 'Sirf surface impression dekhkar practical expectations par baat talne se bachein.',
            },
            model: 'gemini-2.5-flash',
          }),
          claudePracticalCaller: async () => ({
            parsed: {
              practicalStep: 'Is hafte apni top 3 non-negotiable partner values likh lein aur trusted family contacts se baat karein.',
              evidenceId: null,
            },
            model: 'gemini-2.5-flash-lite',
          }),
          geminiFastCaller: async () => ({parsed: null, model: 'gemini-2.5-flash-lite'}),
          claudeFastCaller: async () => ({parsed: null, model: 'gemini-2.5-flash-lite'}),
        }
      );

      expect(hiRes.ask?.answer?.v3?.form).toBe('full');
      const hiMatched = hiRes.ask?.answerTrace?.rules?.matched ?? [];
      const hiHasConflict = Boolean(
        hiRes.ask?.answerTrace?.rules?.engineVerdict === 'mixed' ||
          (hiMatched.some((m) => /positive|\+/.test(m.contribution)) &&
            hiMatched.some((m) => /caution|-/.test(m.contribution)))
      );
      const hiCheck = validateV3Phase1bQuality(hiRes.ask!.answer!.v3!, {
        targetLanguage: 'hinglish',
        allowExactDays: false,
        hasConflict: hiHasConflict,
        timeUnknown: false,
        refYear: 2026,
      });
      expect(hiCheck.reasons).toEqual([]);
      expect(hiCheck.valid).toBe(true);

      // 3) Quick Timing (short-form, day-level allowed)
      const qtRes = await submitAskQuestion(
        {
          uid: 'p1b-quick-timing',
          question: 'Which day this week is best for my interview?',
          situation: 'career',
          language: 'en',
          chartInput: OWNER_CHART_INPUT,
          forProfileId: 'self',
          now: NOW_DATE,
        },
        {
          testingOpenReport: true,
          enableEngineFallback: true,
          geminiAstroCaller: async () => ({
            parsed: {
              factIds: Object.keys(chart.chartFacts).slice(0, 3),
              empathyLine: 'Your Mercury–Ketu period and Gemini Moon support a calm, structured interview slot this week.',
              timingAnswer: 'Aim for your clearest upcoming day slot this week.',
              basedOnLine: 'Based on Gemini Moon and current Mercury–Ketu cycle.',
              chartReading: 'Your chart favours clear preparation and concise communication this week.',
              whyTiming: 'Upcoming Moon alignment gives cleaner mental focus for interviews.',
              whatItMeansForYou: 'Pick the clearest morning slot and keep examples concise.',
              watchOutFor: 'Avoid over-explaining under pressure.',
            },
            model: 'gemini-2.5-flash',
          }),
          claudePracticalCaller: async () => ({
            parsed: {
              practicalStep: 'Rehearse three crisp project stories tonight ahead of your clearest slot this week.',
              evidenceId: null,
            },
            model: 'gemini-2.5-flash-lite',
          }),
          geminiFastCaller: async () => ({parsed: null, model: 'gemini-2.5-flash-lite'}),
          claudeFastCaller: async () => ({parsed: null, model: 'gemini-2.5-flash-lite'}),
        }
      );

      expect(qtRes.ask?.answer?.v3?.form).toBe('short');
      const qtCheck = validateV3Phase1bQuality(qtRes.ask!.answer!.v3!, {
        targetLanguage: 'en',
        allowExactDays: true,
        hasConflict: false,
        timeUnknown: false,
        refYear: 2026,
      });
      expect(qtCheck.reasons).toEqual([]);
      expect(qtCheck.valid).toBe(true);
    });
  });
});
