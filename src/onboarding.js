// Pure helpers for RADIUS first-run tool onboarding (16 tools).
// Uses TOOL_INFO (`title`, `summary`, `steps`, `tip`) for the 14 tools that have
// entries there. Two tools — `chat` (Assignment home) and `project` (Project home)
// — have custom intro screens in App.jsx instead of TOOL_INFO entries, so their
// tour copy lives in TOUR_FALLBACK_INFO below, giving all 16 TOOLS a complete step.

import { TOOLS, TOOL_INFO } from './constants.js'

export const TOUR_STORAGE_KEY = 'radius-tour-seen-v1'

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
  { target: 'request-counter', title: 'Request counter', summary: 'Keep track of the requests left in your current hour.', steps: ['Free accounts receive 10 requests per hour. RADIUS Plus accounts receive 40.'] },
]

export function buildTourSteps(tools = TOOLS, toolInfo = TOOL_INFO) {
  const list = Array.isArray(tools) ? tools : []
  const infoMap = toolInfo && typeof toolInfo === 'object' ? toolInfo : {}
  const intro = TOUR_INTRO_STEPS.map((step, index) => ({ ...step, toolId: `intro-${step.target}`, label: step.title, index, total: TOUR_INTRO_STEPS.length + list.length }))
  return [...intro, ...list.map((tool, index) => {
    const info = infoMap[tool.id] || TOUR_FALLBACK_INFO[tool.id] || {}
    const steps = Array.isArray(info.steps) && info.steps.length
      ? [...info.steps]
      : [`Open the ${tool.label} tool from the tool bar below and type or attach your work.`]
    return {
      toolId: tool.id,
      label: tool.label || info.title || tool.id,
      title: info.title || tool.label || tool.id,
      summary: info.summary || '',
      steps,
      tip: info.tip || '',
      index: index + intro.length,
      total: list.length + intro.length,
      target: `mode-${tool.id}`,
    }
  })]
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
// splash screen gone, lock modal closed, and NicknamePrompt is NOT on screen.
export function shouldAutoShowTour(options = {}) {
  return Boolean(
    options.hasSession &&
      !options.seen &&
      options.profileLoaded &&
      !options.nicknamePromptOpen &&
      options.view === 'main' &&
      options.splashDone !== false &&
      !options.lockOpen
  )
}
