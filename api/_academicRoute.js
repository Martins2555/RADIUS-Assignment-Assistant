// Decides when a request is real study work, and how much care it gets.
// Plain code, no AI call, so it adds no waiting by itself.

// Strongest/fastest first. Each model has its own quota, so the later ones are
// safety nets. Change the order in Vercel with ACADEMIC_MODELS_ORDER.
// (Request logs, Dec 2026: helium stayed silent past the whole first-wait on most
// hard questions, so 3.8-flash — strong and much quicker to start — goes first
// and gets the long wait; helium is second, lite is the safety net.)
const DEFAULT_ACADEMIC_MODELS = 'gemini-3.8-flash,gemini-helium,gemini-3.5-flash-lite'

const SMALL_TALK_RE = /^(?:(?:hi|hii+|hello|hey|yo|good (?:morning|afternoon|evening|day|night)|how are you(?: doing)?|how far|how you dey|what'?s up|sup|thanks?(?: you)?|thank you(?: (?:so|very) much)?|ok(?:ay)?|alright|cool|nice|great|bye|goodbye|see you)(?:\s+(?:there|radius|bro|sir|man))?[\s,.!?]*)+$/i

const ACADEMIC_RE = /\b(what (?:is|are|was|were|causes?|happens)|who (?:is|was|invented|discovered)|when (?:did|was)|why|how (?:does|do|did|is|are|can|to|many|much)|define|definition|explain|describe|discuss|state|list|compare|contrast|differentiate|distinguish|analy[sz]e|examine|outline|derive|prove|solve|calculate|compute|find|determine|evaluate|integrate|simplify|summari[sz]e|essay|assignment|exam|lecture|theory|theorem|law of|principle|formula|equation|history of|causes? of|effects? of|difference between|advantages?|disadvantages?|types? of|function of)\b/i

// Something that looks like maths, even in Non-Calculative mode.
const MATHS_RE = /\d\s*[-+*/^=×÷]\s*[\dxyz(]|[=∫∑√^]|\$|\\(?:frac|int|sum|sqrt)|\b\d+(?:\.\d+)?\s*(?:kn|n|kg|g|m|mm|cm|km|s|pa|kpa|mpa|gpa|j|kj|w|kw|v|a|ohms?|Ω|hz|mol|k|°c)\b/i

// Only very complex work is worth making a student wait for.
const HARD_RE = /\b(prove|derivation|derive|truss(?:es)?|method of (?:joints|sections)|differential equations?|eigen\w+|laplace|fourier|mohr'?s? circle|deflection|shear force and bending moment|critically (?:analy[sz]e|evaluate|discuss|examine)|in[- ]depth|comprehensive)\b/i
const TASK_RE = /\b(calculate|determine|find|derive|compute|show that|sketch|draw)\b/gi

export function isAcademic({ text = '', tool = 'chat', mode = '', hasFiles = false, action = null, selfMsg = false } = {}) {
  if (selfMsg) return false
  if (hasFiles || action || tool !== 'chat') return true
  const t = String(text).trim()
  if (!t || SMALL_TALK_RE.test(t)) return false
  if (mode === 'calculative') return true
  return ACADEMIC_RE.test(t) || MATHS_RE.test(t) || t.length > 200
}

export function isHardAcademic({ text = '' } = {}) {
  const t = String(text)
  return t.length > 450 || HARD_RE.test(t) || (t.match(TASK_RE) || []).length >= 3
}

// A stricter "this really needs the strong model" test, used for the longer
// first-word wait. Stricter than isHardAcademic so ordinary study questions
// keep the snappier handover.
export function isStrongAcademic({ text = '' } = {}) {
  const t = String(text)
  const tasks = (t.match(TASK_RE) || []).length
  return HARD_RE.test(t) || t.length > 900 || (t.length > 300 && tasks >= 2) || tasks >= 4
}

export function academicModels(env = {}) {
  const list = String(env.ACADEMIC_MODELS_ORDER || DEFAULT_ACADEMIC_MODELS).split(',').map((m) => m.trim()).filter(Boolean)
  return list.length ? list : DEFAULT_ACADEMIC_MODELS.split(',')
}

export function academicThinking(env = {}) {
  return env.THINK_HARD || 'medium'
}

// How long to wait for the first word (milliseconds). Hard questions give the
// primary model longer to start thinking. Every later model gets at least 5s:
// aborting it after 2.5s (an earlier experiment) manufactured "silent" failures
// that then triggered the Gemini-skip counter, keeping stronger models from
// ever being tried while backups answered (seen in the request logs).
export function academicFirstWait(isPrimary, hard = false) {
  if (isPrimary) return hard ? 14000 : 11000
  return 5000
}

// Gemini models that accept a thinking level.
export const takesThinkingLevel = (model) => /^gemini-(3|helium)/.test(model)
