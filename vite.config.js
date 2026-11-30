import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Heavy libraries get their own files so the browser can cache them between
// deployments (a small app update then does not re-download React, Supabase or KaTeX).
// react-dom/server is left out on purpose: it loads only when a PDF is exported.
export default defineConfig({
  plugins: [react()],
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
