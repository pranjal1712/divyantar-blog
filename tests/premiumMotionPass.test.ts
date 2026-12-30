import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {ASTRO_PLANET_CODES, ZODIAC_SIGNS} from '../src/components/public/AstroGlyphIcons.tsx';
import {
  clampDeviceTilt,
  createSafeShootingStar,
  OBSERVATORY_ORBITS,
  ObservatoryZodiacInstrument,
  PrecisionReadout,
  resolveTargetFps,
} from '../src/components/public/CosmicVisuals.tsx';
import {LiveSampleAnswerCard} from '../src/components/public/LiveSampleAnswerCard.tsx';
import {
  ChartGenerationLoader,
  extractChartPrecision,
} from '../src/components/screens/ChartGenerationLoader.tsx';
import {PublicAboutPage} from '../src/components/screens/PublicAboutPage.tsx';
import {PublicLandingPage} from '../src/components/screens/PublicLandingPage.tsx';
import {PublicPricingPage} from '../src/components/screens/PublicPricingPage.tsx';
import {PublicSamplePage} from '../src/components/screens/PublicSamplePage.tsx';
import type {ChartResult} from '../src/types/chart.ts';

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

describe('Premium Motion Pass — "astro meets science" observatory instruments', () => {
  it('1) Living Sky supports 3 depth layers, 60fps/30fps low-end cap, clamped device tilt, and safe-zone shooting stars', () => {
    // Low-end CPU (<= 4 cores) or Save-Data drops to 30fps; modern devices cap at 60fps
    expect(resolveTargetFps({hardwareConcurrency: 2})).toBe(30);
    expect(resolveTargetFps({hardwareConcurrency: 4})).toBe(30);
    expect(resolveTargetFps({hardwareConcurrency: 8, connection: {saveData: true}})).toBe(30);
    expect(resolveTargetFps({hardwareConcurrency: 8, connection: {saveData: false}})).toBe(60);

    // Clamped deviceorientation tilt
    expect(clampDeviceTilt(65, 16)).toBe(16);
    expect(clampDeviceTilt(-45, 16)).toBe(-16);
    expect(clampDeviceTilt(null, 16)).toBe(0);

    // Shooting star trajectories stay outside central headline safe zone
    for (let i = 0; i < 20; i += 1) {
      const meteor = createSafeShootingStar(i / 20, ((i * 7) % 20) / 20);
      const startOutsideHeadline = meteor.x0 < 0.22 || meteor.x0 > 0.75 || meteor.y0 < 0.22;
      expect(startOutsideHeadline).toBe(true);
      expect(meteor.durationMs).toBeGreaterThan(500);
    }

    const landingHtml = renderToStaticMarkup(React.createElement(PublicLandingPage));
    expect(landingHtml).toContain('data-testid="living-sky-canvas"');
    expect(landingHtml).toContain('data-layers="3"');
    expect(landingHtml).toContain('data-parallax="true"');

    // Single rAF + visibilitychange + IntersectionObserver pause + deferred first-paint start
    const visualsSrc = readSource('src/components/public/CosmicVisuals.tsx');
    expect(visualsSrc).toContain('visibilitychange');
    expect(visualsSrc).toContain('deviceorientation');
    expect(visualsSrc).toContain('IntersectionObserver');
    expect(visualsSrc).toContain('resolveTargetFps');
  });

  it('2) Observatory Zodiac + Orbital Instrument renders inline SVG sign & planet icons (no Unicode U+2609-2653 text nodes), 72 ticks, 5 orbits, and 10s radar sweep', () => {
    const svgHtml = renderToStaticMarkup(React.createElement(ObservatoryZodiacInstrument));
    expect(svgHtml).toContain('data-testid="observatory-zodiac-instrument"');
    expect(svgHtml).toContain('data-testid="zodiac-bezel-ring"');
    expect(svgHtml).toContain('data-testid="observatory-orbits"');
    expect(svgHtml).toContain('data-testid="observatory-radar-sweep"');

    // All 12 zodiac signs rendered as inline SVG vector <g><path .../></g> icons
    expect(ZODIAC_SIGNS).toHaveLength(12);
    for (const sign of ZODIAC_SIGNS) {
      expect(svgHtml).toContain(`data-testid="zodiac-sign-icon-${sign}"`);
    }

    // All 5 orbital planets rendered as inline SVG vector icons
    for (const orbit of OBSERVATORY_ORBITS) {
      expect(svgHtml).toContain(`data-testid="orbit-planet-icon-${orbit.code}"`);
    }

    // Zero Unicode zodiac (U+2648-2653) or planet (U+2609-2647) characters anywhere in rendered output or source
    const unicodeAstroRe = /[\u2609-\u2653\u{1FA90}]/u;
    expect(svgHtml).not.toMatch(unicodeAstroRe);
    expect(renderToStaticMarkup(React.createElement(PublicLandingPage))).not.toMatch(unicodeAstroRe);
    expect(readSource('src/components/public/CosmicVisuals.tsx')).not.toMatch(unicodeAstroRe);
    expect(readSource('src/components/screens/ChartGenerationLoader.tsx')).not.toMatch(unicodeAstroRe);

    // 5 elliptical orbit paths with Moon fastest and Saturn slowest
    expect(OBSERVATORY_ORBITS).toHaveLength(5);
    expect(OBSERVATORY_ORBITS[0].code).toBe('Mo');
    expect(OBSERVATORY_ORBITS[OBSERVATORY_ORBITS.length - 1].code).toBe('Sa');
    expect(OBSERVATORY_ORBITS[0].periodSec).toBeLessThan(
      OBSERVATORY_ORBITS[OBSERVATORY_ORBITS.length - 1].periodSec
    );

    const ellipses = svgHtml.match(/<ellipse /g) ?? [];
    expect(ellipses.length).toBe(5);

    // Coordinate micro-labels near the instrument rim
    expect(svgHtml).toContain('000° · LAHIRI');
    expect(svgHtml).toContain('180° · ECLIPTIC');

    // 240s bezel rotation (1 rev / 4 min) and 10s radar sweep in CSS
    const css = readSource('src/index.css');
    expect(css).toContain('animation: dvWheelSpin 240s linear infinite');
    expect(css).toContain('animation: dvWheelSpin 10s linear infinite');
  });

  it('3) Precision monospaced readout renders sample coordinates cleanly and gold corner brackets frame the live sample card', () => {
    const readoutHtml = renderToStaticMarkup(React.createElement(PrecisionReadout));
    expect(readoutHtml).toContain('font-mono');
    expect(readoutHtml).toContain('tabular-nums');
    expect(readoutHtml).toContain('Asc 14°32′');
    expect(readoutHtml).toContain('Moon in Rohini');
    expect(readoutHtml).toContain('Dasha: Jupiter–Mercury');
    expect(readoutHtml).toContain('Sample');

    const landingHtml = renderToStaticMarkup(React.createElement(PublicLandingPage));
    expect(landingHtml).toContain('data-testid="hero-precision-readout"');
    expect(landingHtml).toContain('data-testid="live-sample-brackets"');
  });

  it('4) Timing chart comes alive with 12 progressive data points, vertical scan line, glowing best-window band, and viewport/tab pause', () => {
    const html = renderToStaticMarkup(
      React.createElement(LiveSampleAnswerCard, {now: new Date(2026, 11, 22)})
    );
    expect(html).toContain('data-testid="live-sample-brackets"');
    expect(html).toContain('data-testid="live-sample-best-band"');
    expect(html).toContain('data-testid="live-sample-scan-line"');
    expect(html).toContain('dv-best-band-pulse');
    expect(html).toContain('dv-line-draw');

    for (let i = 0; i < 12; i += 1) {
      expect(html).toContain(`data-testid="live-sample-point-${i}"`);
    }

    const src = readSource('src/components/public/LiveSampleAnswerCard.tsx');
    expect(src).toContain('IntersectionObserver');
    expect(src).toContain('visibilitychange');
  });

  it('5) Micro-interactions include 6s button sheen, chip glow, cubic-bezier(0.2, 0.8, 0.2, 1) <=4deg tilt-in, and constellation tile connectors', () => {
    const landingHtml = renderToStaticMarkup(React.createElement(PublicLandingPage));
    expect(landingHtml).toContain('dv-btn-sheen');
    expect(landingHtml).toContain('dv-chip-glow');
    expect(landingHtml).toContain('data-testid="different-constellation-lines"');
    expect(landingHtml).toContain('dv-constellation-line');
    expect(landingHtml).toContain('dv-reveal-tilt');

    const aboutHtml = renderToStaticMarkup(React.createElement(PublicAboutPage));
    expect(aboutHtml).toContain('dv-btn-sheen');
    expect(aboutHtml).toContain('dv-reveal-tilt');

    const pricingHtml = renderToStaticMarkup(React.createElement(PublicPricingPage));
    expect(pricingHtml).toContain('dv-btn-sheen');
    expect(pricingHtml).toContain('dv-reveal-tilt');

    const sampleHtml = renderToStaticMarkup(React.createElement(PublicSamplePage));
    expect(sampleHtml).toContain('dv-btn-sheen');
    expect(sampleHtml).toContain('dv-reveal-tilt');

    const css = readSource('src/index.css');
    expect(css).toContain('cubic-bezier(0.2, 0.8, 0.2, 1)');
    expect(css).toContain('rotateX(3.5deg)');
    expect(css).toContain('dvBtnSheenSweep 6s');
    expect(css).toContain('.dv-anim-paused');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('6) ChartGenerationLoader reuses ObservatoryZodiacInstrument and resolves real Ascendant, Moon nakshatra, Dasha, and house positions', () => {
    const mockChart = {
      ascendant: {
        sign: 'Taurus',
        degreeInSign: 14.54,
        degreeFormatted: "14°32'",
      },
      moonNakshatra: {name: 'Rohini'},
      dasha: {
        currentMahadasha: {lord: 'Jupiter'},
        currentAntardasha: {lord: 'Mercury'},
      },
      planetList: [
        {code: 'Su', house: 10, siderealLongitude: 285},
        {code: 'Mo', house: 1, siderealLongitude: 46},
        {code: 'Ju', house: 5, siderealLongitude: 162},
        {code: 'Sa', house: 11, siderealLongitude: 318},
      ],
    } as unknown as ChartResult;

    const precision = extractChartPrecision(mockChart);
    expect(precision).toMatchObject({
      ascSign: 'Taurus',
      ascDeg: 14,
      ascMin: 32,
      moonNakshatra: 'Rohini',
      dashaLabel: 'Jupiter–Mercury',
      planetHouses: {Su: 10, Mo: 1, Ju: 5, Sa: 11},
    });

    const loaderHtml = renderToStaticMarkup(
      React.createElement(ChartGenerationLoader, {
        title: 'Reading your chart',
        subtitle: 'Just a quiet moment.',
        steps: ['Planets placed', 'Current period found', 'Your question matched'],
        completedCount: 2,
        language: 'en',
        chartPrecision: precision,
      })
    );

    expect(loaderHtml).toContain('data-testid="chart-gen-zodiac-instrument"');
    expect(loaderHtml).toContain('data-testid="chart-gen-precision-readout"');
    expect(loaderHtml).toContain('Asc Taurus 14°32′');
    expect(loaderHtml).toContain('Moon in Rohini');
    expect(loaderHtml).toContain('Dasha: Jupiter–Mercury');
    expect(loaderHtml).toContain('data-testid="chart-gen-planet-Su" data-house="10"');
    expect(loaderHtml).toContain('data-testid="chart-gen-planet-Mo" data-house="1"');
    for (const code of ASTRO_PLANET_CODES) {
      expect(loaderHtml).toContain(`data-testid="chart-gen-planet-icon-${code}"`);
    }
    expect(loaderHtml).not.toMatch(/[\u2609-\u2653\u{1FA90}]/u);
    expect(loaderHtml).not.toContain('Sample');

    const prepSrc = readSource('src/components/screens/PreparingScreen.tsx');
    expect(prepSrc).toContain('extractChartPrecision(state.chart)');
  });
});
