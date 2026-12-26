import { createServerClient } from './_supabase.js'

export async function resolvePlan(user, token) {
  if (!user?.id) return { plan: 'free', expires_at: null, legacy_unlocked: false }
  const url = process.env.VITE_SUPABASE_URL
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !anonKey || !serviceKey) throw new Error('Plan service is not configured')

  const admin = createServerClient(url, serviceKey)
  const { data: subscription, error } = await admin.from('plus_subscriptions').select('expires_at').eq('user_id', user.id).maybeSingle()
  if (error) throw error
  const db = createServerClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data: access, error: accessError } = await db.rpc('get_access_status')
  const legacyUnlocked = !accessError && access?.mode === 'unlocked'
  const active = subscription?.expires_at && Date.parse(subscription.expires_at) > Date.now()
  return { plan: active || legacyUnlocked ? 'plus' : 'free', expires_at: active ? subscription.expires_at : null, legacy_unlocked: !!legacyUnlocked }
}
