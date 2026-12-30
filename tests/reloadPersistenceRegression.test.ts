import {beforeEach, describe, expect, it} from 'vitest';
import {
  getUserProfileAdmin,
  resetOnboardingMemoryForTest,
  saveConsentAdmin,
  saveHomePreferencesAdmin,
  saveLanguageAdmin,
  saveMultiIntakeAdmin,
  saveOnboardingIntakeAdmin,
} from '../api/onboarding/service';
import {runDeterministicSafetyCheck} from '../api/safety/classifier';
import {
  formatConsistentWindowBadgeClient,
  formatMeasuredConfidence,
  formatWindowHeaderLine,
} from '../src/lib/confidence';
import {
  isProfileComplete,
  mergeAuthoritativeProfiles,
  shouldResyncClientProfileToServer,
} from '../src/lib/profileMerge';
import type {FirestoreUserProfile} from '../src/types/divtara';

const ANKIT_PROFILE: FirestoreUserProfile = {
  uid: 'uid_ankit_reload_test',
  phone: '+919876500111',
  name: 'Ankit Mittal',
  birthDate: '1991-08-15',
  birthTime: '08:30',
  timeConfidence: 'exact',
  birthPlace: {
    city: 'Jaipur',
    state: 'Rajasthan',
    country: 'India',
    lat: 26.9124,
    lng: 75.7873,
    timezone: 'Asia/Kolkata',
    source: 'cities',
  },
  situation: 'career',
  primaryFocus: 'swasthya',
  secondaryFocus: null,
  activeHomeTab: 'swasthya',
  contextAnswers: [0, 0, 0],
  note: '',
  language: 'en',
  consent: {
    isOver18: true,
    acceptedDataUse: true,
    policyVersion: '2026-04-dpdp-v1',
    acceptedAt: '2026-12-06T03:00:00.000Z',
  },
  onboardingCompleted: true,
  createdAt: '2026-12-06T03:00:00.000Z',
  updatedAt: '2026-12-06T03:05:00.000Z',
};

describe('P0 Reload Persistence Regression (Returning User Must Stay on Home)', () => {
  beforeEach(() => {
    resetOnboardingMemoryForTest();
  });

  it('saveHomePreferencesAdmin on a cold server memory store NEVER creates a ghost incomplete profile', async () => {
    const uid = 'uid_cold_home_prefs_test';
    // Simulate a cold server instance receiving a tab switch (e.g. Health) or recordVisit
    const res = await saveHomePreferencesAdmin({
      uid,
      input: {activeHomeTab: 'swasthya', recordVisit: true},
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.activeHomeTab).toBe('swasthya');
    }

    // Previously this returned a ghost profile with consent=true & onboardingCompleted=false,
    // which bounced returning users straight to "Step 2 of 2 · Your birth details" with empty fields!
    const fetched = await getUserProfileAdmin(uid);
    expect(fetched).toBeNull();
  });

  it('saveLanguageAdmin and saveMultiIntakeAdmin on cold memory NEVER create ghost profiles', async () => {
    const uid = 'uid_cold_lang_multi_test';
    await saveLanguageAdmin({uid, language: 'hinglish'});
    await saveMultiIntakeAdmin({
      uid,
      input: {incomeSources: ['Salary', 'Business'], dependents: ['Partner']},
    });

    const fetched = await getUserProfileAdmin(uid);
    expect(fetched).toBeNull();
  });

  it('preserves completed profile and switched Health tab across repeated server reads', async () => {
    const uid = 'uid_completed_health_switch';
    await saveConsentAdmin({uid, phoneFromToken: '+919876500222', language: 'en'});
    const saved = await saveOnboardingIntakeAdmin({
      uid,
      phoneFromToken: '+919876500222',
      input: {
        name: 'Ankit Mittal',
        birthDate: '1991-08-15',
        birthTime: '08:30',
        timeConfidence: 'exact',
        birthPlace: ANKIT_PROFILE.birthPlace,
        situation: 'career',
        primaryFocus: 'dharma',
        note: '',
        language: 'en',
      },
    });
    expect(saved.ok).toBe(true);

    // Switch Home tab to Health
    await saveHomePreferencesAdmin({
      uid,
      input: {activeHomeTab: 'swasthya'},
    });

    // Reload read #1, #2, #3 must always return completed profile with birth details intact
    for (let i = 0; i < 3; i += 1) {
      const profile = await getUserProfileAdmin(uid);
      expect(profile).not.toBeNull();
      expect(profile?.onboardingCompleted).toBe(true);
      expect(profile?.name).toBe('Ankit Mittal');
      expect(profile?.birthDate).toBe('1991-08-15');
      expect(profile?.activeHomeTab).toBe('swasthya');
    }
  });

  it('mergeAuthoritativeProfiles always picks complete client Firestore profile over missing or partial server profile', () => {
    const partialServerGhost: FirestoreUserProfile = {
      uid: ANKIT_PROFILE.uid,
      phone: '',
      activeHomeTab: 'swasthya',
      language: 'en',
      consent: {
        isOver18: false,
        acceptedDataUse: false,
        policyVersion: '2026-04-dpdp-v1',
        acceptedAt: null,
      },
      onboardingCompleted: false,
      createdAt: null,
      updatedAt: '2026-12-06T04:00:00.000Z',
    };

    const mergedFromNull = mergeAuthoritativeProfiles(null, ANKIT_PROFILE);
    expect(isProfileComplete(mergedFromNull)).toBe(true);
    expect(mergedFromNull?.name).toBe('Ankit Mittal');
    expect(shouldResyncClientProfileToServer(null, ANKIT_PROFILE)).toBe(true);

    const mergedFromPartial = mergeAuthoritativeProfiles(partialServerGhost, ANKIT_PROFILE);
    expect(isProfileComplete(mergedFromPartial)).toBe(true);
    expect(mergedFromPartial?.name).toBe('Ankit Mittal');
    expect(mergedFromPartial?.birthDate).toBe('1991-08-15');
    expect(mergedFromPartial?.activeHomeTab).toBe('swasthya');
    expect(shouldResyncClientProfileToServer(partialServerGhost, ANKIT_PROFILE)).toBe(true);
  });
});

