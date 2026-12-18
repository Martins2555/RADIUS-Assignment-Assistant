import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Heavy libraries get their own files so the browser can cache them between
// deployments (a small app update then does not re-download React, Supabase or KaTeX).
// react-dom/server is left out on purpose: it loads only when a PDF is exported.

// The moment this version was built. Vercel builds right after every upload, so this is when the update
// went live. It is shown at the bottom of Settings, so you can tell which version a phone is running.
// Written in Nigerian time (UTC+1, no daylight saving). The code is day, month, year with no leading
// zeros: 1 January 2027 gives 112027.
const wat = new Date(Date.now() + 60 * 60 * 1000)
const two = (n) => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const BUILD_STAMP = {
  code: `${wat.getUTCDate()}${wat.getUTCMonth() + 1}${wat.getUTCFullYear()}`,
  time: `${two(wat.getUTCHours())}:${two(wat.getUTCMinutes())}`,
  date: `${wat.getUTCDate()} ${MONTHS[wat.getUTCMonth()]} ${wat.getUTCFullYear()}`,
}

export default defineConfig({
  plugins: [react()],
  define: { __BUILD_STAMP__: JSON.stringify(BUILD_STAMP) },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules') || id.includes('react-dom/server')) return undefined
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
          if (/node_modules\/@supabase\//.test(id)) return 'supabase'
          if (/node_modules\/katex\//.test(id)) return 'katex'
          return undefined
        },
      },
    },
  },
})
