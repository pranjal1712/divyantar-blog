import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {
  formatHumanDateRange,
  formatHumanMonthYear,
  replaceRawIsoDatesInText,
} from '../src/lib/dateFormat.ts';

const ROOT = process.cwd();

describe('Human-readable date formatting (no raw YYYY-MM-DD in UI)', () => {
  it('formats single ISO dates and timestamps into "Mon YYYY"', () => {
    expect(formatHumanMonthYear('2027-05-25')).toBe('May 2027');
    expect(formatHumanMonthYear('2021-01-01')).toBe('Jan 2021');
    expect(formatHumanMonthYear('2035-12-31T10:30:00.000Z')).toBe('Dec 2035');
    expect(formatHumanMonthYear('2028-09')).toBe('Sep 2028');
    expect(formatHumanMonthYear('2027-05-25', {approx: true})).toBe('~May 2027');
    expect(formatHumanMonthYear('')).toBe('');
    expect(formatHumanMonthYear(null, {fallback: '—'})).toBe('—');
  });

  it('formats two-arg and combined ISO ranges as "May 2021 - May 2027"', () => {
    expect(formatHumanDateRange('2021-05-25', '2027-05-25')).toBe('May 2021 - May 2027');
    expect(formatHumanDateRange('2021-05-25 - 2027-05-25')).toBe('May 2021 - May 2027');
    expect(formatHumanDateRange('2021-05-25 – 2027-05-25')).toBe('May 2021 - May 2027');
    expect(formatHumanDateRange('2027-05-25 to 2037-05-25')).toBe('May 2027 - May 2037');
    expect(formatHumanDateRange('2027-05-25')).toBe('May 2027');
    expect(formatHumanDateRange('2021-05-25', '2027-05-25', {approx: true})).toBe(
      '~May 2021 - ~May 2027'
    );
  });

  it('replaces embedded raw YYYY-MM-DD substrings inside prose text', () => {
    expect(replaceRawIsoDatesInText('Active from 2021-05-25 until 2027-05-25 in career')).toBe(
      'Active from May 2021 until May 2027 in career'
    );
    expect(replaceRawIsoDatesInText('No dates here')).toBe('No dates here');
  });

  it('never leaves raw YYYY-MM-DD dates when formatting typical Mahadasha/Antardasha pairs', () => {
    const samples: Array<[string, string, string]> = [
      ['2021-05-25', '2027-05-25', 'May 2021 - May 2027'],
      ['2027-05-25', '2037-05-25', 'May 2027 - May 2037'],
      ['2025-11-10', '2026-11-10', 'Nov 2025 - Nov 2026'],
    ];
    for (const [start, end, expected] of samples) {
      const formatted = formatHumanDateRange(start, end);
      expect(formatted).toBe(expected);
      expect(formatted).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    }
  });
});