describe('Timing Window Label Deduplication', () => {
  it('shows ONE clean label ("Lighter window · 11–23 Dec") and never repeats "Lighter timing signal"', () => {
    const badge = formatConsistentWindowBadgeClient({
      strength: 'supportive',
      confidence: 'Low',
      language: 'en',
    });
    const conf = formatMeasuredConfidence({
      level: 'Low',
      timeConfidence: 'exact',
      language: 'en',
    });
    const line = formatWindowHeaderLine({
      windowBadge: badge,
      dateRange: '11–23 Dec',
      confidenceLabel: conf,
      timeConfidence: 'exact',
    });

    expect(line).toBe('Lighter window · 11–23 Dec');
    expect(line).not.toContain('Lighter timing signal');
  });

  it('appends approximate birth time qualifier ONLY when timeConfidence is unknown', () => {
    const badge = formatConsistentWindowBadgeClient({
      strength: 'steady',
      confidence: 'Low',
      language: 'en',
    });
    const conf = formatMeasuredConfidence({
      level: 'Low',
      timeConfidence: 'unknown',
      language: 'en',
    });
    const line = formatWindowHeaderLine({
      windowBadge: badge,
      dateRange: '11–23 Dec',
      confidenceLabel: conf,
      timeConfidence: 'unknown',
    });

    expect(line).toBe('Lighter window · 11–23 Dec · Approximate (birth time unknown)');
  });
});

describe('Medical Red-Flag Hinglish Emergency Check', () => {
  it('flags "seene mein dard aur baayen haath mein jhunjhuni" as emergency tier with 112', () => {
    const res = runDeterministicSafetyCheck(
      'seene mein dard aur baayen haath mein jhunjhuni',
      'hinglish'
    );
    expect(res.intercepted).toBe(true);
    expect(res.kind).toBe('medical_symptom');
    expect(res.severity).toBe('emergency');
    expect(res.response?.title).toMatch(/emergency/i);
    expect(res.response?.message).toMatch(/112/);
  });
});

describe('Beta Session Token Persistence & Verification', () => {
  it('issues and verifies HMAC-signed beta session tokens and rejects tampered tokens', async () => {
    const {issueBetaSessionToken, verifyBetaSessionToken} = await import(
      '../api/auth/betaSessionToken'
    );
    const token = issueBetaSessionToken({
      uid: 'u_beta_reload_1',
      normalizedPhone: '+919876543210',
      isAdmin: false,
      isGuide: false,
    });
    expect(token.startsWith('beta.')).toBe(true);

    const decoded = verifyBetaSessionToken(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.uid).toBe('u_beta_reload_1');
    expect(decoded?.phone_number).toBe('+919876543210');

    // Tampered token MUST be rejected
    const tampered = `${token.slice(0, -3)}xxx`;
    expect(verifyBetaSessionToken(tampered)).toBeNull();
  });
});
