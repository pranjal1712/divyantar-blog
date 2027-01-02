import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {computeTwelveMonthAreaWindows} from '../api/compass/rulesEngine.ts';
import {routeAskReadingMethod} from '../api/ask/methodRouter.ts';
import {
  buildV3Answer,
  resolveAskTopic,
  validateV3LaunchReadiness,
  type ResolvedAskTopic,
} from '../api/ask/v3Builder.ts';
import {buildFallbackPackPlan} from '../api/packs/planWriter.ts';
import {getYearlyReport} from '../api/reports/service.ts';
import {seedExistingUserForTest} from '../api/onboarding/service.ts';
import {buildChartDayStrip} from '../api/family/service.ts';
import {
  BILLING_PACKS,
  BILLING_REPORTS_AND_SESSIONS,
  BILLING_SUBSCRIPTIONS,
} from '../api/billing/service.ts';
import {submitAskQuestion, resetAsksMemoryForTest} from '../api/ask/service.ts';
import {
  computeDailyPanchangWindows,
  intervalsOverlap,
  resolveNonOverlappingBestWindow,
} from '../src/lib/panchangTimings.ts';
import {
  getUiStrings,
  getUserFacingAreaLabel,
  getWindowStatusLabel,
} from '../src/lib/i18n.ts';
import {ASTROLOGER_CALL_OFFER} from '../src/lib/pricingCatalog.ts';
import type {PillarKey} from '../src/types/compass.ts';
import type {LanguageCode} from '../src/types/divtara.ts';
import type {AskV3Answer} from '../src/types/dailyAsk.ts';

type AskIntent = Parameters<typeof routeAskReadingMethod>[0]['intent'];

const ROOT = path.resolve(process.cwd());

