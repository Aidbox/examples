import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // @health-samurai/react-components ships its own nested React; use one copy.
  resolve: { dedupe: ['react', 'react-dom'] },
  // `bun run dev`: the page from Vite, /api from the gateway on :8080.
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
