import {SUPPORT_WHATSAPP} from '../../config/brand.ts';
import type {CallRequestRecord} from '../types/ops.ts';

const SLOT_TIME_LABELS: Record<string, string> = {
  Morning: 'Morning (9:00 AM–12:00 PM)',
  Afternoon: 'Afternoon (12:00 PM–5:00 PM)',
  Evening: 'Evening (5:00 PM–9:00 PM)',
};

/**
 * Extracts digits-only E.164 phone number for wa.me links from the single SUPPORT_WHATSAPP constant.
 */
export function getSupportWhatsAppDigits(raw: string = SUPPORT_WHATSAPP): string {
  return raw.replace(/\D/g, '');
}

/**
 * Formats an ISO date ("2026-12-26") or full ISO timestamp ("2026-12-26T14:00:00.000Z")
 * into a clean IST display label like "Sat, 26 Dec, 7:30 PM" or "Sat, 26 Dec, Evening".
 */
export function formatCallBookingDateTimeIst(
  call: Pick<CallRequestRecord, 'windows' | 'scheduledAt' | 'createdAt'>
): string {
  if (call.scheduledAt) {
    const dt = new Date(call.scheduledAt);
    if (!Number.isNaN(dt.getTime())) {
      const parts = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).formatToParts(dt);
      const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
      const day = parts.find((p) => p.type === 'day')?.value ?? '';
      const month = parts.find((p) => p.type === 'month')?.value ?? '';
      const hour = parts.find((p) => p.type === 'hour')?.value ?? '';
      const minute = parts.find((p) => p.type === 'minute')?.value ?? '';
      const dayPeriod = (parts.find((p) => p.type === 'dayPeriod')?.value ?? '').toUpperCase();
      if (weekday && day && month && hour && minute) {
        return `${weekday}, ${day} ${month}, ${hour}:${minute} ${dayPeriod}`.trim();
      }
    }
  }

  if (Array.isArray(call.windows) && call.windows.length > 0) {
    return call.windows
      .map((w) => {
        const dt = new Date(`${w.date}T06:00:00Z`);
        let dateLabel = w.date;
        if (!Number.isNaN(dt.getTime())) {
          const parts = new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata',
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          }).formatToParts(dt);
          const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
          const day = parts.find((p) => p.type === 'day')?.value ?? '';
          const month = parts.find((p) => p.type === 'month')?.value ?? '';
          if (weekday && day && month) {
            dateLabel = `${weekday}, ${day} ${month}`;
          }
        }
        const slotLabel = SLOT_TIME_LABELS[w.slot] ?? w.slot;
        return `${dateLabel}, ${slotLabel}`;
      })
      .join(' / ');
  }

  return 'Flexible (IST)';
}

export interface CallWhatsAppMessageParams {
  id: string;
  name: string;
  phone: string;
  dateTimeIst: string;
  topic: string;
  language: string;
}

/**
 * Builds the exact WhatsApp booking hand-off text message:
 *   New astrologer call booking
 *   Name: {name}
 *   Phone: {phone}
 *   Date/Time (IST): {dateTimeIst}
 *   Topic: {topic}
 *   Language: {language}
 *   Booking ID: {id}
 */
export function buildCallWhatsAppBookingMessage(params: CallWhatsAppMessageParams): string {
  const clean = (val: string | null | undefined, fallback: string) =>
    (val ?? '').trim().replace(/\s+/g, ' ') || fallback;

  return [
    'New astrologer call booking',
    `Name: ${clean(params.name, 'Divyantar User')}`,
    `Phone: ${clean(params.phone, 'Not provided')}`,
    `Date/Time (IST): ${clean(params.dateTimeIst, 'Flexible (IST)')}`,
    `Topic: ${clean(params.topic, '—')}`,
    `Language: ${clean(params.language, 'English')}`,
    `Booking ID: ${clean(params.id, '—')}`,
  ].join('\n');
}

/**
 * Builds the complete https://wa.me/919180281884?text=<URL-encoded message> hand-off link
 * derived strictly from the shared SUPPORT_WHATSAPP constant.
 */
export function buildCallWhatsAppHandoffUrl(
  call: Pick<
    CallRequestRecord,
    'id' | 'userName' | 'userPhone' | 'windows' | 'scheduledAt' | 'createdAt' | 'question' | 'language'
  >,
  fallback?: {name?: string | null; phone?: string | null}
): string {
  const digits = getSupportWhatsAppDigits(SUPPORT_WHATSAPP);
  const message = buildCallWhatsAppBookingMessage({
    id: call.id,
    name: call.userName || fallback?.name || 'Divyantar User',
    phone: call.userPhone || fallback?.phone || 'Not provided',
    dateTimeIst: formatCallBookingDateTimeIst(call),
    topic: call.question,
    language: call.language,
  });
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function isMobileUserAgent(userAgent?: string): boolean {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent
        : '';
  return /Android|iPhone|iPad|iPod|IEMobile|Opera Mini|Mobile/i.test(ua);
}
