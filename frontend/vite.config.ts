import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// What the finished page may load and where it may send something. Even when somebody got a script into a name or a remark,
// the browser would not run it, and could not send data to another address. 8770 is the server on the laptop, for the web page.
const POLICY = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "connect-src 'self' data: blob: http://127.0.0.1:8770 ws://127.0.0.1:8770", "object-src 'self' blob:", "frame-src 'self' blob:", "base-uri 'self'", "form-action 'self'",
].join('; ')
const safePage: Plugin = {
  name: 'safe-page', apply: 'build',
  transformIndexHtml: html => html.replace('<meta charset="utf-8" />', `$&\n    <meta http-equiv="Content-Security-Policy" content="${POLICY}" />`),
}

// GitHub Pages serves the top folder of the branch as it is, without building. So the built page
// (index.html, assets/ and the files of public/) is written there and committed.
// The base is relative because the site lives in a sub-folder address. The server gives the same page:
// `npm run build:server` puts a copy for it in dist/.
export default defineConfig({
  base: './',
  plugins: [react(), safePage],
  // While changing screens, they run here and the login comes from the Django server.
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  build: { outDir: '..', emptyOutDir: false, chunkSizeWarningLimit: 900 },
})
