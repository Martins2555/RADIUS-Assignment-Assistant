// Hourly caps for the smaller AI endpoints, kept apart from the chat limit so a
// background call never uses up a student's messages. The numbers live in the
// database function side_limit().
//
// M3: if the database cannot answer, expensive endpoints (project extract /
// generate — big model calls) fail CLOSED, so their caps cannot vanish exactly
// when the database is struggling. Cheap background jobs (title, memory) keep
// failing open: they degrade to "no title / nothing saved" and must never
// block a chat. Unknown kinds fail closed too (secure default).
const FAIL_OPEN_KINDS = new Set(['title', 'memory'])

export function sideLimitFailsClosed(kind) {
  return !FAIL_OPEN_KINDS.has(kind)
}

export async function sideLimitOk(db, kind) {
  const failClosed = sideLimitFailsClosed(kind)
  try {
    const { data, error } = await db.rpc('side_limit', { p_kind: kind })
    if (error) {
      console.error('Side limit check failed:', kind, error.message)
      return !failClosed
    }
    // side_limit() returns a boolean; anything else (null/undefined) means
    // the check did not really run, so treat it like a database error.
    if (typeof data !== 'boolean') {
      console.error('Side limit check returned no verdict:', kind, data)
      return !failClosed
    }
    return data
  } catch (e) {
    console.error('Side limit check threw:', kind, e?.message)
    return !failClosed
  }
}
