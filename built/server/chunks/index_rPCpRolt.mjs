import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { i as renderComponent, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { c as createComponent } from "./config_B8qRxGyy.mjs";
import "./compiler_D9VmPJ6x.mjs";
import { t as $$Home } from "./Home_CUMvmR8V.mjs";
// src/pages/index.astro
var pages_exports = /* @__PURE__ */ __exportAll({
	default: () => $$Index,
	file: () => $$file,
	url: () => $$url
});
var $$Index = createComponent(($$result, $$props, $$slots) => {
	return renderTemplate`${renderComponent($$result, "Home", $$Home, { "lang": "en" })}`;
}, "/src/pages/index.astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/index.astro";
var $$url = "/blog";
// \0virtual:astro:page:src/pages/index@_@astro
var page = () => pages_exports;
export { page };
