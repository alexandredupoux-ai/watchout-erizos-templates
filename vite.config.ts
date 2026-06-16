import { defineConfig } from 'vite'
import { watchoutProxyPlugin } from './vite-plugin-watchout-proxy'

export default defineConfig({
  base: './',
  plugins: [watchoutProxyPlugin()],
  server: {
    host: '127.0.0.1',
    // Port 5175 avoids conflict with ticker-manager (PL_Ticker) on Vite default 5173.
    port: 5175,
    strictPort: true,
  },
})
