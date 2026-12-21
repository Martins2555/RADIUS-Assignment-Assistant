// @vitest-environment jsdom
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { createRef, act } from 'react'
import { createRoot } from 'react-dom/client'
import fs from 'node:fs'
import path from 'node:path'

vi.mock('../src/supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: () => ({ limit: async () => ({ data: [], error: null }) }),
      }),
    }),
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}))

const { ChatScreen, ChatComposer, ProjectOverlays } = await import('../src/chatScreen.jsx')
const { getPalette } = await import('../src/theme.js')
const { styles } = await import('../src/styles.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container = null
let root = null

beforeEach(() => {
  window.localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root) { act(() => { root.unmount() }); root = null }
  if (container) { container.remove(); container = null }
})

function baseProps() {
  const refs = {
    topBarRef: createRef(),
    bottomBarRef: createRef(),
    messagesEndRef: createRef(),
    formRef: createRef(),
    textAreaRef: createRef(),
    photosInputRef: createRef(),
    filesInputRef: createRef(),
    cameraInputRef: createRef(),
    abortControllerRef: createRef(),
  }
  const noop = () => {}
  const c = getPalette('dark', 'green')
  return {
    refs,
    props: {
      c,
      theme: 'dark',
      accentColor: 'green',
      ...refs,
      session: { user: { email: 'student@example.com', id: 'u1' } },
      access: null,
      accessBlocked: () => false,
      lockOpen: false,
      setLockOpen: noop,
      fetchAccess: noop,
      tourOpen: false,
      setTourOpen: noop,
      showNicknamePrompt: false,
      setShowNicknamePrompt: noop,
      handleSaveNickname: noop,
      sidebarOpen: false,
      setSidebarOpen: noop,
      conversations: [],
      activeConversationId: null,
      openConversation: noop,
      handleNewChat: noop,
      handleRenameConversation: noop,
      handleDeleteConversation: noop,
      handleTogglePin: noop,
      setView: noop,
      longPressMenu: null,
      setLongPressMenu: noop,
      handleCopyText: noop,
      handleEditMessage: noop,
      startReply: noop,
      tool: 'chat',
      mode: 'calculative',
      setMode: noop,
      setTool: noop,
      subject: '',
      setSubject: noop,
      activeProject: null,
      handleEditProfile: noop,
      loading: false,
      srAnnouncement: '',
      messages: [{ id: 'm1', role: 'assistant', content: 'Torque is force times perpendicular distance.' }],
      lastKind: null,
      bubbleHandlers: { onCopy: noop, onReply: noop, onFeedback: noop, onShare: noop, onExportPdf: noop, onSaveLibrary: noop, onLongPress: noop },
      actionPanel: null,
      setActionPanel: noop,
      tempBusy: false,
      hintLevel: 0,
      explainOpts: { scope: 'all', part: null, how: 'simple' },
      setExplainOpts: noop,
      explainParts: () => [],
      quizOpts: { count: 5, difficulty: 'medium', type: 'mcq' },
      setQuizOpts: noop,
      handleRegen: noop,
      handleExplain: noop,
      handleHint: noop,
      handleQuiz: noop,
      handleSummary: noop,
      handleSolution: noop,
      handleSaveTemp: noop,
      handleExportPdf: noop,
      showToast: noop,
      setTempCards: noop,
      tempCards: [],
      statusNote: '',
      error: '',
      retryPayload: null,
      handleRetry: noop,
      displayName: 'Test',
      projects: [],
      projectFiles: [],
      projectUploading: false,
      projectGenerating: false,
      projectError: '',
      handleGenerateProjectNotes: noop,
      handleCreateProject: noop,
      handleSelectProject: noop,
      handleDeleteProject: noop,
      handleUploadProjectFiles: noop,
      handleRetryProjectFile: noop,
      handleDeleteProjectFile: noop,
      handleLikelyQuestions: noop,
      setProjectManagerOpen: noop,
      projectManagerOpen: false,
      isOnline: true,
      usedThisHour: 2,
      attachedFiles: [],
      handleSaveUpload: noop,
      handleRemoveFile: noop,
      savingFile: null,
      replyTo: null,
      setReplyTo: noop,
      quizOverlay: null,
      setQuizOverlay: noop,
      handleSaveQuiz: noop,
      uploadsOpen: false,
      handlePickUploads: noop,
      setUploadsOpen: noop,
      toast: '',
      formRef: refs.formRef,
      handleSubmit: (e) => e.preventDefault(),
      handleFileChange: noop,
      photosInputRef: refs.photosInputRef,
      filesInputRef: refs.filesInputRef,
      cameraInputRef: refs.cameraInputRef,
      attachMenuOpen: false,
      setAttachMenuOpen: noop,
      textAreaRef: refs.textAreaRef,
      assignmentText: '',
      setAssignmentText: noop,
      enterToSend: true,
      SpeechRecognitionCtor: null,
      listening: false,
      toggleListening: noop,
      handleStopGenerating: noop,
      ...refs,
    },
  }
}