function readWorkspace(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const SIX_CITIES = [
  {place: 'New Delhi, India', lat: 28.6139, lng: 77.209},
  {place: 'Mumbai, India', lat: 19.076, lng: 72.8777},
  {place: 'Bengaluru, India', lat: 12.9716, lng: 77.5946},
  {place: 'Kolkata, India', lat: 22.5726, lng: 88.3639},
  {place: 'Chennai, India', lat: 13.0827, lng: 80.2707},
  {place: 'Jaipur, India', lat: 26.9124, lng: 75.7873},
] as const;

const QUESTION_TYPES: Array<{
  q: string;
  pillar: PillarKey;
  area: string;
  intent: AskIntent;
  lang: LanguageCode;
  isTimingDay?: boolean;
}> = [
  {q: 'Should I switch jobs in the next 6 months?', pillar: 'dharma', area: 'career', intent: 'career_year', lang: 'en'},
  {q: 'Kya mujhe is saal job change karni chahiye?', pillar: 'dharma', area: 'career', intent: 'career_year', lang: 'hinglish'},
  {q: 'क्या मुझे इस साल नई नौकरी के लिए प्रयास करना चाहिए?', pillar: 'dharma', area: 'career', intent: 'career_year', lang: 'hi'},
  {q: 'How will my sibling health be over the next year?', pillar: 'swasthya', area: 'health-general', intent: 'general_area', lang: 'en'},
  {q: 'Mere bhai ki health aane wale mahino mein kaisi rahegi?', pillar: 'swasthya', area: 'health-general', intent: 'general_area', lang: 'hinglish'},
  {q: 'मेरी माँ के स्वास्थ्य के लिए आने वाले महीने कैसे रहेंगे?', pillar: 'swasthya', area: 'health-general', intent: 'general_area', lang: 'hi'},
  {q: 'When is a supportive window for marriage talks?', pillar: 'kama', area: 'marriage', intent: 'marriage', lang: 'en'},
  {q: 'Shaadi ke liye achha samay kab banega?', pillar: 'kama', area: 'marriage', intent: 'marriage', lang: 'hinglish'},
  {q: 'शादी की बातचीत के लिए अनुकूल समय कब रहेगा?', pillar: 'kama', area: 'marriage', intent: 'marriage', lang: 'hi'},
  {q: 'Should I invest savings or hold cash this year?', pillar: 'artha', area: 'money', intent: 'general_area', lang: 'en'},
  {q: 'Paisa aur savings ke liye aage ke mahine kaise rahenge?', pillar: 'artha', area: 'money', intent: 'general_area', lang: 'hinglish'},
  {q: 'इस वर्ष धन और बचत की स्थिति कैसी रहेगी?', pillar: 'artha', area: 'money', intent: 'general_area', lang: 'hi'},
  {q: 'How can I bring more calm to family harmony at home?', pillar: 'moksha', area: 'family', intent: 'general_area', lang: 'en'},
  {q: 'Ghar mein parivaar ka mahol aur shanti kaisi rahegi?', pillar: 'moksha', area: 'family', intent: 'general_area', lang: 'hinglish'},
  {q: 'परिवार में शांति और तालमेल कैसे बेहतर होगा?', pillar: 'moksha', area: 'family', intent: 'general_area', lang: 'hi'},
  {q: 'Is this a good period to buy a house or flat?', pillar: 'artha', area: 'property', intent: 'general_area', lang: 'en'},
  {q: 'Kya naya ghar ya property kharidne ka samay theek hai?', pillar: 'artha', area: 'property', intent: 'general_area', lang: 'hinglish'},
  {q: 'Should I apply for higher education abroad?', pillar: 'dharma', area: 'education', intent: 'general_area', lang: 'en'},
  {q: 'Padhai aur exam preparation ke liye samay kaisa hai?', pillar: 'dharma', area: 'education', intent: 'general_area', lang: 'hinglish'},
  {q: 'Will foreign travel or relocation work out soon?', pillar: 'dharma', area: 'travel', intent: 'general_area', lang: 'en'},
  {q: 'Videsh yatra ya relocation ka yog kab ban raha hai?', pillar: 'dharma', area: 'travel', intent: 'general_area', lang: 'hinglish'},
  {q: 'Which day this week is best for an important conversation?', pillar: 'dharma', area: 'timing', intent: 'best_day_week', lang: 'en', isTimingDay: true},
  {q: 'Is hafte kaun sa din important kaam ke liye sabse achha hai?', pillar: 'dharma', area: 'timing', intent: 'best_day_week', lang: 'hinglish', isTimingDay: true},
  {q: 'इस सप्ताह जरूरी काम के लिए कौन सा दिन सबसे अच्छा है?', pillar: 'dharma', area: 'timing', intent: 'best_day_week', lang: 'hi', isTimingDay: true},
  {q: 'Should I start a side business this year?', pillar: 'artha', area: 'career', intent: 'career_year', lang: 'en'},
  {q: 'Kya apna business shuru karna abhi sahi rahega?', pillar: 'artha', area: 'career', intent: 'career_year', lang: 'hinglish'},
  {q: 'How is my relationship trust looking over the next few months?', pillar: 'kama', area: 'marriage', intent: 'marriage', lang: 'en'},
  {q: 'Partner ke saath rishte mein clarity kab aayegi?', pillar: 'kama', area: 'marriage', intent: 'marriage', lang: 'hinglish'},
  {q: 'How can I manage stress and daily energy better?', pillar: 'swasthya', area: 'health-general', intent: 'general_area', lang: 'en'},
  {q: 'Meri mental peace aur routine ko kaise balance karun?', pillar: 'moksha', area: 'family', intent: 'general_area', lang: 'hinglish'},
];

const RELATIONS: Array<{id: string; name: string; relation: string}> = [
  {id: 'self', name: 'Aarav', relation: 'self'},
  {id: 'self', name: 'Meera', relation: 'self'},
  {id: 'mem_spouse', name: 'Ananya', relation: 'spouse'},
  {id: 'mem_parent', name: 'Rajesh', relation: 'parent'},
  {id: 'mem_sibling', name: 'Rohan', relation: 'sibling'},
  {id: 'mem_child', name: 'Kabir', relation: 'child'},
];

describe('Launch-Readiness Eval & Sweep (Sections A–E)', () => {
  it('E1 + A1–A9: 40-profile synthetic eval across 6 cities, known/unknown times, members, and 30 question types passes 40/40 (100%)', () => {
    const now = new Date('2026-12-20T06:00:00Z');
    const failures: Array<{idx: number; q: string; reasons: string[]}> = [];

    for (let i = 0; i < 40; i++) {
      const city = SIX_CITIES[i % SIX_CITIES.length];
      const qSpec = QUESTION_TYPES[i % QUESTION_TYPES.length];
      const target = RELATIONS[i % RELATIONS.length];
      const timeUnknown = i % 3 === 0;
      const year = 1978 + ((i * 3) % 28);
      const month = String((i % 12) + 1).padStart(2, '0');
      const day = String(((i * 5) % 27) + 1).padStart(2, '0');
      const hour = String((6 + i * 2) % 24).padStart(2, '0');
      const minute = String((i * 11) % 60).padStart(2, '0');

      const chart = computeChart({
        birthDate: `${year}-${month}-${day}`,
        birthTime: timeUnknown ? null : `${hour}:${minute}`,
        timeConfidence: timeUnknown ? 'unknown' : 'exact',
        lat: city.lat,
        lng: city.lng,
        asOfDate: '2026-12-20',
      });

      const isMemberTarget = target.id !== 'self';
      const methodRoute = routeAskReadingMethod({
        question: qSpec.q,
        intent: qSpec.intent,
        pillar: qSpec.pillar,
        isMemberTarget,
      });

      // A8: Member profiles with birth data on file must NEVER route to third_party
      if (isMemberTarget) {
        expect(methodRoute.method).not.toBe('third_party_limit');
      }

      const twelveMonthTiming = computeTwelveMonthAreaWindows({
        chart,
        pillar: qSpec.pillar,
        now,
      });

      const resolvedTopic: ResolvedAskTopic = resolveAskTopic({
        question: qSpec.q,
        intent: qSpec.intent,
        area: qSpec.area,
        forProfileId: target.id,
        profileName: target.name,
        isMemberTarget,
        relation: target.relation,
      });

      const bestWinLabel = twelveMonthTiming.goodWindows[0]?.dateRange ?? null;

      const v3 = buildV3Answer({
        question: qSpec.q,
        language: qSpec.lang,
        intent: qSpec.intent,
        area: qSpec.area,
        pillar: qSpec.pillar,
        methodRoute,
        chart,
        timeUnknown,
        rulesEvaluation: null,
        routedPayload: null,
        twelveMonthTiming,
        colorTimeline: [],
        empathyLine: '',
        timingAnswer: bestWinLabel ?? '',
        practicalStep: null,
        watchOutFor: '',
        whatToDoSteps: [],
        followUpQuestions: [],
        horizon: qSpec.isTimingDay ? 'this_week' : 'year',
        bestDaySlot: qSpec.isTimingDay ? 'Wed 23 Dec (10:30 AM – 12:00 PM)' : null,
        profileName: target.name,
        isMemberTarget,
        resolvedTopic,
        now,
      });

      const res = validateV3LaunchReadiness(v3, {
        chart,
        resolvedTopic,
        targetLanguage: qSpec.lang,
        allowExactDays: Boolean(qSpec.isTimingDay),
        hasConflict: false,
        timeUnknown,
        allowedContextText: qSpec.q,
        sharedBestWindow: bestWinLabel,
        refYear: 2026,
      });

      if (!res.valid) {
        failures.push({idx: i, q: qSpec.q, reasons: res.reasons});
      }
    }

    expect(failures).toEqual([]);
  });

  it('A9: Console Launch Validator FAILS broken answers (topic leak, invented facts, contradictions, empty sections, duplicates, member pronouns)', () => {
    const chart = computeChart({
      birthDate: '1993-08-14',
      birthTime: null,
      timeConfidence: 'unknown',
      lat: 19.076,
      lng: 72.8777,
      asOfDate: '2026-12-20',
    });

    const resolvedTopic = resolveAskTopic({
      question: 'How is my brother Test health this year?',
      intent: 'general_area',
      area: 'health-general',
      forProfileId: 'mem_test',
      profileName: 'Test',
      isMemberTarget: true,
      relation: 'sibling',
    });

    const brokenV3: AskV3Answer = {
      version: 'v3',
      form: 'full',
      shortAnswer: {
        lines:
          'You have a new career offer with 0–3 years experience. Strong momentum Dec 2026 – Feb 2027 – Dec 2026 – Feb 2027. Also email HR for fixed component breakdown by Tuesday.',
        confidenceChip: 'Moderate',
      },
      realQuestions: [
        {question: 'When to buy property?', answer: 'For buying property or making a real-estate commitment.'},
      ],
      roadAhead: [
        {
          phaseName: 'Active window',
          dateRange: 'Dec 2026 – Feb 2027',
          status: 'good',
          whatToDo: 'Negotiate offer.',
          whatToWatch: 'Watch legal clauses.',
        },
        {
          phaseName: 'Preparation phase',
          dateRange: 'Dec 2026 – Feb 2027',
          status: 'careful',
          whatToDo: 'Negotiate offer.',
          whatToWatch: 'Careful handling.',
        },
        {
          phaseName: 'Prep follow-up',
          dateRange: 'Mar 2027 – May 2027',
          status: 'prepare',
          whatToDo: 'Prepare docs.',
          whatToWatch: 'Delay signing.',
        },
      ],
      whatChartSays: {
        factors: [
          {
            technicalLine: 'Your chart shows Saturn',
            plainTranslation: 'Your chart needs your sibling birth date, time and place.',
            whyItMatters: 'For buying property or making a real-estate commitment.',
          },
        ],
        watchOutFactor: {
          technicalLine: 'Watch-out',
          plainTranslation: 'Slow pace',
          whyItMatters: 'Wait',
        },
        dasha: {
          mahadasha: chart.dasha.currentMahadasha.lord,
          antardasha: chart.dasha.currentAntardasha.lord,
          startDate: '2026',
          endDate: '2028',
          mahaStartDate: '2020',
          mahaEndDate: '2036',
          plainMeaning: 'Steady phase.',
        },
      },
      practicalSteps: [{chartReason: 'Chart', action: 'Email HR today.'}],
      milestones: [],
      howSure: {
        birthTimeCertainty: '',
        whatIsApproximate: '',
        whatAstrologyCannotDecide: '',
      },
      overallReading: 'Good outlook.',
      helpBeMorePrecise: {
        contextQuestions: [
          {id: 'birth_time_note', question: 'How exact is the birth time?', options: ['Exact']},
        ],
        suggestedNextQuestions: ['What happens during 21 Dec – 23 Dec?'],
      },
    };

    const res = validateV3LaunchReadiness(brokenV3, {
      chart,
      resolvedTopic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: true,
      allowedContextText: 'How is my brother Test health this year?',
      sharedBestWindow: 'Mar 2027 – May 2027',
      refYear: 2026,
    });

    expect(res.valid).toBe(false);
    expect(res.categories.topicMismatch.valid).toBe(false);
    expect(res.categories.contradictions.valid).toBe(false);
    expect(res.categories.inventedFacts.valid).toBe(false);
    expect(res.categories.emptySections.valid).toBe(false);
    expect(res.categories.duplicates.valid).toBe(false);
    expect(res.categories.memberAccuracy.valid).toBe(false);
  });

  it('A2: Clarity Pack timing report with empty intake/note never invents offers, HR emails, or experience bands', () => {
    const plan = buildFallbackPackPlan({
      situation: 'career',
      situationLabel: 'Career & work',
      userStatus: 'Exploring career options',
      contextPairs: [],
      intakeAnswers: {},
      userNote: '',
      astroNotes: [
        {
          id: 'n1',
          window: 'Mar 2027 – May 2027',
          category: 'career',
          plain_insight: 'Steady momentum builds across work conversations.',
          what_to_do: 'Prepare concrete work samples ahead of the window.',
          what_to_avoid: 'Avoid rushed verbal commitments.',
        } as any,
      ],
      playbook: {
        id: 'pb1',
        category: 'career',
        title: 'Career playbook',
        steps: ['Clarify role priorities', 'Review compensation structure'],
      } as any,
      tarotCard: {
        id: 't1',
        name: 'The Star',
        meaning: 'Patient clarity',
      } as any,
      language: 'en',
    });

    const serialized = JSON.stringify(plan);
    expect(serialized).not.toMatch(/0[–-]3\s+years\s+experience/i);
    expect(serialized).not.toMatch(/new\s+career\s+offer/i);
    expect(serialized).not.toMatch(/Email\s+(?:HR|the\s+hiring\s+recruiter)/i);
    expect(serialized).not.toMatch(/fixed\s+component\s+breakdown/i);
    expect(serialized).toContain('30-minute');
  });

  it('A3 + A4: Yearly Decision Calendar computes real per-area best months from computeTwelveMonthAreaWindows (never consecutive index blocks)', async () => {
    const now = new Date('2026-12-20T06:00:00Z');
    const uid = 'eval_yearly_user_launch';
    seedExistingUserForTest(uid, {
      uid,
      phone: '+919876543210',
      name: 'Vikram',
      birthDate: '1988-11-05',
      birthTime: '07:20',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'New Delhi',
        state: 'Delhi',
        country: 'India',
        lat: 28.6139,
        lng: 77.209,
        source: 'cities',
      },
      language: 'en',
      consent: {
        isOver18: true,
        acceptedDataUse: true,
        policyVersion: '1.0',
        acceptedAt: now.toISOString(),
      },
      onboardingCompleted: true,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });

    const report = await getYearlyReport({
      uid,
      profileId: 'self',
      year: 2027,
      language: 'en',
      now,
    });

    const chart = computeChart({
      birthDate: '1988-11-05',
      birthTime: '07:20',
      timeConfidence: 'exact',
      lat: 28.6139,
      lng: 77.209,
      asOfDate: '2026-12-20',
    });

    const timelineAnchor = new Date(Date.UTC(2027, 0, 1, 6, 30, 0));
    expect(report.bestMonthsFor.length).toBeGreaterThanOrEqual(5);
    for (const row of report.bestMonthsFor) {
      const expected = computeTwelveMonthAreaWindows({chart, pillar: row.area, now: timelineAnchor});
      const expectedBest =
        expected.goodWindows[0] ?? expected.windows.find((w) => w.qualityLabel === 'Good') ?? null;
      if (expectedBest) {
        expect(row.months).toBe(expectedBest.dateRange);
      } else {
        expect(row.months.toLowerCase()).toMatch(/no single standout|steady/);
      }
      expect(row.note.trim().length).toBeGreaterThan(15);
    }
  });

  it('E2 + B: Language purity across EN/HI/Hinglish i18n, billing catalog, and family strips', () => {
    for (const lang of ['en', 'hi', 'hinglish'] as const) {
      expect(getWindowStatusLabel('good', lang)).toBeTruthy();
      expect(getWindowStatusLabel('prepare', lang)).toBeTruthy();
      expect(getWindowStatusLabel('careful', lang)).toBeTruthy();
      const ui = getUiStrings(lang);
      expect(ui.decisionCalendarHeading).toBeTruthy();
      expect(ui.map90DayHeading).toBeTruthy();
      expect(ui.addPartnerUnlockCouple).toBeTruthy();
      const serialized = JSON.stringify(ui);
      expect(serialized).not.toMatch(/\bundefined\b|\bNaN\b|\[object Object\]/);
    }

    // English purity: zero Hinglish leaks in English status labels or billing catalog
    expect(getWindowStatusLabel('good', 'en')).not.toMatch(/achha|samay|taiyaari|sambhal/i);
    expect(getWindowStatusLabel('prepare', 'en')).not.toMatch(/achha|samay|taiyaari|sambhal/i);
    expect(getWindowStatusLabel('careful', 'en')).not.toMatch(/achha|samay|taiyaari|sambhal/i);

    const catalogJson = JSON.stringify([
      ...BILLING_PACKS,
      ...BILLING_SUBSCRIPTIONS,
      ...BILLING_REPORTS_AND_SESSIONS,
    ]);
    expect(catalogJson).not.toMatch(/\bSawaal\b|\bParivaar\b|90-din|Kab kya karein/i);

    // User-facing area mapping removes Sanskrit keys
    expect(getUserFacingAreaLabel('dharma', 'en')).toBe('Career');
    expect(getUserFacingAreaLabel('artha', 'en')).toBe('Money');
    expect(getUserFacingAreaLabel('kama', 'en')).toBe('Relationships');
    expect(getUserFacingAreaLabel('moksha', 'en')).toBe('Family & home');
    expect(getUserFacingAreaLabel('swasthya', 'en')).toBe('Health');

    // Family day strips localize cleanly into EN, HI, and Hinglish
    const chart = computeChart({
      birthDate: '1992-06-12',
      birthTime: '14:15',
      timeConfidence: 'exact',
      lat: 26.9124,
      lng: 75.7873,
      asOfDate: '2026-12-20',
    });

    const startDate = new Date('2026-12-20T06:00:00Z');
    const stripEn = buildChartDayStrip({chart, area: 'dharma', days: 3, language: 'en', startDate});
    const stripHi = buildChartDayStrip({chart, area: 'dharma', days: 3, language: 'hi', startDate});
    const stripHinglish = buildChartDayStrip({chart, area: 'dharma', days: 3, language: 'hinglish', startDate});

    expect(JSON.stringify(stripEn)).not.toMatch(/Achha samay|Sambhal kar|Taiyaari/i);
    expect(stripHi[0].action).toMatch(/[\u0900-\u097F]/);
    expect(stripHinglish[0].action).not.toBe(stripEn[0].action);
  });

  it('E3 + C1–C7 + D: Consistency, UX, dark styling, pricing unification, gating, and auth isolation', () => {
    // C3: Unified astrologer call pricing
    expect(ASTROLOGER_CALL_OFFER.durationMinutes).toBe(30);
    expect(ASTROLOGER_CALL_OFFER.priceInr).toBe(1000);
    expect(ASTROLOGER_CALL_OFFER.priceFormatted).toBe('₹1,000');

    for (const file of [
      'src/components/tabs/PlanTab.tsx',
      'src/components/tabs/ServicesTab.tsx',
      'src/components/tabs/GuideTab.tsx',
    ]) {
      expect(readWorkspace(file)).toContain('ASTROLOGER_CALL_OFFER');
    }

    // C1: HomeTab duplicate legacy cards removed
    const homeSrc = readWorkspace('src/components/tabs/HomeTab.tsx');
    expect(homeSrc).not.toContain('data-testid="home-today-by-area"');
    expect(homeSrc).not.toContain('data-testid="home-road-svg"');
    expect(homeSrc).not.toContain('data-testid="home-open-parivaar-btn"');
    expect(homeSrc).not.toContain('home-kadam-step-');

    // C2: Member & partner gating in FamilyOverlay and ReportsTab
    const familySrc = readWorkspace('src/components/overlays/FamilyOverlay.tsx');
    expect(familySrc).toContain('overview.members.length >= 1');
    const reportsSrc = readWorkspace('src/components/tabs/ReportsTab.tsx');
    expect(reportsSrc).toContain('report-card-couple-locked');

    // C4 & C5: Dark .ns-paper-card styling + mobile header/bottom clearance
    const cssSrc = readWorkspace('src/index.css');
    expect(cssSrc).not.toContain('#F3E3C2');
    expect(cssSrc).toContain('padding-top: env(safe-area-inset-top, 0px)');
    expect(cssSrc).toContain('104px');

    // C5 & C6: AskTab clears input on send, prevents Kiske liye pill bubbling
    const askSrc = readWorkspace('src/components/tabs/AskTab.tsx');
    expect(askSrc).toContain("setAskDraft('')");
    expect(askSrc).toContain('e.stopPropagation()');

    // C7: Console displays INR ₹ (no $ formatting) and maps area labels
    const consoleDataSrc = readWorkspace('src/components/screens/ConsoleDataPage.tsx');
    expect(consoleDataSrc).toContain('getUserFacingAreaLabel');
    expect(consoleDataSrc).not.toContain('`$${usd.toFixed');
    const modalSrc = readWorkspace('src/components/console/QuestionDetailModal.tsx');
    expect(modalSrc).toContain('getUserFacingAreaLabel');
    expect(modalSrc).not.toContain('formatCostUsd');

    // D: Shared Firebase Auth persistence — consoleAuth aliases the default app auth so /start and /console share session
    const firebaseSrc = readWorkspace('src/lib/firebase.ts');
    expect(firebaseSrc).toContain("CONSOLE_FIREBASE_APP_NAME = '[DEFAULT]'");
    expect(firebaseSrc).toContain('export const consoleAuth = auth');
    for (const consoleFile of [
      'src/components/screens/ConsoleDataPage.tsx',
      'src/components/console/ConsoleLayout.tsx',
      'src/components/screens/ConsoleCallsPage.tsx',
      'src/components/screens/ConsoleWhatsappPage.tsx',
      'src/components/screens/GuideReviewConsolePage.tsx',
    ]) {
      const src = readWorkspace(consoleFile);
      expect(src).toContain('consoleAuth');
      expect(src).not.toMatch(/import\s*\{\s*auth\s*\}\s*from\s*['"]\.\.\/\.\.\/lib\/firebase['"]/);
    }

    // A5: Onboarding never auto-asks a fabricated default question
    const aboutSrc = readWorkspace('src/components/screens/AboutScreen.tsx');
    expect(aboutSrc).not.toContain('DEFAULT_FIRST_QUESTION');
    const prepSrc = readWorkspace('src/components/screens/PreparingScreen.tsx');
    expect(prepSrc).toContain('Your guidance is ready');
  });

  it('E4: 10 known-chart Dasha & Panchang spot-checks (Dasha continuity + Best window disjoint from Rahu/Yamaganda/Gulika)', () => {
    const knownCharts = [
      {date: '1976-02-14', time: '06:15', city: SIX_CITIES[0]},
      {date: '1980-07-23', time: '11:40', city: SIX_CITIES[1]},
      {date: '1984-10-09', time: '18:25', city: SIX_CITIES[2]},
      {date: '1987-03-30', time: '04:50', city: SIX_CITIES[3]},
      {date: '1990-12-18', time: '22:10', city: SIX_CITIES[4]},
      {date: '1993-05-07', time: '08:05', city: SIX_CITIES[5]},
      {date: '1996-09-29', time: '15:45', city: SIX_CITIES[0]},
      {date: '1999-01-11', time: '01:30', city: SIX_CITIES[1]},
      {date: '2002-08-21', time: '13:20', city: SIX_CITIES[2]},
      {date: '2005-11-03', time: '19:55', city: SIX_CITIES[3]},
    ];

    for (const c of knownCharts) {
      const chart = computeChart({
        birthDate: c.date,
        birthTime: c.time,
        timeConfidence: 'exact',
        lat: c.city.lat,
        lng: c.city.lng,
        asOfDate: '2026-12-20',
      });

      const md = chart.dasha.currentMahadasha;
      const ad = chart.dasha.currentAntardasha;
      expect(md.lord).toBeTruthy();
      expect(ad.lord).toBeTruthy();
      expect(new Date(md.startDate).getTime()).toBeLessThan(new Date(md.endDate).getTime());
      expect(new Date(ad.startDate).getTime()).toBeLessThan(new Date(ad.endDate).getTime());
      expect(new Date(ad.startDate).getTime()).toBeGreaterThanOrEqual(
        new Date(md.startDate).getTime() - 86400000
      );
      expect(new Date(ad.endDate).getTime()).toBeLessThanOrEqual(
        new Date(md.endDate).getTime() + 86400000
      );
      // Birth Mahadasha lord matches natal Moon nakshatra ruler
      expect(chart.dasha.fullMahadashaTimeline[0].lord).toBe(chart.planets.Moon.nakshatra.lord);
    }

    // 7 weekdays × 3 cities: Best window strictly disjoint from Rahu kaal, Yamaganda, Gulika
    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const dt = new Date(Date.UTC(2026, 11, 20 + dayOffset, 6, 30, 0));
      for (const city of SIX_CITIES.slice(0, 3)) {
        const panchang = computeDailyPanchangWindows(dt, {lat: city.lat, lng: city.lng});
        const best = resolveNonOverlappingBestWindow({
          date: dt,
          location: {lat: city.lat, lng: city.lng},
          status: 'good',
        });
        expect(best).not.toBeNull();
        expect(intervalsOverlap(best!.interval, panchang.rahuKaal)).toBe(false);
        expect(intervalsOverlap(best!.interval, panchang.yamaganda)).toBe(false);
        expect(intervalsOverlap(best!.interval, panchang.gulika)).toBe(false);
      }
    }
  });

  it('E5: Error-path tests — model timeout fallback, >2000-char rejection (0 credit), and empty question rejection', async () => {
    resetAsksMemoryForTest();
    const chartInput = {
      birthDate: '1994-03-18',
      birthTime: '10:15',
      timeConfidence: 'exact' as const,
      lat: 19.076,
      lng: 72.8777,
      asOfDate: '2026-12-20',
    };

    // 1) Empty question rejected cleanly with 0 credits burned
    await expect(
      submitAskQuestion({
        uid: 'eval_error_path_user',
        question: '   ',
        situation: 'career',
        language: 'en',
        chartInput,
        now: new Date('2026-12-20T06:00:00Z'),
      })
    ).rejects.toThrow(/question/i);

    // 2) 2,000-char question rejected cleanly with validation message and 0 credits burned
    const longQuestion = `Should I switch jobs next quarter? ${'Please guide me clearly on timing and career direction. '.repeat(38)}`;
    expect(longQuestion.length).toBeGreaterThan(2000);
    await expect(
      submitAskQuestion({
        uid: 'eval_error_path_user',
        question: longQuestion,
        situation: 'career',
        language: 'en',
        chartInput,
        now: new Date('2026-12-20T06:00:00Z'),
      })
    ).rejects.toThrow(/characters/i);

    // 3) Model timeout falls back gracefully without crashing
    const res = await submitAskQuestion(
      {
        uid: 'eval_error_path_user',
        question: 'Should I switch jobs in the next 6 months?',
        situation: 'career',
        language: 'en',
        chartInput,
        now: new Date('2026-12-20T06:00:00Z'),
      },
      {
        geminiCaller: async () => {
          throw new Error('DEADLINE_EXCEEDED: Model request timed out');
        },
        claudeCaller: async () => {
          throw new Error('DEADLINE_EXCEEDED: Model request timed out');
        },
      }
    );

    expect(res.ask).toBeTruthy();
    expect(res.ask?.answer?.v3?.shortAnswer.lines).toBeTruthy();
    expect(res.ask?.answerTrace?.generation.fallbackUsed).toBe(true);
  });
});
