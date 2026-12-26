import { createServerClient } from './_supabase.js'

export async function resolvePlan(user) {
  if (!user?.id) return { plan: 'free', expires_at: null }
  const url = process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) throw new Error('Plan service is not configured')

  const admin = createServerClient(url, serviceKey)
  const { data: subscription, error } = await admin.from('plus_subscriptions').select('expires_at').eq('user_id', user.id).maybeSingle()
  if (error) throw error
  const active = subscription?.expires_at && Date.parse(subscription.expires_at) > Date.now()
  return { plan: active ? 'plus' : 'free', expires_at: active ? subscription.expires_at : null }
}
