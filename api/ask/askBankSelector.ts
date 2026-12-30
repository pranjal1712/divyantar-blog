import crypto from 'crypto';
import type {AskBankAgeBand, AskBankRow, AskBankTopic, ContentBundle} from '../../src/types/content.ts';
import type {
  AskBankChipClient,
  AskBankTopicGroup,
  LanguageCode,
  SituationKey,
} from '../../src/types/divtara.ts';
import {getAskBankTopicLabel} from '../../src/lib/i18n.ts';
import {buildAskBankSeedRows} from '../content/askBankSeed.ts';
import {normalizeLanguage} from '../guidance/language.ts';

export const ASK_BANK_TOPIC_ORDER: readonly AskBankTopic[] = [
  'career',
  'marriage_love',
  'blocks',
  'timing',
  'money',
  'study',
  'family_children',
  'move',
  'health_general',
] as const;

/**
 * Computes benchmarked age band from YYYY-MM-DD birthDate.
 * - 18-24: first job, studies, exams
 * - 25-34: marriage timing, love vs arranged, job switch
 * - 35-44: job stability, keeping marriage strong, business, children's education
 * - 45+: money security, property, children's marriage, parents' care
 */
export function computeAgeBandFromDob(
  dob: string | null | undefined,
  now: Date = new Date()
): Exclude<AskBankAgeBand, 'all'> | null {
  if (!dob || typeof dob !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob.trim());
  if (!match) return null;

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (!Number.isFinite(year) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  let age = now.getUTCFullYear() - year;
  const curMonth = now.getUTCMonth() + 1;
  const curDay = now.getUTCDate();
  if (curMonth < month || (curMonth === month && curDay < day)) {
    age -= 1;
  }

  if (age < 13 || age > 120) return null;
  if (age <= 24) return '18-24';
  if (age <= 34) return '25-34';
  if (age <= 44) return '35-44';
  return '45+';
}

export function getAskBankText(row: AskBankRow, language: LanguageCode): string {
  const lang = normalizeLanguage(language);
  if (lang === 'hinglish' && row.text_hinglish?.trim()) return row.text_hinglish.trim();
  if (lang === 'hi' && row.text_hi?.trim()) return row.text_hi.trim();
  return row.text_en.trim();
}

function dailyRotationOffset(dateIst: string, rowId: string): number {
  const digest = crypto.createHash('sha256').update(`${dateIst}:${rowId}`).digest();
  // Returns a smooth 0..7.99 daily rotation nudge so high-weight items still lead
  // while rotating cleanly across days.
  return (digest.readUInt16BE(0) % 800) / 100;
}

export interface SelectAskBankInput {
  bundle: ContentBundle;
  situation: SituationKey;
  dob?: string | null;
  ageBandOverride?: Exclude<AskBankAgeBand, 'all'> | null;
  userStatus?: string | null;
  contextChips?: string[];
  language?: LanguageCode;
  dateIst: string;
  count?: number;
}

export interface SelectAskBankResult {
  ageBand: Exclude<AskBankAgeBand, 'all'> | null;
  chips: AskBankChipClient[];
  moreByTopic: AskBankTopicGroup[];
}

function toClientChip(row: AskBankRow, lang: LanguageCode): AskBankChipClient {
  return {
    id: row.id,
    text: getAskBankText(row, lang),
    topic: row.topic,
    topicLabel: getAskBankTopicLabel(row.topic, lang),
    situation: row.situation,
    ageBand: row.ageBand,
    weight: row.weight,
  };
}

/**
 * Selects 6 suggested Ask chips tailored to the user's situation + age band from DOB + status,
 * highest weight first, rotating deterministically every IST day, plus returns all active
 * questions grouped by topic for the "More questions" sheet.
 */
export function selectAskBankChips(input: SelectAskBankInput): SelectAskBankResult {
  const lang = normalizeLanguage(input.language);
  const count = Math.max(1, Math.min(12, input.count ?? 6));
  const ageBand =
    input.ageBandOverride !== undefined
      ? input.ageBandOverride
      : computeAgeBandFromDob(input.dob);

  const rawRows =
    input.bundle.ask_bank && input.bundle.ask_bank.length > 0
      ? input.bundle.ask_bank
      : buildAskBankSeedRows();
  const activeRows = rawRows.filter((r) => r.status !== 'INACTIVE');

  const statusTokens = new Set(
    [input.userStatus ?? '', ...(input.contextChips ?? [])]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  const scored = activeRows.map((row) => {
    let score = row.weight; // 1..100 base weight

    // Situation match
    if (row.situation === input.situation) {
      score += 48;
    } else if (row.situation === 'all') {
      // Blocks / universal timing questions stay relevant across situations
      score += 18;
    }

    // Age band match from DOB
    if (ageBand) {
      if (row.ageBand === ageBand) {
        score += 38;
      } else if (row.ageBand === 'all') {
        score += 12;
      } else {
        // Different explicit age band gets penalized so 18-24 don't see 45+ retirement questions
        score -= 22;
      }
    } else if (row.ageBand === 'all') {
      score += 14;
    }

    // User stage / status match (e.g., Married, Single, Offer in hand, Business)
    if (row.user_stage) {
      const stageLower = row.user_stage.trim().toLowerCase();
      let matchedStage = false;
      for (const tok of statusTokens) {
        if (tok === stageLower || tok.includes(stageLower) || stageLower.includes(tok)) {
          matchedStage = true;
          break;
        }
      }
      score += matchedStage ? 24 : -6;
    }

    // Prefer ACTIVE over DRAFT slightly if admin published curated overrides
    if (row.status === 'ACTIVE') {
      score += 3;
    }

    // Deterministic daily rotation so chips refresh each IST day without breaking weight ranking
    const rotation = dailyRotationOffset(input.dateIst, row.id);
    const totalScore = score + rotation;

    return {row, totalScore};
  });

  scored.sort((a, b) => b.totalScore - a.totalScore || b.row.weight - a.row.weight);

  // Pick top `count` chips while preventing a single topic from crowding out all 6 slots
  // (allow up to 4 from the primary topic so career/love/etc. stay focused while mixing in blocks/timing).
  const picked: AskBankRow[] = [];
  const topicCounts = new Map<string, number>();

  for (const item of scored) {
    if (picked.length >= count) break;
    const tCount = topicCounts.get(item.row.topic) ?? 0;
    const maxPerTopic = picked.length < 4 ? 4 : 3;
    if (tCount >= maxPerTopic && activeRows.length > count * 2) continue;
    picked.push(item.row);
    topicCounts.set(item.row.topic, tCount + 1);
  }

  // Fill any remaining slots if strict cap skipped items
  if (picked.length < count) {
    const pickedIds = new Set(picked.map((p) => p.id));
    for (const item of scored) {
      if (picked.length >= count) break;
      if (!pickedIds.has(item.row.id)) {
        picked.push(item.row);
        pickedIds.add(item.row.id);
      }
    }
  }

  // Build "More questions" grouped by topic, highest weight first within each topic
  const byTopicMap = new Map<AskBankTopic, AskBankRow[]>();
  for (const topic of ASK_BANK_TOPIC_ORDER) {
    byTopicMap.set(topic, []);
  }
  for (const row of activeRows) {
    const arr = byTopicMap.get(row.topic) ?? [];
    arr.push(row);
    byTopicMap.set(row.topic, arr);
  }

  const moreByTopic: AskBankTopicGroup[] = [];
  for (const topic of ASK_BANK_TOPIC_ORDER) {
    const rows = byTopicMap.get(topic) ?? [];
    if (rows.length === 0) continue;
    rows.sort((a, b) => {
      const aAge = ageBand && a.ageBand === ageBand ? 1 : 0;
      const bAge = ageBand && b.ageBand === ageBand ? 1 : 0;
      if (bAge !== aAge) return bAge - aAge;
      return b.weight - a.weight;
    });
    moreByTopic.push({
      topic,
      label: getAskBankTopicLabel(topic, lang),
      chips: rows.map((r) => toClientChip(r, lang)),
    });
  }

  return {
    ageBand,
    chips: picked.map((r) => toClientChip(r, lang)),
    moreByTopic,
  };
}
