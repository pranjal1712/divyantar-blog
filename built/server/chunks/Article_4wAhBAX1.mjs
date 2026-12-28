import { _ as addAttribute, a as Fragment, i as renderComponent, m as maybeRenderHead, p as renderTemplate, y as unescapeHTML } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Base } from "./Base_DcPM5o_u.mjs";
import { t as $$Art } from "./Art_DEXEN4ND.mjs";
import { t as $$Sky } from "./Sky_C7jwn_VW.mjs";
import { a as catUrl, c as createComponent, i as T, n as LINKS, s as url, t as CATS } from "./config_B8qRxGyy.mjs";
import { d as slugOf, i as fmt, l as postsFor, n as catsOf, r as day, s as picture, t as artOf } from "./lib_BI7-JmF4.mjs";
import { c as GUIDES, d as titleOf, u as metaOf } from "./posts_CGj_tsl7.mjs";
import { t as toHtml } from "./text_Ci7jSZ9u.mjs";
// src/components/Follow.astro
createAstro("https://divyantar.com");
var $$Follow = createComponent(($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Follow;
	const { lang } = Astro.props;
	const t = T[lang];
	const items = [
		{
			k: "app",
			href: lang === "hi" ? LINKS.homeHi : LINKS.home,
			h: t.appH,
			s: "divyantar.com"
		},
		{
			k: "ig",
			href: LINKS.instagram,
			h: t.igH,
			s: "@divyantarofficial"
		},
		{
			k: "yt",
			href: LINKS.youtube,
			h: t.ytH,
			s: "@Divyantar-m7u"
		}
	];
	return renderTemplate`${maybeRenderHead($$result)}<section class="follow"${addAttribute(t.followH, "aria-label")}><div class="in"><h2>${t.followH}</h2><ul>${items.map((x) => renderTemplate`<li><a${addAttribute(x.k, "class")}${addAttribute(x.href, "href")} target="_blank" rel="noopener">${x.k === "app" && renderTemplate`<svg class="big" viewBox="0 0 100 100" fill="none" aria-hidden="true"><circle cx="50" cy="50" r="46" stroke="#0e1030" stroke-width="1.500" stroke-opacity=".5"></circle><circle cx="50" cy="50" r="36" stroke="#0e1030" stroke-width="1.500" stroke-opacity=".5" stroke-dasharray="3 4"></circle><ellipse cx="50" cy="50" rx="45" ry="19" stroke="#0e1030" stroke-width="2" transform="rotate(-24 50 50)"></ellipse><path d="M50 16L56 44 84 50 56 56 50 84 44 56 16 50 44 44z" fill="#0e1030"></path><circle cx="50" cy="50" r="5" fill="#ffd58a"></circle><circle cx="90" cy="31" r="4.500" fill="#d8482f"></circle><circle cx="16" cy="70" r="3" fill="#fff3d6"></circle></svg>`}${x.k === "ig" && renderTemplate`<svg class="big" viewBox="0 0 100 100" fill="none" stroke="#fff" stroke-width="7" aria-hidden="true"><rect x="10" y="10" width="80" height="80" rx="24"></rect><circle cx="50" cy="50" r="19"></circle><circle cx="72.500" cy="27.500" r="5" fill="#fff" stroke="none"></circle></svg>`}${x.k === "yt" && renderTemplate`<svg class="big" viewBox="0 0 100 100" aria-hidden="true"><rect x="3" y="17" width="94" height="66" rx="20" fill="#fff"></rect><path d="M41 35.500v29a2 2 0 0 0 3 1.700l24-14.500a2 2 0 0 0 0-3.400L44 33.800a2 2 0 0 0-3 1.700z" fill="#cc1a22"></path></svg>`}<span class="tx"><b>${x.h}</b><small>${x.s}</small></span><svg class="go" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg></a></li>`)}</ul></div></section>`;
}, "/src/components/Follow.astro", void 0);
// src/components/Card.astro
createAstro("https://divyantar.com");
var $$Card = createComponent(($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Card;
	const { post, lang } = Astro.props;
	const d = post.data;
	return renderTemplate`${maybeRenderHead($$result)}<article class="card">${renderComponent($$result, "Art", $$Art, {
		"name": artOf(post),
		"sizes": "130px"
	})}<div><h3><a${addAttribute(url(lang, slugOf(post)), "href")}>${d.title}</a></h3><small>${d.minutes} ${T[lang].min}</small></div><i class="arr"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"></path></svg></i></article>`;
}, "/src/components/Card.astro", void 0);
// src/components/Article.astro
createAstro("https://divyantar.com");
var $$Article = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Article;
	const { post, lang, draft = false } = Astro.props;
	const { html, headings } = toHtml(post.body);
	const d = post.data, t = T[lang], slug = slugOf(post), other = lang === "en" ? "hi" : "en";
	const when = d.updated ?? d.date;
	const translated = (await postsFor(other)).some((p) => slugOf(p) === slug);
	const related0 = await postsFor(lang);
	const at = related0.findIndex((p) => p.id === post.id), round = at < 0 ? related0 : [...related0.slice(at + 1), ...related0.slice(0, at)];
	const near = (p) => catsOf(p).filter((c) => catsOf(post).includes(c)).length;
	const related = round.map((p) => ({
		p,
		s: near(p)
	})).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.p);
	const guide = GUIDES[d.category], meta = metaOf(d.answer), art = await picture(artOf(post)), alt = art.alt[lang];
	const toc = headings.filter((h) => h.depth === 2).map((h) => [h.slug, h.text]);
	const org = {
		"@type": "Organization",
		name: "Divyantar",
		url: LINKS.home,
		logo: `${LINKS.home}apple-touch-icon.png`,
		sameAs: [LINKS.instagram, LINKS.youtube]
	};
	const image = new URL(art.src("og.jpg"), Astro.site).href;
	const plain = (x) => x.replace(/\|[\s:|-]+\|\n/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/^- /gm, "").replace(/[*|#]/g, " ").replace(/\s+/g, " ").trim();
	const qa = (post.body ?? "").split(/^## /m).slice(1).map((x) => {
		const i = x.indexOf("\n");
		return [x.slice(0, i).trim(), plain(x.slice(i))];
	});
	const faqSchema = {
		"@type": "FAQPage",
		mainEntity: [...d.title.endsWith("?") ? [[d.title, d.answer]] : [], ...qa].map(([q, a]) => ({
			"@type": "Question",
			name: q,
			acceptedAnswer: {
				"@type": "Answer",
				text: a
			}
		}))
	};
	const article = {
		"@type": "BlogPosting",
		headline: d.title,
		image,
		description: meta,
		articleSection: CATS[d.category][lang],
		inLanguage: lang,
		datePublished: d.date.toISOString(),
		dateModified: when.toISOString(),
		mainEntityOfPage: new URL(Astro.url.pathname, Astro.site).href,
		author: org,
		publisher: org
	};
	const full = (p) => new URL(p, Astro.site).href;
	const schema = {
		"@context": "https://schema.org",
		"@graph": [
			article,
			faqSchema,
			{
				"@type": "BreadcrumbList",
				itemListElement: [
					[t.crumb, url(lang)],
					[CATS[d.category][lang], catUrl(lang, d.category)],
					[d.title, Astro.url.pathname]
				].map(([name, p], i) => ({
					"@type": "ListItem",
					position: i + 1,
					name,
					item: full(p)
				}))
			}
		]
	};
	return renderTemplate`${renderComponent($$result, "Base", $$Base, {
		"lang": lang,
		"noindex": draft,
		"title": titleOf(d.seoTitle || d.title),
		"description": meta,
		"type": "article",
		"image": image,
		"imageAlt": alt,
		"published": d.date.toISOString(),
		"modified": when.toISOString(),
		"schema": schema,
		"alternate": translated ? url(other, slug) : void 0
	}, { "default": ($$result) => renderTemplate`${maybeRenderHead($$result)}<article><header class="cover">${renderComponent($$result, "Sky", $$Sky, {})}<div class="in"><div class="txt"><a class="kind"${addAttribute(catUrl(lang, d.category), "href")}>← ${CATS[d.category][lang]}</a><h1>${d.title}</h1><p class="desc">${d.description}</p><p class="by">${d.reviewer && `${t.reviewed} ${d.reviewer}, `}${t.updated} <time${addAttribute(day(when), "datetime")}>${fmt(when, lang)}</time>, ${d.minutes} ${t.min}</p></div>${renderComponent($$result, "Art", $$Art, {
		"name": artOf(post),
		"sizes": "(max-width: 900px) 100vw, 480px",
		"alt": alt,
		"eager": true,
		"first": true
	})}</div></header><div class="in read"><aside class="rail"><nav class="toc"${addAttribute(t.toc, "aria-label")}><b>${t.toc}</b>${toc.map(([id, text]) => renderTemplate`<a${addAttribute(`#${id}`, "href")}${addAttribute(id, "data-jump")}>${text}</a>`)}</nav><div class="box"><strong>${t.askH}</strong><span>${t.askP}</span><a class="btn"${addAttribute(LINKS.start, "href")}>${t.cta}</a></div></aside><div><div class="answer"><strong>${t.short}</strong>${d.answer}</div><div class="prose qa">${renderComponent($$result, "Fragment", Fragment, {}, { "default": async ($$result) => renderTemplate`${unescapeHTML(html)}` })}</div>${guide && renderTemplate`<p class="guide"><a${addAttribute(`${LINKS.home}${lang === "hi" ? "hi/" : ""}${guide.to}`, "href")}>${guide[lang]} →</a></p>`}</div></div>${renderComponent($$result, "Follow", $$Follow, { "lang": lang })}</article>${related.length > 0 && renderTemplate`<section class="more"><div class="in"><h2>${t.next}</h2><div class="grid">${related.map((p) => renderTemplate`${renderComponent($$result, "Card", $$Card, {
		"post": p,
		"lang": lang
	})}`)}</div></div></section>`}` })}`;
}, "/src/components/Article.astro", void 0);
export { $$Article as t };
