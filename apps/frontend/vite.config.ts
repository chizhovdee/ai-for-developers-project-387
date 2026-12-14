import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const host = process.env['HOST'] ?? '127.0.0.1';
const backendPort = process.env['PORT'] ?? '3000';

export default defineConfig({
  plugins: [react()],
  server: {
    host,
    port: Number(process.env['FRONTEND_PORT'] ?? '5173'),
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://${host}:${backendPort}`,
      },
    },
  },
});
