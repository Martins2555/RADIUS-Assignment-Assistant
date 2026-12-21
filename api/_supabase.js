import { createClient } from '@supabase/supabase-js'

// Serverless-only Supabase client factory.
//
// Why this exists: newer @supabase/realtime-js versions construct Realtime's
// transport check inside createClient() and require a global native WebSocket
// (built in on Node 22+, absent on Node 20). RADIUS's serverless endpoints only
// make HTTP requests (PostgREST .from/.rpc, Auth REST and Storage) — they never
// subscribe to Realtime channels.
//
// Passing an explicit realtime transport skips WebSocketFactory's global check.
// The transport class itself is only instantiated if someone opens a realtime
// socket, which none of the serverless endpoints ever do.
class ServerlessRealtimeTransport {
  constructor() {
    throw new Error('Realtime WebSocket connections are not used on RADIUS serverless functions.')
  }
}

export function createServerClient(url, key, options = {}) {
  return createClient(url, key, {
    ...options,
    realtime: { transport: ServerlessRealtimeTransport, ...(options?.realtime || {}) },
  })
}
