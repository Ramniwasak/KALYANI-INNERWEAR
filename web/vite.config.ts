import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  build: { assetsInlineLimit: 0 },
  // While developing, the screens run here and the data comes from the Django server
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
})
