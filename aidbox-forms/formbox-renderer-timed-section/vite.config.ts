import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // One React copy for the app and the vendored @formbox packages.
  resolve: { dedupe: ['react', 'react-dom'] },
});
