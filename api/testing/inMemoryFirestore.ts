import crypto from 'crypto';
import type {Firestore} from 'firebase-admin/firestore';

type PlainDoc = Record<string, unknown>;

interface QueryFilter {
  field: string;
  op: string;
  value: unknown;
}

interface QueryOrder {
  field: string;
  direction: 'asc' | 'desc';
}

function cloneValue<T>(val: T): T {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) return new Date(val.getTime()) as unknown as T;
  if (Array.isArray(val)) return val.map((item) => cloneValue(item)) as unknown as T;
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      return obj as T;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = cloneValue(v);
      }
    }
    return out as T;
  }
  return val;
}

function getNestedField(doc: PlainDoc, fieldPath: string): unknown {
  const parts = fieldPath.split('.');
  let cur: unknown = doc;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

function matchesFilter(doc: PlainDoc, f: QueryFilter): boolean {
  const val = getNestedField(doc, f.field);
  switch (f.op) {
    case '==':
      return val === f.value;
    case '!=':
      return val !== f.value;
    case '<':
      return compareValues(val, f.value) < 0;
    case '<=':
      return compareValues(val, f.value) <= 0;
    case '>':
      return compareValues(val, f.value) > 0;
    case '>=':
      return compareValues(val, f.value) >= 0;
    case 'in':
      return Array.isArray(f.value) && f.value.includes(val);
    case 'array-contains':
      return Array.isArray(val) && val.includes(f.value);
    default:
      return false;
  }
}

function deepMerge(target: PlainDoc, patch: PlainDoc): PlainDoc {
  const result = cloneValue(target);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (
      v !== null &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      !(v instanceof Date) &&
      result[k] !== null &&
      typeof result[k] === 'object' &&
      !Array.isArray(result[k]) &&
      !(result[k] instanceof Date)
    ) {
      result[k] = deepMerge(result[k] as PlainDoc, v as PlainDoc);
    } else {
      result[k] = cloneValue(v);
    }
  }
  return result;
}

/**
 * Isolated in-process Firestore test double used strictly under automated test runs
 * when FIRESTORE_EMULATOR_HOST is not configured. Guarantees ZERO network traffic
 * and ZERO reads/writes/deletes against the live Firestore database.
 */
class InMemoryFirestore {
  public readonly __isIsolatedTestDb = true;
  public readonly __projectId = 'demo-divtara-test';
  public readonly __databaseId = 'isolated-test-memory';

  // Map from full document path (e.g. "openLoops/loop_123" or "users/qa_1/consentLogs/abc") -> data
  private readonly store = new Map<string, PlainDoc>();

  public clearAll(): void {
    this.store.clear();
  }

  public getDocumentCount(): number {
    return this.store.size;
  }

  public listCollections(): Promise<Array<{id: string; path: string}>> {
    const names = new Set<string>();
    for (const fullPath of this.store.keys()) {
      const first = fullPath.split('/')[0];
      if (first) names.add(first);
    }
    return Promise.resolve(
      Array.from(names)
        .sort()
        .map((id) => ({id, path: id}))
    );
  }

  public async getAll(...docRefs: Array<{id: string; path: string}>) {
    return docRefs.map((ref) => {
      const existing = this.store.get(ref.path);
      return {
        id: ref.id,
        exists: existing !== undefined,
        ref,
        data: () => (existing !== undefined ? cloneValue(existing) : undefined),
      };
    });
  }

  public collection(collectionPath: string) {
    const cleanCol = collectionPath.replace(/^\/+|\/+$/g, '');
    return this.createQuery(cleanCol, [], [], null, null);
  }

  public doc(docPath: string) {
    const cleanPath = docPath.replace(/^\/+|\/+$/g, '');
    const parts = cleanPath.split('/');
    const id = parts[parts.length - 1] ?? '';
    return this.createDocRef(cleanPath, id);
  }

  public batch() {
    const ops: Array<() => void> = [];
    const batchObj = {
      set: (docRef: {path: string}, data: PlainDoc, options?: {merge?: boolean}) => {
        ops.push(() => {
          const existing = this.store.get(docRef.path);
          if (options?.merge && existing) {
            this.store.set(docRef.path, deepMerge(existing, data));
          } else {
            this.store.set(docRef.path, cloneValue(data));
          }
        });
        return batchObj;
      },
      update: (docRef: {path: string}, data: PlainDoc) => {
        ops.push(() => {
          const existing = this.store.get(docRef.path) ?? {};
          this.store.set(docRef.path, deepMerge(existing, data));
        });
        return batchObj;
      },
      delete: (docRef: {path: string}) => {
        ops.push(() => {
          this.store.delete(docRef.path);
        });
        return batchObj;
      },
      commit: async () => {
        for (const fn of ops) fn();
        return [];
      },
    };
    return batchObj;
  }

