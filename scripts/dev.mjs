// `npm run dev`: the finished blog on port 3000, built again after each change in src/. Also starts the preview in Google AI Studio.
// Blogs written here stay in the folder data/, never in the real database.
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
const env = { ...process.env, PORT: process.env.PORT || '3000', HOST: '0.0.0.0', BLOG_STORE: process.env.BLOG_STORE || 'folder' };
let server, timer, busy = false, again = false;
const serve = () => { server = spawn(process.execPath, ['server.cjs'], { env, stdio: 'inherit' }); };
const run = (args) => new Promise((done) => spawn(process.execPath, args, { stdio: 'inherit' }).on('close', done));
async function build() {
  if (busy) { again = true; return; }
  busy = true;
  if (await run(['node_modules/astro/bin/astro.mjs', 'build']) === 0) { const old = server; old.once('close', serve); old.kill(); } else console.error('The build failed. See the error above.');
  busy = false;
  if (again) { again = false; build(); }
}
serve();
for (const at of ['src', 'public']) watch(at, { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(build, 400); });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { server.kill(); process.exit(); });
