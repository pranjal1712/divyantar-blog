import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { _ as addAttribute, i as renderComponent, m as maybeRenderHead, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Shell } from "./Shell_BWgd1a2o.mjs";
import { t as $$Art } from "./Art_DEXEN4ND.mjs";
import { c as createComponent, t as CATS } from "./config_B8qRxGyy.mjs";
import { a as fmtShort, r as day, s as picture, u as siteNames } from "./lib_BI7-JmF4.mjs";
import { i as isOut, n as fresh, s as ALT } from "./posts_CGj_tsl7.mjs";
import { t as allowed } from "./auth_kyxLS5wC.mjs";
// src/pages/admin/edit.astro
var edit_exports = /* @__PURE__ */ __exportAll({
	default: () => $$Edit,
	file: () => $$file,
	url: () => $$url
});
createAstro("https://divyantar.com");
var $$Edit = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Edit;
	if (!allowed(Astro.cookies)) return Astro.redirect("/blog/admin/");
	const slug = Astro.url.searchParams.get("slug"), { docs, pictures } = await fresh();
	const d = docs.find((x) => x.slug === slug);
	if (slug && !d) return Astro.redirect("/blog/admin/");
	const out = !!d && isOut(d), later = d?.status === "live" && !out, today = day(/* @__PURE__ */ new Date());
	const split = (body = "") => body.split(/^## /m).slice(1).map((x) => {
		const i = x.indexOf("\n");
		return i < 0 ? {
			q: x.trim(),
			a: ""
		} : {
			q: x.slice(0, i).trim(),
			a: x.slice(i).trim()
		};
	});
	const langs = [{
		l: "en",
		name: "English"
	}, {
		l: "hi",
		name: "हिन्दी"
	}];
	const all = [...pictures.map((p) => ({
		name: p.name,
		alt: p.en || "Uploaded picture"
	})), ...siteNames.map((n) => ({
		name: n,
		alt: ALT[n]?.en ?? n
	}))];
	const chosen = d?.art && all.some((p) => p.name === d.art) ? d.art : "";
	const src = (await Promise.all(all.map((p) => picture(p.name)))).map((p) => p.src("320.webp"));
	const state = !d ? "New blog" : out ? "Live" : later ? `Goes live on ${fmtShort(new Date(d.at), "en")}` : d.status === "deleted" ? "Deleted" : "Draft";
	return renderTemplate`${renderComponent($$result, "Shell", $$Shell, { "title": d ? "Edit blog" : "New blog" }, { "default": ($$result) => renderTemplate`${maybeRenderHead($$result)}<form class="editor" novalidate${addAttribute(d?.slug ?? "", "data-was")}${addAttribute(d?.rev ?? 0, "data-rev")}${addAttribute(d?.status === "live" ? "1" : "", "data-live")}><div class="head"><div><a class="up" href="/blog/admin/">← All blogs</a><h1>${d ? "Edit blog" : "New blog"}</h1></div><span${addAttribute(`state ${out ? "live" : later ? "scheduled" : "draft"}`, "class")}>${state}</span></div><div class="cols"><div class="write"><fieldset class="panel"><legend>Category</legend><div class="chips">${Object.entries(CATS).map(([k, c]) => renderTemplate`<label><input type="radio" name="category"${addAttribute(k, "value")}${addAttribute(d?.category === k, "checked")}><span>${c.en}</span></label>`)}</div></fieldset><fieldset class="panel"><legend>Picture</legend><input type="hidden" name="art"${addAttribute(chosen, "value")}><div class="pick"><div class="now">${chosen ? renderTemplate`${renderComponent($$result, "Art", $$Art, {
		"name": chosen,
		"sizes": "220px"
	})}` : renderTemplate`<span>No picture chosen</span>`}</div><div><button type="button" class="plain" data-pictures aria-expanded="false">Choose a picture</button><label class="plain file">Upload a picture<input type="file" accept="image/jpeg,image/png,image/webp" data-upload></label><small>Wide pictures look best, 1200 pixels or more. JPG, PNG or WebP. It is cut to fit by itself.</small></div></div><div class="gallery" hidden>${all.map((p, i) => renderTemplate`<button type="button"${addAttribute(p.name, "data-art")}${addAttribute(p.name === chosen ? "true" : "false", "aria-pressed")}><img${addAttribute(src[i], "src")}${addAttribute(p.alt, "alt")} loading="lazy" width="320" height="240"></button>`)}</div></fieldset><div class="tongues" role="tablist" aria-label="Language">${langs.map(({ l, name }, i) => renderTemplate`<button type="button" role="tab"${addAttribute(`tab-${l}`, "id")}${addAttribute(`pane-${l}`, "aria-controls")}${addAttribute(i ? "false" : "true", "aria-selected")}${addAttribute(i ? -1 : 0, "tabindex")}${addAttribute(l, "data-lang")}${addAttribute(l, "lang")}>${name}<i${addAttribute(l, "data-ready")}></i></button>`)}</div>${langs.map(({ l }, i) => {
		const t = d?.[l], qa = split(t?.body);
		return renderTemplate`<div class="panel tongue" role="tabpanel"${addAttribute(`pane-${l}`, "id")}${addAttribute(`tab-${l}`, "aria-labelledby")}${addAttribute(l, "data-pane")}${addAttribute(!!i, "hidden")}><label>Title<input${addAttribute(`${l}.title`, "name")}${addAttribute(l, "lang")} maxlength="160"${addAttribute(t?.title, "value")}><small>Write it the way people ask. Example: ${l === "en" ? "When will I get married?" : "मेरी शादी कब होगी?"}</small></label><label>One line for the card<input${addAttribute(`${l}.description`, "name")}${addAttribute(l, "lang")} maxlength="200"${addAttribute(t?.description, "value")}><small>8 to 10 words, shown under the title.</small></label><label>Short answer<textarea${addAttribute(`${l}.answer`, "name")}${addAttribute(l, "lang")} rows="3" maxlength="900">${t?.answer}</textarea><small>2 or 3 sentences that answer the title. Google shows this too.</small></label><div class="qas" data-qas><h2>Questions and answers</h2>${(qa.length ? qa : [
			{
				q: "",
				a: ""
			},
			{
				q: "",
				a: ""
			},
			{
				q: "",
				a: ""
			}
		]).map((x) => renderTemplate`<div class="qa"><label>Question<input data-q${addAttribute(l, "lang")} maxlength="200"${addAttribute(x.q, "value")}></label><div class="bar" role="toolbar" aria-label="Style"><button type="button" data-style="b" title="Bold"><b>B</b><span class="sr">Bold</span></button><button type="button" data-style="ul">• List</button><button type="button" data-style="ol">1. Steps</button><button type="button" data-style="a">Link</button><span></span><button type="button" data-up aria-label="Move this question up">↑</button><button type="button" data-down aria-label="Move this question down">↓</button><button type="button" class="bad" data-drop>Remove</button></div><label>Answer<textarea data-a${addAttribute(l, "lang")} rows="5" maxlength="8000">${x.a}</textarea></label></div>`)}<button type="button" class="plain" data-more>+ Add a question</button></div><details><summary>Title for Google (optional)</summary><label>Google title<input${addAttribute(`${l}.seoTitle`, "name")}${addAttribute(l, "lang")} maxlength="120"${addAttribute(t?.seoTitle, "value")}><small>Only if it should differ from the title. Under 60 characters.</small></label></details></div>`;
	})}<fieldset class="panel"><legend>More</legend><label>Page address<span class="addr"><span>divyantar.com/blog/</span><input name="slug"${addAttribute(d?.slug, "value")}${addAttribute(d?.wasLive, "readonly")} spellcheck="false" autocapitalize="none" maxlength="80"></span><small>${d?.wasLive ? "Fixed, because this blog has been live." : "Made from the English title. It cannot change after the blog goes live."}</small></label><label>Reviewed by (optional)<input name="reviewer"${addAttribute(d?.reviewer, "value")} maxlength="80"><small>Name of the astrologer who really read this blog.</small></label>${!out && renderTemplate`<label>Publish on<input type="date" name="day"${addAttribute(today, "min")}${addAttribute(later ? day(new Date(d.at)) : today, "value")}><small>Today goes live at once. A later day goes live by itself at 6 in the morning.</small></label>`}</fieldset></div><aside><div class="panel sticky"><h2>Before you publish</h2><ul class="ticks" aria-live="off"></ul><div class="go"><p class="err" role="alert" hidden></p><button type="button" class="btn" data-go="live">${out ? "Update the live blog" : later ? "Save" : "Publish"}</button>${d?.status !== "live" && renderTemplate`<button type="button" class="plain" data-go="draft">Save draft</button>`}${d?.status !== "live" && renderTemplate`<button type="button" class="plain" data-go="preview">Preview</button>`}</div>${d && renderTemplate`<div class="end">${d.status === "live" && renderTemplate`<button type="button" data-mark="draft"${addAttribute(d.slug, "data-slug")} data-ask="Take this blog off the site? It stays here as a draft.">Take off the site</button>`}${d.status !== "deleted" && renderTemplate`<button type="button" class="bad" data-mark="deleted"${addAttribute(d.slug, "data-slug")} data-ask="Delete this blog? You can bring it back from the Deleted list.">Delete</button>`}</div>`}</div></aside></div></form>` })}`;
}, "/src/pages/admin/edit.astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/admin/edit.astro";
var $$url = "/blog/admin/edit";
// \0virtual:astro:page:src/pages/admin/edit@_@astro
var page = () => edit_exports;
export { page };
