import type {ChartInput, ChartResult} from '../../src/types/chart.ts';
import type {FirestoreUserProfile} from '../../src/types/divtara.ts';
import {
  getAnyCachedUserChart,
  getCachedUserChart,
  saveUserChartCache,
} from './cache.ts';
import {buildChartInputHash, computeChart, validateChartInput} from './engine.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';

function buildChartInputFromProfile(
  profile: FirestoreUserProfile | null | undefined,
  dateIst: string
): ChartInput | null {
  if (!profile?.birthDate || !profile?.birthPlace) {
    return null;
  }
  const lat = profile.birthPlace.lat;
  const lng = profile.birthPlace.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  return {
    birthDate: profile.birthDate,
    birthTime: profile.timeConfidence === 'unknown' ? null : (profile.birthTime ?? null),
    timeConfidence: profile.timeConfidence ?? 'unknown',
    lat,
    lng,
    asOfDate: dateIst,
  };
}

/**
 * Single canonical chart resolver shared by Ask, Moments, and Home/Disha surfaces.
 * Guarantees every surface reads the exact same stored user chart via one engine function:
 * 1) If whatIfBirthTime is provided, computes a fresh hypothetical chart without touching cache.
 * 2) Otherwise resolves canonical ChartInput from stored profile (authoritative) or explicit chartInput,
 *    reconciles with charts/{uid} via buildChartInputHash, recomputes via computeChart on hash mismatch,
 *    and persists to charts/{uid} so Ask, Moments, and Compass never drift.
 */
export async function resolveUserChart(params: {
  uid: string;
  dateIst: string;
  chartInput?: ChartInput | null;
  whatIfBirthTime?: string | null;
  profile?: FirestoreUserProfile | null;
}): Promise<ChartResult | null> {
  const {uid, dateIst, whatIfBirthTime} = params;

  const profile =
    params.profile !== undefined ? params.profile : await getUserProfileAdmin(uid).catch(() => null);
  const profileInput = buildChartInputFromProfile(profile, dateIst);

  // Hypothetical "what if I was born at ..." query — never overwrite user's cached chart
  if (whatIfBirthTime) {
    let baseInput: ChartInput | null = params.chartInput ?? profileInput ?? null;
    if (!baseInput) {
      const prev = await getAnyCachedUserChart(uid);
      if (prev?.input) {
        baseInput = prev.input;
      }
    }
    if (baseInput) {
      try {
        const overridden = validateChartInput({
          ...baseInput,
          birthTime: whatIfBirthTime,
          timeConfidence: 'exact',
          asOfDate: dateIst,
        });
        return computeChart(overridden);
      } catch {
        return null;
      }
    }
  }

  // Canonical birth details: prefer explicit valid chartInput if supplied, else stored server profile.
  // If stored profile exists and client did not override, stored profile ALWAYS beats stale cache!
  const candidateInputs: ChartInput[] = [];
  if (params.chartInput) candidateInputs.push(params.chartInput);
  if (profileInput) candidateInputs.push(profileInput);

  for (const candidate of candidateInputs) {
    try {
      const validInput = validateChartInput({...candidate, asOfDate: dateIst});
      const inputHash = buildChartInputHash(validInput, dateIst);
      const cached = await getCachedUserChart(uid, inputHash);
      if (cached) {
        return cached.chart;
      }
      const computed = computeChart(validInput);
      await saveUserChartCache(uid, computed);
      return computed;
    } catch {
      // Try next candidate
    }
  }

  return getAnyCachedUserChart(uid);
}
