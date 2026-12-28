import { _ as addAttribute, i as renderComponent, m as maybeRenderHead, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Art } from "./Art_DEXEN4ND.mjs";
import { a as catUrl, c as createComponent, i as T, o as lineOf, s as url, t as CATS } from "./config_B8qRxGyy.mjs";
import { a as fmtShort, d as slugOf, l as postsFor, n as catsOf, r as day, t as artOf } from "./lib_BI7-JmF4.mjs";
// src/components/Topics.astro
createAstro("https://divyantar.com");
var $$Topics = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Topics;
	const PER_PAGE = 7;
	const { lang, topic } = Astro.props;
	const Heading = topic ? "h1" : "h2";
	const t = T[lang], home = url(lang);
	const posts = (await postsFor(lang)).sort((a, b) => +b.data.date - +a.data.date || +b.data.featured - +a.data.featured);
	const art = {
		relationships: "match",
		money: "biz",
		career: "career",
		health: "health",
		personality: "personality",
		transits: "saturn"
	};
	const icons = {
		all: ["#fcc63d", "M5 5h5.5v5.5H5zM13.5 5H19v5.5h-5.5zM5 13.5h5.5V19H5zM13.5 13.5H19V19h-5.5z"],
		relationships: ["#ff8a73", "M12 19.5C5.5 15 3.5 12 3.5 9A4.3 4.3 0 0 1 12 7.6 4.3 4.3 0 0 1 20.500 9c0 3-2 6-8.500 10.500z"],
		money: ["#fcc63d", "M7 5h10M7 9.300h10M7 5h3.500a4.200 4.200 0 0 1 0 8.500H7l7 6.500"],
		career: ["#8db4ff", "M4 8.500h16V19H4zM9 8.500V5h6v3.500M4 13h16M12 12v2.500"],
		health: ["#6fe3a5", "M3 12.500h4L10 6l4 12 2.700-5.500H21"],
		personality: ["#d3a8ff", "M12 11.500a3.800 3.800 0 1 0 0-7.600 3.800 3.800 0 0 0 0 7.600zM4.500 20c.6-3.800 3.500-5.800 7.500-5.800s6.900 2 7.500 5.800"],
		transits: ["#ffb36b", "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM7.300 13.800C4 16.300 2.300 18.300 3 19.300c1 1.400 6-1 10.700-4.600C18.400 11 22 6.500 21 5c-.7-1-3.200 0-6.300 1.800"]
	};
	const icon = (key) => icons[key] ?? ["#fcc63d", "M12 3.500l2.200 6.300 6.300 2.200-6.300 2.200L12 20.500l-2.200-6.300L3.500 12l6.300-2.200z"];
	const shown = posts.filter((p) => !topic || topic === "all" || catsOf(p).includes(topic));
	const go = "M9 6l6 6-6 6";
	const groups = Object.entries(CATS).map(([key, c]) => ({
		key,
		name: c[lang],
		line: lineOf(c, lang),
		first: posts.find((p) => catsOf(p).includes(key))
	})).filter((g) => g.first).map((g) => ({
		...g,
		art: art[g.key] ?? artOf(g.first)
	}));
	const n = groups.length, cols = n <= 5 ? n : n === 6 ? 3 : n <= 8 ? 4 : 5;
	return renderTemplate`${maybeRenderHead($$result)}<section class="topicbox" id="posts"${addAttribute(PER_PAGE, "data-per")}${addAttribute(topic, "data-now")}><div class="in">${!topic && renderTemplate`<div class="cards"><h2 class="pick">${t.topicsH}</h2><div class="tabs"${addAttribute(`--cols:${cols}`, "style")}>${groups.map((g, i) => renderTemplate`<a${addAttribute(catUrl(lang, g.key), "href")}>${renderComponent($$result, "Art", $$Art, {
		"name": g.art,
		"sizes": n % 2 && i === n - 1 ? "(max-width: 760px) 94vw, 380px" : "(max-width: 760px) 240px, 380px",
		"eager": true
	})}<span class="lbl"><b>${g.name}</b><span>${g.line}</span><svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg></span></a>`)}</div><a class="seeall"${addAttribute(catUrl(lang, "all"), "href")}>${t.seeAll}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg></a></div>`}<div class="reader"${addAttribute(!topic, "hidden")}><aside><div class="sidetop"><a class="back"${addAttribute(home, "href")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"></path></svg><span>${t.back}</span></a><button class="fold" type="button" aria-expanded="true"${addAttribute(t.sideClose, "aria-label")}${addAttribute(t.sideClose, "title")}${addAttribute(t.sideOpen, "data-open")}${addAttribute(t.sideClose, "data-close")}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.500" width="17" height="15" rx="3.500"></rect><path d="M9.500 4.500v15"></path><path class="chev" d="M16 9.500L13.500 12l2.500 2.500"></path></svg></button></div><nav class="side"${addAttribute(t.topicsNav, "aria-label")}><b class="sideh">${t.cats}</b>${[{
		key: "all",
		name: t.all,
		long: t.allBlogs
	}, ...groups.map((g) => ({
		key: g.key,
		name: g.name,
		long: g.name
	}))].map((g) => renderTemplate`<a${addAttribute(catUrl(lang, g.key), "href")}${addAttribute(topic === g.key ? "true" : void 0, "aria-current")}${addAttribute(g.key, "data-topic")}${addAttribute(g.long, "data-name")}${addAttribute(`--c:${icon(g.key)[0]}`, "style")}><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path${addAttribute(icon(g.key)[1], "d")}></path></svg><span>${g.name}</span><svg class="to" viewBox="0 0 24 24" aria-hidden="true"><path${addAttribute(go, "d")}></path></svg></a>`)}</nav></aside><div class="titles">${renderComponent($$result, "Heading", Heading, {
		"tabindex": "-1",
		"data-heading": true
	}, { "default": ($$result) => renderTemplate`${topic && topic !== "all" ? CATS[topic][lang] : t.allBlogs}` })}<ul>${shown.map((p, i) => renderTemplate`<li${addAttribute(topic && !i ? "lg" : "sm", "class")}${addAttribute(!!topic && i >= PER_PAGE, "hidden")}${addAttribute(catsOf(p).join(" "), "data-cats")}><a${addAttribute(url(lang, slugOf(p)), "href")}>${renderComponent($$result, "Art", $$Art, {
		"name": artOf(p),
		"sizes": topic && !i ? "(max-width: 760px) 94vw, 270px" : "220px",
		"eager": !!topic && !i,
		"first": !!topic && !i
	})}<span class="tx"><span class="when"><em${addAttribute(p.data.date.toISOString(), "data-new")} hidden>${t.fresh}</em><small><time${addAttribute(day(p.data.date), "datetime")}>${fmtShort(p.data.date, lang)}</time> · ${p.data.minutes} ${t.min}</small></span><strong>${p.data.title}</strong><span class="d">${p.data.description}</span><span class="cta gold"><span>${t.read}</span><i><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"></path></svg></i></span></span><i class="arr"><svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"></path></svg></i></a></li>`)}</ul><nav class="pages"${addAttribute(t.pages, "aria-label")}${addAttribute(t.prev, "data-prev")}${addAttribute(t.nextPage, "data-next")} hidden></nav></div></div></div></section>`;
}, "/src/components/Topics.astro", void 0);
export { $$Topics as t };
