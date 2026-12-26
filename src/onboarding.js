// Concise first-run/update tour: six core UI stops, five Free modes, and four
// grouped Plus-mode stops (15 sections total).
import { TOOLS, TOOL_INFO } from './constants.js'
import { FREE_TOOLS, PLUS_TOOLS } from './planRules.js'

export const TOUR_STORAGE_KEY = 'radius-tour-seen-v2'

export const TOUR_FALLBACK_INFO = {
  chat: {
    title: 'Assignment',
    summary: 'Ask any assignment question — typed, spoken, or photographed — and learn the steps.',
    steps: [
      'Type your question below, attach a photo/PDF with the + button, or tap the microphone to speak.',
      'Choose Calculative for step-by-step worked maths and Non-Calculative for essays and structured answers.',
      'Use Follow-up buttons under a reply for hints, quizzes, summaries, or the full solution.',
    ],
    tip: 'Tip: tap + to upload photos or past papers directly into a question.',
  },
  project: {
    title: 'Project',
    summary: 'Study from your own course materials — lecture PDFs, slides and notes — all in one place.',
    steps: [
      'Create a project for a course (like PHY 201) and upload PDFs, photos or text notes into it.',
      'Wait until each file shows Ready — RADIUS reads the text in the background.',
      'Tap Generate notes or ask questions on the Project chip, and RADIUS answers from your materials.',
    ],
    tip: 'Tip: open a project then ask for likely exam questions from your uploaded past papers.',
  },
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage
  try {
    return typeof globalThis !== 'undefined' ? globalThis.localStorage || null : null
  } catch (e) {
    return null
  }
}

export const TOUR_INTRO_STEPS = [
  { target: 'menu', title: 'Menu', summary: 'Open the menu to find your chats, study library, pages and Settings.', steps: ['Tap the menu button in the top-left corner.'], tip: 'Your chat history and saved study materials are here.' },
  { target: 'new-chat', title: 'New chat', summary: 'Start a fresh conversation whenever you switch to another assignment.', steps: ['Tap the plus button in the top bar to begin a new chat.'] },
  { target: 'answer-type', title: 'Answer type', summary: 'Choose how RADIUS should approach the question.', steps: ['Calculative is for worked maths, science and engineering. Non-Calculative is for writing and theory.'] },
  { target: 'question-box', title: 'Question box', summary: 'Type your assignment or tell RADIUS what you need to study.', steps: ['Add details such as the subject, values, deadline or required format.'] },
  { target: 'attach', title: 'Attach files', summary: 'Include course materials or a picture of your question.', steps: ['Use the plus button by the message box for photos, PDFs and PowerPoint .pptx files.'] },
  { target: 'request-counter', title: 'Your daily messages', summary: 'Keep track of the messages left for today.', steps: ['Free accounts get 10 messages per Nigeria calendar day. Follow the RADIUS X account and claim the one-time bonus for five extra messages today. Plus accounts get 40 requests per hour.'] },
]

export function buildTourSteps(tools = TOOLS, toolInfo = TOOL_INFO) {
  const list = Array.isArray(tools) ? tools : []
  const infoMap = toolInfo && typeof toolInfo === 'object' ? toolInfo : {}
  const freeModes = FREE_TOOLS.map((id) => list.find((tool) => tool.id === id)).filter(Boolean)
  const plusModes = PLUS_TOOLS.map((id) => list.find((tool) => tool.id === id)).filter(Boolean)
  const plusGroups = [
    { ids: ['cite', 'plan', 'research'], title: 'Citations, planning & research', summary: 'Build a reference, organize exam preparation, or investigate a research question.', steps: ['Citation formats a reference from a link, title or DOI. Exam Plan turns exam dates and available study time into a schedule. Research helps explore a topic with sources.'], tip: 'These are RADIUS Plus modes.' },
    { ids: ['project', 'tutor'], title: 'Projects & Tutor', summary: 'Study from your own course materials or learn a topic through guided practice.', steps: ['Project keeps course files together and answers questions from them. Tutor teaches a concept step by step and checks your understanding.'], tip: 'These are RADIUS Plus modes.' },
    { ids: ['revise', 'verify'], title: 'Revision & Verify', summary: 'Practice a topic or get a careful check of your worked solution.', steps: ['Revision creates focused practice from a topic or your notes. Verify reviews your answer and points out errors to check.'], tip: 'These are RADIUS Plus modes.' },
    { ids: ['format', 'slides', 'proof', 'code'], title: 'Create & polish', summary: 'Prepare a formatted assignment, presentation, polished writing, or code.', steps: ['Format improves assignment structure, Slides creates presentation content, Proofread edits writing, and Code helps with programming tasks.'], tip: 'These are RADIUS Plus modes.' },
  ].map((group) => ({ ...group, target: `mode-${group.ids.find((id) => plusModes.some((tool) => tool.id === id))}` }))
  const intro = TOUR_INTRO_STEPS.map((step) => ({ ...step, toolId: `intro-${step.target}`, label: step.title }))
  const freeSteps = freeModes.map((tool) => {
    const info = infoMap[tool.id] || TOUR_FALLBACK_INFO[tool.id] || {}
    return {
      toolId: tool.id,
      label: tool.label || info.title || tool.id,
      title: info.title || tool.label || tool.id,
      summary: info.summary || '',
      steps: Array.isArray(info.steps) && info.steps.length ? [...info.steps] : [`Open ${tool.label} and type or attach your work.`],
      tip: info.tip || '',
      target: `mode-${tool.id}`,
    }
  })
  const sections = [...intro, ...freeSteps, ...plusGroups]
  return sections.map((step, index) => ({ ...step, index, total: sections.length }))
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

export function canGoBack(stepIndex) {
  return Number.isFinite(stepIndex) && stepIndex > 0
}

export function canGoNext(stepIndex, total) {
  return Number.isFinite(stepIndex) && Number.isFinite(total) && total > 0 && stepIndex < total - 1
}

export function hasSeenTour(storage) {
  const s = resolveStorage(storage)
  if (!s || typeof s.getItem !== 'function') return false
  try {
    return s.getItem(TOUR_STORAGE_KEY) === '1'
  } catch (e) {
    return false
  }
}

export function markTourSeen(storage) {
  const s = resolveStorage(storage)
  if (!s || typeof s.setItem !== 'function') return false
  try {
    s.setItem(TOUR_STORAGE_KEY, '1')
    return true
  } catch (e) {
    return false
  }
}

// Tour auto-opens only when signed in, on main view, profile fetch finished,
// splash screen gone, and NicknamePrompt is NOT on screen.
export function shouldAutoShowTour(options = {}) {
  return Boolean(
    options.hasSession &&
      !options.seen &&
      options.profileLoaded &&
      !options.nicknamePromptOpen &&
      options.view === 'main' &&
      options.splashDone !== false
  )
}
