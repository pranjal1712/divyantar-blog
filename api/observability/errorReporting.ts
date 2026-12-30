import crypto from 'crypto';
import type {NextFunction, Request, Response} from 'express';
import {Router} from 'express';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';

export interface ErrorReportSummary {
  id: string;
  source: 'server' | 'client';
  dateIst: string;
  name: string;
  message: string;
  route: string | null;
  statusCode: number | null;
  createdAt: string;
}

const APP_VERSION = process.env.npm_package_version || process.env.K_REVISION || '1.0.0';
const recentErrorsMemory: ErrorReportSummary[] = [];

function sanitizeErrorString(raw: unknown, maxLen = 400): string {
  const text = String(raw ?? '')
    // Scrub phone numbers and emails from error messages before logging
    .replace(/\+?\d[\d\s-]{8,14}\d/g, '[redacted-phone]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .trim();
  return text.slice(0, maxLen);
}

/**
 * Emits a structured Google Cloud Error Reporting JSON log entry (automatically
 * ingested on Cloud Run) and stores a redacted summary in memory/Firestore.
 */
export function reportServerError(
  err: unknown,
  context?: {
    route?: string;
    method?: string;
    statusCode?: number;
    uid?: string | null;
    source?: 'server' | 'client';
  }
): ErrorReportSummary {
  const now = new Date();
  const errObj = err instanceof Error ? err : new Error(String(err ?? 'Unknown error'));
  const name = sanitizeErrorString(errObj.name || 'Error', 80);
  const message = sanitizeErrorString(errObj.message || 'Unknown error', 400);
  const stack = errObj.stack ? sanitizeErrorString(errObj.stack, 1800) : `${name}: ${message}`;
  const source = context?.source ?? 'server';
  const route = context?.route ? sanitizeErrorString(context.route, 160) : null;
  const statusCode = typeof context?.statusCode === 'number' ? context.statusCode : null;

  const summary: ErrorReportSummary = {
    id: `err_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    source,
    dateIst: getIstDateString(now),
    name,
    message,
    route,
    statusCode,
    createdAt: now.toISOString(),
  };

  recentErrorsMemory.unshift(summary);
  if (recentErrorsMemory.length > 200) {
    recentErrorsMemory.length = 200;
  }

  // Structured Cloud Run Error Reporting payload
  if (process.env.VITEST !== 'true') {
    const gcpPayload = {
      severity: 'ERROR',
      '@type': 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent',
      serviceContext: {
        service: 'divyantar',
        version: APP_VERSION,
      },
      message: stack,
      context: {
        httpRequest: route
          ? {
              method: context?.method ?? 'GET',
              url: route,
              responseStatusCode: statusCode ?? 500,
            }
          : undefined,
        user: context?.uid ? `uid_${crypto.createHash('sha256').update(context.uid).digest('hex').slice(0, 12)}` : undefined,
      },
      source,
      dateIst: summary.dateIst,
    };
    console.error(JSON.stringify(gcpPayload));

    // Best-effort Firestore write to admin-only errorLogs collection
    void (async () => {
      try {
        await getAdminDb().collection('errorLogs').doc(summary.id).set(summary);
      } catch {
        // never throw from error reporter
      }
    })();
  }

  return summary;
}

export function getRecentServerErrorsCountToday(now: Date = new Date()): number {
  const today = getIstDateString(now);
  return recentErrorsMemory.filter((e) => e.dateIst === today).length;
}

export function expressErrorReportingMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  const statusCode =
    err && typeof err === 'object' && 'status' in err && typeof (err as {status?: number}).status === 'number'
      ? (err as {status: number}).status
      : 500;
  reportServerError(err, {
    route: req.originalUrl || req.path,
    method: req.method,
    statusCode,
    source: 'server',
  });
  res.status(statusCode).json({
    error: statusCode >= 500 ? 'Something went wrong on our side. Please try again.' : String((err as Error)?.message ?? 'Request failed.'),
  });
}

export function createErrorReportingRouter(): Router {
  const router = Router();
  router.post('/errors/report', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const message = sanitizeErrorString(body.message ?? 'Client runtime error', 400);
    const name = sanitizeErrorString(body.name ?? 'ClientError', 80);
    const route = typeof body.route === 'string' ? sanitizeErrorString(body.route, 160) : null;
    const stack = typeof body.stack === 'string' ? sanitizeErrorString(body.stack, 1500) : '';
    const err = new Error(message);
    err.name = name;
    if (stack) err.stack = stack;
    reportServerError(err, {
      route: route ?? '/client',
      method: 'CLIENT',
      statusCode: 0,
      source: 'client',
    });
    res.status(202).json({ok: true});
  });
  return router;
}
