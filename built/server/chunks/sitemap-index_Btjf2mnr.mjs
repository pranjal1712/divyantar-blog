import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { a as catUrl, s as url, t as CATS } from "./config_B8qRxGyy.mjs";
import { d as slugOf, l as postsFor, o as hasTopic } from "./lib_BI7-JmF4.mjs";
// src/pages/sitemap-index.xml.ts
var sitemap_index_xml_exports = /* @__PURE__ */ __exportAll({ GET: () => GET });
var GET = async ({ site }) => {
	const abs = (p) => new URL(p, site).href, langs = ["en", "hi"];
	const pages = [{ path: {
		en: url("en"),
		hi: url("hi")
	} }];
	for (const key of ["all", ...Object.keys(CATS)]) {
		const path = {};
		for (const l of langs) if (await hasTopic(l, key)) path[l] = catUrl(l, key);
		pages.push({ path });
	}
	const posts = /* @__PURE__ */ new Map();
	for (const l of langs) for (const p of await postsFor(l)) {
		const slug = slugOf(p), row = posts.get(slug) ?? {
			path: {},
			mod: p.data.updated ?? p.data.date
		};
		row.path[l] = url(l, slug);
		posts.set(slug, row);
	}
	const body = [...pages, ...posts.values()].flatMap(({ path, mod }) => langs.filter((l) => path[l]).map((l) => `<url><loc>${abs(path[l])}</loc>${mod ? `<lastmod>${mod.toISOString()}</lastmod>` : ""}${path.en && path.hi ? langs.map((x) => `<xhtml:link rel="alternate" hreflang="${x}" href="${abs(path[x])}"/>`).join("") : ""}</url>`));
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${body.join("\n")}\n</urlset>\n`, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
// \0virtual:astro:page:src/pages/sitemap-index.xml@_@ts
var page = () => sitemap_index_xml_exports;
export { page };
