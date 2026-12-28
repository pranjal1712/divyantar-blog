import { defineConfig, passthroughImageService } from 'astro/config';
import node from '@astrojs/node';

// The blog runs inside the main site's server at https://divyantar.com/blog/ (see server.cjs and README.md).
export default defineConfig({
  site: 'https://divyantar.com',
  base: '/blog',
  trailingSlash: 'ignore', // server.cjs sends /blog/x to /blog/x/
  output: 'server',
  outDir: './built', // not "dist": many projects leave out every folder with that name
  adapter: node({ mode: 'middleware' }),
  image: { service: passthroughImageService() },
  // Behind Google's proxy the server cannot see its own https address, so src/pages/admin/api.ts does this check itself
  security: { checkOrigin: false },
  // Everything goes into the build except these two, so the main site installs little
  vite: { ssr: { noExternal: true, external: ['sharp', '@google-cloud/firestore'] } },
});
