import { defineConfig } from 'vite'

export default defineConfig({
  // Relative paths, so the build works under the project's folder on GitHub Pages.
  base: './',
  server: { port: 5196, strictPort: true },
})
