import { defineConfig } from 'vite';

// Relative base './' ensures the built dist/ folder launches cleanly from Friday Builds.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5174,
  },
});