  private txChain: Promise<unknown> = Promise.resolve();

  public async runTransaction<T>(
    updateFunction: (tx: {
      get: (docRef: {path: string; id: string; get: () => Promise<unknown>}) => Promise<unknown>;
      set: (docRef: {path: string}, data: PlainDoc, options?: {merge?: boolean}) => unknown;
      update: (docRef: {path: string}, data: PlainDoc) => unknown;
      delete: (docRef: {path: string}) => unknown;
    }) => Promise<T>
  ): Promise<T> {
    const execute = async (): Promise<T> => {
      const stagedOps: Array<() => void> = [];
      const tx = {
        get: async (docRef: {path: string; id: string; get: () => Promise<unknown>}) =>
          docRef.get(),
        set: (docRef: {path: string}, data: PlainDoc, options?: {merge?: boolean}) => {
          stagedOps.push(() => {
            const existing = this.store.get(docRef.path);
            if (options?.merge && existing) {
              this.store.set(docRef.path, deepMerge(existing, data));
            } else {
              this.store.set(docRef.path, cloneValue(data));
            }
          });
          return tx;
        },
        update: (docRef: {path: string}, data: PlainDoc) => {
          stagedOps.push(() => {
            const existing = this.store.get(docRef.path);
            if (!existing) {
              throw new Error(`NOT_FOUND: Document ${docRef.path} does not exist`);
            }
            this.store.set(docRef.path, deepMerge(existing, data));
          });
          return tx;
        },
        delete: (docRef: {path: string}) => {
          stagedOps.push(() => {
            this.store.delete(docRef.path);
          });
          return tx;
        },
      };

      const result = await updateFunction(tx);
      for (const op of stagedOps) op();
      return result;
    };

    const next = this.txChain.then(execute, execute);
    this.txChain = next.catch(() => {});
    return next;
  }

  private createDocRef(fullPath: string, id: string) {
    const ref = {
      id,
      path: fullPath,
      collection: (subCollection: string) => {
        const subClean = subCollection.replace(/^\/+|\/+$/g, '');
        return this.createQuery(`${fullPath}/${subClean}`, [], [], null, null);
      },
      listCollections: async () => {
        const subPrefix = `${fullPath}/`;
        const parentDepth = fullPath.split('/').length;
        const subNames = new Set<string>();
        for (const key of this.store.keys()) {
          if (!key.startsWith(subPrefix)) continue;
          const parts = key.split('/');
          if (parts.length >= parentDepth + 2) {
            subNames.add(parts[parentDepth]);
          }
        }
        return Array.from(subNames)
          .sort()
          .map((subId) => ({id: subId, path: `${fullPath}/${subId}`}));
      },
      get: async () => {
        const existing = this.store.get(fullPath);
        return {
          id,
          exists: existing !== undefined,
          ref,
          data: () => (existing !== undefined ? cloneValue(existing) : undefined),
        };
      },
      set: async (data: PlainDoc, options?: {merge?: boolean}) => {
        const existing = this.store.get(fullPath);
        if (options?.merge && existing) {
          this.store.set(fullPath, deepMerge(existing, data));
        } else {
          this.store.set(fullPath, cloneValue(data));
        }
        return {};
      },
      update: async (data: PlainDoc) => {
        const existing = this.store.get(fullPath);
        if (!existing) {
          throw new Error(`NOT_FOUND: Document ${fullPath} does not exist`);
        }
        this.store.set(fullPath, deepMerge(existing, data));
        return {};
      },
      delete: async () => {
        this.store.delete(fullPath);
        return {};
      },
    };
    return ref;
  }

