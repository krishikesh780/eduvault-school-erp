import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:8020';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5176,
    // Allow wildcard client subdomains in dev (gd-school.localhost, gd-school.selectionm.com)
    allowedHosts: ['localhost', '.localhost', '.selectionm.com', '.eduvault.in'],
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/uploads': { target: apiTarget, changeOrigin: true },
    },
  },
});
