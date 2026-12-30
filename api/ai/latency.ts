export type LatencyMetricKey = 'ask' | 'ask_first_chunk' | 'moment' | 'daily_payload' | 'signin';

interface LatencyBucket {
  samples: number[];
  totalCount: number;
}

const MAX_SAMPLES = 200;

const buckets: Record<LatencyMetricKey, LatencyBucket> = {
  ask: {samples: [], totalCount: 0},
  ask_first_chunk: {samples: [], totalCount: 0},
  moment: {samples: [], totalCount: 0},
  daily_payload: {samples: [], totalCount: 0},
  signin: {samples: [], totalCount: 0},
};

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

export interface LatencyStatsSnapshot {
  count: number;
  windowSize: number;
  p50Ms: number;
  p95Ms: number;
  lastMs: number;
}

export function recordLatency(key: LatencyMetricKey, durationMs: number): LatencyStatsSnapshot {
  const safeMs = Math.max(0, Math.round(Number.isFinite(durationMs) ? durationMs : 0));
  const bucket = buckets[key];
  bucket.totalCount += 1;
  bucket.samples.push(safeMs);
  if (bucket.samples.length > MAX_SAMPLES) {
    bucket.samples.shift();
  }
  const snap = getLatencyStatsForKey(key);
  if (bucket.totalCount % 5 === 0 || safeMs >= 5000) {
    console.info(
      `[latency] ${key} count=${snap.count} last=${snap.lastMs}ms p50=${snap.p50Ms}ms p95=${snap.p95Ms}ms`
    );
  }
  return snap;
}

export function getLatencyStatsForKey(key: LatencyMetricKey): LatencyStatsSnapshot {
  const bucket = buckets[key];
  if (bucket.samples.length === 0) {
    return {count: bucket.totalCount, windowSize: 0, p50Ms: 0, p95Ms: 0, lastMs: 0};
  }
  const sorted = [...bucket.samples].sort((a, b) => a - b);
  return {
    count: bucket.totalCount,
    windowSize: sorted.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    lastMs: bucket.samples[bucket.samples.length - 1] ?? 0,
  };
}

export function getLatencySummary(): Record<LatencyMetricKey, LatencyStatsSnapshot> {
  return {
    ask: getLatencyStatsForKey('ask'),
    ask_first_chunk: getLatencyStatsForKey('ask_first_chunk'),
    moment: getLatencyStatsForKey('moment'),
    daily_payload: getLatencyStatsForKey('daily_payload'),
    signin: getLatencyStatsForKey('signin'),
  };
}

export function resetLatencyMetricsForTest(): void {
  for (const key of Object.keys(buckets) as LatencyMetricKey[]) {
    buckets[key].samples = [];
    buckets[key].totalCount = 0;
  }
}