  private createQuery(
    collectionPath: string,
    filters: QueryFilter[],
    orders: QueryOrder[],
    limitCount: number | null,
    startAfterCursor: {id?: string; values?: unknown[]} | null,
    selectedFields: string[] | null = null
  ) {
    const prefix = `${collectionPath}/`;
    const expectedSegments = collectionPath.split('/').length + 1;

    const executeMatch = () => {
      const matched: Array<{id: string; path: string; data: PlainDoc}> = [];
      for (const [fullPath, data] of this.store.entries()) {
        if (!fullPath.startsWith(prefix)) continue;
        const segments = fullPath.split('/');
        if (segments.length !== expectedSegments) continue;
        if (filters.every((f) => matchesFilter(data, f))) {
          matched.push({
            id: segments[segments.length - 1],
            path: fullPath,
            data,
          });
        }
      }

      if (orders.length > 0) {
        matched.sort((a, b) => {
          for (const o of orders) {
            const aVal = o.field === '__name__' ? a.id : getNestedField(a.data, o.field);
            const bVal = o.field === '__name__' ? b.id : getNestedField(b.data, o.field);
            const cmp = compareValues(aVal, bVal);
            if (cmp !== 0) return o.direction === 'desc' ? -cmp : cmp;
          }
          return 0;
        });
      }

      let afterCursor = matched;
      if (startAfterCursor !== null) {
        if (startAfterCursor.id && !startAfterCursor.values) {
          const idx = matched.findIndex((m) => m.id === startAfterCursor.id);
          afterCursor =
            idx >= 0 ? matched.slice(idx + 1) : matched.filter((m) => m.id > startAfterCursor.id!);
        } else if (startAfterCursor.values && startAfterCursor.values.length > 0 && orders.length > 0) {
          const vals = startAfterCursor.values;
          afterCursor = matched.filter((m) => {
            for (let i = 0; i < Math.min(orders.length, vals.length); i++) {
              const o = orders[i];
              const mVal = o.field === '__name__' ? m.id : getNestedField(m.data, o.field);
              const cmp = compareValues(mVal, vals[i]);
              if (cmp !== 0) {
                return o.direction === 'desc' ? cmp < 0 : cmp > 0;
              }
            }
            return false;
          });
        }
      }
      return afterCursor;
    };

    const queryObj = {
      id: collectionPath.split('/').pop() ?? collectionPath,
      path: collectionPath,
      doc: (docId?: string) => {
        const id =
          docId && docId.trim().length > 0
            ? docId.trim()
            : crypto.randomUUID().replace(/-/g, '').slice(0, 20);
        return this.createDocRef(`${collectionPath}/${id}`, id);
      },
      add: async (data: PlainDoc) => {
        const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
        const ref = this.createDocRef(`${collectionPath}/${id}`, id);
        await ref.set(data);
        return ref;
      },
      where: (field: string, op: string, value: unknown) =>
        this.createQuery(
          collectionPath,
          [...filters, {field, op, value}],
          orders,
          limitCount,
          startAfterCursor,
          selectedFields
        ),
      orderBy: (field: string, direction: 'asc' | 'desc' = 'asc') =>
        this.createQuery(
          collectionPath,
          filters,
          [...orders, {field, direction}],
          limitCount,
          startAfterCursor,
          selectedFields
        ),
      select: (...fields: string[]) =>
        this.createQuery(
          collectionPath,
          filters,
          orders,
          limitCount,
          startAfterCursor,
          fields.length > 0 ? fields : null
        ),
      startAfter: (...cursors: unknown[]) => {
        if (cursors.length === 1) {
          const cursor = cursors[0];
          if (cursor && typeof cursor === 'object' && 'id' in cursor) {
            return this.createQuery(
              collectionPath,
              filters,
              orders,
              limitCount,
              {id: String((cursor as {id: unknown}).id)},
              selectedFields
            );
          }
          if (orders.length > 0) {
            return this.createQuery(
              collectionPath,
              filters,
              orders,
              limitCount,
              {values: [cursor]},
              selectedFields
            );
          }
          return this.createQuery(
            collectionPath,
            filters,
            orders,
            limitCount,
            typeof cursor === 'string' ? {id: cursor} : null,
            selectedFields
          );
        }
        return this.createQuery(
          collectionPath,
          filters,
          orders,
          limitCount,
          {values: cursors},
          selectedFields
        );
      },
      limit: (n: number) =>
        this.createQuery(collectionPath, filters, orders, n, startAfterCursor, selectedFields),
      count: () => ({
        get: async () => {
          const all = executeMatch();
          return {
            data: () => ({count: all.length}),
          };
        },
      }),
      get: async () => {
        const afterCursor = executeMatch();
        const sliced =
          limitCount !== null ? afterCursor.slice(0, Math.max(0, limitCount)) : afterCursor;
        const docs = sliced.map((item) => {
          const ref = this.createDocRef(item.path, item.id);
          const pickData = () => {
            if (!selectedFields) return cloneValue(item.data);
            const out: PlainDoc = {};
            for (const f of selectedFields) {
              const val = getNestedField(item.data, f);
              if (val !== undefined) out[f] = cloneValue(val);
            }
            return out;
          };
          return {
            id: item.id,
            exists: true,
            ref,
            data: pickData,
          };
        });

        return {
          empty: docs.length === 0,
          size: docs.length,
          docs,
          forEach: (cb: (docSnap: (typeof docs)[number]) => void) => docs.forEach(cb),
        };
      },
    };
    return queryObj;
  }
}

let singletonTestDb: InMemoryFirestore | null = null;

export function getInMemoryTestFirestore(): Firestore {
  if (!singletonTestDb) {
    singletonTestDb = new InMemoryFirestore();
  }
  return singletonTestDb as unknown as Firestore;
}

export function createInMemoryFirestoreForTest(): Firestore {
  return new InMemoryFirestore() as unknown as Firestore;
}

export function resetInMemoryTestFirestore(): void {
  singletonTestDb?.clearAll();
}
