import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// The website pages. Login, the API and the bots stay in src/site/server.js,
// which hands each page request to Astro together with the site settings (Astro.locals).
export default defineConfig({
  srcDir: './src/web',
  publicDir: './src/web/public',
  outDir: './dist',
  output: 'server',
  adapter: node({ mode: 'middleware' }),
  devToolbar: { enabled: false },
  // The Content-Security-Policy blocks inline styles and scripts, so everything goes into files
  build: { inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
});
