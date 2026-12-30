import {DateTime} from 'luxon';
import type {CallRequestRecord} from '../../src/types/ops.ts';
import {getCallAlertEmails, sanitizeEnvSecret} from '../config/launchFlags.ts';
import {getPublicBaseUrl} from '../config/publicUrl.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {formatIstDateTimeServer} from '../whatsapp/service.ts';

export const CALL_ALERT_FROM_ADDRESS = 'Divyantar <bookings@divyantar.com>';
const RESEND_EMAILS_ENDPOINT = 'https://api.resend.com/emails';

export type CallAlertDeliveryPath = 'resend' | 'firestore_mail' | 'skipped';

export interface CallAlertEmailContent {
  subject: string;
  text: string;
  html: string;
  consoleUrl: string;
  windowsIstSummary: string;
  submittedAtIst: string;
}

export interface CallAlertDispatchResult {
  ok: boolean;
  path: CallAlertDeliveryPath;
  recipients: string[];
  mailDocId?: string;
  httpStatus?: number;
  error?: string;
}

type FetchLike = typeof fetch;
let customFetchForTests: FetchLike | null = null;

export function setCallNotificationFetchForTests(fn: FetchLike | null): void {
  customFetchForTests = fn;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatWindowDateIst(isoDate: string): string {
  const dt = DateTime.fromISO(isoDate, {zone: 'Asia/Kolkata'});
  if (!dt.isValid) return isoDate;
  return dt.toFormat('ccc, d LLL yyyy');
}

export function formatCallWindowsIst(record: CallRequestRecord): string {
  if (!Array.isArray(record.windows) || record.windows.length === 0) {
    return 'Not specified';
  }
  return record.windows
    .map((w, idx) => `Option ${idx + 1}: ${formatWindowDateIst(w.date)} · ${w.slot} IST`)
    .join('\n');
}

export function buildCallAlertEmailContent(record: CallRequestRecord): CallAlertEmailContent {
  const clientName = (record.userName ?? '').trim() || 'Divyantar User';
  const clientPhone = (record.userPhone ?? '').trim() || 'Not provided';
  const language = record.language || 'English';
  const topicQuestion = (record.question ?? '').trim() || '—';
  const submittedAtIst = formatIstDateTimeServer(record.createdAt);
  const windowsIstSummary = formatCallWindowsIst(record);
  const baseUrl = getPublicBaseUrl();
  const consoleUrl = `${baseUrl}/console/calls?callId=${encodeURIComponent(record.id)}`;

  const subject = `New Astrologer Call Request — ${clientName} (${language})`;

  const text = [
    'A new astrologer call request has been submitted on Divyantar.',
    '',
    `Client Name: ${clientName}`,
    `Phone: ${clientPhone}`,
    `Language: ${language}`,
    `Requested Date / Time (IST):`,
    windowsIstSummary,
    `Submitted At (IST): ${submittedAtIst}`,
    '',
    `Topic / Question:`,
    topicQuestion,
    '',
    `Open in Calls Console: ${consoleUrl}`,
    `Request ID: ${record.id}`,
  ].join('\n');

  const windowsHtml = record.windows
    .map(
      (w, idx) =>
        `<li><strong>Option ${idx + 1}:</strong> ${escapeHtml(formatWindowDateIst(w.date))} &middot; ${escapeHtml(w.slot)} IST</li>`
    )
    .join('');

  const html = [
    '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif; color: #16182E; line-height: 1.55; max-width: 600px;">',
    '<h2 style="margin: 0 0 12px; color: #16182E;">New Astrologer Call Request</h2>',
    '<p style="margin: 0 0 14px; color: #4A4E69;">A client just requested a 1-on-1 call on Divyantar.</p>',
    '<table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">',
    `<tr><td style="padding: 6px 0; color: #5C6080; width: 150px;"><strong>Client name</strong></td><td style="padding: 6px 0;">${escapeHtml(clientName)}</td></tr>`,
    `<tr><td style="padding: 6px 0; color: #5C6080;"><strong>Phone</strong></td><td style="padding: 6px 0;">${escapeHtml(clientPhone)}</td></tr>`,
    `<tr><td style="padding: 6px 0; color: #5C6080;"><strong>Language</strong></td><td style="padding: 6px 0;">${escapeHtml(language)}</td></tr>`,
    `<tr><td style="padding: 6px 0; color: #5C6080;"><strong>Submitted (IST)</strong></td><td style="padding: 6px 0;">${escapeHtml(submittedAtIst)}</td></tr>`,
    '</table>',
    '<div style="margin-bottom: 14px;">',
    '<strong style="color: #5C6080; display: block; margin-bottom: 4px;">Requested Date / Time (IST)</strong>',
    `<ul style="margin: 0; padding-left: 18px;">${windowsHtml || '<li>Not specified</li>'}</ul>`,
    '</div>',
    '<div style="margin-bottom: 18px; padding: 12px 14px; background: #F5F6FA; border-radius: 8px;">',
    '<strong style="color: #5C6080; display: block; margin-bottom: 4px;">Topic / Question</strong>',
    `<div>${escapeHtml(topicQuestion).replace(/\n/g, '<br/>')}</div>`,
    '</div>',
    `<p style="margin: 0 0 12px;"><a href="${escapeHtml(consoleUrl)}" style="display: inline-block; padding: 10px 16px; background: #151748; color: #F7B84F; text-decoration: none; border-radius: 8px; font-weight: 600;">Open Call Request in Console &rarr;</a></p>`,
    `<p style="margin: 0; font-size: 12px; color: #7C809B;">Request ID: ${escapeHtml(record.id)}</p>`,
    '</div>',
  ].join('');

  return {
    subject,
    text,
    html,
    consoleUrl,
    windowsIstSummary,
    submittedAtIst,
  };
}

/**
 * Provider-agnostic call booking alert dispatcher:
 * - If RESEND_API_KEY is present in env: sends via Resend REST API (from Divyantar <bookings@divyantar.com>).
 * - Otherwise: writes a document to Firestore `mail` collection in Firebase Trigger Email extension format
 *   `{to, message: {subject, text, html}}`.
 * - Logs clearly which path was used (NEVER logs any secret value).
 * - NEVER throws or blocks the booking if delivery fails.
 */
export async function notifyCallRequestCreated(
  record: CallRequestRecord
): Promise<CallAlertDispatchResult> {
  const recipients = getCallAlertEmails();
  if (recipients.length === 0) {
    console.info(
      `[calls][alert_email] ${JSON.stringify({
        path: 'skipped',
        reason: 'no_recipients',
        callRequestId: record.id,
      })}`
    );
    return {ok: true, path: 'skipped', recipients: []};
  }

  const content = buildCallAlertEmailContent(record);
  const resendApiKey = sanitizeEnvSecret(process.env.RESEND_API_KEY).value;

  if (resendApiKey) {
    try {
      const fetchImpl = customFetchForTests ?? globalThis.fetch;
      const response = await fetchImpl(RESEND_EMAILS_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: CALL_ALERT_FROM_ADDRESS,
          to: recipients,
          subject: content.subject,
          text: content.text,
          html: content.html,
        }),
      });

      if (!response.ok) {
        const errMsg = `Resend HTTP ${response.status}`;
        console.warn(
          `[calls][alert_email] ${JSON.stringify({
            path: 'resend',
            ok: false,
            httpStatus: response.status,
            callRequestId: record.id,
            recipientCount: recipients.length,
          })}`
        );
        return {
          ok: false,
          path: 'resend',
          recipients,
          httpStatus: response.status,
          error: errMsg,
        };
      }

      console.info(
        `[calls][alert_email] ${JSON.stringify({
          path: 'resend',
          ok: true,
          httpStatus: response.status,
          callRequestId: record.id,
          recipientCount: recipients.length,
        })}`
      );
      return {
        ok: true,
        path: 'resend',
        recipients,
        httpStatus: response.status,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(
        `[calls][alert_email] ${JSON.stringify({
          path: 'resend',
          ok: false,
          callRequestId: record.id,
          recipientCount: recipients.length,
          error: message,
        })}`
      );
      return {
        ok: false,
        path: 'resend',
        recipients,
        error: message,
      };
    }
  }

  // Fallback: Firebase Trigger Email extension format in Firestore `mail` collection
  const mailDocId = `call_alert_${record.id}`;
  try {
    const db = getAdminDb();
    await db.collection('mail').doc(mailDocId).set({
      to: recipients,
      message: {
        subject: content.subject,
        text: content.text,
        html: content.html,
      },
      meta: {
        type: 'call_request_alert',
        callRequestId: record.id,
        createdAt: new Date().toISOString(),
      },
    });

    console.info(
      `[calls][alert_email] ${JSON.stringify({
        path: 'firestore_mail',
        ok: true,
        callRequestId: record.id,
        mailDocId,
        recipientCount: recipients.length,
      })}`
    );
    return {
      ok: true,
      path: 'firestore_mail',
      recipients,
      mailDocId,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(
      `[calls][alert_email] ${JSON.stringify({
        path: 'firestore_mail',
        ok: false,
        callRequestId: record.id,
        recipientCount: recipients.length,
        error: message,
      })}`
    );
    return {
      ok: false,
      path: 'firestore_mail',
      recipients,
      error: message,
    };
  }
}
