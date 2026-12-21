// Harmless local placeholders so modules that create a Supabase client at import
// time (api/title.js, api/memory.js, api/generate.js, ...) load cleanly in tests.
// Tests never make real network calls with these values.
process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY ||= 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.test'
