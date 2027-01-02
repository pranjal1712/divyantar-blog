import crypto from 'crypto';
import type {NextFunction, Request, Response} from 'express';
import {getRateLimitPerMin, isRateLimitEnabled} from '../config/launchFlags.ts';
import {getAdminDb} from '../firebaseAdmin.ts';

export type RateLimitGroup = 'ask' | 'reports' | 'auth' | 'billing' | 'privacy';

export interface RateLimitOptions {
  maxRequests?: number;
  windowMs?: number;
  /** Explicitly enable even under VITEST (for rate-limiter tests). */
  forceEnable?: boolean;
}

interface BucketRecord {
  count: number;
  windowStartMs: number;
  expiresAtMs: number;
}

const memoryBuckets = new Map<string, BucketRecord>();

function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].trim();
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').trim();
}

function extractActorSubject(req: Request): string {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice('Bearer '.length).trim();
    if (token) {
      const digest = crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
      return `tok_${digest}`;
    }
  }
  const ip = extractClientIp(req);
  const ipHash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
  return `ip_${ipHash}`;
}

function shouldBypassRateLimit(forceEnable?: boolean): boolean {
  if (forceEnable) return false;
  if (!isRateLimitEnabled()) return true;
  if (process.env.VITEST === 'true' && process.env.FORCE_RATE_LIMIT_IN_TEST !== 'true') {
    return true;
  }
  return false;
}

function pruneMemoryBuckets(nowMs: number): void {
  if (memoryBuckets.size < 500) return;
  for (const [key, rec] of memoryBuckets.entries()) {
    if (rec.expiresAtMs <= nowMs) {
      memoryBuckets.delete(key);
    }
  }
}

export async function checkRateLimit(params: {
  group: RateLimitGroup;
  subjectKey: string;
  maxRequests: number;
  windowMs: number;
  nowMs?: number;
}): Promise<{allowed: boolean; count: number; remaining: number; retryAfterSeconds: number}> {
  const nowMs = params.nowMs ?? Date.now();
  const windowBucket = Math.floor(nowMs / params.windowMs);
  const windowStartMs = windowBucket * params.windowMs;
  const expiresAtMs = windowStartMs + params.windowMs;
  const docId = `${params.group}_${params.subjectKey}_${windowBucket}`;

  // Try Firestore atomic transaction first in production/live runtimes (skipped in Vitest unit tests)
  if (process.env.VITEST !== 'true') {
    try {
      const db = getAdminDb();
      const ref = db.collection('rateLimits').doc(docId);
      const count = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const existing = snap.exists ? (snap.data() as {count?: number}) : null;
        const nextCount = (typeof existing?.count === 'number' ? existing.count : 0) + 1;
        tx.set(
          ref,
          {
            group: params.group,
            subjectKey: params.subjectKey,
            count: nextCount,
            windowStartMs,
            expiresAt: new Date(expiresAtMs).toISOString(),
            updatedAt: new Date(nowMs).toISOString(),
          },
          {merge: true}
        );
        return nextCount;
      });
      const allowed = count <= params.maxRequests;
      const retryAfterSeconds = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000));
      return {
        allowed,
        count,
        remaining: Math.max(0, params.maxRequests - count),
        retryAfterSeconds,
      };
    } catch {
      // Fall back to in-memory counter when Firestore Admin is unavailable
    }
  }

  pruneMemoryBuckets(nowMs);
  const existing = memoryBuckets.get(docId);
  const nextCount = existing && existing.expiresAtMs > nowMs ? existing.count + 1 : 1;
  memoryBuckets.set(docId, {
    count: nextCount,
    windowStartMs,
    expiresAtMs,
  });

  const allowed = nextCount <= params.maxRequests;
  const retryAfterSeconds = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000));
  return {
    allowed,
    count: nextCount,
    remaining: Math.max(0, params.maxRequests - nextCount),
    retryAfterSeconds,
  };
}

export function createRateLimitMiddleware(
  group: RateLimitGroup,
  options?: RateLimitOptions
): (req: Request, res: Response, next: NextFunction) => void {
  return (req: Request, res: Response, next: NextFunction) => {
    if (shouldBypassRateLimit(options?.forceEnable)) {
      next();
      return;
    }

    const maxRequests =
      options?.maxRequests ?? (group === 'privacy' ? 5 : getRateLimitPerMin(group));
    const windowMs = options?.windowMs ?? 60_000;
    const subjectKey = extractActorSubject(req);

    void checkRateLimit({
      group,
      subjectKey,
      maxRequests,
      windowMs,
    })
      .then((result) => {
        res.setHeader('X-RateLimit-Limit', String(maxRequests));
        res.setHeader('X-RateLimit-Remaining', String(result.remaining));
        if (!result.allowed) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
          res.status(429).json({
            error: 'Too many requests. Please wait a moment and try again.',
            code: 'RATE_LIMIT_EXCEEDED',
            retryAfterSeconds: result.retryAfterSeconds,
          });
          return;
        }
        next();
      })
      .catch(() => {
        // Fail open if rate-limit check throws unexpectedly
        next();
      });
  };
}

export function resetRateLimitMemoryForTest(): void {
  memoryBuckets.clear();
}
