import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { _ as addAttribute, i as renderComponent, m as maybeRenderHead, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Base } from "./Base_DcPM5o_u.mjs";
import { c as createComponent, s as url } from "./config_B8qRxGyy.mjs";
// src/pages/404.astro
var _404_exports = /* @__PURE__ */ __exportAll({
	default: () => $$404,
	file: () => $$file,
	url: () => $$url
});
createAstro("https://divyantar.com");
var $$404 = createComponent(($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$404;
	Astro.response.status = 404;
	return renderTemplate`${renderComponent($$result, "Base", $$Base, {
		"lang": "en",
		"title": "Page not found | Divyantar",
		"description": "This page does not exist.",
		"noindex": true
	}, { "default": ($$result) => renderTemplate`${maybeRenderHead($$result)}<section class="ask"><div class="in"><div><h1>We could not find that page</h1><p>The link may be old. All our posts are on the blog home.</p></div><a class="btn"${addAttribute(url("en"), "href")}>Go to the blog</a></div></section>` })}`;
}, "/src/pages/404.astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/404.astro";
var $$url = "/blog/404";
// \0virtual:astro:page:src/pages/404@_@astro
var page = () => _404_exports;
export { page };
