import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  root: path.resolve(__dirname, 'client'),
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: { '/api': 'http://localhost:8000', '/health': 'http://localhost:8000' }
  },
  build: {
    outDir: path.resolve(__dirname, 'client/dist'),
    emptyOutDir: true
  }
});
