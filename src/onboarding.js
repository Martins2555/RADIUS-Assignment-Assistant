// First-run tour of the core RADIUS interface. Individual modes are intentionally
// not described; users can explore them from the mode switcher themselves.
export const TOUR_STORAGE_KEY = 'radius-tour-seen-v2'

export const TOUR_INTRO_STEPS = [
  { target: 'menu', title: 'Menu', summary: 'Open the menu to find your chats, study library, pages and Settings.', steps: ['Tap the menu button in the top-left corner.'], tip: 'Your chat history and saved study materials are here.' },
  { target: 'new-chat', title: 'New chat', summary: 'Start a fresh conversation whenever you switch to another assignment.', steps: ['Tap the plus button in the top bar to begin a new chat.'] },
  { target: 'answer-type', title: 'Answer type', summary: 'Choose how RADIUS should approach the question.', steps: ['Calculative is for worked maths, science and engineering. Non-Calculative is for writing and theory.'] },
  { target: 'mode-switcher', title: 'Mode switcher', summary: 'Choose the RADIUS mode that fits what you want to do.', steps: ['Scroll this row horizontally to see the available modes. Tap a mode to select it; some modes require RADIUS Plus.'] },
  { target: 'question-box', title: 'Question box', summary: 'Type your assignment or tell RADIUS what you need to study.', steps: ['Add details such as the subject, values, deadline or required format.'] },
  { target: 'attach', title: 'Attach files', summary: 'Include course materials or a picture of your question.', steps: ['Use the plus button by the message box for photos, PDFs and PowerPoint .pptx files.'] },
  { target: 'request-counter', title: 'Hourly messages', summary: 'Keep track of the messages available in your current hourly allowance.', steps: ['Free accounts get 10 messages per hour. RADIUS Plus accounts get 40 messages per hour.'] },
]

function resolveStorage(storage) {
  if (storage !== undefined) return storage
  try { return typeof globalThis !== 'undefined' ? globalThis.localStorage || null : null } catch (e) { return null }
}

export function buildTourSteps() {
  return TOUR_INTRO_STEPS.map((step, index) => ({ ...step, toolId: `intro-${step.target}`, label: step.title, index, total: TOUR_INTRO_STEPS.length }))
}

export function placeTourCard(targetRect, cardWidth, cardHeight, viewportWidth, viewportHeight, gap = 14) {
  const margin = 12
  const width = Math.min(Math.max(1, cardWidth), Math.max(1, viewportWidth - margin * 2))
  const height = Math.min(Math.max(1, cardHeight), Math.max(1, viewportHeight - margin * 2))
  const clamp = (value, max, size) => Math.max(margin, Math.min(value, max - size - margin))
  const candidates = [
    { x: targetRect.right + gap, y: targetRect.top + (targetRect.height - height) / 2 },
    { x: targetRect.left - width - gap, y: targetRect.top + (targetRect.height - height) / 2 },
    { x: targetRect.left + (targetRect.width - width) / 2, y: targetRect.bottom + gap },
    { x: targetRect.left + (targetRect.width - width) / 2, y: targetRect.top - height - gap },
  ].map((p) => ({ x: clamp(p.x, viewportWidth, width), y: clamp(p.y, viewportHeight, height) }))
  const score = ({ x, y }) => {
    const overlapW = Math.max(0, Math.min(x + width, targetRect.right) - Math.max(x, targetRect.left))
    const overlapH = Math.max(0, Math.min(y + height, targetRect.bottom) - Math.max(y, targetRect.top))
    const overlapArea = overlapW * overlapH
    const dx = x + width / 2 - (targetRect.left + targetRect.width / 2)
    const dy = y + height / 2 - (targetRect.top + targetRect.height / 2)
    return overlapArea * 10000 + Math.hypot(dx, dy)
  }
  return candidates.reduce((best, candidate) => score(candidate) < score(best) ? candidate : best)
}

export function clampTourStep(stepIndex, total) {
  const n = Number.isFinite(stepIndex) ? Math.trunc(stepIndex) : 0
  const max = Math.max(0, (Number.isFinite(total) ? total : 0) - 1)
  return Math.min(max, Math.max(0, n))
}
export function canGoBack(stepIndex) { return Number.isFinite(stepIndex) && stepIndex > 0 }
export function canGoNext(stepIndex, total) { return Number.isFinite(stepIndex) && Number.isFinite(total) && total > 0 && stepIndex < total - 1 }

export function hasSeenTour(storage) {
  const s = resolveStorage(storage)
  if (!s || typeof s.getItem !== 'function') return false
  try { return s.getItem(TOUR_STORAGE_KEY) === '1' } catch (e) { return false }
}
export function markTourSeen(storage) {
  const s = resolveStorage(storage)
  if (!s || typeof s.setItem !== 'function') return false
  try { s.setItem(TOUR_STORAGE_KEY, '1'); return true } catch (e) { return false }
}
export function shouldAutoShowTour(options = {}) {
  return Boolean(options.hasSession && !options.seen && options.profileLoaded && !options.nicknamePromptOpen && options.view === 'main' && options.splashDone !== false)
}
