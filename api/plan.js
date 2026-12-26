import { createServerClient } from './_supabase.js'
import { resolvePlan } from './_plan.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method not allowed.' })
  }
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return res.status(401).json({ error: 'Sign in to view your plan.' })
  const auth = createServerClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY)
  const { data, error } = await auth.auth.getUser(token)
  if (error || !data?.user) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' })
  try {
    const plan = await resolvePlan(data.user, token)
    const admin = createServerClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    const nigeriaToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const [{ data: usage }, { data: bonus }] = await Promise.all([
      admin.from('radius_plan_usage').select('request_count, window_started_at').eq('user_id', data.user.id).maybeSingle(),
      admin.from('radius_x_bonus_claims').select('claim_day').eq('user_id', data.user.id).maybeSingle(),
    ])
    const recent = usage?.window_started_at && Date.now() - Date.parse(usage.window_started_at) < 60 * 60 * 1000
    const usedThisHour = recent ? Number(usage.request_count) || 0 : 0
    const bonusActive = bonus?.claim_day === nigeriaToday
    const hourlyLimit = (plan.plan === 'plus' ? 40 : 10) + (plan.plan !== 'plus' && bonusActive ? 5 : 0)
    return res.status(200).json({ ...plan, used_this_hour: usedThisHour, hourly_remaining: Math.max(0, hourlyLimit - usedThisHour), bonus_active_today: bonusActive })
  } catch (e) {
    console.error('Plan lookup failed:', e?.message)
    return res.status(503).json({ error: 'Could not load your plan right now.' })
  }
}
