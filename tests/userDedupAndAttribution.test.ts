import fs from 'node:fs';
import path from 'node:path';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  ATTRIBUTION_TTL_MS,
  detectInAppBrowserFromUserAgent,
  extractNormalizedUserAttribution,
  FIRST_TOUCH_COOKIE_NAME,
  LAST_TOUCH_COOKIE_NAME,
  META_UNTAGGED_CAMPAIGN,
  normalizeAcquisitionSource,
  parseAttributionCookieFromHeader,
  TRACKING_LIVE_AT_ISO,
  UNKNOWN_ACQUISITION_SOURCE,
} from '../config/sourceAttribution.ts';
import {
  captureLandingAttribution,
  getFirstAndLastTouchAttribution,
  getLandingAttribution,
  getLastTouchAttribution,
  resetLandingAttributionForTest,
} from '../src/lib/landingAttribution.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {
  clearFirebasePhoneVerifierForTests,
  exchangeFirebasePhoneIdToken,
  setFirebasePhoneVerifierForTests,
} from '../api/auth/firebasePhoneService.ts';
import {deriveStablePhoneUid, performFixedCodeLogin} from '../api/auth/fixedCode.ts';
import {
  getConsoleUserDetail,
  listConsoleUsers,
} from '../api/console/dataService.ts';
import {
  clearAnalyticsRollupCacheForTest,
  getConsoleAnalyticsDashboard,
} from '../api/console/analyticsRollup.ts';
import {analyzeUsersForDedupAndAttribution} from '../scripts/dryRunUserDedupAndAttribution.ts';

process.env.DIVTARA_TEST_DB = 'memory';

// ---------------------------------------------------------------------------
// 1. Classification Precedence & Campaign Fallbacks
// ---------------------------------------------------------------------------

