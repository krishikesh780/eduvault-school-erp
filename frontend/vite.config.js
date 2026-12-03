import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:8020';

// Absolute origin used for canonical / Open Graph / Twitter share tags. Crawlers
// (WhatsApp, Facebook, X, LinkedIn) never run JS and reject relative image URLs,
// so index.html ships `%SITE_URL%` placeholders. The backend shell route fills
// them with the real request origin in production; this plugin covers dev/build.
const siteUrl = (process.env.VITE_SITE_URL || '').replace(/\/$/, '');

function siteUrlHtml() {
  return {
    name: 'inject-site-url',
    transformIndexHtml: {
      order: 'pre',
      handler: (html, ctx) => {
        // Dev server: fill the placeholders so the tags are inspectable locally.
        // Production build: leave `%SITE_URL%` intact unless VITE_SITE_URL is set,
        // so the backend can inject the real origin of whichever host serves it.
        const isDev = Boolean(ctx?.server);
        const origin = siteUrl || (isDev ? 'http://localhost:5176' : '');
        if (!origin) return html;
        return html.split('__SITE_URL__').join(origin);
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), siteUrlHtml()],
  server: {
    port: 5176,
    // Allow wildcard client subdomains in dev (gd-school.localhost, gd-school.selectionaim.com)
    allowedHosts: ['localhost', '.localhost', '.selectionaim.com', '.eduvault.in'],
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/uploads': { target: apiTarget, changeOrigin: true },
    },
  },
});
