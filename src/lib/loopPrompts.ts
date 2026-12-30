import type {PillarKey} from '../types/compass.ts';
import type {LanguageCode} from '../types/divtara.ts';
import type {MoneyDecisionType, OpenLoopRecord} from '../types/rooms.ts';
import {formatShortHumanDate} from './istTime.ts';

export interface MoneyLoopDraft {
  decisionType: MoneyDecisionType | null;
  title: string;
  amountInr: number | null;
  decideByDate: string;
}

/**
 * Formats an INR amount concisely (e.g. 400000 -> "₹4L", 50000 -> "₹50k", 15000000 -> "₹1.5Cr").
 */
export function formatCompactInr(amountInr: number): string {
  if (!Number.isFinite(amountInr) || amountInr <= 0) return '';
  const fmt = (val: number) => {
    const rounded = Math.round(val * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  if (amountInr >= 10_000_000) return `₹${fmt(amountInr / 10_000_000)}Cr`;
  if (amountInr >= 100_000) return `₹${fmt(amountInr / 100_000)}L`;
  if (amountInr >= 1_000) return `₹${fmt(amountInr / 1_000)}k`;
  return `₹${Math.round(amountInr)}`;
}

/**
 * Extracts an Indian Rupee amount from free text like:
 * - "4 lakh", "4.5 lakhs", "4L", "4 lac"
 * - "1.5 crore", "1 Cr"
 * - "50k", "50 thousand"
 * - "₹4,00,000", "Rs 85,000", "50000"
 * Carefully ignores 4-digit calendar years (e.g. 2025, 2026, 2027).
 */
export function extractAmountInrFromText(text: string): number | null {
  const s = (text || '').trim();
  if (!s) return null;

  const croreMatch = s.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:crores?|cr)\b/i);
  if (croreMatch) {
    const n = Number(croreMatch[1]);
    if (Number.isFinite(n) && n > 0) return Math.round(n * 10_000_000);
  }

  const lakhMatch = s.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:lakhs?|lacs?|l)\b/i);
  if (lakhMatch) {
    const n = Number(lakhMatch[1]);
    if (Number.isFinite(n) && n > 0) return Math.round(n * 100_000);
  }

  const thousandMatch = s.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:thousand|k)\b/i);
  if (thousandMatch) {
    const n = Number(thousandMatch[1]);
    if (Number.isFinite(n) && n > 0) return Math.round(n * 1_000);
  }

  const currencyMatch = s.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/i);
  if (currencyMatch) {
    const n = Number(currencyMatch[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }

  const plainMatch = s.match(/\b(\d{1,3}(?:,\d{2,3})+|\d{4,8})\b/);
  if (plainMatch) {
    const raw = plainMatch[1].replace(/,/g, '');
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0 && !(raw.length === 4 && n >= 1990 && n <= 2099)) {
      return Math.round(n);
    }
  }

  return null;
}

/**
 * Infers MoneyDecisionType, cleaned title, amountInr, and decideByDate directly from an Open Loop.
 */
export function parseLoopToMoneyDraft(
  loop: Pick<OpenLoopRecord, 'text' | 'dueDate'>
): MoneyLoopDraft {
  const rawText = (loop.text || '').trim();
  let decisionType: MoneyDecisionType | null = null;

  if (/\b(lend|lending|loan|borrow|udhaar|udhar)\b/i.test(rawText)) {
    decisionType = 'lend';
  } else if (/\b(invest|investing|sip|mutual\s*fund|stock|equity|crypto|fixed\s*deposit|\bfd\b)\b/i.test(rawText)) {
    decisionType = 'invest_learn_only';
  } else if (/\b(buy|purchase|flat|house|property|car|bike|laptop|phone|gold|appliance)\b/i.test(rawText)) {
    decisionType = 'big_purchase';
  } else if (/\b(switch|job|offer|resign|salary|quit|freelance)\b/i.test(rawText)) {
    decisionType = 'switch_work';
  } else if (/\b(sign|contract|deal|agreement|deposit|lease|rent|client|vendor|retainer|pay)\b/i.test(rawText)) {
    decisionType = 'sign_deal';
  }

  const amountInr = extractAmountInrFromText(rawText);
  const decideByDate =
    loop.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(loop.dueDate) ? loop.dueDate : '';

  return {
    decisionType,
    title: rawText,
    amountInr,
    decideByDate,
  };
}

function extractPersonName(text: string): string | null {
  const m = text.match(
    /\b(?:friend|brother|sister|cousin|colleague|manager|boss|client|partner|to|with|from)\s+([A-Z][a-z]{2,16})\b/
  );
  if (m && !/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i.test(m[1])) {
    return m[1];
  }
  return null;
}

