// Every reply starts with a hidden [TYPE:...] tag. The model sometimes forgets the
// closing bracket ("[TYPE:ASSIGNTo find..."), so the tag runs into the first word.
// Used by the server, the live preview and saved chats.

// How many characters of `rest` belong to a tag that was never closed.
function brokenTagLength(rest) {
  const known = /^(ASSIGNMENT|GENERAL|assignment|general)/.exec(rest)
  if (known) return known[0].length
  const run = /^[A-Z_]*/.exec(rest)[0]
  // A capital followed by a small letter starts the next word ("ASSIGN" + "To").
  return run && /[a-z]/.test(rest.charAt(run.length)) ? run.length - 1 : run.length
}

// Splits the opening tag from the reply. `type` is null when there is no tag.
export function splitReplyTag(text) {
  const t = String(text || '')
  const open = /^\s*\[TYPE:[ \t]*/i.exec(t)
  if (!open) return { type: null, text: t }
  let rest = t.slice(open[0].length)
  const closed = /^([A-Za-z_]+)\s*\]/.exec(rest)
  const length = closed ? closed[0].length : brokenTagLength(rest)
  const word = closed ? closed[1] : rest.slice(0, length)
  rest = rest.slice(length).replace(/^\s+/, '')
  // Any spelling counts (the model once wrote ASSIGNGMENT): ASS... is an assignment.
  return { type: /^ASS/i.test(word) ? 'assignment' : 'general', text: rest }
}

export const stripReplyTag = (text) => splitReplyTag(text).text
