// Hourly caps for the smaller AI endpoints, kept apart from the chat limit so a
// background call never uses up a student's messages. The numbers live in the
// database function side_limit(). Fails open if the database cannot answer.
export async function sideLimitOk(db, kind) {
  try {
    const { data, error } = await db.rpc('side_limit', { p_kind: kind })
    if (error) {
      console.error('Side limit check failed:', error.message)
      return true
    }
    return data !== false
  } catch (e) {
    return true
  }
}
