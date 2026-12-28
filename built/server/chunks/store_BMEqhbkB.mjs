import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
// src/server/store.ts
var Conflict = class extends Error {};
var safe = (id) => {
	if (!/^[\w-]{1,120}$/.test(id)) throw new Error("bad id");
	return id;
};
function folder(root) {
	const at = (...p) => join(root, ...p);
	const read = async (file) => {
		try {
			return await readFile(file);
		} catch (e) {
			if (e.code === "ENOENT") return void 0;
			throw e;
		}
	};
	const write = async (dir, name, data) => {
		await mkdir(dir, { recursive: true });
		const tmp = join(dir, `.${randomUUID()}`);
		await writeFile(tmp, data);
		await rename(tmp, join(dir, name));
	};
	let last = Promise.resolve();
	const store = {
		async all(kind) {
			const names = await readdir(at(kind)).catch((e) => {
				if (e.code === "ENOENT") return [];
				throw e;
			});
			return (await Promise.all(names.filter((n) => /^[\w-]+\.json$/.test(n)).map((n) => store.get(kind, n.slice(0, -5))))).filter((r) => r !== void 0);
		},
		async get(kind, id) {
			const b = await read(at(kind, `${safe(id)}.json`));
			return b && JSON.parse(b.toString());
		},
		set(kind, id, row, rev) {
			const job = last.then(async () => {
				if (rev !== void 0 && ((await store.get(kind, id))?.rev ?? 0) !== rev) throw new Conflict();
				await write(at(kind), `${safe(id)}.json`, JSON.stringify(row, null, 1));
			});
			last = job.catch(() => {});
			return job;
		},
		async del(kind, id) {
			await rm(at(kind, `${safe(id)}.json`), { force: true });
		},
		putFile: (media, name, bytes) => write(at("media", safe(media)), safe(name), bytes),
		getFile: (media, name) => read(at("media", safe(media), safe(name)))
	};
	return store;
}
function firestore() {
	let ready;
	const db = () => ready ??= import("@google-cloud/firestore").then((m) => new m.Firestore({
		ignoreUndefinedProperties: true,
		projectId: process.env.BLOG_PROJECT || void 0,
		databaseId: process.env.BLOG_DATABASE || void 0
	}));
	const col = async (kind) => (await db()).collection(`blog_${kind}`);
	const file = async (media, name) => (await col("media")).doc(safe(media)).collection("files").doc(safe(name));
	return {
		all: async (kind) => (await (await col(kind)).get()).docs.map((d) => d.data()),
		get: async (kind, id) => (await (await col(kind)).doc(safe(id)).get()).data(),
		async set(kind, id, row, rev) {
			const ref = (await col(kind)).doc(safe(id));
			if (rev === void 0) {
				await ref.set(row);
				return;
			}
			await (await db()).runTransaction(async (t) => {
				if (((await t.get(ref)).data()?.rev ?? 0) !== rev) throw new Conflict();
				t.set(ref, row);
			});
		},
		async del(kind, id) {
			await (await col(kind)).doc(safe(id)).delete();
		},
		async putFile(media, name, bytes) {
			await (await file(media, name)).set({ bytes });
		},
		async getFile(media, name) {
			const b = (await (await file(media, name)).get()).data()?.bytes;
			return b && Buffer.from(b);
		}
	};
}
var store = (process.env.BLOG_STORE ? process.env.BLOG_STORE === "firestore" : !!(process.env.GAE_SERVICE || process.env.K_SERVICE)) ? firestore() : folder(process.env.BLOG_DATA || join(process.cwd(), "data"));
export { store as n, Conflict as t };
