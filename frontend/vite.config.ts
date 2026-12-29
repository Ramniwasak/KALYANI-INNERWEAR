import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// GitHub Pages serves the top folder of the branch as it is, without building. So the built page
// (index.html, assets/ and the files of public/) is written there and committed.
// The base is relative because the site lives in a sub-folder address. The server gives the same page:
// `npm run build:server` puts a copy for it in dist/.
export default defineConfig({
  base: './',
  plugins: [react()],
  // While changing screens, they run here and the login comes from the Django server.
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  build: { outDir: '..', emptyOutDir: false, chunkSizeWarningLimit: 900 },
})
