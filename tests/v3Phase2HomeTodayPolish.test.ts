import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {AppStoreProvider} from '../src/store/useAppStore';
import {HomeTab} from '../src/components/tabs/HomeTab';
import {
  CLOCK_TIME_REGEX,
  HOME_TODAY_TIMINGS_STORAGE_KEY,
  buildHomeAvoidLine,
  buildHomeDoAction,
  buildTodayTimingsDetails,
  containsClockTime,
  getDefaultBestWindowForStatus,
  getDefaultRahuKaalForDate,
  readHomeTodayTimingsOpen,
  resolveSafeTodayTimings,
  sanitizePlainLineNoClockTimes,
  timeRangeToPlainPartOfDay,
  writeHomeTodayTimingsOpen,
} from '../src/lib/homeTodayHelpers';
import {
  computeDailyPanchangWindows,
  intervalsOverlap,
  parseIntervalString,
  type CityLocation,
} from '../src/lib/panchangTimings';
import {computeChart} from '../api/chart/engine';
import {buildChartDayStrip} from '../api/family/service';
import {computeMuhuratAssessment} from '../api/ask/vedicExtrasEngine';
import {resolveBestDayThisWeekIst, resolveFutureSlotForFocus} from '../api/timing/futureIst';
import type {PillarKey} from '../src/types/compass';
import type {LanguageCode} from '../src/types/divtara';
import type {WindowStatusKey} from '../src/types/v2BuildB';

const readSrc = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&apos;|&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderHome(): string {
  return renderToString(
    React.createElement(AppStoreProvider, null, React.createElement(HomeTab))
  );
}

