// Guards for client-supplied fields that end up inside model prompts (M1/M2).
// subject/mode/nickname are interpolated into the system instruction, so they
// must never be able to break out of their quoted slot or smuggle in extra
// instruction lines. Pure helpers so the rules are unit-testable.

// The only mode values the client ever sends (src/chatScreen.jsx toggle,
// src/App.jsx default). Anything else is treated as non-calculative, which is
// how every downstream `mode === 'calculative'` check already treated it.
export const VALID_MODES = ['calculative', 'non-calculative']

export function sanitiseMode(mode) {
  return VALID_MODES.includes(mode) ? mode : 'non-calculative'
}

// Short plain label safe to place inside "..." in a prompt: quotes and
// backslashes removed (cannot close the quoted slot), newlines/control
// characters flattened to spaces (cannot start a new instruction line),
// whitespace collapsed, length capped.
export function sanitisePromptLabel(value, maxLength) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/["'`\u2018\u2019\u201C\u201D\\]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .trim()
}

export function sanitiseSubject(subject) {
  return sanitisePromptLabel(subject, 60)
}

export function sanitiseNickname(nickname) {
  return sanitisePromptLabel(nickname, 40)
}

// M2: the question text itself. History is already capped at 30k chars
// (api/_chatHistory.js); the same bound here stops one request carrying
// ~1M tokens of input inside the hourly quota. Checked before any quota
// is consumed, so an oversized paste costs the student nothing.
export const MAX_ASSIGNMENT_TEXT_CHARS = 30000

export function assignmentTextTooLong(assignmentText) {
  return typeof assignmentText === 'string' && assignmentText.length > MAX_ASSIGNMENT_TEXT_CHARS
}
