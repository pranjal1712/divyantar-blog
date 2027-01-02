import crypto from 'node:crypto';
import type {
  ConsoleAdminEntry,
  ConsoleAuditEntry,
  ConsoleRole,
} from '../../src/types/consoleData.ts';
import {deriveStablePhoneUid} from '../auth/fixedCode.ts';
import {
  getConsoleAdminEmails,
  getConsoleAstrologerEmails,
} from '../config/launchFlags.ts';
import {
  getAdminDb,
  getDecodedTokenPhone,
  isPhoneInAdminPhones,
  normalizeE164Phone,
  verifyBearerToken,
} from '../firebaseAdmin.ts';

export interface VerifiedConsoleToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  phone?: string | null;
  claims?: Record<string, unknown>;
}

export interface ConsoleActor {
  uid: string;
  email: string;
  phone?: string | null;
  role: ConsoleRole;
  adminDocId: string;
}

const VALID_ROLES = new Set<ConsoleRole>(['owner', 'astrologer', 'analyst']);
const BOOTSTRAP_OWNER_EMAIL = (
  process.env.CONSOLE_BOOTSTRAP_OWNER_EMAIL || 'ankit.iitv@gmail.com'
)
  .trim()
  .toLowerCase();

type TokenVerifierFn = (
  authHeader: string | undefined
) => Promise<VerifiedConsoleToken | null>;

let testTokenVerifier: TokenVerifierFn | null = null;

/**
 * Test-only hook allowing unit/integration tests to verify synthetic tokens without live Google IAM.
 * Never active unless explicitly set by a test harness.
 */
export function setConsoleTokenVerifierForTest(fn: TokenVerifierFn | null): void {
  testTokenVerifier = fn;
}

export function normalizeConsoleRole(rawRole: unknown): ConsoleRole {
  if (typeof rawRole === 'string') {
    const lower = rawRole.trim().toLowerCase() as ConsoleRole;
    if (VALID_ROLES.has(lower)) {
      return lower;
    }
  }
  // Requirement: every existing admins doc without an explicit new role (or legacy 'admin') becomes 'owner'
  return 'owner';
}

export function normalizeEmail(rawEmail: string | null | undefined): string {
  return String(rawEmail ?? '').trim().toLowerCase();
}

export function isValidAdminEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/**
 * Verifies a Firebase ID token (Phone Auth, Google Auth, or Custom Token) or valid
 * signed session token from `Authorization: Bearer <token>` on the server.
 */
export async function verifyConsoleIdToken(
  authHeader: string | undefined
): Promise<VerifiedConsoleToken | null> {
  if (testTokenVerifier) {
    return testTokenVerifier(authHeader);
  }
  const decoded = await verifyBearerToken(authHeader);
  if (!decoded) {
    return null;
  }

  const email = normalizeEmail(decoded.email);
  const phone = getDecodedTokenPhone(decoded);
  const claims = decoded as Record<string, unknown>;
  const hasExplicitStaffClaim =
    claims.role === 'admin' ||
    claims.role === 'owner' ||
    claims.role === 'guide' ||
    claims.role === 'astrologer' ||
    claims.role === 'analyst' ||
    claims.admin === true ||
    claims.guide === true;

  if (!email && !phone && !hasExplicitStaffClaim) {
    return null;
  }

  return {
    uid: decoded.uid,
    email,
    emailVerified: email ? decoded.email_verified !== false : false,
    name: typeof decoded.name === 'string' ? decoded.name : undefined,
    phone,
    claims,
  };
}

function resolveRoleFromClaims(claims: Record<string, unknown> | undefined): ConsoleRole | null {
  if (!claims) return null;
  const rawRole = typeof claims.role === 'string' ? claims.role.trim().toLowerCase() : '';
  if (rawRole === 'owner' || rawRole === 'admin' || claims.admin === true) {
    return 'owner';
  }
  if (rawRole === 'astrologer' || rawRole === 'guide' || claims.guide === true) {
    return 'astrologer';
  }
  if (rawRole === 'analyst') {
    return 'analyst';
  }
  return null;
}

