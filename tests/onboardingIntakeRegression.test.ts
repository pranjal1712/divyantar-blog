import fs from 'fs';
import path from 'path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  extractIntakeDateMeta,
  parseFlexibleIntakeDate,
} from '../api/onboarding/dateParser.ts';
import {
  getUserProfileAdmin,
  resetOnboardingMemoryForTest,
  saveConsentAdmin,
  saveLanguageAdmin,
  saveOnboardingIntakeAdmin,
  seedExistingUserForTest,
} from '../api/onboarding/service.ts';
import {
  listAllFunnelEvents,
  recordFunnelEvent,
  resetSurveysMemoryForTest,
} from '../api/surveys/service.ts';
import {validateProfileFields} from '../src/lib/validation.ts';
import type {FirestoreUserProfile} from '../src/types/divtara.ts';

const EXACT_ARTHA_INTAKE_INPUT = {
  name: 'Rohan Sharma',
  birthDate: '1992-08-14',
  birthTime: '07:45',
  timeConfidence: 'exact' as const,
  birthPlace: {
    city: 'Bengaluru',
    state: 'Karnataka',
    country: 'India',
    lat: 12.971599,
    lng: 77.594563,
    source: 'google_places' as const,
  },
  situation: 'money' as const,
  primaryFocus: 'artha' as const,
  secondaryFocus: 'dharma' as const,
  pillarRatings: {
    dharma: 3,
    artha: 2,
    kama: 4,
    moksha: 3,
    swasthya: 4,
  },
  unsettledNote: 'Need to grow income without burning out',
  contextAnswers: [2, 1, 0],
  note: 'Focusing on financial stability',
  intakeAnswers: {
    money_priority: 'Grow income',
    decision_deadline: 'May 2023',
    already_tried: 'Investment in US market',
    biggest_constraint: 'Time',
    outcome_90_days: 'Salary hike by 50%',
  },
  language: 'en' as const,
};

