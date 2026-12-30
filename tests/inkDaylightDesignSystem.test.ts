import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {CANONICAL_PILLARS} from '../api/compass/pillars';
import {CLIENT_PILLARS} from '../src/lib/pillars';

const ROOT = process.cwd();

const EXPECTED_PIGMENTS: Record<string, string> = {
  dharma: '#2E4A7D',
  artha: '#C9962B',
  kama: '#B4535A',
  moksha: '#7C93A6',
  swasthya: '#C46A17',
};

describe('Phase 1b Visual Identity — Brand Palette Lock (Ink, Paper & Saffron, Zero Green)', () => {
  it('uses exact brand-locked pigment hexes across client and server pillar definitions (zero green)', () => {
    for (const [key, hex] of Object.entries(EXPECTED_PIGMENTS)) {
      const clientPillar = CLIENT_PILLARS.find((p) => p.key === key);
      const serverPillar = CANONICAL_PILLARS.find((p) => p.key === key);
      expect(clientPillar?.color).toBe(hex);
      expect(serverPillar?.color).toBe(hex);
    }
  });

  it('loads Noto Serif, Inter, and Devanagari fonts in index.html with Night-Sky theme-color', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(html).toContain('Noto+Serif');
    expect(html).toContain('Inter');
    expect(html).toContain('Devanagari');
    expect(html).toContain('content="#0B0C28"');
  });

  it('enforces approved Build A Night-Sky palette tokens, status colours, and reduced motion in src/index.css', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    expect(css).toContain('@custom-variant dark');
    expect(css).toContain('#0E1030');
    expect(css).toContain('#2C2F82');
    expect(css).toContain('#FBF5E6');
    expect(css).toContain('#F2A93B');
    expect(css).toContain('#4FCB8A');
    expect(css).toContain('#F0B44C');
    expect(css).toContain('#E5484D');
    expect(css).toContain('tabular-nums');
    expect(css).toContain('prefers-reduced-motion');
    // Zero spinning conic-gradient glow
    expect(css).not.toContain('conic-gradient');
  });

  it('uses crisp icon assets in public/icon.svg and Night-Sky orbiting emblem in SvgSprites.tsx', () => {
    const iconSvg = fs.readFileSync(path.join(ROOT, 'public/icon.svg'), 'utf8');
    const sprites = fs.readFileSync(path.join(ROOT, 'src/components/SvgSprites.tsx'), 'utf8');
    expect(iconSvg).toContain('<svg');
    expect(sprites).toContain('orbital rings');
    expect(sprites).toContain('#F2A93B');
  });

  it('removes zodiac wheel from BirthChartOverlay and avoids astro copy cliches across user screens', () => {
    const chartOverlay = fs.readFileSync(
      path.join(ROOT, 'src/components/overlays/BirthChartOverlay.tsx'),
      'utf8'
    );
    expect(chartOverlay).not.toMatch(/#14163f|#F2A93B|polarPoint/i);
    expect(chartOverlay).toContain('Planetary placements ledger');

    const welcome = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/WelcomeScreen.tsx'),
      'utf8'
    );
    expect(welcome).not.toMatch(/cosmic|universe|stars align|destiny/i);
  });

  it('exposes /design-system route in App.tsx and implements all signature Ink & Daylight primitives', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain("pathname === '/design-system'");

    const primitives = fs.readFileSync(
      path.join(ROOT, 'src/components/compass/InkDaylightPrimitives.tsx'),
      'utf8'
    );
    for (const componentName of [
      'SeasonRibbon',
      'SundialTodayLine',
      'PillarCompassRadar',
      'EditorialInsightCard',
      'GuideSignatureLine',
      'SanganeriEmptyState',
      'CompassShareCard',
    ]) {
      expect(primitives).toContain(`export const ${componentName}`);
    }
  });
});
