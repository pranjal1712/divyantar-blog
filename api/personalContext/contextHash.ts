import crypto from 'node:crypto';
import type {PillarKey} from '../../src/types/compass.ts';
import type {TimeConfidence} from '../../src/types/divtara.ts';

export interface ContextHashInput {
  incomeSources?: string[] | null;
  dependents?: string[] | null;
  biggestWorries?: string[] | null;
  primaryFocus?: PillarKey | string | null;
  secondaryFocus?: PillarKey | string | null;
  intakeAnswers?: Record<string, string> | null;
  unsettledNote?: string | null;
  note?: string | null;
  contextAnswers?: number[] | null;
  birthDate?: string | null;
  birthTime?: string | null;
  timeConfidence?: TimeConfidence | string | null;
}

function normalizeStringArray(items?: string[] | null): string[] {
  if (!Array.isArray(items)) return [];
  return Array.from(
    new Set(
      items
        .map((item) => String(item ?? '').trim().toLowerCase())
        .filter(Boolean)
    )
  ).sort();
}

function normalizeRecord(rec?: Record<string, string> | null): Record<string, string> {
  if (!rec || typeof rec !== 'object') return {};
  const out: Record<string, string> = {};
  for (const key of Object.keys(rec).sort()) {
    const val = String(rec[key] ?? '').trim().toLowerCase();
    if (val) out[key] = val;
  }
  return out;
}

/**
 * Deterministic SHA-256 hash of a user's personal context and birth-time state.
 * Used to key and invalidate Ask answers, Suggested Questions, Clarity Packs, and Summaries
 * immediately whenever the user updates their intake, focus, notes, or birth details.
 */
export function computeContextHash(input: ContextHashInput): string {
  const canonical = {
    incomeSources: normalizeStringArray(input.incomeSources),
    dependents: normalizeStringArray(input.dependents),
    biggestWorries: normalizeStringArray(input.biggestWorries),
    primaryFocus: String(input.primaryFocus ?? '').trim().toLowerCase(),
    secondaryFocus: String(input.secondaryFocus ?? '').trim().toLowerCase(),
    intakeAnswers: normalizeRecord(input.intakeAnswers),
    unsettledNote: String(input.unsettledNote ?? '').trim().toLowerCase(),
    note: String(input.note ?? '').trim().toLowerCase(),
    contextAnswers: Array.isArray(input.contextAnswers)
      ? input.contextAnswers.filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)
      : [],
    birthDate: String(input.birthDate ?? '').trim(),
    birthTime: String(input.birthTime ?? '').trim(),
    timeConfidence: String(input.timeConfidence ?? '').trim().toLowerCase(),
  };

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical))
    .digest('hex')
    .slice(0, 16);
}
