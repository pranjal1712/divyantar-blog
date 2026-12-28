import { a as Fragment, i as renderComponent, m as maybeRenderHead, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { n as $$Cta, t as $$Base } from "./Base_DcPM5o_u.mjs";
import { t as $$Sky } from "./Sky_C7jwn_VW.mjs";
import { t as $$Topics } from "./Topics_D796ozeW.mjs";
import { s as ALT } from "./posts_CGj_tsl7.mjs";
import { c as createComponent, i as T, n as LINKS, s as url } from "./config_B8qRxGyy.mjs";
// src/components/Home.astro
createAstro("https://divyantar.com");
var $$Home = createComponent(($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Home;
	const { lang } = Astro.props;
	const t = T[lang];
	const schema = {
		"@context": "https://schema.org",
		"@type": "Blog",
		name: t.title,
		description: t.meta,
		inLanguage: lang,
		url: new URL(Astro.url.pathname, Astro.site).href,
		publisher: {
			"@type": "Organization",
			name: "Divyantar",
			url: LINKS.home
		}
	};
	return renderTemplate`${renderComponent($$result, "Base", $$Base, {
		"lang": lang,
		"title": t.title,
		"description": t.meta,
		"image": new URL(`${url("en")}img/saturn-og.jpg`, Astro.site).href,
		"imageAlt": ALT.saturn[lang],
		"schema": schema,
		"alternate": url(lang === "en" ? "hi" : "en")
	}, { "default": ($$result) => renderTemplate`${maybeRenderHead($$result)}<section class="hero">${renderComponent($$result, "Sky", $$Sky, {})}<div class="in"><span class="eyebrow">${t.eyebrow}</span><h1>${lang === "en" ? renderTemplate`${renderComponent($$result, "Fragment", Fragment, {}, { "default": ($$result) => renderTemplate`Vedic astrology and <em>kundli</em> guides, in <i>simple words</i>` })}` : renderTemplate`${renderComponent($$result, "Fragment", Fragment, {}, { "default": ($$result) => renderTemplate`वैदिक ज्योतिष और <em>कुंडली</em> की जानकारी, <i>सरल हिन्दी</i> में` })}`}</h1><p>${t.intro}</p><div class="acts">${renderComponent($$result, "Cta", $$Cta, { "href": LINKS.start }, { "default": ($$result) => renderTemplate`${t.tryIt}` })}${renderComponent($$result, "Cta", $$Cta, {
		"href": LINKS.guides,
		"kind": "glass"
	}, { "default": ($$result) => renderTemplate`${t.guides}` })}</div></div></section>${renderComponent($$result, "Topics", $$Topics, { "lang": lang })}` })}`;
}, "/src/components/Home.astro", void 0);
export { $$Home as t };
