import {FieldValue} from 'firebase-admin/firestore';
import type {ChartResult} from '../../src/types/chart.ts';
import {getAdminDb, isAdminToken, verifyBearerToken} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

export {isAdminToken, verifyBearerToken};

const MAX_MEMORY_CACHE_ENTRIES = 300;

// In-memory LRU caches: checked FIRST before Firestore for 0ms hot reads
const memoryCache = new Map<string, {inputHash: string; chart: ChartResult}>();
const chartByHashCache = new Map<string, ChartResult>();

export type CacheSource = 'firestore' | 'memory' | 'computed';

export function getCachedChartByInputHash(inputHash: string): ChartResult | null {
  const hit = chartByHashCache.get(inputHash);
  if (!hit) return null;
  // Refresh LRU order
  chartByHashCache.delete(inputHash);
  chartByHashCache.set(inputHash, hit);
  return hit;
}

export function setCachedChartByInputHash(inputHash: string, chart: ChartResult): void {
  if (chartByHashCache.size >= MAX_MEMORY_CACHE_ENTRIES && !chartByHashCache.has(inputHash)) {
    const firstKey = chartByHashCache.keys().next().value;
    if (firstKey) chartByHashCache.delete(firstKey);
  }
  chartByHashCache.set(inputHash, chart);
}

export async function getCachedUserChart(
  uid: string,
  expectedInputHash: string
): Promise<{chart: ChartResult; source: CacheSource} | null> {
  // 1) Fast path: check in-memory uid cache and inputHash cache FIRST (0ms, 0 DB reads)
  const mem = memoryCache.get(uid);
  if (mem && mem.inputHash === expectedInputHash) {
    return {chart: mem.chart, source: 'memory'};
  }
  const byHash = getCachedChartByInputHash(expectedInputHash);
  if (byHash) {
    setMemoryCache(uid, expectedInputHash, byHash);
    return {chart: byHash, source: 'memory'};
  }

  // 2) Cold path: check Firestore charts/{uid}
  try {
    const db = getAdminDb();
    const snap = await db.collection('charts').doc(uid).get();
    if (snap.exists) {
      const data = snap.data();
      if (data && data.inputHash === expectedInputHash && data.chart) {
        const chart = data.chart as ChartResult;
        setMemoryCache(uid, expectedInputHash, chart);
        return {chart, source: 'firestore'};
      }
    }
  } catch {
    // Gracefully fall back to memory cache when Admin Firestore IAM is unavailable in preview
  }

  return null;
}

export async function getAnyCachedUserChart(uid: string): Promise<ChartResult | null> {
  const mem = memoryCache.get(uid);
  if (mem) {
    return mem.chart;
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('charts').doc(uid).get();
    if (snap.exists) {
      const data = snap.data();
      if (data && data.chart) {
        const chart = data.chart as ChartResult;
        setMemoryCache(uid, chart.inputHash, chart);
        return chart;
      }
    }
  } catch {
    // Fall back to memory cache
  }

  return null;
}

function setMemoryCache(uid: string, inputHash: string, chart: ChartResult): void {
  if (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES && !memoryCache.has(uid)) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
  memoryCache.set(uid, {inputHash, chart});
  setCachedChartByInputHash(inputHash, chart);
}

export async function saveUserChartCache(
  uid: string,
  chart: ChartResult
): Promise<{persistedToFirestore: boolean}> {
  setMemoryCache(uid, chart.inputHash, chart);

  try {
    const db = getAdminDb();
    await db
      .collection('charts')
      .doc(uid)
      .set(
        {
          uid,
          engineVersion: chart.engineVersion,
          inputHash: chart.inputHash,
          asOfDate: chart.asOfDate,
          chart,
          chartFacts: chart.chartFacts,
          updatedAt: FieldValue.serverTimestamp(),
        },
        {merge: false}
      );
    recordFirestoreWriteSuccess();
    return {persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('charts.set', err);
    // Preview sandbox SA may lack roles/datastore.user on the target project;
    // memory cache remains active and never fails the user request.
    return {persistedToFirestore: false};
  }
}

export async function deleteUserChartCache(uid: string): Promise<void> {
  memoryCache.delete(uid);
  try {
    const db = getAdminDb();
    await db.collection('charts').doc(uid).delete();
  } catch {
    // Best-effort cleanup if Firestore Admin IAM is not granted in preview
  }
}

export function resetChartCacheMemoryForTest(): void {
  memoryCache.clear();
  chartByHashCache.clear();
}