describe('Divyantar v3 — Home "Today for you" card polish', () => {
  it('1) No clock times appear outside the folded Today’s timings row on Home, and folded row is closed by default + persists choice', () => {
    const html = renderHome();
    const visibleText = stripHtmlTags(html);

    // Folded toggle is present and closed by default; panel is NOT rendered until tapped
    expect(html).toContain('data-testid="home-today-timings-toggle"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('data-testid="home-today-timings-panel"');

    // Zero clock times anywhere on the default rendered Home screen
    expect(CLOCK_TIME_REGEX.test(visibleText), `Found unexpected clock time in Home text: ${visibleText}`).toBe(false);

    // Every weekday Rahu kaal maps to a plain Avoid line with ZERO clock times
    const rahuSamples = [
      '04:30 PM – 06:00 PM',
      '07:30 AM – 09:00 AM',
      '03:00 PM – 04:30 PM',
      '12:00 PM – 01:30 PM',
      '01:30 PM – 03:00 PM',
      '10:30 AM – 12:00 PM',
      '09:00 AM – 10:30 AM',
    ];
    for (const lang of ['en', 'hi', 'hinglish'] as LanguageCode[]) {
      for (const rk of rahuSamples) {
        const avoid = buildHomeAvoidLine(rk, lang);
        expect(containsClockTime(avoid), `Avoid line leaked clock time (${lang}): ${avoid}`).toBe(false);
        expect(avoid.length).toBeGreaterThan(15);
      }
    }

    // Specific example check: Friday Rahu kaal (10:30 AM – 12:00 PM) -> "Avoid starting big commitments in the late morning."
    expect(buildHomeAvoidLine('10:30 AM – 12:00 PM', 'en')).toBe(
      'Avoid starting big commitments in the late morning.'
    );

    // Sanitizer removes accidental server-supplied clock times from By-area / headline text
    const sanitized = sanitizePlainLineNoClockTimes(
      'Avoid major commitments during Rahu kaal (10:30 AM – 12:00 PM).',
      'en'
    );
    expect(containsClockTime(sanitized)).toBe(false);
    expect(sanitized).toContain('late morning');

    // Exact clock times DO exist inside the folded panel details when opened
    const timings = buildTodayTimingsDetails({
      rahuKaal: '10:30 AM – 12:00 PM',
      bestSlot: '04:00 PM – 05:30 PM',
      status: 'good',
      dashaName: 'Jupiter–Venus',
      language: 'en',
    });
    expect(timings.rahuRange).toBe('10:30 AM – 12:00 PM');
    expect(timings.rahuExplanation.toLowerCase()).toContain('traditionally inauspicious');
    expect(timings.bestRange).toBe('04:00 PM – 05:30 PM');
    expect(timings.bestExplanation.length).toBeGreaterThan(20);

    // Persistence of open/closed choice in localStorage (defaults to false)
    const store = new Map<string, string>();
    const prevWindow = (globalThis as {window?: unknown}).window;
    (globalThis as {window?: unknown}).window = {
      localStorage: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    };
    try {
      expect(readHomeTodayTimingsOpen()).toBe(false);
      writeHomeTodayTimingsOpen(true);
      expect(store.get(HOME_TODAY_TIMINGS_STORAGE_KEY)).toBe('true');
      expect(readHomeTodayTimingsOpen()).toBe(true);
      writeHomeTodayTimingsOpen(false);
      expect(readHomeTodayTimingsOpen()).toBe(false);
    } finally {
      (globalThis as {window?: unknown}).window = prevWindow;
    }
  });

  it('2) The Do text is never identical to any By-area line and always includes a short plain reason with zero clock times', () => {
    const sampleByAreaByLang: Record<LanguageCode, string[]> = {
      en: [
        'Warm tone lands well; listen first before deciding.',
        'Focus on one concrete work deliverable over scattered tasks.',
        'Check numbers twice and keep money terms written.',
        'Protect meal and sleep timings to keep energy steady.',
        'Have one warm, honest conversation or plan quality time together.',
      ],
      hi: [
        'सहज संवाद अच्छा रहेगा; निर्णय से पहले पूरी बात सुनें।',
        'बिखरे काम छोड़कर एक मुख्य कार्य पर ध्यान दें।',
        'आँकड़े दोबारा जाँचें और पैसों की शर्तें लिखकर रखें।',
        'भोजन और नींद का समय स्थिर रखें, ऊर्जा संतुलित रहेगी।',
      ],
      hinglish: [
        'Warm baat achhi rahegi; faisle se pehle poori baat sunein.',
        'Ek main kaam par focus rakhein, bikhre tasks chhodein.',
        'Numbers dobara check karein aur shartein likh kar rakhein.',
        'Khaane aur neend ka time pakka rakhein, energy stable rahegi.',
      ],
    };

    for (const lang of ['en', 'hi', 'hinglish'] as LanguageCode[]) {
      for (const status of ['good', 'prepare', 'careful'] as WindowStatusKey[]) {
        const bestSlot = getDefaultBestWindowForStatus(status, new Date('2026-12-19T06:00:00Z'));
        const res = buildHomeDoAction({
          status,
          byAreaLines: sampleByAreaByLang[lang],
          bestSlot,
          dashaName: 'Venus–Mercury',
          language: lang,
        });

        expect(res.action.length).toBeGreaterThan(15);
        expect(res.reason.length).toBeGreaterThan(15);
        expect(containsClockTime(res.action)).toBe(false);
        expect(containsClockTime(res.reason)).toBe(false);

        for (const areaLine of sampleByAreaByLang[lang]) {
          expect(res.action.trim().toLowerCase()).not.toBe(areaLine.trim().toLowerCase());
        }
      }
    }

    // Also verify directly on rendered HomeTab HTML
    const html = renderHome();
    const doMatch = html.match(/data-testid="home-today-do-text"[^>]*>([\s\S]*?)<\/span>/);
    const reasonMatch = html.match(/data-testid="home-today-do-reason"[^>]*>([\s\S]*?)<\/div>/);
    expect(doMatch).toBeTruthy();
    expect(reasonMatch).toBeTruthy();

    const renderedDo = stripHtmlTags(doMatch![1]);
    const renderedReason = stripHtmlTags(reasonMatch![1]);
    expect(renderedDo.length).toBeGreaterThan(15);
    expect(renderedReason.length).toBeGreaterThan(15);
    expect(containsClockTime(renderedDo)).toBe(false);
    expect(containsClockTime(renderedReason)).toBe(false);

    const areaMatches = [...html.matchAll(/data-testid="home-today-area-(?:dharma|artha|kama|swasthya)"[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/g)];
    expect(areaMatches.length).toBe(4);
    for (const m of areaMatches) {
      const areaLine = stripHtmlTags(m[2]);
      expect(areaLine.length).toBeGreaterThan(5);
      expect(containsClockTime(areaLine)).toBe(false);
      expect(renderedDo.toLowerCase()).not.toBe(areaLine.toLowerCase());
    }
  });

  it('3) Zero price text or pricing offer pills on Home (Plans stays reachable via You and after an answer)', () => {
    const homeHtml = renderHome();
    const homeVisible = stripHtmlTags(homeHtml);
    const homeSrc = readSrc('src/components/tabs/HomeTab.tsx');

    // No ₹ symbol or plan price strings in rendered Home or HomeTab source
    expect(homeVisible).not.toContain('₹');
    expect(homeVisible).not.toMatch(/\b(?:99|199|299|399|499|599)\b/);
    expect(homeHtml).not.toContain('home-3-sawaal-badge');
    expect(homeHtml).not.toContain('home-plus-nudge-card');
    expect(homeSrc).not.toContain('₹');
    expect(homeSrc).not.toContain('home-3-sawaal-badge');
    expect(homeSrc).not.toContain('home-plus-nudge-card');

    // Home still shows "N questions left"
    expect(homeHtml).toContain('data-testid="home-credits-left"');

    // Plans remains reachable from You -> Plan & questions and after an answer in AskTab
    const youSrc = readSrc('src/components/tabs/ServicesTab.tsx');
    expect(youSrc).toContain("openOverlay('plans')");
    const askSrc = readSrc('src/components/tabs/AskTab.tsx');
    expect(askSrc).toContain("openOverlay('plans')");
  });

  it('4) Language consistency for all new Home Today strings in EN, HI, and Hinglish', () => {
    const devanagariRegex = /[\u0900-\u097F]/;
    const rahu = getDefaultRahuKaalForDate(new Date('2026-12-18T06:00:00Z')); // Fri 10:30 AM – 12:00 PM
    const best = getDefaultBestWindowForStatus('prepare', new Date('2026-12-18T06:00:00Z'));

    // EN: zero Devanagari, exact English labels
    const enTimings = buildTodayTimingsDetails({
      rahuKaal: rahu,
      bestSlot: best,
      status: 'prepare',
      dashaName: 'Jupiter–Saturn',
      language: 'en',
    });
    const enAvoid = buildHomeAvoidLine(rahu, 'en');
    const enDo = buildHomeDoAction({
      status: 'prepare',
      byAreaLines: [],
      bestSlot: best,
      dashaName: 'Jupiter–Saturn',
      language: 'en',
    });
    expect(enTimings.toggleLabel).toBe("Today's timings");
    expect(enTimings.rahuLabel).toBe('Rahu kaal');
    expect(enTimings.bestLabel).toBe('Best window');
    expect(devanagariRegex.test(JSON.stringify({enTimings, enAvoid, enDo}))).toBe(false);

    // HI: Devanagari script throughout for all new labels and lines
    const hiTimings = buildTodayTimingsDetails({
      rahuKaal: rahu,
      bestSlot: best,
      status: 'prepare',
      dashaName: 'Jupiter–Saturn',
      language: 'hi',
    });
    const hiAvoid = buildHomeAvoidLine(rahu, 'hi');
    const hiDo = buildHomeDoAction({
      status: 'prepare',
      byAreaLines: [],
      bestSlot: best,
      dashaName: 'Jupiter–Saturn',
      language: 'hi',
    });
    expect(devanagariRegex.test(hiTimings.toggleLabel)).toBe(true);
    expect(devanagariRegex.test(hiTimings.rahuLabel)).toBe(true);
    expect(devanagariRegex.test(hiTimings.rahuExplanation)).toBe(true);
    expect(devanagariRegex.test(hiTimings.bestLabel)).toBe(true);
    expect(devanagariRegex.test(hiTimings.bestExplanation)).toBe(true);
    expect(devanagariRegex.test(hiAvoid)).toBe(true);
    expect(devanagariRegex.test(hiDo.action)).toBe(true);
    expect(devanagariRegex.test(hiDo.reason)).toBe(true);
    expect(devanagariRegex.test(timeRangeToPlainPartOfDay(rahu, 'hi'))).toBe(true);

    // Hinglish: Roman script with zero Devanagari
    const hlTimings = buildTodayTimingsDetails({
      rahuKaal: rahu,
      bestSlot: best,
      status: 'prepare',
      dashaName: 'Jupiter–Saturn',
      language: 'hinglish',
    });
    const hlAvoid = buildHomeAvoidLine(rahu, 'hinglish');
    const hlDo = buildHomeDoAction({
      status: 'prepare',
      byAreaLines: [],
      bestSlot: best,
      dashaName: 'Jupiter–Saturn',
      language: 'hinglish',
    });
    expect(hlTimings.toggleLabel).toBe('Aaj ke timings');
    expect(hlTimings.rahuLabel).toBe('Rahu kaal');
    expect(hlTimings.bestLabel).toBe('Best window');
    expect(devanagariRegex.test(JSON.stringify({hlTimings, hlAvoid, hlDo}))).toBe(false);
    expect(hlAvoid.toLowerCase()).toContain('bachein');
  });

  it('5) Overlapping or same-part-of-day Best window & Rahu kaal: Do drops time phrase, never contradicts Avoid, and Today’s timings still shows both exact ranges', () => {
    // Saturday bug case: Rahu kaal 09:00 AM – 10:30 AM (mid-morning) & Best window 10:00 AM – 11:30 AM (mid-morning, overlapping)
    const rahu = '09:00 AM – 10:30 AM';
    const bestOverlapping = '10:00 AM – 11:30 AM';

    for (const lang of ['en', 'hi', 'hinglish'] as LanguageCode[]) {
      const avoid = buildHomeAvoidLine(rahu, lang);
      const rahuPart = timeRangeToPlainPartOfDay(rahu, lang);
      expect(avoid.toLowerCase()).toContain(rahuPart.toLowerCase());

      for (const status of ['good', 'prepare', 'careful'] as WindowStatusKey[]) {
        const doRes = buildHomeDoAction({
          status,
          byAreaLines: [],
          bestSlot: bestOverlapping,
          rahuKaal: rahu,
          dashaName: 'Jupiter–Venus',
          language: lang,
        });
        expect(doRes.action.toLowerCase()).not.toContain(rahuPart.toLowerCase());
        expect(doRes.reason.toLowerCase()).not.toContain(rahuPart.toLowerCase());
        expect(doRes.action.length).toBeGreaterThan(15);
        expect(doRes.reason.length).toBeGreaterThan(15);
      }

      // Today's timings folded row STILL shows both exact clock ranges
      const timings = buildTodayTimingsDetails({
        rahuKaal: rahu,
        bestSlot: bestOverlapping,
        status: 'good',
        dashaName: 'Jupiter–Venus',
        language: lang,
      });
      expect(timings.rahuRange).toBe(rahu);
      expect(timings.bestRange).toBe(bestOverlapping);
    }

    // Overlapping windows with DIFFERENT part-of-day labels:
    // Rahu kaal 08:00 AM – 09:30 AM ("early morning") vs Best window 09:00 AM – 10:30 AM ("mid-morning")
    expect(timeRangeToPlainPartOfDay('08:00 AM – 09:30 AM', 'en')).toBe('early morning');
    expect(timeRangeToPlainPartOfDay('09:00 AM – 10:30 AM', 'en')).toBe('mid-morning');
    const overlapDifferentLabel = buildHomeDoAction({
      status: 'good',
      byAreaLines: [],
      bestSlot: '09:00 AM – 10:30 AM',
      rahuKaal: '08:00 AM – 09:30 AM',
      language: 'en',
    });
    expect(overlapDifferentLabel.action.toLowerCase()).not.toContain('mid-morning');
    expect(overlapDifferentLabel.action.toLowerCase()).not.toContain('early morning');
    expect(overlapDifferentLabel.reason.toLowerCase()).not.toContain('mid-morning');

    // Non-overlapping windows that map to the SAME part-of-day label ("mid-morning")
    const sameLabelNonOverlap = buildHomeDoAction({
      status: 'prepare',
      byAreaLines: [],
      bestSlot: '09:45 AM – 10:15 AM',
      rahuKaal: '09:00 AM – 09:30 AM',
      language: 'en',
    });
    expect(sameLabelNonOverlap.action.toLowerCase()).not.toContain('mid-morning');
    expect(sameLabelNonOverlap.reason.toLowerCase()).not.toContain('mid-morning');

    // Non-overlapping distinct windows (Rahu kaal 10:30 AM – 12:00 PM late morning, Best window 04:00 PM – 05:30 PM late afternoon)
    // -> Do uses Best window's part of day ("late afternoon") while Avoid uses Rahu kaal's ("late morning")
    const distinctDo = buildHomeDoAction({
      status: 'good',
      byAreaLines: [],
      bestSlot: '04:00 PM – 05:30 PM',
      rahuKaal: '10:30 AM – 12:00 PM',
      language: 'en',
    });
    const distinctAvoid = buildHomeAvoidLine('10:30 AM – 12:00 PM', 'en');
    expect(distinctDo.action.toLowerCase()).toContain('late afternoon');
    expect(distinctAvoid.toLowerCase()).toContain('late morning');
    expect(distinctDo.action.toLowerCase()).not.toContain('late morning');

    // Rendered HomeTab check: rendered Do and Avoid must never name the same part-of-day phrase
    const html = renderHome();
    const doMatch = html.match(/data-testid="home-today-do-text"[^>]*>([\s\S]*?)<\/span>/);
    const avoidMatch = html.match(/data-testid="home-today-avoid-text"[^>]*>([\s\S]*?)<\/span>/);
    expect(doMatch).toBeTruthy();
    expect(avoidMatch).toBeTruthy();
    const renderedDo = stripHtmlTags(doMatch![1]).toLowerCase();
    const renderedAvoid = stripHtmlTags(avoidMatch![1]).toLowerCase();
    const partLabels = [
      'early morning',
      'mid-morning',
      'late morning',
      'midday',
      'early afternoon',
      'late afternoon',
      'early evening',
      'evening',
    ];
    for (const label of partLabels) {
      if (renderedAvoid.includes(label)) {
        expect(renderedDo).not.toContain(label);
      }
    }
  });

  it('6) 7 weekdays × 3 cities: Best window ∩ Rahu kaal (and Yamaganda/Gulika) = empty, and Do part-of-day comes from the corrected Best window', () => {
    const cities: CityLocation[] = [
      {name: 'New Delhi', lat: 28.6139, lng: 77.209, tzOffsetMinutes: 330},
      {name: 'Mumbai', lat: 19.076, lng: 72.8777, tzOffsetMinutes: 330},
      {name: 'Kolkata', lat: 22.5726, lng: 88.3639, tzOffsetMinutes: 330},
    ];

    // 7 consecutive weekdays: Sun 2026-12-13 .. Sat 2026-12-19 (06:00 UTC = 11:30 IST)
    const weekDates = Array.from({length: 7}, (_, idx) => new Date(Date.UTC(2026, 11, 13 + idx, 6, 0, 0)));
    const statuses: WindowStatusKey[] = ['good', 'prepare', 'careful'];

    for (const city of cities) {
      for (const dt of weekDates) {
        const panchang = computeDailyPanchangWindows(dt, city);
        const rahuPartEn = timeRangeToPlainPartOfDay(panchang.rahuKaalLabel, 'en');

        for (const status of statuses) {
          const safe = resolveSafeTodayTimings({
            status,
            now: dt,
            location: city,
          });
          const bestIv = parseIntervalString(safe.bestSlot);
          const rahuIv = parseIntervalString(safe.rahuKaal);
          expect(bestIv, `Failed to parse bestSlot "${safe.bestSlot}"`).toBeTruthy();
          expect(rahuIv, `Failed to parse rahuKaal "${safe.rahuKaal}"`).toBeTruthy();

          // Hard invariant: Best window ∩ Rahu kaal = empty (and disjoint from Yamaganda & Gulika)
          expect(
            intervalsOverlap(bestIv!, rahuIv!),
            `${city.name} ${panchang.dateLocal} (${status}): best ${safe.bestSlot} overlapped Rahu ${safe.rahuKaal}`
          ).toBe(false);
          expect(
            intervalsOverlap(bestIv!, panchang.yamaganda),
            `${city.name} ${panchang.dateLocal} (${status}): best ${safe.bestSlot} overlapped Yamaganda ${panchang.yamagandaLabel}`
          ).toBe(false);
          expect(
            intervalsOverlap(bestIv!, panchang.gulika),
            `${city.name} ${panchang.dateLocal} (${status}): best ${safe.bestSlot} overlapped Gulika ${panchang.gulikaLabel}`
          ).toBe(false);

          // Do's part-of-day comes from the corrected Best window and never contradicts Avoid
          const bestPartEn = timeRangeToPlainPartOfDay(safe.bestSlot, 'en');
          const doRes = buildHomeDoAction({
            status,
            byAreaLines: [],
            bestSlot: safe.bestSlot,
            rahuKaal: safe.rahuKaal,
            dashaName: 'Jupiter–Venus',
            language: 'en',
          });
          const avoidLine = buildHomeAvoidLine(safe.rahuKaal, 'en');
          expect(avoidLine.toLowerCase()).toContain(rahuPartEn.toLowerCase());
          expect(bestPartEn.toLowerCase()).not.toBe(rahuPartEn.toLowerCase());
          expect(doRes.action.toLowerCase()).toContain(bestPartEn.toLowerCase());
          expect(doRes.action.toLowerCase()).not.toContain(rahuPartEn.toLowerCase());
        }
      }
    }

    // Specific Saturday bug regression: Rahu 09:00–10:30 AM & naive Best 10:00–11:30 AM -> shifted cleanly outside Rahu kaal
    const sat = new Date('2026-12-19T06:00:00Z');
    const satSafe = resolveSafeTodayTimings({
      status: 'good',
      rahuKaal: '09:00 AM – 10:30 AM',
      bestSlot: '10:00 AM – 11:30 AM',
      now: sat,
    });
    const satBestIv = parseIntervalString(satSafe.bestSlot)!;
    const satRahuIv = parseIntervalString(satSafe.rahuKaal)!;
    expect(intervalsOverlap(satBestIv, satRahuIv)).toBe(false);
    expect(satSafe.bestSlot).toBe('10:30 AM – 12:00 PM');

    const satDo = buildHomeDoAction({
      status: 'good',
      byAreaLines: [],
      bestSlot: satSafe.bestSlot,
      rahuKaal: satSafe.rahuKaal,
      dashaName: 'Jupiter–Venus',
      language: 'en',
    });
    const satTimings = buildTodayTimingsDetails({
      rahuKaal: satSafe.rahuKaal,
      bestSlot: satSafe.bestSlot,
      status: 'good',
      dashaName: 'Jupiter–Venus',
      language: 'en',
    });
    expect(satDo.action.toLowerCase()).toContain('late morning');
    expect(satDo.action.toLowerCase()).not.toContain('mid-morning');
    expect(satTimings.bestRange).toBe('10:30 AM – 12:00 PM');
    expect(satTimings.bestExplanation).toContain('Jupiter–Venus');
  });

  it('7) Disha, Daily Report strip, and Ask timing/muhurat answers never overlap Rahu kaal across 7 weekdays × 3 cities', () => {
    const cities = [
      {name: 'New Delhi', lat: 28.6139, lng: 77.209},
      {name: 'Mumbai', lat: 19.076, lng: 72.8777},
      {name: 'Kolkata', lat: 22.5726, lng: 88.3639},
    ];
    const startSat = new Date(Date.UTC(2026, 11, 13, 3, 0, 0)); // Sun 08:30 IST -> covers all 7 weekdays
    const pillars: PillarKey[] = ['kama', 'dharma', 'artha', 'moksha', 'swasthya'];

    for (const city of cities) {
      const chart = computeChart({
        birthDate: '1992-08-15',
        birthTime: '09:30',
        lat: city.lat,
        lng: city.lng,
        timeConfidence: 'exact',
      });

      // Disha + Daily Report + Ask homeTimingTruth strip (7 days)
      for (const area of pillars) {
        const strip = buildChartDayStrip({
          chart,
          area,
          days: 7,
          language: 'en',
          startDate: startSat,
        });
        expect(strip.length).toBe(7);
        for (const cell of strip) {
          const dayDt = new Date(`${cell.dateIst}T06:30:00Z`);
          const panchang = computeDailyPanchangWindows(dayDt, {...city, tzOffsetMinutes: 330});
          const bestIv = parseIntervalString(cell.bestSlot);
          expect(bestIv).toBeTruthy();
          expect(
            intervalsOverlap(bestIv!, panchang.rahuKaal),
            `Disha/Daily strip ${city.name} ${cell.dateIst} ${area}: ${cell.bestSlot} overlapped Rahu ${panchang.rahuKaalLabel}`
          ).toBe(false);
          expect(intervalsOverlap(bestIv!, panchang.yamaganda)).toBe(false);
          expect(intervalsOverlap(bestIv!, panchang.gulika)).toBe(false);
        }
      }

      // Ask timing answers: resolveFutureSlotForFocus & resolveBestDayThisWeekIst across all 7 weekdays
      for (let d = 0; d < 7; d++) {
        const dt = new Date(Date.UTC(2026, 11, 13 + d, 2, 0, 0)); // 07:30 IST each weekday
        const future = resolveFutureSlotForFocus({focus: 'dharma', chart, language: 'en', now: dt});
        const futureDayDt = new Date(`${future.dateIst}T06:30:00Z`);
        const futurePanchang = computeDailyPanchangWindows(futureDayDt, {...city, tzOffsetMinutes: 330});
        const futureIv = parseIntervalString(future.hourRange);
        expect(futureIv).toBeTruthy();
        expect(intervalsOverlap(futureIv!, futurePanchang.rahuKaal)).toBe(false);
        expect(intervalsOverlap(futureIv!, futurePanchang.yamaganda)).toBe(false);
        expect(intervalsOverlap(futureIv!, futurePanchang.gulika)).toBe(false);

        const weekBest = resolveBestDayThisWeekIst({focus: 'artha', chart, language: 'en', now: dt});
        const weekDayDt = new Date(`${weekBest.dateIst}T06:30:00Z`);
        const weekPanchang = computeDailyPanchangWindows(weekDayDt, {...city, tzOffsetMinutes: 330});
        const weekIv = parseIntervalString(weekBest.hourRange);
        expect(weekIv).toBeTruthy();
        expect(intervalsOverlap(weekIv!, weekPanchang.rahuKaal)).toBe(false);
        expect(intervalsOverlap(weekIv!, weekPanchang.yamaganda)).toBe(false);
        expect(intervalsOverlap(weekIv!, weekPanchang.gulika)).toBe(false);
      }

      // Ask Muhurat assessment: every recommended window avoids Rahu kaal, Yamaganda, and Gulika
      const muhurat = computeMuhuratAssessment({
        chart,
        question: 'What is a good muhurat to launch my business next month?',
        now: startSat,
      });
      expect(muhurat.options.length).toBeGreaterThanOrEqual(2);
      for (const opt of muhurat.options) {
        const optDt = new Date(`${opt.dateIst}T06:30:00Z`);
        const optPanchang = computeDailyPanchangWindows(optDt, {...city, tzOffsetMinutes: 330});
        const recIv = parseIntervalString(opt.recommendedWindow);
        const rkIv = parseIntervalString(opt.rahuKaalToAvoid);
        expect(recIv).toBeTruthy();
        expect(rkIv).toBeTruthy();
        expect(intervalsOverlap(recIv!, rkIv!)).toBe(false);
        expect(intervalsOverlap(recIv!, optPanchang.yamaganda)).toBe(false);
        expect(intervalsOverlap(recIv!, optPanchang.gulika)).toBe(false);
      }
    }
  });
});
