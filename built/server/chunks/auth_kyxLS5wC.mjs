import { createHash, createHmac, timingSafeEqual } from "node:crypto";
// src/server/auth.ts
var COOKIE = "blog_admin", path = "/blog/admin/";
var secret = () => process.env.BLOG_KEY ?? "";
var sha = (x) => createHash("sha256").update(x).digest();
var same = (a, b) => timingSafeEqual(sha(a), sha(b));
var pass = () => createHmac("sha256", secret()).update("divyantar blog admin").digest("base64url");
var ready = () => secret().length >= 16;
var rightKey = (key) => ready() && same(key, secret());
var allowed = (cookies) => ready() && same(cookies.get(COOKIE)?.value ?? "", pass());
var remember = (cookies) => cookies.set(COOKIE, pass(), {
	path,
	httpOnly: true,
	sameSite: "lax",
	secure: true,
	maxAge: 3456e4
});
export { rightKey as i, ready as n, remember as r, allowed as t };
