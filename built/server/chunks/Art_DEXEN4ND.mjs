import { _ as addAttribute, m as maybeRenderHead, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { c as createComponent } from "./config_B8qRxGyy.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { s as picture } from "./lib_BI7-JmF4.mjs";
// src/components/Art.astro
createAstro("https://divyantar.com");
var $$Art = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Art;
	const { name, sizes = "280px", eager = false, first = false, alt = "" } = Astro.props;
	const p = await picture(name);
	return renderTemplate`${maybeRenderHead($$result)}<img class="art"${addAttribute(sizes, "sizes")}${addAttribute([
		320,
		560,
		800,
		1200
	].map((w) => `${p.src(`${w}.webp`)} ${w}w`).join(", "), "srcset")}${addAttribute(p.src("560.webp"), "src")} width="1200" height="900"${addAttribute(alt, "alt")}${addAttribute(eager ? "eager" : "lazy", "loading")}${addAttribute(first ? "high" : void 0, "fetchpriority")} decoding="sync"${addAttribute(p.blur ? `background-image:url(${p.blur})` : void 0, "style")}>`;
}, "/src/components/Art.astro", void 0);
export { $$Art as t };
