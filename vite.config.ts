import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base ensures clean builds on both local dev and GitHub Pages (/card-ledger/).
export default defineConfig({
  base: './',
  plugins: [react()],
});