describe('Disha & app tabs responsive layout, hidden chip scrollbars, and 3-col dasha grid', () => {
  it('defines centered tablet (720px) and desktop (1100px, 2-col Disha) layouts in src/index.css', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');

    expect(css).toContain('.dv-page-shell');
    expect(css).toContain('.dv-page-shell--wide');
    expect(css).toContain('max-width: 720px');
    expect(css).toContain('max-width: 1100px');
    expect(css).toContain('@media (min-width: 1024px)');
    expect(css).toContain('.dv-disha-grid');
    expect(css).toContain('.dv-disha-col-left');
    expect(css).toContain('.dv-disha-col-right');
    expect(css).toContain('.dv-disha-full');
    expect(css).toContain('.dv-home-grid');
    expect(css).toContain('.dv-reports-hub-grid');
    expect(css).toContain('.dv-you-two-col');
    expect(css).toContain('.dv-guide-grid');
  });

  it('hides native scrollbars on chip rails, adds snap scrolling + edge fade on mobile, and wraps on desktop', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');

    expect(css).toContain('.dv-chip-rail');
    expect(css).toContain('scrollbar-width: none');
    expect(css).toContain('.dv-chip-rail::-webkit-scrollbar');
    expect(css).toContain('scroll-snap-type: x proximity');
    expect(css).toContain('mask-image: linear-gradient');
    expect(css).toContain('flex-wrap: wrap');
  });

  it('defines a 3-column dasha grid with stacked narrow-phone fallback and tabular-nums dates', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');

    expect(css).toContain('.dv-dasha-list');
    expect(css).toContain('.dv-dasha-row');
    expect(css).toContain('.dv-dasha-planet');
    expect(css).toContain('.dv-dasha-label');
    expect(css).toContain('.dv-dasha-dates');
    expect(css).toContain('font-variant-numeric: tabular-nums');
    expect(css).toContain('@media (max-width: 519.98px)');
  });

  it('uses centered wide shells, .dv-chip-rail, and human-readable dasha timelines across Disha and all app tabs', () => {
    const planSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/PlanTab.tsx'), 'utf8');
    const dishaSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/compass/Disha90DayTimeline.tsx'),
      'utf8'
    );
    const homeSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/HomeTab.tsx'), 'utf8');
    const askSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/AskTab.tsx'), 'utf8');
    const reportsSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/tabs/ReportsTab.tsx'),
      'utf8'
    );
    const youSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/ServicesTab.tsx'), 'utf8');
    const guideSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/GuideTab.tsx'), 'utf8');
    const birthChartSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/overlays/BirthChartOverlay.tsx'),
      'utf8'
    );
    const moneyRoomSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/v2/MoneyRoomOverlay.tsx'),
      'utf8'
    );

    // PlanTab must NOT trap Disha in the legacy 2-col `.sec` grid
    expect(planSrc).toContain('dv-page-shell dv-page-shell--wide');
    expect(planSrc).toContain('dv-disha-stack');
    expect(planSrc).not.toContain('<div className="sec">');

    // Disha90DayTimeline uses 2-col desktop grid, hidden-scrollbar chip rails, 3-col dasha grid, and human date formatting
    expect(dishaSrc).toContain('dv-disha-grid');
    expect(dishaSrc).toContain('dv-chip-rail');
    expect(dishaSrc).toContain('dv-dasha-list');
    expect(dishaSrc).toContain('dv-dasha-row');
    expect(dishaSrc).toContain('formatHumanDateRange');
    expect(dishaSrc).toContain('formatHumanMonthYear');
    expect(dishaSrc).not.toMatch(/\{dashaSummary\.mahaStartDate\}\s*[–-]\s*\{dashaSummary\.mahaEndDate\}/);
    expect(dishaSrc).not.toMatch(/\{up\.startDate\}\s*[–-]\s*\{up\.endDate\}/);

    // BirthChartOverlay also uses 3-col dasha grid + human date formatting
    expect(birthChartSrc).toContain('dv-dasha-list');
    expect(birthChartSrc).toContain('dv-dasha-row');
    expect(birthChartSrc).toContain('formatHumanDateRange');
    expect(birthChartSrc).toContain('formatHumanMonthYear');

    // Other primary app tabs also use centered responsive shells + hidden-scrollbar chip rails
    expect(homeSrc).toContain('dv-page-shell dv-page-shell--wide');
    expect(homeSrc).toContain('dv-home-grid');
    expect(homeSrc).toContain('dv-chip-rail');
    expect(askSrc).toContain('dv-chip-rail');
    expect(reportsSrc).toContain('dv-page-shell dv-page-shell--wide');
    expect(reportsSrc).toContain('dv-reports-hub-grid');
    expect(reportsSrc).toContain('dv-chip-rail');
    expect(youSrc).toContain('dv-page-shell dv-page-shell--wide');
    expect(guideSrc).toContain('dv-page-shell dv-page-shell--wide');
    expect(moneyRoomSrc).toContain('dv-no-scrollbar');
  });
});
