import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { i as renderComponent, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { c as createComponent } from "./config_B8qRxGyy.mjs";
import { t as $$Article } from "./Article_4wAhBAX1.mjs";
import { f as toPost } from "./lib_BI7-JmF4.mjs";
import { t as allowed } from "./auth_kyxLS5wC.mjs";
import { n as fresh } from "./posts_CGj_tsl7.mjs";
// src/pages/admin/preview.astro
var preview_exports = /* @__PURE__ */ __exportAll({
	default: () => $$Preview,
	file: () => $$file,
	url: () => $$url
});
createAstro("https://divyantar.com");
var $$Preview = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Preview;
	if (!allowed(Astro.cookies)) return Astro.redirect("/blog/admin/");
	const doc = (await fresh()).docs.find((d) => d.slug === Astro.url.searchParams.get("slug")), lang = Astro.url.searchParams.get("lang") === "hi" ? "hi" : "en";
	if (!doc) return new Response(null, { status: 404 });
	Astro.response.headers.set("Cache-Control", "no-store");
	return renderTemplate`${renderComponent($$result, "Article", $$Article, {
		"post": toPost(doc, lang),
		"lang": lang,
		"draft": true
	})}`;
}, "/src/pages/admin/preview.astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/admin/preview.astro";
var $$url = "/blog/admin/preview";
// \0virtual:astro:page:src/pages/admin/preview@_@astro
var page = () => preview_exports;
export { page };