test('ChatScreen adds NO wrapper divs inside .radius-app-shell and preserves exact classes/refs', () => {
  const { props, refs } = baseProps()
  root = createRoot(container)
  act(() => {
    root.render(
      <div className="radius-app-shell">
        <ChatScreen {...props} />
      </div>
    )
  })
  const shell = container.firstElementChild
  expect(shell.className).toBe('radius-app-shell')
  expect(shell.className).not.toContain('radius-app-shell radius-app-shell')

  // Direct element children: exactly [div.radius-glass-top, messages area div, div.radius-glass-bottom].
  expect(shell.children.length).toBe(3)
  expect(shell.children[0]).toBe(refs.topBarRef.current)
  expect(shell.children[0].className).toBe('radius-glass-top')
  expect(shell.children[1].textContent).toContain('Torque is force times perpendicular distance.')
  expect(shell.children[2]).toBe(refs.bottomBarRef.current)
  expect(shell.children[2].className).toBe('radius-glass-bottom')
  expect(refs.messagesEndRef.current).not.toBeNull()
  expect(shell.children[1].contains(refs.messagesEndRef.current)).toBe(true)

  // Composer structure inside bottomBarRef: first child .radius-glass-bottom-bg, last child <form> with refs.
  const bottom = refs.bottomBarRef.current
  expect(bottom.firstElementChild.className).toBe('radius-glass-bottom-bg')
  expect(bottom.lastElementChild.tagName).toBe('FORM')
  expect(bottom.lastElementChild).toBe(refs.formRef.current)
  expect(refs.textAreaRef.current.tagName).toBe('TEXTAREA')
  expect(refs.photosInputRef.current.getAttribute('type')).toBe('file')
  expect(refs.filesInputRef.current.getAttribute('type')).toBe('file')
  expect(refs.cameraInputRef.current.getAttribute('capture')).toBe('environment')
  expect(refs.formRef.current.contains(refs.textAreaRef.current)).toBe(true)
})

test('ProjectOverlays fragment keeps toast/quiz/project manager in exact position inside bottomBar before <form>', () => {
  const { props, refs } = baseProps()
  props.toast = 'Saved to library'
  props.replyTo = { role: 'assistant', preview: 'Torque is force times...' }
  props.projectManagerOpen = false

  root = createRoot(container)
  act(() => {
    root.render(
      <div className="radius-app-shell">
        <ChatScreen {...props} />
      </div>
    )
  })
  const bottom = refs.bottomBarRef.current
  const form = refs.formRef.current
  // reply-bar, toast are inside bottomBar before the form, with no fragment wrappers.
  expect(bottom.contains(container.querySelector('.reply-bar'))).toBe(true)
  const formPrev = form.previousElementSibling
  expect(formPrev).not.toBeNull()
  expect(formPrev.textContent).toBe('Saved to library')
  expect(formPrev.getAttribute('role')).toBe('status')

  // ProjectManager overlay renders fixed-position ProjectHome card directly (no extra wrapper div).
  props.projectManagerOpen = true
  act(() => {
    root.render(
      <div className="radius-app-shell">
        <ChatScreen {...props} />
      </div>
    )
  })
  const fixedOverlay = Array.from(bottom.querySelectorAll('div')).find((d) => d.style.position === 'fixed' && d.style.zIndex === '70')
  expect(fixedOverlay).not.toBeNull()
  expect(bottom.contains(fixedOverlay)).toBe(true)
  expect(fixedOverlay.nextElementSibling?.textContent).toBe('Saved to library')
  expect(fixedOverlay.nextElementSibling?.nextElementSibling).toBe(refs.formRef.current)
  void styles
})

test('App.jsx keeps all Dashboard hooks above view early returns and wraps ChatScreen directly in .radius-app-shell', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/App.jsx'), 'utf8')
  const dashStart = src.indexOf('function Dashboard(')
  const dashEnd = src.indexOf('\nfunction App()')
  expect(dashStart).toBeGreaterThan(-1)
  expect(dashEnd).toBeGreaterThan(dashStart)
  const dashSrc = src.slice(dashStart, dashEnd)
  const dashLines = dashSrc.split('\n')
  const earlyLineIdx = dashLines.findIndex((l) => l.includes("if (view === 'about')"))
  expect(earlyLineIdx).toBeGreaterThan(0)
  dashLines.forEach((line, idx) => {
    if (idx > earlyLineIdx) {
      const hookCall = /\b(useState|useEffect|useRef|useMemo|useCallback)\s*\(/.test(line)
      expect(hookCall, `Hook call below early return in Dashboard on relative line ${idx + 1}: ${line}`).toBe(false)
    }
  })
  expect(src).toMatch(/<div className="radius-app-shell"[^>]*>\s*<ChatScreen\b/)
})
