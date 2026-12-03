import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Shared logic (calculations, SMS reading, merging) lives in ../core.
const coreSrc = fileURLToPath(new URL('../core/src', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@ledger/core': `${coreSrc}/index.ts`,
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3005,
    fs: {
      allow: ['..'],
    },
    watch: {
      usePolling: true,
    },
  },
});
