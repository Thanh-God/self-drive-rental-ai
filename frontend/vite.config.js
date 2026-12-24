import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// `node --test` runs many Vite servers at once. With an empty cache they all wrote node_modules/.vite/deps together and
// some hung. The tests only render on the server and never use that cache, so there nothing is pre-bundled.
const noPrebundleInTests = {
  name: 'no-prebundle-in-tests',
  enforce: 'post',
  config: (config) => {
    if (process.env.NODE_TEST_CONTEXT) config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: [] };
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), noPrebundleInTests],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET || 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      '/api': { target: process.env.VITE_PROXY_TARGET || 'http://localhost:8080', changeOrigin: true },
    },
  },
});
