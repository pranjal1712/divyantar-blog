/**
 * Complete client-side storage & cache cleanup on account deletion and sign-out.
 * Clears localStorage, sessionStorage, IndexedDB databases, and Service Worker caches,
 * and tracks deleted/active UIDs in memory so a subsequent sign-in NEVER hydrates
 * stale data from a different or deleted account.
 */

const deletedUidsInRuntime = new Set<string>();
let activeRuntimeUid: string | null = null;

export function markAccountDeletedInClient(uid: string | null | undefined): void {
  if (uid && uid.trim()) {
    deletedUidsInRuntime.add(uid.trim());
  }
  activeRuntimeUid = null;
}

export function setActiveRuntimeUid(uid: string | null): void {
  activeRuntimeUid = uid ? uid.trim() : null;
}

export function isStaleOrDeletedAccountData(ownerUid: string | null | undefined): boolean {
  if (!ownerUid || !ownerUid.trim()) return true;
  const clean = ownerUid.trim();
  if (deletedUidsInRuntime.has(clean)) return true;
  if (activeRuntimeUid && activeRuntimeUid !== clean) return true;
  return false;
}

export function resetClientAccountGuardsForTest(): void {
  deletedUidsInRuntime.clear();
  activeRuntimeUid = null;
}

const KNOWN_IDB_NAMES = [
  'firebaseLocalStorageDb',
  'firebase-heartbeat-database',
  'firebase-installations-database',
  'firestore/[DEFAULT]/gen-lang-client-0045890588/ai-studio-divtaraastro-1fd0561a-c14e-49a7-bf29-8af4e474221b',
  'divyantar-cache',
];

export async function clearAllClientStorageAndCaches(options?: {
  deletedUid?: string | null;
}): Promise<{
  clearedLocalStorage: boolean;
  clearedSessionStorage: boolean;
  clearedIndexedDb: number;
  clearedServiceWorkerCaches: number;
}> {
  if (options?.deletedUid) {
    markAccountDeletedInClient(options.deletedUid);
  } else {
    activeRuntimeUid = null;
  }

  let clearedLocalStorage = false;
  let clearedSessionStorage = false;
  let clearedIndexedDb = 0;
  let clearedServiceWorkerCaches = 0;

  // 1) localStorage (including any phone-hash-tagged local keys)
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.clear();
      clearedLocalStorage = true;
    }
  } catch {
    // ignore private mode / sandboxed storage errors
  }

  // 2) sessionStorage
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.clear();
      clearedSessionStorage = true;
    }
  } catch {
    // ignore
  }

  // 3) IndexedDB (enumerate via indexedDB.databases() when supported + known Firebase/app DBs)
  try {
    if (typeof window !== 'undefined' && window.indexedDB) {
      const namesToDelete = new Set<string>(KNOWN_IDB_NAMES);
      const idbAny = window.indexedDB as IDBFactory & {
        databases?: () => Promise<Array<{name?: string}>>;
      };
      if (typeof idbAny.databases === 'function') {
        const listed = await idbAny.databases().catch(() => []);
        for (const dbInfo of listed) {
          if (dbInfo?.name) namesToDelete.add(dbInfo.name);
        }
      }
      await Promise.all(
        Array.from(namesToDelete).map(
          (name) =>
            new Promise<void>((resolve) => {
              try {
                const req = window.indexedDB.deleteDatabase(name);
                req.onsuccess = () => {
                  clearedIndexedDb += 1;
                  resolve();
                };
                req.onerror = () => resolve();
                req.onblocked = () => resolve();
                setTimeout(resolve, 400);
              } catch {
                resolve();
              }
            })
        )
      );
    }
  } catch {
    // ignore
  }

  // 4) Service Worker / Cache API
  try {
    if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
      const keys = await window.caches.keys();
      await Promise.all(
        keys.map(async (k) => {
          const ok = await window.caches.delete(k).catch(() => false);
          if (ok) clearedServiceWorkerCaches += 1;
        })
      );
    }
  } catch {
    // ignore
  }

  return {
    clearedLocalStorage,
    clearedSessionStorage,
    clearedIndexedDb,
    clearedServiceWorkerCaches,
  };
}
