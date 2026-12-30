import type {ChartInput, ChartResult, DashaSummary} from '../../src/types/chart.ts';
import type {AstroProviderName, AyanamsaName} from '../../src/types/compass.ts';
import type {BirthPlace} from '../../src/types/divtara.ts';
import {computeChart, validateChartInput} from '../chart/engine.ts';
import {getLaunchFlag} from '../config/launchDefaults.ts';
import {searchPlacesServer} from '../places.ts';

export interface PanchangDailyLine {
  dateIst: string;
  moonSign: string;
  birthStarName: string;
  taraQuality: 'supportive' | 'neutral' | 'cautious';
  cautiousMoonDay: boolean;
  summaryLine: string;
}

export interface NatalChartProviderOutput {
  provider: AstroProviderName;
  ayanamsa: AyanamsaName;
  chart: ChartResult;
}

export interface AstroProvider {
  readonly name: AstroProviderName;
  readonly ayanamsa: AyanamsaName;
  getNatalChart(
    input: ChartInput,
    options?: {includeTransits?: boolean}
  ): Promise<NatalChartProviderOutput>;
  getDasha(input: ChartInput): Promise<DashaSummary>;
  getTransitWindows(input: ChartInput): Promise<ChartResult['transits']>;
  getPanchang(input: ChartInput): Promise<PanchangDailyLine>;
  geocode(query: string): Promise<BirthPlace[]>;
}

const VALID_AYANAMSAS = new Set<AyanamsaName>(['Lahiri', 'Raman', 'KP', 'TrueChitra']);

export function resolveConfiguredAyanamsa(raw?: string): AyanamsaName {
  const val = (raw ?? getLaunchFlag('ASTRO_AYANAMSA')).trim();
  for (const candidate of VALID_AYANAMSAS) {
    if (candidate.toLowerCase() === val.toLowerCase()) {
      return candidate;
    }
  }
  return 'Lahiri';
}

export function resolveConfiguredAstroProviderName(): AstroProviderName {
  return 'internal';
}

/**
 * Deterministic in-house astrology provider wrapping Divyantar's verified
 * sidereal ephemeris (astronomy-engine + Lahiri ayanamsa + built-in city catalog).
 * Zero external astrology API calls.
 */
export class InternalAstroProvider implements AstroProvider {
  readonly name: AstroProviderName = 'internal';
  readonly ayanamsa: AyanamsaName;

  constructor(ayanamsa?: AyanamsaName) {
    this.ayanamsa = ayanamsa ?? resolveConfiguredAyanamsa();
  }

  async getNatalChart(
    input: ChartInput,
    options?: {includeTransits?: boolean}
  ): Promise<NatalChartProviderOutput> {
    const valid = validateChartInput(input);
    const chart = computeChart(valid, {includeTransits: options?.includeTransits !== false});
    return {
      provider: this.name,
      ayanamsa: this.ayanamsa,
      chart,
    };
  }

  async getDasha(input: ChartInput): Promise<DashaSummary> {
    const {chart} = await this.getNatalChart(input, {includeTransits: false});
    return chart.dasha;
  }

  async getTransitWindows(input: ChartInput): Promise<ChartResult['transits']> {
    const {chart} = await this.getNatalChart(input, {includeTransits: true});
    return chart.transits;
  }

  async getPanchang(input: ChartInput): Promise<PanchangDailyLine> {
    const {chart} = await this.getNatalChart(input, {includeTransits: false});
    const quality: PanchangDailyLine['taraQuality'] =
      chart.daily.taraBala.quality === 'supportive'
        ? 'supportive'
        : chart.daily.taraBala.quality === 'needs care'
          ? 'cautious'
          : 'neutral';
    const summaryLine = chart.daily.chandrashtama
      ? `Moon moves through ${chart.daily.moonSign} — a quieter pacing day; keep commitments light.`
      : quality === 'supportive'
        ? `Moon moves through ${chart.daily.moonSign} — supportive rhythm for steady progress and clear talks.`
        : `Moon moves through ${chart.daily.moonSign} — steady rhythm for preparation and routine.`;

    return {
      dateIst: chart.daily.date,
      moonSign: chart.daily.moonSign,
      birthStarName: chart.daily.nakshatra.name,
      taraQuality: quality,
      cautiousMoonDay: chart.daily.chandrashtama,
      summaryLine,
    };
  }

  async geocode(query: string): Promise<BirthPlace[]> {
    return searchPlacesServer(query);
  }
}

export function getAstroProvider(options?: {
  ayanamsa?: AyanamsaName | string;
}): AstroProvider {
  const ayanamsa = resolveConfiguredAyanamsa(options?.ayanamsa);
  return new InternalAstroProvider(ayanamsa);
}
