import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// GitHub Pages serves the top folder of the branch as it is, without building. So the built page
// (index.html, icon.svg, assets/) is written there and committed.
// The base is relative because the site lives in a sub-folder address.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { fs: { allow: ['..'] } },
  build: { outDir: '..', emptyOutDir: false },
})
