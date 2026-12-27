// Decides when a request is real study work, and how much care it gets.
// Plain code, no AI call, so it adds no waiting by itself.

// Newest and strongest first. Each model has its own quota, so the later ones are
// safety nets. Change the order in Vercel with ACADEMIC_MODELS_ORDER.
const DEFAULT_ACADEMIC_MODELS = 'gemini-helium,gemini-3.8-flash,gemini-3.7-flash,gemini-3.5-flash-lite'

const SMALL_TALK_RE = /^(?:(?:hi|hii+|hello|hey|yo|good (?:morning|afternoon|evening|day|night)|how are you(?: doing)?|how far|how you dey|what'?s up|sup|thanks?(?: you)?|thank you(?: (?:so|very) much)?|ok(?:ay)?|alright|cool|nice|great|bye|goodbye|see you)(?:\s+(?:there|radius|bro|sir|man))?[\s,.!?]*)+$/i

const ACADEMIC_RE = /\b(what (?:is|are|was|were|causes?|happens)|who (?:is|was|invented|discovered)|when (?:did|was)|why|how (?:does|do|did|is|are|can|to|many|much)|define|definition|explain|describe|discuss|state|list|compare|contrast|differentiate|distinguish|analy[sz]e|examine|outline|derive|prove|solve|calculate|compute|find|determine|evaluate|integrate|simplify|summari[sz]e|essay|assignment|exam|lecture|theory|theorem|law of|principle|formula|equation|history of|causes? of|effects? of|difference between|advantages?|disadvantages?|types? of|function of)\b/i

// Something that looks like maths, even in Non-Calculative mode.
const MATHS_RE = /\d\s*[-+*/^=×÷]\s*[\dxyz(]|[=∫∑√^]|\$|\\(?:frac|int|sum|sqrt)|\b\d+(?:\.\d+)?\s*(?:kn|n|kg|g|m|mm|cm|km|s|pa|kpa|mpa|gpa|j|kj|w|kw|v|a|ohms?|Ω|hz|mol|k|°c)\b/i

const HARD_RE = /\b(prove|derive|truss|differential equation|integra\w+|differentiat\w+|matri(?:x|ces)|eigen\w+|laplace|fourier|method of|deflection|shear force|bending moment|mohr|entropy|reynolds|bernoulli|optimi[sz]\w+)\b/i

export function isAcademic({ text = '', tool = 'chat', mode = '', hasFiles = false, action = null, selfMsg = false } = {}) {
  if (selfMsg) return false
  if (hasFiles || action || tool !== 'chat') return true
  const t = String(text).trim()
  if (!t || SMALL_TALK_RE.test(t)) return false
  if (mode === 'calculative') return true
  return ACADEMIC_RE.test(t) || MATHS_RE.test(t) || t.length > 200
}

export function isHardAcademic({ text = '', tool = 'chat', mode = '', hasFiles = false, bigJob = false } = {}) {
  const t = String(text)
  if (bigJob || tool === 'code' || tool === 'verify' || tool === 'graph') return true
  if (hasFiles && mode === 'calculative') return true
  if (t.length > 450 || HARD_RE.test(t)) return true
  return mode === 'calculative' && (t.match(/\d+(?:\.\d+)?/g) || []).length >= 4
}

export function academicModels(env = {}) {
  const list = String(env.ACADEMIC_MODELS_ORDER || DEFAULT_ACADEMIC_MODELS).split(',').map((m) => m.trim()).filter(Boolean)
  return list.length ? list : DEFAULT_ACADEMIC_MODELS.split(',')
}

export function academicThinking(hard, env = {}) {
  if (env.THINK_HARD === 'low') return 'low'
  return hard ? env.THINK_HARD || 'high' : 'medium'
}

// How long to wait for the first word (milliseconds). The first model gets the most.
export function academicFirstWait(isPrimary, hard) {
  if (!isPrimary) return 10000
  return hard ? 24000 : 16000
}

// Gemini models that accept a thinking level.
export const takesThinkingLevel = (model) => /^gemini-(3|helium)/.test(model)
