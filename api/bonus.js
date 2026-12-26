import { createServerClient } from './_supabase.js'
import { resolvePlan } from './_plan.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed.' })
  }
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return res.status(401).json({ error: 'Sign in to claim the bonus.' })
  try {
    const auth = createServerClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY)
    const { data, error } = await auth.auth.getUser(token)
    if (error || !data?.user) return res.status(401).json({ error: 'Your session has expired.' })
    const plan = await resolvePlan(data.user, token)
    if (plan.plan !== 'free') return res.status(403).json({ error: 'This one-time bonus is for Free accounts.' })
    const admin = createServerClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    // Enforce one claim for the lifetime of the account at the API boundary too.
    // The SQL migration makes this atomic inside Postgres; the check also protects
    // deployments where that reviewed migration has not yet been applied.
    const { data: previousClaim, error: lookupError } = await admin
      .from('radius_x_bonus_claims').select('claim_day').eq('user_id', data.user.id).maybeSingle()
    if (lookupError) throw lookupError
    if (previousClaim) return res.status(200).json({ claimed: false, bonus: 0, claim_day: previousClaim.claim_day })
    const { data: claim, error: claimError } = await admin.rpc('radius_claim_x_bonus', { p_user_id: data.user.id })
    if (claimError) throw claimError
    return res.status(200).json({ claimed: !!claim?.claimed, bonus: Number(claim?.bonus) || 0, claim_day: claim?.claim_day || null })
  } catch (e) {
    console.error('X bonus claim failed:', e?.message)
    return res.status(503).json({ error: 'Could not claim the bonus right now. Please try again.' })
  }
}
