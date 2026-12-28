import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { _ as addAttribute, i as renderComponent, m as maybeRenderHead, p as renderTemplate, y as unescapeHTML } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Shell } from "./Shell_BWgd1a2o.mjs";
import { t as allowed } from "./auth_kyxLS5wC.mjs";
import { i as isOut, n as fresh, r as full } from "./posts_CGj_tsl7.mjs";
import { c as createComponent, r as MAIN, s as url } from "./config_B8qRxGyy.mjs";
import { t as toHtml } from "./text_Ci7jSZ9u.mjs";
// src/server/share.ts
var MORE = {
	en: {
		blog: "I am from the Divyantar team. The full article is on our blog:",
		rest: (n) => `Read ${n === 1 ? "one more answer" : `${n} more answers`} in the full article:`
	},
	hi: {
		blog: "यह जवाब Divyantar टीम की ओर से है। पूरा लेख हमारे ब्लॉग पर है:",
		rest: (n) => `पूरे लेख में ${n} और जवाब पढ़ें:`
	}
};
var cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
/** None of the three sites keeps tables from a paste, so each row becomes a point */
var noTables = (md) => md.replace(/^\|.*\|[ \t]*\n\|[ :|-]+\|[ \t]*\n((?:\|.*\|[ \t]*(?:\n|$))+)/gm, (_, rows) => rows.trim().split("\n").map((r) => {
	const [a, ...b] = cells(r);
	return `- **${a.replace(/\*\*/g, "")}:** ${b.join(", ")}`;
}).join("\n") + "\n");
var noLinks = (md) => md.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
var wholeLinks = (md) => md.replace(/\]\(\/(?!\/)/g, `](${MAIN}/`);
var html = (md) => toHtml(md).html.replace(/<(h\d) id="[^"]*"/g, "<$1");
function shareOf(doc, lang) {
	const t = doc[lang], link = url(lang, doc.slug), full = link.startsWith("http") ? link : MAIN + link;
	const qas = noTables(t.body).split(/^## /m).slice(1).map((s) => {
		const i = s.indexOf("\n");
		return {
			q: noLinks(s.slice(0, i)).trim(),
			a: s.slice(i).trim()
		};
	});
	const n = Math.max(1, Math.min(3, qas.length - 1)), left = qas.length - n, some = (k) => qas.slice(0, k).map((x) => `## ${x.q}\n\n${x.a}`).join("\n\n");
	const own = `${MORE[lang].blog} ${full}`;
	const letter = wholeLinks(`${t.answer}\n\n${some(n)}\n\n${left > 0 ? `**${MORE[lang].rest(left)}** ` : ""}[${full}](${full})`);
	return {
		link: full,
		own,
		title: t.title,
		line: t.description,
		substack: {
			md: letter,
			html: html(letter)
		},
		quora: qas.map((x) => {
			const md = noLinks(x.a);
			return {
				q: x.q,
				md,
				html: html(md)
			};
		}),
		reddit: noLinks(`${t.answer}\n\n${qas.slice(0, 2).map((x) => `**${x.q}**\n\n${x.a}`).join("\n\n")}`)
	};
}
// src/pages/admin/share.astro
var share_exports = /* @__PURE__ */ __exportAll({
	default: () => $$Share,
	file: () => $$file,
	url: () => $$url
});
createAstro("https://divyantar.com");
var $$Share = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Share;
	if (!allowed(Astro.cookies)) return Astro.redirect("/blog/admin/");
	const slug = Astro.url.searchParams.get("slug") ?? "", doc = (await fresh()).docs.find((d) => d.slug === slug);
	if (!doc || !isOut(doc)) return Astro.redirect("/blog/admin/");
	const langs = ["en", "hi"].filter((l) => full(doc[l])), lang = langs.find((l) => l === Astro.url.searchParams.get("lang")) ?? langs[0];
	if (!lang) return Astro.redirect("/blog/admin/");
	const s = shareOf(doc, lang);
	return renderTemplate`${renderComponent($$result, "Shell", $$Shell, { "title": "Share" }, { "default": ($$result) => renderTemplate`${maybeRenderHead($$result)}<div class="wide share"><a class="up" href="/blog/admin/">← All blogs</a><div class="head"><div><h1${addAttribute(lang, "lang")}>${s.title}</h1><p>Copy, open the site, paste and post.</p></div></div>${langs.length > 1 && renderTemplate`<div class="chips" role="group" aria-label="Language">${langs.map((l) => renderTemplate`<a${addAttribute(`/blog/admin/share/?slug=${slug}&lang=${l}`, "href")}${addAttribute(l === lang ? "true" : void 0, "aria-current")}${addAttribute(l, "lang")}>${l === "hi" ? "हिन्दी" : "English"}</a>`)}</div>`}<section class="panel"><h2>Substack</h2><small>Has the first answers and a link to the rest, so Google still sees your own site as the main one.</small><div class="acts"><button type="button" class="plain" data-copy="title">Copy title</button><button type="button" class="plain" data-copy="line">Copy subtitle</button><button type="button" class="btn" data-copy="letter">Copy post</button><a class="plain" href="https://substack.com/home" target="_blank" rel="noopener">Open Substack ↗</a></div><details><summary>See the post</summary><div class="paper"${addAttribute(lang, "lang")} data-html="letter">${unescapeHTML(s.substack.html)}</div></details></section><section class="panel"><h2>Quora</h2><small>Find the question on Quora, then paste the answer. 1 or 2 answers a day is enough. Change a few words each time.</small><label class="tick"><input type="checkbox" data-own="quora" checked> Add the blog link at the end</label><ul class="asks">${s.quora.map((x, i) => renderTemplate`<li><details><summary${addAttribute(lang, "lang")}>${x.q}</summary><div class="paper"${addAttribute(lang, "lang")}${addAttribute(`q${i}`, "data-html")}>${unescapeHTML(x.html)}</div></details><div class="acts"><button type="button" class="plain"${addAttribute(`q${i}`, "data-copy")} data-with="quora"${addAttribute(`Copy the answer to: ${x.q}`, "aria-label")}>Copy answer</button><a class="plain"${addAttribute(`https://www.quora.com/search?q=${encodeURIComponent(x.q)}`, "href")} target="_blank" rel="noopener"${addAttribute(`Find on Quora: ${x.q}`, "aria-label")}>Find on Quora ↗</a></div></li>`)}</ul></section><section class="panel"><h2>Reddit</h2><small>Read the rules of the community first. Many remove posts with a link to your own site, so the link is off.</small><label class="tick"><input type="checkbox" data-own="reddit"> Add the blog link at the end</label><div class="acts"><button type="button" class="plain" data-copy="title">Copy title</button><button type="button" class="btn" data-copy="reddit" data-with="reddit">Copy post</button><a class="plain" href="https://www.reddit.com/submit" target="_blank" rel="noopener">Open Reddit ↗</a></div><details><summary>See the post</summary><div class="paper pre"${addAttribute(lang, "lang")}>${s.reddit}</div></details></section><script type="application/json" id="share">${unescapeHTML(JSON.stringify({
		own: s.own,
		link: s.link,
		text: {
			title: s.title,
			line: s.line,
			letter: s.substack.md,
			reddit: s.reddit,
			...Object.fromEntries(s.quora.map((x, i) => [`q${i}`, x.md]))
		}
	}).replace(/</g, "\\u003c"))}<\/script></div>` })}`;
}, "/src/pages/admin/share.astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/admin/share.astro";
var $$url = "/blog/admin/share";
// \0virtual:astro:page:src/pages/admin/share@_@astro
var page = () => share_exports;
export { page };
