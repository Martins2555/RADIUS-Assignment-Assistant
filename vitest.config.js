import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Unit tests run locally only (Node 20+, with jsdom for the few browser/DOM tests).
// Nothing here touches production Supabase, Gemini or any other live service.
export default defineConfig({
  plugins: [react()],
  define: {
    __BUILD_STAMP__: JSON.stringify({ code: 'test', time: '00:00', date: 'test' }),
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{js,jsx}'],
    setupFiles: ['tests/setup.js'],
    testTimeout: 20000,
  },
})
