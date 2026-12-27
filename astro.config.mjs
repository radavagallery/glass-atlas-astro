import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';

import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://glassatlas.eu',
  integrations: [sitemap()],
  adapter: cloudflare(),

  vite: {
    plugins: [tailwindcss()],
  },
});