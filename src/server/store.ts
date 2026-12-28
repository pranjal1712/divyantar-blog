// Where blogs and pictures are saved: Firestore on Google Cloud, or a folder on your own computer.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Firestore } from '@google-cloud/firestore';

export type Kind = 'posts' | 'media';
type Row = Record<string, any>;
export class Conflict extends Error {}
interface Store {
  all(kind: Kind): Promise<Row[]>;
  get(kind: Kind, id: string): Promise<Row | undefined>;
  // With `rev`, saves only if the stored copy still has that number (0: only if there is none yet)
  set(kind: Kind, id: string, row: Row, rev?: number): Promise<void>;
  del(kind: Kind, id: string): Promise<void>;
  putFile(media: string, name: string, bytes: Buffer): Promise<void>;
  getFile(media: string, name: string): Promise<Buffer | undefined>;
}
const safe = (id: string) => { if (!/^[\w-]{1,120}$/.test(id)) throw new Error('bad id'); return id; };

function folder(root: string): Store {
  const at = (...p: string[]) => join(root, ...p);
  const read = async (file: string) => { try { return await readFile(file); } catch (e: any) { if (e.code === 'ENOENT') return undefined; throw e; } };
  const write = async (dir: string, name: string, data: string | Buffer) => {
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `.${randomUUID()}`);
    await writeFile(tmp, data); await rename(tmp, join(dir, name)); // never leaves half a file
  };
  let last: Promise<unknown> = Promise.resolve(); // one save at a time
  const store: Store = {
    async all(kind) {
      const names = await readdir(at(kind)).catch((e) => { if (e.code === 'ENOENT') return [] as string[]; throw e; });
      return (await Promise.all(names.filter((n) => /^[\w-]+\.json$/.test(n)).map((n) => store.get(kind, n.slice(0, -5))))).filter((r) => r !== undefined);
    },
    async get(kind, id) { const b = await read(at(kind, `${safe(id)}.json`)); return b && JSON.parse(b.toString()); },
    set(kind, id, row, rev) {
      const job = last.then(async () => {
        if (rev !== undefined && ((await store.get(kind, id))?.rev ?? 0) !== rev) throw new Conflict();
        await write(at(kind), `${safe(id)}.json`, JSON.stringify(row, null, 1));
      });
      last = job.catch(() => {});
      return job;
    },
    async del(kind, id) { await rm(at(kind, `${safe(id)}.json`), { force: true }); },
    putFile: (media, name, bytes) => write(at('media', safe(media)), safe(name), bytes),
    getFile: (media, name) => read(at('media', safe(media), safe(name))),
  };
  return store;
}

function firestore(): Store {
  let ready: Promise<Firestore> | undefined;
  const db = () => (ready ??= import('@google-cloud/firestore').then((m) => new m.Firestore({ ignoreUndefinedProperties: true, projectId: process.env.BLOG_PROJECT || undefined, databaseId: process.env.BLOG_DATABASE || undefined })));
  const col = async (kind: Kind) => (await db()).collection(`blog_${kind}`);
  const file = async (media: string, name: string) => (await col('media')).doc(safe(media)).collection('files').doc(safe(name));
  return {
    all: async (kind) => (await (await col(kind)).get()).docs.map((d) => d.data()),
    get: async (kind, id) => (await (await col(kind)).doc(safe(id)).get()).data(),
    async set(kind, id, row, rev) {
      const ref = (await col(kind)).doc(safe(id));
      if (rev === undefined) { await ref.set(row); return; }
      await (await db()).runTransaction(async (t) => {
        if (((await t.get(ref)).data()?.rev ?? 0) !== rev) throw new Conflict();
        t.set(ref, row);
      });
    },
    async del(kind, id) { await (await col(kind)).doc(safe(id)).delete(); },
    async putFile(media, name, bytes) { await (await file(media, name)).set({ bytes }); },
    async getFile(media, name) { const b = (await (await file(media, name)).get()).data()?.bytes; return b && Buffer.from(b); },
  };
}

// App Engine and Cloud Run set GAE_SERVICE or K_SERVICE by themselves
const cloud = process.env.BLOG_STORE ? process.env.BLOG_STORE === 'firestore' : !!(process.env.GAE_SERVICE || process.env.K_SERVICE);
export const store = cloud ? firestore() : folder(process.env.BLOG_DATA || join(process.cwd(), 'data'));
