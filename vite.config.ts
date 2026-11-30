import { defineConfig } from 'vite';

// Relative base so the build works from any static host path (GitHub Pages project sites, subfolders, CDNs).
export default defineConfig({
  base: './',
  define: {
    __REPO_URL__: JSON.stringify(process.env.REPO_URL ?? 'https://github.com/'),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : undefined),
      },
    },
  },
});
