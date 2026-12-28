import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { n as store } from "./store_BMEqhbkB.mjs";
// src/pages/media/[file].ts
var _file__exports = /* @__PURE__ */ __exportAll({ GET: () => GET });
var GET = async ({ params }) => {
	const m = params.file?.match(/^(u-[a-f0-9]{16})-(320|560|800|1200|og)\.(webp|jpg)$/);
	const bytes = m && m[2] === "og" === (m[3] === "jpg") && await store.getFile(m[1], m[2]);
	if (!bytes) return new Response("Not found", { status: 404 });
	return new Response(new Uint8Array(bytes), { headers: {
		"Content-Type": m[3] === "jpg" ? "image/jpeg" : "image/webp",
		"Cache-Control": "public, max-age=31536000, immutable",
		"X-Content-Type-Options": "nosniff"
	} });
};
// \0virtual:astro:page:src/pages/media/[file]@_@ts
var page = () => _file__exports;
export { page };
