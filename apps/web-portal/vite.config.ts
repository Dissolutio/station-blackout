import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths work at a domain root (Netlify) and under a repository path (GitHub Pages).
  base: './',
});
