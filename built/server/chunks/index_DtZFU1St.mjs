import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { _ as addAttribute, i as renderComponent, m as maybeRenderHead, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Shell } from "./Shell_BWgd1a2o.mjs";
import { t as $$Art } from "./Art_DEXEN4ND.mjs";
import { c as createComponent, t as CATS } from "./config_B8qRxGyy.mjs";
import { a as fmtShort, f as toPost, r as day, t as artOf } from "./lib_BI7-JmF4.mjs";
import { n as ready, r as remember, t as allowed } from "./auth_kyxLS5wC.mjs";
import { i as isOut, n as fresh, r as full } from "./posts_CGj_tsl7.mjs";
// src/pages/admin/index.astro
var admin_exports = /* @__PURE__ */ __exportAll({
	default: () => $$Index,
	file: () => $$file,
	url: () => $$url
});
createAstro("https://divyantar.com");
var $$Index = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Index;
	const open = allowed(Astro.cookies);
	if (open) remember(Astro.cookies);
	let docs = [], down = false;
	if (open) try {
		docs = (await fresh()).docs;
	} catch (e) {
		down = true;
		console.error("blog: the database does not answer", e);
	}
	const rows = open ? docs.map((d) => {
		const lang = d.en?.title ? "en" : "hi", state = d.status !== "live" ? d.status : isOut(d) ? "live" : "scheduled";
		return {
			d,
			state,
			title: d[lang]?.title || "No title yet",
			art: artOf(toPost(d, lang)),
			when: d.saved && state !== "scheduled" ? d.saved : d.at
		};
	}).sort((a, b) => b.when.localeCompare(a.when) || a.title.localeCompare(b.title)) : [];
	const today = rows.filter((r) => r.state === "live" && day(new Date(r.d.at)) === day(/* @__PURE__ */ new Date()) && r.d.rev).length;
	const names = {
		live: "Live",
		scheduled: "Scheduled",
		draft: "Draft",
		deleted: "Deleted"
	};
	const tabs = [
		["", "All"],
		["live", "Live"],
		["scheduled", "Scheduled"],
		["draft", "Drafts"],
		["deleted", "Deleted"]
	].map(([k, n]) => [
		k,
		n,
		rows.filter((r) => k ? r.state === k : r.state !== "deleted").length
	]).filter(([k, , c]) => c || !k || k === "live" || k === "draft");
	return renderTemplate`${renderComponent($$result, "Shell", $$Shell, {
		"title": "Blogs",
		"open": open,
		"at": "list"
	}, { "default": ($$result) => renderTemplate`${down ? renderTemplate`${maybeRenderHead($$result)}<section class="door"><h1>The blogs cannot be opened</h1><p>The database does not answer. Please send this to your developer: check Firestore for the blog (README, step 4). The error is in the server log.</p></section>` : open ? renderTemplate`<section class="wide"><div class="head"><div><h1>Blogs</h1><p>${today ? `${today} posted today` : "Nothing posted today yet"}</p></div><a class="btn" href="/blog/admin/edit/">+ New blog</a></div><div class="tools"><div class="chips" role="group" aria-label="Show">${tabs.map(([k, n, c]) => renderTemplate`<button type="button"${addAttribute(k, "data-tab")}${addAttribute(k ? "false" : "true", "aria-pressed")}>${n} <i>${c}</i></button>`)}</div><input type="search" data-find placeholder="Search blogs" aria-label="Search blogs"></div><ul class="rows">${rows.map(({ d, state, title, art }) => renderTemplate`<li${addAttribute(state, "data-state")}${addAttribute(`${d.en?.title ?? ""} ${d.hi?.title ?? ""} ${d.slug} ${CATS[d.category].en}`.toLowerCase(), "data-text")}${addAttribute(state === "deleted", "hidden")}>${renderComponent($$result, "Art", $$Art, {
		"name": art,
		"sizes": "96px"
	})}<div class="what"><a class="name"${addAttribute(`/blog/admin/edit/?slug=${d.slug}`, "href")}${addAttribute(d.en?.title ? "en" : "hi", "lang")}>${title}</a><small>${CATS[d.category].en} · ${full(d.en) && full(d.hi) ? "English and Hindi" : full(d.hi) ? "Hindi only" : full(d.en) ? "English only" : "Not finished"} · ${fmtShort(new Date(d.at), "en")}</small></div><span${addAttribute(`state ${state}`, "class")}>${names[state]}</span><div class="do">${state === "live" && renderTemplate`<a${addAttribute(full(d.en) ? `/blog/${d.slug}/` : `/blog/hi/${d.slug}/`, "href")} target="_blank" rel="noopener"${addAttribute(`View ${title}`, "aria-label")}>View</a>`}${state === "live" && renderTemplate`<a${addAttribute(`/blog/admin/share/?slug=${d.slug}`, "href")}${addAttribute(`Share ${title}`, "aria-label")}>Share</a>`}${state === "deleted" ? renderTemplate`<button type="button" data-mark="draft"${addAttribute(d.slug, "data-slug")} data-ask="">Bring back</button>` : renderTemplate`<a${addAttribute(`/blog/admin/edit/?slug=${d.slug}`, "href")}${addAttribute(`Edit ${title}`, "aria-label")}>Edit</a>`}</div></li>`)}</ul><p class="none" hidden>No blogs here.</p></section>` : renderTemplate`<section class="door"><h1>Blog panel</h1><p>${ready() ? "Open this page with your team link. You need it only once on each phone or laptop." : "This panel is not switched on yet. BLOG_KEY must be set on the server (16 letters or more)."}</p><p class="err" role="alert" hidden></p></section>`}` })}`;
}, "/src/pages/admin/index.astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/admin/index.astro";
var $$url = "/blog/admin";
// \0virtual:astro:page:src/pages/admin/index@_@astro
var page = () => admin_exports;
export { page };