describe('Attribution classification precedence & campaign labels', () => {
  it('follows strict precedence: utm -> fbclid/IG/FB UA -> gclid -> WhatsApp -> Google organic -> Other (<domain>) -> Direct', () => {
    // 1. UTM wins over referrer/click IDs
    expect(
      normalizeAcquisitionSource({
        utmSource: 'instagram',
        utmMedium: 'paid_social',
        fbclid: 'fb_123',
        referrerDomain: 'google.com',
      })
    ).toBe('Instagram ads');

    expect(
      normalizeAcquisitionSource({
        utmSource: 'facebook',
        utmMedium: 'cpc',
        referrerDomain: 'google.co.in',
      })
    ).toBe('Facebook/Meta ads');

    expect(
      normalizeAcquisitionSource({
        utmSource: 'google',
        utmMedium: 'cpc',
      })
    ).toBe('Google ads');

    // 2. fbclid or Instagram / Facebook in-app browser UA (Instagram, FBAN, FBAV, FB_IAB)
    expect(normalizeAcquisitionSource({fbclid: 'IwZXh0bgNhZW0CMTEA'})).toBe('Facebook/Meta ads');
    expect(
      normalizeAcquisitionSource(null, {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) Mobile/15E148 Instagram 320.0.0.15',
      })
    ).toBe('Instagram');
    expect(
      normalizeAcquisitionSource(null, {
        userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 [FBAN/FB4A;FBAV/450.0.0.0;]',
      })
    ).toBe('Facebook/Meta ads');
    expect(
      normalizeAcquisitionSource(null, {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) AppleWebKit/605.1.15 FB_IAB/FB4A',
      })
    ).toBe('Facebook/Meta ads');
    expect(detectInAppBrowserFromUserAgent('Mozilla/5.0 Mobile Instagram 300.0')).toBe('instagram');
    expect(detectInAppBrowserFromUserAgent('Mozilla/5.0 [FBAN/FB4A;FBAV/410]')).toBe('facebook');
    expect(detectInAppBrowserFromUserAgent('Mozilla/5.0 FB_IAB/FB4A')).toBe('facebook');

    // 3. gclid -> Google ads
    expect(normalizeAcquisitionSource({gclid: 'CjwKCAiA_999'})).toBe('Google ads');

    // 4. WhatsApp -> WhatsApp
    expect(normalizeAcquisitionSource({referrerDomain: 'l.whatsapp.com'})).toBe('WhatsApp');
    expect(normalizeAcquisitionSource({inAppBrowser: 'whatsapp'})).toBe('WhatsApp');

    // 5. Google referrer -> Google organic
    expect(normalizeAcquisitionSource({referrerDomain: 'www.google.co.in'})).toBe('Google organic');

    // 6. Other referrer -> Other (<domain>)
    expect(normalizeAcquisitionSource({referrerDomain: 'https://www.quora.com/topic/vedic'})).toBe(
      'Other (quora.com)'
    );
    expect(normalizeAcquisitionSource({referrerDomain: 'reddit.com'})).toBe('Other (reddit.com)');

    // 7. Nothing external -> Direct (when created on/after TRACKING_LIVE_AT_ISO)
    expect(
      normalizeAcquisitionSource(null, {createdAt: '2027-01-01T09:00:00.000Z'})
    ).toBe('Direct');
    expect(
      normalizeAcquisitionSource({landingPath: '/', referrerDomain: 'direct'})
    ).toBe('Direct');

    // Unknown (before tracking) ONLY for users created strictly before TRACKING_LIVE_AT_ISO
    expect(
      normalizeAcquisitionSource(null, {createdAt: '2026-12-30T18:29:59.000Z'})
    ).toBe(UNKNOWN_ACQUISITION_SOURCE);
    expect(
      normalizeAcquisitionSource(null, {createdAt: TRACKING_LIVE_AT_ISO})
    ).toBe('Direct');
  });

  it('shows utm_campaign when tagged, or Meta (campaign not tagged) when only fbclid exists', () => {
    const tagged = extractNormalizedUserAttribution({
      fbclid: 'IwAR_123',
      utmSource: 'facebook',
      utmMedium: 'cpc',
      utmCampaign: 'apr_career_retargeting',
      landingPath: '/career-astrology',
    });
    expect(tagged.source).toBe('Facebook/Meta ads');
    expect(tagged.campaign).toBe('apr_career_retargeting');
    expect(tagged.isPaid).toBe(true);

    const untaggedMeta = extractNormalizedUserAttribution({
      fbclid: 'IwAR_untagged_only',
      landingPath: '/',
    });
    expect(untaggedMeta.source).toBe('Facebook/Meta ads');
    expect(untaggedMeta.campaign).toBe(META_UNTAGGED_CAMPAIGN);
    expect(untaggedMeta.isPaid).toBe(true);

    const igWithFbclidNoCampaign = extractNormalizedUserAttribution({
      fbclid: 'IwAR_ig_click',
      inAppBrowser: 'instagram',
      landingPath: '/start',
    });
    expect(igWithFbclidNoCampaign.source).toBe('Instagram');
    expect(igWithFbclidNoCampaign.campaign).toBe(META_UNTAGGED_CAMPAIGN);
    expect(igWithFbclidNoCampaign.isPaid).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2. Client 90-Day First-Party Cookie + localStorage First/Last-Touch Capture
// ---------------------------------------------------------------------------

describe('Client 90-day first-party cookie + localStorage attribution persistence', () => {
  const createMockBrowserEnv = (opts: {
    url: string;
    referrer?: string;
    userAgent?: string;
    initialCookies?: string;
  }) => {
    const storageMap = new Map<string, string>();
    const cookieJar = new Map<string, string>();
    if (opts.initialCookies) {
      for (const pair of opts.initialCookies.split(';')) {
        const idx = pair.indexOf('=');
        if (idx > 0) {
          cookieJar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
        }
      }
    }
    const cookieWriteLog: string[] = [];

    const parsedUrl = new URL(opts.url);
    const mockLocalStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => void storageMap.set(k, String(v)),
      removeItem: (k: string) => void storageMap.delete(k),
      clear: () => storageMap.clear(),
    };

    const mockDocument = {
      referrer: opts.referrer ?? '',
      get cookie() {
        return Array.from(cookieJar.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join('; ');
      },
      set cookie(val: string) {
        cookieWriteLog.push(val);
        const firstPart = val.split(';')[0] ?? '';
        const eqIdx = firstPart.indexOf('=');
        if (eqIdx <= 0) return;
        const name = firstPart.slice(0, eqIdx).trim();
        const value = firstPart.slice(eqIdx + 1).trim();
        if (/Max-Age=0/i.test(val)) {
          cookieJar.delete(name);
        } else {
          cookieJar.set(name, value);
        }
      },
    };

    const mockWindow = {
      location: {
        pathname: parsedUrl.pathname,
        search: parsedUrl.search,
        hostname: parsedUrl.hostname,
        protocol: parsedUrl.protocol,
      },
      localStorage: mockLocalStorage,
    };

    vi.stubGlobal('window', mockWindow);
    vi.stubGlobal('document', mockDocument);
    vi.stubGlobal('navigator', {userAgent: opts.userAgent ?? 'Mozilla/5.0 (iPhone; Mobile)'});

    return {
      storageMap,
      cookieJar,
      cookieWriteLog,
      navigateTo(nextUrl: string, nextReferrer = '', nextUa?: string) {
        const u = new URL(nextUrl);
        mockWindow.location.pathname = u.pathname;
        mockWindow.location.search = u.search;
        mockWindow.location.hostname = u.hostname;
        mockDocument.referrer = nextReferrer;
        if (nextUa !== undefined) {
          vi.stubGlobal('navigator', {userAgent: nextUa});
        }
      },
    };
  };

  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('captures all UTM/click/in-app fields into 90-day first-party cookie + localStorage without overwriting first-touch, while updating last-touch', () => {
    const env = createMockBrowserEnv({
      url: 'https://divyantar.com/career-astrology?utm_source=instagram&utm_medium=paid_social&utm_campaign=ig_spring&utm_content=reel_1&utm_term=job_switch&fbclid=FB_FIRST_1',
      referrer: 'https://l.instagram.com/',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) Mobile Instagram 320.0',
    });

    resetLandingAttributionForTest();
    const first = captureLandingAttribution();

    expect(first.utmSource).toBe('instagram');
    expect(first.utmMedium).toBe('paid_social');
    expect(first.utmCampaign).toBe('ig_spring');
    expect(first.utmContent).toBe('reel_1');
    expect(first.utmTerm).toBe('job_switch');
    expect(first.fbclid).toBe('FB_FIRST_1');
    expect(first.inAppBrowser).toBe('instagram');
    expect(first.landingPath).toBe('/career-astrology');
    expect(first.referrerDomain).toBe('l.instagram.com');

    // Verify 90-day first-party cookie written with Max-Age=7776000 & SameSite=Lax
    expect(env.cookieJar.has(FIRST_TOUCH_COOKIE_NAME)).toBe(true);
    expect(env.cookieJar.has(LAST_TOUCH_COOKIE_NAME)).toBe(true);
    const ftCookieWrite = env.cookieWriteLog
      .filter((c) => c.startsWith(`${FIRST_TOUCH_COOKIE_NAME}=`))
      .pop();
    expect(ftCookieWrite).toContain('Max-Age=7776000');
    expect(ftCookieWrite).toContain('SameSite=Lax');
    expect(ftCookieWrite).toContain('Secure');

    // Simulate a later return visit from Google ads -> first-touch MUST stay Instagram, last-touch updates to Google ads
    env.navigateTo(
      'https://divyantar.com/start?utm_source=google&utm_medium=cpc&utm_campaign=brand_search&gclid=GCLID_SECOND',
      'https://www.google.com/',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
    );
    captureLandingAttribution();

    const pair = getFirstAndLastTouchAttribution();
    expect(pair.firstTouch.utmSource).toBe('instagram');
    expect(pair.firstTouch.utmCampaign).toBe('ig_spring');
    expect(pair.firstTouch.fbclid).toBe('FB_FIRST_1');

    expect(pair.lastTouch?.utmSource).toBe('google');
    expect(pair.lastTouch?.utmCampaign).toBe('brand_search');
    expect(pair.lastTouch?.gclid).toBe('GCLID_SECOND');

    // Simulate localStorage cleared before OTP login -> first-party cookie restores first-touch seamlessly!
    env.storageMap.clear();
    const recovered = getLandingAttribution();
    expect(recovered.utmSource).toBe('instagram');
    expect(recovered.utmCampaign).toBe('ig_spring');
    expect(recovered.fbclid).toBe('FB_FIRST_1');

    // Server cookie parser also parses the exact cookie header cleanly
    const serverParsed = parseAttributionCookieFromHeader(env.cookieJar.size ? document.cookie : '');
    expect(serverParsed?.utmSource).toBe('instagram');
    expect(serverParsed?.utmTerm).toBe('job_switch');
    expect(serverParsed?.inAppBrowser).toBe('instagram');

    // Expired (> 90 days) cookie is ignored
    const expiredDate = new Date(Date.now() - ATTRIBUTION_TTL_MS - 60_000).toISOString();
    const expiredCookieHeader = `${FIRST_TOUCH_COOKIE_NAME}=${encodeURIComponent(
      JSON.stringify({utmSource: 'instagram', capturedAt: expiredDate})
    )}`;
    expect(parseAttributionCookieFromHeader(expiredCookieHeader)).toBeNull();

    // Last-touch helper returns Google ads
    expect(getLastTouchAttribution()?.gclid).toBe('GCLID_SECOND');
    vi.unstubAllGlobals();
  });
});

// ---------------------------------------------------------------------------
// 3. OTP Login Deduplication & Server-Side Attribution Persistence
// ---------------------------------------------------------------------------

describe('OTP login attaches to existing phone record and persists first-touch + last-touch server-side', () => {
  beforeEach(() => {
    resetIsolatedTestDbForTest();
    clearFirebasePhoneVerifierForTests();
    clearAnalyticsRollupCacheForTest();
  });

  it('creates a single user doc using firebaseAuthUid on first OTP login and saves first-touch + last-touch from body or cookie/UA', async () => {
    setFirebasePhoneVerifierForTests(async () => ({
      uid: 'fb_uid_brand_new_1',
      phone_number: '+919876511111',
    }));

    const cookieVal = encodeURIComponent(
      JSON.stringify({
        utmSource: 'instagram',
        utmMedium: 'paid_social',
        utmCampaign: 'ig_april_launch',
        utmTerm: 'career_timing',
        fbclid: 'FB_COOKIE_999',
        landingPath: '/career-astrology',
        capturedAt: new Date().toISOString(),
      })
    );

    const res = await exchangeFirebasePhoneIdToken({
      idToken: 'fake-id-token',
      visitorKey: 'vis_new_1',
      cookieHeader: `${FIRST_TOUCH_COOKIE_NAME}=${cookieVal}`,
      userAgent: 'Mozilla/5.0 (iPhone) Mobile Instagram 320.0',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Uses Firebase Auth UID directly so no separate ph_<hash> twin is ever created!
    expect(res.uid).toBe('fb_uid_brand_new_1');
    expect(res.preservedExistingUser).toBe(false);

    const db = getAdminDb();
    const allUsers = await db.collection('users').get();
    expect(allUsers.docs).toHaveLength(1);

    const saved = allUsers.docs[0].data() as Record<string, unknown>;
    expect(saved.phone).toBe('+919876511111');
    expect(saved.visitorKey).toBe('vis_new_1');
    expect(typeof saved.createdAt).toBe('string');
    const ft = saved.firstTouchAttribution as Record<string, unknown>;
    expect(ft.utmSource).toBe('instagram');
    expect(ft.utmCampaign).toBe('ig_april_launch');
    expect(ft.utmTerm).toBe('career_timing');
    expect(ft.fbclid).toBe('FB_COOKIE_999');
    expect(ft.inAppBrowser).toBe('instagram');
    expect(saved.attribution).toEqual(ft);
  });

  it('attaches repeat OTP login to existing record for that phone instead of creating a second doc, never overwriting first-touch', async () => {
    const db = getAdminDb();
    const legacyUid = deriveStablePhoneUid('+919876522222');

    await db.collection('users').doc(legacyUid).set({
      uid: legacyUid,
      phone: '+919876522222',
      name: 'Riya Kapoor',
      onboardingCompleted: true,
      createdAt: '2026-04-16T08:00:00.000Z',
      firstTouchAttribution: {
        utmSource: 'instagram',
        utmCampaign: 'first_ig_campaign',
        landingPath: '/',
      },
      attribution: {
        utmSource: 'instagram',
        utmCampaign: 'first_ig_campaign',
        landingPath: '/',
      },
    });

    // User logs in again later from a NEW Firebase Auth UID via Google ads
    setFirebasePhoneVerifierForTests(async () => ({
      uid: 'fb_uid_different_session_99',
      phone_number: '+919876522222',
    }));

    const res = await exchangeFirebasePhoneIdToken({
      idToken: 'fake-id-token-2',
      firstTouch: {
        utmSource: 'google',
        utmMedium: 'cpc',
        utmCampaign: 'second_google_campaign',
        gclid: 'GCLID_LATER',
        landingPath: '/pricing',
      },
      lastTouch: {
        utmSource: 'google',
        utmMedium: 'cpc',
        utmCampaign: 'second_google_campaign',
        gclid: 'GCLID_LATER',
        landingPath: '/pricing',
      },
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.uid).toBe(legacyUid);
    expect(res.preservedExistingUser).toBe(true);

    // Still ONLY 1 document in users collection!
    const allUsers = await db.collection('users').get();
    expect(allUsers.docs).toHaveLength(1);
    expect(allUsers.docs[0].id).toBe(legacyUid);

    const data = allUsers.docs[0].data() as Record<string, unknown>;
    // First-touch preserved untouched
    expect((data.firstTouchAttribution as Record<string, unknown>).utmCampaign).toBe(
      'first_ig_campaign'
    );
    expect((data.attribution as Record<string, unknown>).utmCampaign).toBe('first_ig_campaign');
    // Last-touch updated separately
    expect((data.lastTouchAttribution as Record<string, unknown>).utmCampaign).toBe(
      'second_google_campaign'
    );
    expect((data.lastTouchAttribution as Record<string, unknown>).gclid).toBe('GCLID_LATER');
  });

  it('attaches fixed-code login to existing Firebase Auth UID doc for the same phone without creating a duplicate', async () => {
    const db = getAdminDb();
    await db.collection('users').doc('existing_fb_uid_77').set({
      uid: 'existing_fb_uid_77',
      phone: '+919876533333',
      name: 'Existing User',
      onboardingCompleted: true,
      createdAt: '2026-04-17T08:00:00.000Z',
    });

    const res = await performFixedCodeLogin(
      {
        phone: '+919876533333',
        code: '424242',
        clientIp: '127.0.0.1',
        firstTouch: {fbclid: 'FB_FIXED_1', landingPath: '/start'},
      },
      {
        authMode: 'fixed_code',
        expectedCode: '424242',
      }
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.uid).toBe('existing_fb_uid_77');

    const allUsers = await db.collection('users').get();
    expect(allUsers.docs).toHaveLength(1);
    const saved = allUsers.docs[0].data() as Record<string, unknown>;
    expect((saved.firstTouchAttribution as Record<string, unknown>).fbclid).toBe('FB_FIXED_1');
  });
});

// ---------------------------------------------------------------------------
// 4. Console Read-Side Phone Grouping (Users Table, Detail, Analytics Dashboard)
//    with ZERO Writes to Production User Records
// ---------------------------------------------------------------------------

describe('Console read-side phone grouping (zero mutations to Firestore user docs)', () => {
  beforeEach(() => {
    resetIsolatedTestDbForTest();
    clearAnalyticsRollupCacheForTest();
  });

  it('merges duplicate phone docs into 1 row on read in Users table, User Detail, and Dashboard without modifying Firestore', async () => {
    const db = getAdminDb();
    const nowIso = new Date().toISOString();
    const earlierTodayIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();

    // Person A has TWO duplicate docs with the SAME phone (+919876544444):
    // Doc 1: old stub ph_... doc (0 questions, no attribution, only lastPhoneLoginAt)
    await db.collection('users').doc('ph_stub_twin_a').set({
      phone: '+919876544444',
      firebaseAuthUid: 'fb_real_twin_a',
      lastPhoneLoginAt: earlierTodayIso,
    });
    // Doc 2: real Firebase Auth UID doc (Instagram attribution + 2 questions + ₹199 purchase)
    await db.collection('users').doc('fb_real_twin_a').set({
      uid: 'fb_real_twin_a',
      phone: '+919876544444',
      name: 'Ananya Sen',
      birthDate: '1994-06-10',
      birthTime: '11:20',
      birthPlace: 'Kolkata',
      language: 'en',
      onboardingCompleted: true,
      createdAt: nowIso,
      lastActiveAt: nowIso,
      attribution: {
        utmSource: 'instagram',
        utmCampaign: 'ig_marriage_test',
        landingPath: '/marriage-astrology',
      },
    });
    await db.collection('asks').doc('ask_a1').set({
      id: 'ask_a1',
      uid: 'fb_real_twin_a',
      question: 'When will marriage timing improve?',
      rulesArea: 'marriage',
      language: 'en',
      createdAt: nowIso,
    });
    await db.collection('asks').doc('ask_a2').set({
      id: 'ask_a2',
      uid: 'ph_stub_twin_a',
      question: 'Follow up question on twin doc',
      rulesArea: 'career',
      language: 'en',
      createdAt: nowIso,
    });
    await db.collection('purchases').doc('pur_a1').set({
      purchaseId: 'pur_a1',
      uid: 'fb_real_twin_a',
      productId: 'pack_3',
      amountInr: 199,
      status: 'paid',
      kind: 'one_time',
      createdAt: nowIso,
      paidAt: nowIso,
    });

    // Person B: Facebook/Meta click with ONLY fbclid (no utm_campaign) -> Campaign must show 'Meta (campaign not tagged)'
    await db.collection('users').doc('u_meta_untagged').set({
      uid: 'u_meta_untagged',
      phone: '+919876555555',
      name: 'Dev Patel',
      createdAt: nowIso,
      lastActiveAt: nowIso,
      attribution: {
        fbclid: 'IwAR_only_fbclid_999',
        landingPath: '/start',
      },
    });

    // Person C: Brand-new post-tracking user with NO attribution -> must show 'Direct', NOT 'Unknown (before tracking)'
    await db.collection('users').doc('u_post_direct').set({
      uid: 'u_post_direct',
      phone: '+919876566666',
      name: 'Kabir Shah',
      createdAt: nowIso,
      lastActiveAt: nowIso,
    });

    // Person D: Pre-tracking user (before TRACKING_LIVE_AT_ISO) with NO attribution -> 'Unknown (before tracking)'
    await db.collection('users').doc('u_pre_tracking').set({
      uid: 'u_pre_tracking',
      phone: '+919876577777',
      name: 'Old User',
      createdAt: '2026-03-01T10:00:00.000Z',
      lastActiveAt: '2026-03-01T10:00:00.000Z',
    });

    // 1. Console Users table groups 5 raw docs -> 4 unique people!
    const usersRes = await listConsoleUsers({role: 'owner'});
    expect(usersRes.items).toHaveLength(4);

    const rowA = usersRes.items.find((r) => r.phone === '+919876544444')!;
    expect(rowA).toBeDefined();
    expect(rowA.uid).toBe('fb_real_twin_a');
    expect(rowA.name).toBe('Ananya Sen');
    expect(rowA.source).toBe('Instagram');
    expect(rowA.campaign).toBe('ig_marriage_test');
    expect(rowA.questionsCount).toBe(2); // summed across BOTH sibling docs!
    expect(rowA.purchasesCount).toBe(1);
    expect(rowA.revenueInr).toBe(199);

    const rowB = usersRes.items.find((r) => r.uid === 'u_meta_untagged')!;
    expect(rowB.source).toBe('Facebook/Meta ads');
    expect(rowB.campaign).toBe(META_UNTAGGED_CAMPAIGN);

    const rowC = usersRes.items.find((r) => r.uid === 'u_post_direct')!;
    expect(rowC.source).toBe('Direct');

    const rowD = usersRes.items.find((r) => r.uid === 'u_pre_tracking')!;
    expect(rowD.source).toBe(UNKNOWN_ACQUISITION_SOURCE);

    // 2. Console User Detail on EITHER twin UID returns combined profile + both asks + best attribution
    const detailFromStub = await getConsoleUserDetail({uid: 'ph_stub_twin_a', role: 'owner'});
    expect(detailFromStub).not.toBeNull();
    expect(detailFromStub!.profile.name).toBe('Ananya Sen');
    expect(detailFromStub!.profile.source).toBe('Instagram');
    expect(detailFromStub!.asks).toHaveLength(2);
    expect(detailFromStub!.profile.revenueInr).toBe(199);

    // 3. Analytics Dashboard counts 3 new users today (A counted ONCE, B, C — NOT 4!)
    const dashboard = await getConsoleAnalyticsDashboard({preset: 'today', db});
    expect(dashboard.kpis.newUsers.current).toBe(3);
    const igSource = dashboard.acquisitionBySource.find((s) => s.source === 'Instagram');
    expect(igSource?.signups).toBe(1);
    expect(igSource?.revenueInr).toBe(199);
    const metaSource = dashboard.acquisitionBySource.find((s) => s.source === 'Facebook/Meta ads');
    expect(metaSource?.signups).toBe(1);
    const directSource = dashboard.acquisitionBySource.find((s) => s.source === 'Direct');
    expect(directSource?.signups).toBe(1);
    expect(
      dashboard.acquisitionBySource.find((s) => s.source === UNKNOWN_ACQUISITION_SOURCE)
    ).toBeUndefined();

    // 4. Verify ZERO Firestore user records were deleted or modified!
    const rawSnap = await db.collection('users').get();
    expect(rawSnap.docs).toHaveLength(5);
    expect(rawSnap.docs.map((d) => d.id).sort()).toEqual([
      'fb_real_twin_a',
      'ph_stub_twin_a',
      'u_meta_untagged',
      'u_post_direct',
      'u_pre_tracking',
    ]);
  });
});

// ---------------------------------------------------------------------------
// 5. Read-Only Dry-Run Script Accuracy & Safety Check
// ---------------------------------------------------------------------------

describe('Read-only dry-run script for duplicate phone merge and event recovery counts', () => {
  it('accurately counts duplicate records to merge and Unknown post-tracking users recoverable from stored events', () => {
    const report = analyzeUsersForDedupAndAttribution({
      trackingLiveAtIso: TRACKING_LIVE_AT_ISO,
      users: [
        // Phone 1: 2 docs (1 with Instagram, 1 stub without attribution) -> 1 record to merge, stub recoverable from sibling
        {
          id: 'ph_dup_1',
          data: {phone: '+919800000001', lastPhoneLoginAt: '2026-12-31T10:00:00.000Z'},
        },
        {
          id: 'fb_dup_1',
          data: {
            phone: '+919800000001',
            createdAt: '2026-12-31T10:01:00.000Z',
            attribution: {utmSource: 'instagram', utmCampaign: 'ig_reel'},
          },
        },
        // Phone 2: 3 docs (all lacking doc attribution, recoverable via analyticsEvents!) -> 2 records to merge
        {
          id: 'ph_dup_2',
          data: {phone: '+919800000002', createdAt: '2026-12-31T09:00:00.000Z'},
        },
        {
          id: 'fb_dup_2a',
          data: {phone: '+919800000002', createdAt: '2026-12-31T09:05:00.000Z'},
        },
        {
          id: 'fb_dup_2b',
          data: {phone: '+919800000002', createdAt: '2026-12-31T09:10:00.000Z'},
        },
        // Phone 3: Single post-tracking user without doc attribution, recoverable via visitorKey in analyticsEvents
        {
          id: 'u_single_recoverable',
          data: {
            phone: '+919800000003',
            visitorKey: 'vis_fb_click_3',
            createdAt: '2027-01-01T11:00:00.000Z',
          },
        },
        // Phone 4: Single post-tracking user with NO doc or event signal -> remains Direct
        {
          id: 'u_single_direct',
          data: {
            phone: '+919800000004',
            createdAt: '2027-01-01T12:00:00.000Z',
          },
        },
        // Phone 5: Pre-tracking user -> NOT counted in post-tracking unknown metrics
        {
          id: 'u_pre_tracking_old',
          data: {
            phone: '+919800000005',
            createdAt: '2026-12-20T12:00:00.000Z',
          },
        },
        // QA test user -> excluded
        {
          id: 'qa_test_ignored',
          data: {
            phone: '+919800000001',
            createdAt: '2027-01-01T12:00:00.000Z',
          },
        },
      ],
      analyticsEvents: [
        {
          id: 'ev_for_phone_2',
          data: {
            uid: 'fb_dup_2a',
            event: 'first_answer_shown',
            gclid: 'GCLID_PHONE_2',
            createdAt: '2026-12-31T09:06:00.000Z',
          },
        },
        {
          id: 'ev_for_phone_3_prelogin',
          data: {
            uid: null,
            visitorKey: 'vis_fb_click_3',
            event: 'page_visit',
            fbclid: 'FB_CLICK_3',
            createdAt: '2027-01-01T10:58:00.000Z',
          },
        },
      ],
    });

    expect(report.readOnly).toBe(true);
    expect(report.totalUserDocsScanned).toBe(9);
    expect(report.excludedQaTestDocs).toBe(1);
    expect(report.realUserDocsScanned).toBe(8);
    expect(report.uniquePeopleByPhone).toBe(5);
    expect(report.duplicatePhoneGroups).toBe(2);
    expect(report.totalDocsInDuplicateGroups).toBe(5);
    expect(report.duplicateRecordsToMerge).toBe(3); // (2-1) + (3-1)
    expect(report.uniquePeopleSinceTrackingLive).toBe(4);
    expect(report.unknownPeopleSinceTrackingLive).toBe(3); // Phones 2, 3, 4
    expect(report.unknownDocsRecoverableFromSiblingPhoneDoc).toBe(1); // ph_dup_1
    expect(report.unknownPeopleRecoverableFromStoredEvents).toBe(2); // Phones 2 & 3
    expect(report.unknownPeopleRemainingDirect).toBe(1); // Phone 4
    expect(report.recoveredSourcesBreakdown).toEqual({
      'Google ads': 1,
      'Facebook/Meta ads': 1,
    });
  });

  it('contains zero Firestore write/update/delete calls in scripts/dryRunUserDedupAndAttribution.ts', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/dryRunUserDedupAndAttribution.ts'),
      'utf8'
    );
    expect(src).not.toMatch(/\.doc\([^)]*\)\.(set|update|delete|create)\s*\(/);
    expect(src).not.toMatch(/\.collection\([^)]*\)\.add\s*\(/);
    expect(src).not.toMatch(/\.batch\s*\(\s*\)/);
    expect(src).not.toMatch(/\.runTransaction\s*\(/);
    expect(src).not.toMatch(/\.commit\s*\(/);
  });
});
