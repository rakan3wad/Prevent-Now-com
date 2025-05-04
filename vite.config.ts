import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  assetsInclude: ['**/*.json'],
  json: {
    stringify: true
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  server: {
    port: 6001,
    hmr: {
      overlay: true
    }
  }
});