function stripLeadingCommand(text: string): string {
  return text
    .replace(/^(?:decide\s+(?:whether|if)\s+to\s+|decide\s+on\s+|need\s+to\s+|should\s+i\s+|check\s+whether\s+to\s+)/i, '')
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortenPhrase(text: string, maxChars: number): string {
  const clean = text.replace(/[.?!]+$/, '').trim();
  if (clean.length <= maxChars) return clean;
  const words = clean.split(/\s+/);
  let acc = '';
  for (const w of words) {
    const candidate = acc ? `${acc} ${w}` : w;
    if (candidate.length > maxChars) break;
    acc = candidate;
  }
  return acc.replace(/\b(?:the|a|an|to|for|of|with|in|on|at|and|or)$/i, '').trim() || clean.slice(0, maxChars);
}

/**
 * Builds natural Ask example prompts derived FIRST from the user's open loops
 * (e.g. "Is 10 Dec a good day to decide on Amit's ₹4L?"), never emitting raw ISO dates.
 */
export function buildLoopDerivedPrompts(params: {
  openLoops: OpenLoopRecord[];
  area: PillarKey;
  bestWindowDateShort?: string | null;
  language?: LanguageCode;
  maxCount?: number;
}): string[] {
  const lang = params.language ?? 'en';
  const maxCount = params.maxCount ?? 3;
  const active = (params.openLoops ?? []).filter((l) => l.status === 'open' && l.text.trim().length > 2);
  if (active.length === 0) return [];

  // Prioritize loops in the active area first, with decide_week ahead of wait_date
  const pilePriority: Record<string, number> = {
    decide_week: 0,
    needs_person: 1,
    wait_date: 2,
    not_in_hands: 3,
  };
  const sortByPile = (list: OpenLoopRecord[]) =>
    [...list].sort((a, b) => (pilePriority[a.pile] ?? 9) - (pilePriority[b.pile] ?? 9));
  const sameArea = sortByPile(active.filter((l) => l.area === params.area));
  const otherAreas = sortByPile(active.filter((l) => l.area !== params.area));
  const ordered = [...sameArea, ...otherAreas];

  const out: string[] = [];
  const seen = new Set<string>();

  for (const loop of ordered) {
    if (out.length >= maxCount) break;
    const draft = parseLoopToMoneyDraft(loop);
    const person = extractPersonName(loop.text);
    const compactAmt = draft.amountInr ? formatCompactInr(draft.amountInr) : '';
    const dueHuman = loop.dueDate ? formatShortHumanDate(loop.dueDate, lang) : '';
    const refDate = (params.bestWindowDateShort || '').trim() || dueHuman;
    const strippedRaw = stripLeadingCommand(loop.text)
      .replace(/\s*\b(?:due|by|before|on)\s+\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b\.?/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const stripped = shortenPhrase(strippedRaw || stripLeadingCommand(loop.text), 42);
    const alreadyMentionsDue = dueHuman ? stripped.toLowerCase().includes(dueHuman.toLowerCase()) : false;

    let prompt = '';
    if (lang === 'hi') {
      if (person && compactAmt && refDate) {
        prompt = `क्या ${refDate} ${person} के ${compactAmt} पर फैसला लेने के लिए अच्छा दिन है?`;
      } else if (refDate) {
        prompt = `क्या ${refDate} "${stripped}" तय करने के लिए स्पष्ट दिन है?`;
      } else {
        prompt = `इस सप्ताह "${stripped}" के लिए सबसे अच्छा समय कौन सा है?`;
      }
    } else if (lang === 'hinglish') {
      if (person && compactAmt && refDate) {
        prompt = `Kya ${refDate} ${person} ke ${compactAmt} par faisla lene ke liye achha din hai?`;
      } else if (person && compactAmt) {
        prompt = `Is hafte ${person} ke ${compactAmt} par faisla lene ke liye kaunsa din best hai?`;
      } else if (compactAmt && refDate) {
        prompt = `Kya ${refDate} ${stripped} par faisla lene ke liye achha din hai?`;
      } else if (refDate && dueHuman && refDate !== dueHuman && !alreadyMentionsDue) {
        prompt = `Kya ${refDate} ${stripped} par step lene ke liye sahi din hai?`;
      } else if (dueHuman && !alreadyMentionsDue) {
        prompt = `${dueHuman} se pehle ${stripped} ke liye sabse clear din kaunsa hai?`;
      } else if (refDate) {
        prompt = `Kya ${refDate} ${stripped} ke liye achha samay hai?`;
      } else {
        prompt = `Is hafte ${stripped} ke liye sabse clear din kaunsa hai?`;
      }
    } else {
      if (person && compactAmt && refDate) {
        prompt = `Is ${refDate} a good day to decide on ${person}'s ${compactAmt}?`;
      } else if (person && compactAmt) {
        prompt = `Which day this week is best to decide on ${person}'s ${compactAmt}?`;
      } else if (compactAmt && refDate) {
        prompt = `Is ${refDate} a good day to decide on ${stripped}?`;
      } else if (refDate && dueHuman && refDate !== dueHuman && !alreadyMentionsDue) {
        prompt = `Is ${refDate} a good day to act on ${stripped} (due ${dueHuman})?`;
      } else if (dueHuman && !alreadyMentionsDue) {
        prompt = `When before ${dueHuman} is clearest to handle ${stripped}?`;
      } else if (refDate) {
        prompt = `Is ${refDate} a good day for ${stripped}?`;
      } else {
        prompt = `Which day this week is clearest for ${stripped}?`;
      }
    }

    // Safety guarantee: strip any accidental ISO date
    prompt = prompt.replace(/\b20\d{2}-\d{2}-\d{2}\b/g, dueHuman || 'this week').replace(/\s+/g, ' ').trim();
    const key = prompt.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(prompt);
    }
  }

  return out;
}
