import type {
  ConsoleAskThreadItem,
  ConsoleFamilyMemberDetail,
  ConsoleRole,
  ConsoleUserDetailResponse,
  ConsoleUserRow,
} from '../../src/types/consoleData.ts';

/**
 * Masks a phone number to the required Divyantar Console format: `98•••••210`.
 * Preserves first 2 digits and last 3 digits of the local number (10 digits for India),
 * stripping country prefixes so masked output is consistent and never leaks digits.
 */
export function maskPhoneConsole(rawPhone: string | null | undefined): string {
  const cleaned = String(rawPhone ?? '').trim();
  if (!cleaned) return '—';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 5) {
    return '•••••';
  }
  const local =
    digits.length > 10 && digits.startsWith('91')
      ? digits.slice(-10)
      : digits.length > 10
        ? digits.slice(-10)
        : digits;
  const firstTwo = local.slice(0, 2);
  const lastThree = local.slice(-3);
  return `${firstTwo}•••••${lastThree}`;
}

/**
 * Converts a full name into initials for the `analyst` role (e.g. "Ankit Sharma" -> "A.S.").
 */
export function maskNameInitials(rawName: string | null | undefined): string {
  const cleaned = String(rawName ?? '').trim();
  if (!cleaned || cleaned === '—') return '—';
  const parts = cleaned
    .split(/[\s._-]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '—';
  return parts
    .slice(0, 3)
    .map((part) => `${part.charAt(0).toUpperCase()}.`)
    .join('');
}

/**
 * Reduces a YYYY-MM-DD (or similar) date of birth to year-only (`YYYY`) for the `analyst` role.
 */
export function maskDobYearOnly(rawDob: string | null | undefined): string {
  const cleaned = String(rawDob ?? '').trim();
  if (!cleaned || cleaned === '—') return '—';
  const yearMatch = cleaned.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearMatch) return yearMatch[1];
  return cleaned.slice(0, 4);
}

/**
 * Applies server-side role masking to a user directory row.
 * - owner: everything including full phone number
 * - astrologer: full name, DOB, birth time/place, gender, language; phone masked as 98•••••210
 * - analyst: initials only for name, phone masked, DOB year only
 */
export function maskUserRowForRole(row: ConsoleUserRow, role: ConsoleRole): ConsoleUserRow {
  if (role === 'owner') {
    return {...row};
  }
  if (role === 'astrologer') {
    return {
      ...row,
      phone: maskPhoneConsole(row.phone),
    };
  }
  // analyst
  return {
    ...row,
    name: maskNameInitials(row.name),
    phone: maskPhoneConsole(row.phone),
    dob: maskDobYearOnly(row.dob),
  };
}

export function maskFamilyMemberForRole(
  member: ConsoleFamilyMemberDetail,
  role: ConsoleRole
): ConsoleFamilyMemberDetail {
  if (role === 'owner' || role === 'astrologer') {
    return {...member};
  }
  return {
    ...member,
    name: maskNameInitials(member.name),
    dob: maskDobYearOnly(member.dob),
  };
}

function maskForProfileName(name: string, role: ConsoleRole): string {
  const cleaned = String(name ?? '').trim();
  if (!cleaned || role !== 'analyst') return cleaned || 'You';
  const lower = cleaned.toLowerCase();
  if (lower === 'you' || lower === 'self' || lower === 'us two' || lower === 'couple') {
    return cleaned;
  }
  return maskNameInitials(cleaned);
}

export function maskAskItemForRole(
  item: ConsoleAskThreadItem,
  role: ConsoleRole
): ConsoleAskThreadItem {
  if (role === 'owner') {
    return {...item};
  }
  if (role === 'astrologer') {
    return {
      ...item,
      userPhone: maskPhoneConsole(item.userPhone),
    };
  }
  // analyst: initials only for names, masked phone; sees full questions and answers
  return {
    ...item,
    userName: maskNameInitials(item.userName),
    userPhone: maskPhoneConsole(item.userPhone),
    forProfileName: maskForProfileName(item.forProfileName, role),
  };
}

export function maskUserDetailForRole(
  detail: Omit<ConsoleUserDetailResponse, 'role'>,
  role: ConsoleRole
): ConsoleUserDetailResponse {
  return {
    role,
    profile: maskUserRowForRole(detail.profile, role),
    familyMembers: detail.familyMembers.map((m) => maskFamilyMemberForRole(m, role)),
    asks: detail.asks.map((a) => maskAskItemForRole(a, role)),
  };
}

/**
 * Escapes a single CSV cell safely and neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
 */
export function escapeConsoleCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Builds an RFC-4180 CSV string with optional UTF-8 BOM (`\uFEFF`) so Hindi / Devanagari opens cleanly in Excel.
 */
export function buildConsoleDataCsv(
  headers: string[],
  rows: Array<Array<unknown>>,
  options?: {bom?: boolean}
): string {
  const lines = [
    headers.map(escapeConsoleCsvCell).join(','),
    ...rows.map((row) => row.map(escapeConsoleCsvCell).join(',')),
  ];
  const body = `${lines.join('\r\n')}\r\n`;
  return options?.bom ? `\uFEFF${body}` : body;
}