/**
 * Resolves the console role from the `admins` collection, configured allowlists,
 * `ADMIN_PHONES`, verified custom claims, or the `guides` collection.
 * - Matches allowlisted emails (`CONSOLE_ADMIN_EMAILS`, `CONSOLE_ASTROLOGER_EMAILS`, `admins` docs).
 * - Matches verified phone numbers (`ADMIN_PHONES`, `admins` docs by phone / uid / canonical phone uid).
 * - Matches verified Firebase custom claims (`owner`/`admin`, `guide`/`astrologer`, `analyst`).
 * - Everyone else receives `null` (caller MUST return HTTP 403 `No access`).
 */
export async function resolveConsoleActor(
  decoded: VerifiedConsoleToken
): Promise<ConsoleActor | null> {
  const email = decoded.emailVerified !== false ? normalizeEmail(decoded.email) : '';
  const phone = normalizeE164Phone(decoded.phone);
  const claimRole = resolveRoleFromClaims(decoded.claims);
  if (!email && !phone && !claimRole) return null;

  const stablePhoneUid = phone ? deriveStablePhoneUid(phone) : null;
  const db = getAdminDb();
  const snap = await db.collection('admins').get();

  let matchedDoc: {id: string; data: Record<string, unknown>} | null = null;

  for (const doc of snap.docs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    const docEmail = normalizeEmail(typeof data.email === 'string' ? data.email : '');
    const docPhone = typeof data.phone === 'string' ? normalizeE164Phone(data.phone) : null;

    // Match by verified email (primary for email staff)
    if (email && (docEmail === email || doc.id.toLowerCase() === email)) {
      matchedDoc = {id: doc.id, data};
      break;
    }
    // Match by verified E.164 phone number
    if (phone && docPhone && docPhone === phone) {
      matchedDoc = {id: doc.id, data};
      break;
    }
    // Match by uid or canonical phone uid (provided doc doesn't belong to a different email)
    const uidMatches =
      doc.id === decoded.uid ||
      data.uid === decoded.uid ||
      (stablePhoneUid !== null && (doc.id === stablePhoneUid || data.uid === stablePhoneUid));
    if (uidMatches && (!docEmail || !email || docEmail === email)) {
      matchedDoc = {id: doc.id, data};
    }
  }

  // Auto-provision configured console admins/astrologers/ADMIN_PHONES into `admins`
  if (!matchedDoc) {
    const configuredAdmins = getConsoleAdminEmails();
    const configuredAstrologers = getConsoleAstrologerEmails();
    let provisionedRole: ConsoleRole | null = null;
    let addedBy = 'config_allowlist';

    if (email && configuredAdmins.includes(email)) {
      provisionedRole = 'owner';
    } else if (email && BOOTSTRAP_OWNER_EMAIL && email === BOOTSTRAP_OWNER_EMAIL) {
      provisionedRole = 'owner';
      addedBy = 'bootstrap';
    } else if (email && configuredAstrologers.includes(email)) {
      provisionedRole = 'astrologer';
    } else if (phone && isPhoneInAdminPhones(phone)) {
      provisionedRole = 'owner';
      addedBy = 'ADMIN_PHONES';
    }

    if (provisionedRole) {
      const nowIso = new Date().toISOString();
      const docId = email
        ? `email_${email.replace(/[^a-z0-9]/g, '_')}`
        : decoded.uid;
      const seededData: Record<string, unknown> = {
        uid: decoded.uid,
        role: provisionedRole,
        addedBy,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      if (email) seededData.email = email;
      if (phone) seededData.phone = phone;
      await db.collection('admins').doc(docId).set(seededData, {merge: true});
      return {
        uid: decoded.uid,
        email: email || '',
        phone,
        role: provisionedRole,
        adminDocId: docId,
      };
    }

    // Verified custom claims (e.g. admin/owner/guide/astrologer/analyst set via Firebase Admin)
    if (claimRole) {
      return {
        uid: decoded.uid,
        email: email || '',
        phone,
        role: claimRole,
        adminDocId: `claim_${decoded.uid}`,
      };
    }

    // Guides collection fallback (for guide/astrologer accounts granted via guides/{uid})
    try {
      const guidesSnap = await db.collection('guides').get();
      for (const gDoc of guidesSnap.docs) {
        const gData = (gDoc.data() ?? {}) as Record<string, unknown>;
        const gPhone = typeof gData.phone === 'string' ? normalizeE164Phone(gData.phone) : null;
        if (
          gDoc.id === decoded.uid ||
          gData.uid === decoded.uid ||
          (stablePhoneUid !== null && (gDoc.id === stablePhoneUid || gData.uid === stablePhoneUid)) ||
          (phone && gPhone === phone)
        ) {
          return {
            uid: decoded.uid,
            email: email || '',
            phone,
            role: 'astrologer',
            adminDocId: `guide_${gDoc.id}`,
          };
        }
      }
    } catch {
      // Non-fatal
    }

    return null;
  }

  const resolvedRole =
    email && BOOTSTRAP_OWNER_EMAIL && email === BOOTSTRAP_OWNER_EMAIL
      ? 'owner'
      : normalizeConsoleRole(matchedDoc.data.role);
  const resolvedEmail = normalizeEmail(
    typeof matchedDoc.data.email === 'string' && matchedDoc.data.email
      ? matchedDoc.data.email
      : email
  );
  const needsBackfill =
    matchedDoc.data.role !== resolvedRole ||
    (!matchedDoc.data.email && Boolean(email)) ||
    (!matchedDoc.data.phone && Boolean(phone)) ||
    !matchedDoc.data.uid;

  if (needsBackfill) {
    const patch: Record<string, unknown> = {
      role: resolvedRole,
      uid:
        typeof matchedDoc.data.uid === 'string' && matchedDoc.data.uid
          ? matchedDoc.data.uid
          : decoded.uid,
      updatedAt: new Date().toISOString(),
    };
    if (resolvedEmail) patch.email = resolvedEmail;
    if (phone && !matchedDoc.data.phone) patch.phone = phone;
    void db
      .collection('admins')
      .doc(matchedDoc.id)
      .set(patch, {merge: true})
      .catch(() => {});
  }

  return {
    uid: decoded.uid,
    email: resolvedEmail,
    phone:
      phone ||
      (typeof matchedDoc.data.phone === 'string'
        ? normalizeE164Phone(matchedDoc.data.phone)
        : null),
    role: resolvedRole,
    adminDocId: matchedDoc.id,
  };
}

export async function listConsoleAdmins(): Promise<ConsoleAdminEntry[]> {
  const db = getAdminDb();
  const snap = await db.collection('admins').get();
  const entries: ConsoleAdminEntry[] = [];

  for (const doc of snap.docs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    const resolvedRole = normalizeConsoleRole(data.role);
    // Backfill legacy admins docs without valid role to 'owner'
    if (data.role !== resolvedRole) {
      void db
        .collection('admins')
        .doc(doc.id)
        .set({role: resolvedRole, updatedAt: new Date().toISOString()}, {merge: true})
        .catch(() => {});
    }

    entries.push({
      id: doc.id,
      email: normalizeEmail(typeof data.email === 'string' ? data.email : '') || (doc.id.includes('@') ? doc.id.toLowerCase() : ''),
      uid: typeof data.uid === 'string' ? data.uid : null,
      phone: typeof data.phone === 'string' ? data.phone : null,
      role: resolvedRole,
      addedBy: typeof data.addedBy === 'string' ? data.addedBy : null,
      createdAt: typeof data.createdAt === 'string' ? data.createdAt : (typeof data.grantedAt === 'string' ? data.grantedAt : null),
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
    });
  }

  return entries.sort((a, b) => {
    const roleOrder: Record<ConsoleRole, number> = {owner: 0, astrologer: 1, analyst: 2};
    const r = roleOrder[a.role] - roleOrder[b.role];
    if (r !== 0) return r;
    return (a.email || a.id).localeCompare(b.email || b.id);
  });
}

export async function upsertConsoleAdmin(input: {
  email: string;
  role: ConsoleRole;
  actorEmail: string;
}): Promise<ConsoleAdminEntry> {
  const email = normalizeEmail(input.email);
  if (!isValidAdminEmail(email)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!VALID_ROLES.has(input.role)) {
    throw new Error('Role must be owner, astrologer, or analyst.');
  }

  const db = getAdminDb();
  const snap = await db.collection('admins').get();
  let existingDocId: string | null = null;
  let existingCreatedAt: string | null = null;

  for (const doc of snap.docs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    const docEmail = normalizeEmail(typeof data.email === 'string' ? data.email : '');
    if (docEmail === email || doc.id.toLowerCase() === email) {
      existingDocId = doc.id;
      existingCreatedAt =
        typeof data.createdAt === 'string' ? data.createdAt : null;
      break;
    }
  }

  const nowIso = new Date().toISOString();
  const docId = existingDocId || `email_${email.replace(/[^a-z0-9]/g, '_')}`;
  const payload = {
    email,
    role: input.role,
    addedBy: normalizeEmail(input.actorEmail),
    createdAt: existingCreatedAt || nowIso,
    updatedAt: nowIso,
  };

  await db.collection('admins').doc(docId).set(payload, {merge: true});
  return {
    id: docId,
    email,
    role: input.role,
    addedBy: payload.addedBy,
    createdAt: payload.createdAt,
    updatedAt: payload.updatedAt,
  };
}

export async function removeConsoleAdmin(input: {
  idOrEmail: string;
  actorEmail: string;
}): Promise<{removedId: string; removedEmail: string}> {
  const target = input.idOrEmail.trim();
  const targetLower = target.toLowerCase();
  const actorLower = normalizeEmail(input.actorEmail);

  const db = getAdminDb();
  const snap = await db.collection('admins').get();

  let found: {id: string; email: string; role: ConsoleRole} | null = null;
  let ownerCount = 0;

  for (const doc of snap.docs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    const role = normalizeConsoleRole(data.role);
    const docEmail = normalizeEmail(typeof data.email === 'string' ? data.email : '');
    if (role === 'owner') ownerCount += 1;
    if (doc.id === target || doc.id.toLowerCase() === targetLower || (docEmail && docEmail === targetLower)) {
      found = {id: doc.id, email: docEmail || doc.id, role};
    }
  }

  if (!found) {
    throw new Error('Admin entry not found.');
  }
  if (found.email === actorLower) {
    throw new Error('You cannot remove your own active owner access.');
  }
  if (found.role === 'owner' && ownerCount <= 1) {
    throw new Error('At least one owner must remain in the allowlist.');
  }

  await db.collection('admins').doc(found.id).delete();
  return {removedId: found.id, removedEmail: found.email};
}

/**
 * Writes an audit record to `adminAudit` on `divyantar-prod` (NEVER legacy DB).
 */
export async function recordAdminAudit(input: {
  actor: ConsoleActor;
  action: string;
  target?: string | null;
  filters?: Record<string, string | number | boolean | null> | null;
  rowCount?: number | null;
}): Promise<ConsoleAuditEntry> {
  const id = `audit_${Date.now()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const entry: ConsoleAuditEntry = {
    id,
    actorEmail: input.actor.email || `phone_staff:${input.actor.uid}`,
    actorUid: input.actor.uid,
    actorRole: input.actor.role,
    action: input.action,
    target: input.target ?? null,
    filters: input.filters ?? null,
    rowCount: typeof input.rowCount === 'number' ? input.rowCount : null,
    createdAt: new Date().toISOString(),
  };

  try {
    await getAdminDb().collection('adminAudit').doc(id).set(entry);
  } catch (err) {
    console.warn(
      `[Divyantar Console] Failed to write adminAudit entry (${input.action}):`,
      err instanceof Error ? err.message : String(err)
    );
  }

  return entry;
}

export async function listRecentAdminAudit(limitCount = 50): Promise<ConsoleAuditEntry[]> {
  const db = getAdminDb();
  const safeLimit = Math.max(1, Math.min(limitCount, 100));
  const snap = await db
    .collection('adminAudit')
    .orderBy('createdAt', 'desc')
    .limit(safeLimit)
    .get();

  return snap.docs.map((doc) => {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    return {
      id: typeof data.id === 'string' ? data.id : doc.id,
      actorEmail: typeof data.actorEmail === 'string' ? data.actorEmail : 'unknown',
      actorUid: typeof data.actorUid === 'string' ? data.actorUid : '',
      actorRole: normalizeConsoleRole(data.actorRole),
      action: typeof data.action === 'string' ? data.action : 'view',
      target: typeof data.target === 'string' ? data.target : null,
      filters:
        data.filters && typeof data.filters === 'object'
          ? (data.filters as Record<string, string | number | boolean | null>)
          : null,
      rowCount: typeof data.rowCount === 'number' ? data.rowCount : null,
      createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    };
  });
}
