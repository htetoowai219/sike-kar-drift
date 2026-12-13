import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/ws': {
        target: 'http://localhost:3001',
        ws: true,
      },
      '/healthz': {
        target: 'http://localhost:3001',
      },
      '/analytics': {
        target: 'http://localhost:3001',
      },
    },
  },
});