describe('P0 Live Bug Regression: Server-side Onboarding Intake & Free-Text Past Dates', () => {
  beforeEach(() => {
    resetOnboardingMemoryForTest();
    resetSurveysMemoryForTest();
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  it('parses free-text and past dates without ever rejecting (May 2023, DMY, free text)', () => {
    const refNow = new Date('2026-11-29T12:00:00.000Z');

    const may2023 = parseFlexibleIntakeDate('May 2023', refNow);
    expect(may2023).toEqual({
      raw: 'May 2023',
      parsedIso: '2023-05-01',
      precision: 'month',
      isPast: true,
    });

    const dmy = parseFlexibleIntakeDate('15/05/2023', refNow);
    expect(dmy).toEqual({
      raw: '15/05/2023',
      parsedIso: '2023-05-15',
      precision: 'day',
      isPast: true,
    });

    const futurePhrase = parseFlexibleIntakeDate('Down payment due in August 2027', refNow);
    expect(futurePhrase).toEqual({
      raw: 'Down payment due in August 2027',
      parsedIso: '2027-08-01',
      precision: 'month',
      isPast: false,
    });

    const freeText = parseFlexibleIntakeDate('After Q1 appraisal cycle', refNow);
    expect(freeText).toEqual({
      raw: 'After Q1 appraisal cycle',
      parsedIso: null,
      precision: 'free_text',
      isPast: null,
    });

    const extracted = extractIntakeDateMeta(EXACT_ARTHA_INTAKE_INPUT.intakeAnswers, refNow);
    expect(extracted.decision_deadline).toEqual({
      raw: 'May 2023',
      parsedIso: '2023-05-01',
      precision: 'month',
      isPast: true,
    });
  });

  it('succeeds for an EXISTING fixed-code onboarded user submitting exact Artha intake with past date May 2023 and preserves immutable fields', async () => {
    const existingUid = 'ph_existing_fixed_code_tester_001';
    const existingProfile: FirestoreUserProfile = {
      uid: existingUid,
      phone: '+919876543210',
      name: 'Rohan',
      birthDate: '1992-08-14',
      birthTime: '07:45',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        lat: 12.971599,
        lng: 77.594563,
        source: 'cities',
      },
      situation: 'career',
      primaryFocus: 'dharma',
      secondaryFocus: null,
      intakeByPillar: {
        dharma: {
          current_role: 'Engineering Manager, 7 yrs',
        },
      },
      language: 'en',
      cohort: 'beta-1',
      testerSince: '2026-04-01T10:00:00.000Z',
      consent: {
        isOver18: true,
        acceptedDataUse: true,
        policyVersion: '2026-04-dpdp-v1',
        acceptedAt: '2026-04-01T10:00:00.000Z',
      },
      onboardingCompleted: true,
      createdAt: '2026-04-01T10:00:00.000Z',
      updatedAt: '2026-04-15T10:00:00.000Z',
    };
    seedExistingUserForTest(existingUid, existingProfile);

    const res = await saveOnboardingIntakeAdmin({
      uid: existingUid,
      phoneFromToken: '+919876543210',
      input: EXACT_ARTHA_INTAKE_INPUT,
      now: new Date('2026-11-29T12:00:00.000Z'),
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // Immutable fields preserved untouched
    expect(res.profile.uid).toBe(existingUid);
    expect(res.profile.phone).toBe('+919876543210');
    expect(res.profile.cohort).toBe('beta-1');
    expect(res.profile.testerSince).toBe('2026-04-01T10:00:00.000Z');
    expect(res.profile.createdAt).toBe('2026-04-01T10:00:00.000Z');
    expect(res.profile.consent.acceptedAt).toBe('2026-04-01T10:00:00.000Z');

    // Exact Artha answers stored raw + parsed date metadata stored
    expect(res.profile.primaryFocus).toBe('artha');
    expect(res.profile.situation).toBe('money');
    expect(res.profile.birthPlace?.source).toBe('google_places');
    expect(res.profile.intakeAnswers?.decision_deadline).toBe('May 2023');
    expect(res.profile.intakeAnswers?.already_tried).toBe('Investment in US market');
    expect(res.profile.intakeAnswers?.biggest_constraint).toBe('Time');
    expect(res.profile.intakeAnswers?.outcome_90_days).toBe('Salary hike by 50%');
    expect(res.intakeDateMeta.decision_deadline).toEqual({
      raw: 'May 2023',
      parsedIso: '2023-05-01',
      precision: 'month',
      isPast: true,
    });

    // Previous pillar intake preserved alongside new Artha intake
    expect(res.profile.intakeByPillar?.dharma?.current_role).toBe('Engineering Manager, 7 yrs');
    expect(res.profile.intakeByPillar?.artha?.outcome_90_days).toBe('Salary hike by 50%');

    // PersonalContext rebuilt for Artha
    expect(res.personalContext.primaryFocus).toBe('artha');
    expect(res.personalContext.pillarRatings.artha).toBe(2);

    // Profile readable via Admin getter
    const loaded = await getUserProfileAdmin(existingUid);
    expect(loaded?.intakeAnswers?.decision_deadline).toBe('May 2023');
    expect(loaded?.intakeDateMeta?.decision_deadline?.parsedIso).toBe('2023-05-01');
  });

  it('succeeds for a BRAND-NEW user with no prior profile document and initializes cohort/consent cleanly', async () => {
    const newUid = 'ph_brand_new_artha_tester_002';

    const res = await saveOnboardingIntakeAdmin({
      uid: newUid,
      phoneFromToken: '+919811112222',
      input: EXACT_ARTHA_INTAKE_INPUT,
      now: new Date('2026-11-29T12:00:00.000Z'),
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.profile.uid).toBe(newUid);
    expect(res.profile.phone).toBe('+919811112222');
    expect(res.profile.onboardingCompleted).toBe(true);
    expect(res.profile.cohort).toBe('beta-1');
    expect(res.profile.testerSince).toBe('2026-11-29T12:00:00.000Z');
    expect(res.profile.consent.isOver18).toBe(true);
    expect(res.profile.consent.acceptedDataUse).toBe(true);
    expect(res.profile.intakeAnswers?.decision_deadline).toBe('May 2023');
    expect(res.profile.intakeAnswers?.already_tried).toBe('Investment in US market');
    expect(res.profile.intakeAnswers?.biggest_constraint).toBe('Time');
    expect(res.profile.intakeAnswers?.outcome_90_days).toBe('Salary hike by 50%');
    expect(res.intakeDateMeta.decision_deadline?.parsedIso).toBe('2023-05-01');
    expect(res.intakeDateMeta.decision_deadline?.isPast).toBe(true);
  });

  it('supports server-side consent and language saves without overwriting existing user fields', async () => {
    const uid = 'ph_consent_lang_tester_003';
    const consentRes = await saveConsentAdmin({
      uid,
      phoneFromToken: '+919822223333',
      language: 'hinglish',
      testingOpenReport: true,
      now: new Date('2026-11-29T10:00:00.000Z'),
    });
    expect(consentRes.ok).toBe(true);
    expect(consentRes.profile.cohort).toBe('beta-1');
    expect(consentRes.profile.language).toBe('hinglish');

    const langRes = await saveLanguageAdmin({
      uid,
      language: 'hi',
      now: new Date('2026-11-29T11:00:00.000Z'),
    });
    expect(langRes.ok).toBe(true);
    expect(langRes.language).toBe('hi');

    const loaded = await getUserProfileAdmin(uid);
    expect(loaded?.language).toBe('hi');
    expect(loaded?.cohort).toBe('beta-1');
  });

  it('returns specific real validation reasons (never generic errors) and logs zero-PII error analytics with errorCode', async () => {
    const badRes = await saveOnboardingIntakeAdmin({
      uid: 'ph_validation_check_004',
      phoneFromToken: '+919833334444',
      input: {
        ...EXACT_ARTHA_INTAKE_INPUT,
        name: '',
      },
    });
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) {
      expect(badRes.statusCode).toBe(400);
      expect(badRes.code).toBe('VALIDATION_ERROR');
      expect(badRes.error).toMatch(/name/i);
    }

    const futureDobRes = await saveOnboardingIntakeAdmin({
      uid: 'ph_validation_check_005',
      phoneFromToken: '+919833334444',
      input: {
        ...EXACT_ARTHA_INTAKE_INPUT,
        birthDate: '2099-05-01',
      },
    });
    expect(futureDobRes.ok).toBe(false);
    if (!futureDobRes.ok) {
      expect(futureDobRes.code).toBe('VALIDATION_ERROR');
      expect(futureDobRes.error).toMatch(/future|valid|date/i);
    }

    // Zero-PII error event logging
    const ev = await recordFunnelEvent({
      event: 'onboarding_save_failed',
      visitorKey: 'v_mobile_chrome_1',
      uid: 'ph_validation_check_004',
      errorCode: 'VALIDATION_ERROR',
      screen: 'intake',
      httpStatus: 400,
    });
    expect(ev.event).toBe('onboarding_save_failed');
    expect(ev.errorCode).toBe('VALIDATION_ERROR');
    expect(ev.screen).toBe('intake');
    expect(ev.httpStatus).toBe(400);

    const allEvents = await listAllFunnelEvents();
    expect(allEvents.some((e) => e.id === ev.id && e.errorCode === 'VALIDATION_ERROR')).toBe(true);
  });

  it('client validation accepts google_places birthPlace source and exact Artha answers', () => {
    const validated = validateProfileFields({
      name: EXACT_ARTHA_INTAKE_INPUT.name,
      birthDate: EXACT_ARTHA_INTAKE_INPUT.birthDate,
      birthTime: EXACT_ARTHA_INTAKE_INPUT.birthTime,
      timeConfidence: EXACT_ARTHA_INTAKE_INPUT.timeConfidence,
      birthPlace: EXACT_ARTHA_INTAKE_INPUT.birthPlace,
      situation: EXACT_ARTHA_INTAKE_INPUT.situation,
      primaryFocus: EXACT_ARTHA_INTAKE_INPUT.primaryFocus,
      secondaryFocus: EXACT_ARTHA_INTAKE_INPUT.secondaryFocus,
      pillarRatings: EXACT_ARTHA_INTAKE_INPUT.pillarRatings,
      unsettledNote: EXACT_ARTHA_INTAKE_INPUT.unsettledNote,
      contextAnswers: EXACT_ARTHA_INTAKE_INPUT.contextAnswers,
      note: EXACT_ARTHA_INTAKE_INPUT.note,
      intakeAnswers: EXACT_ARTHA_INTAKE_INPUT.intakeAnswers,
      language: EXACT_ARTHA_INTAKE_INPUT.language,
    });
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.birthPlace.source).toBe('google_places');
      expect(validated.data.intakeAnswers?.decision_deadline).toBe('May 2023');
    }
  });

  it('enforces static guardrails: no client /api/payments/config|items calls, no client users/{uid} writes in store, and real error surfacing on IntakeScreen', () => {
    const storeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/store/useAppStore.tsx'),
      'utf8'
    );
    const apiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/api.ts'), 'utf8');
    const intakeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/screens/IntakeScreen.tsx'),
      'utf8'
    );

    // No client calls to removed payment config/items endpoints
    expect(storeSrc).not.toMatch(/getPaymentItems|getPaymentsConfig|\/api\/payments\/(config|items)/);
    expect(apiSrc).not.toMatch(/\/api\/payments\/(config|items)/);

    // No direct client Firestore writes to users/{uid} in useAppStore
    expect(storeSrc).not.toMatch(/doc\(db,\s*['"]users['"]/);
    expect(storeSrc).not.toMatch(/saveOnboardingProfile|saveUserConsent|updateUserProfile/);

    // Store uses server-side onboarding endpoints & logs onboarding_save_failed
    expect(storeSrc).toContain('api.saveOnboardingIntake');
    expect(storeSrc).toContain('api.saveOnboardingConsent');
    expect(storeSrc).toContain('api.saveProfileUpdate');
    expect(storeSrc).toContain('api.saveUserLanguage');
    expect(storeSrc).toContain("event: 'onboarding_save_failed'");

    // IntakeScreen surfaces real error reason instead of hardcoded generic string
    expect(intakeSrc).not.toContain('Could not save your details right now. Please try again.');
  });
});
