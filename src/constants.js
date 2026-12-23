// ---- Access lock (free message limits + unlock codes) ----
// Unlock-code contact details live in unlockConfig.js (overridable with
// VITE_X_USER_ID / VITE_X_HANDLE / VITE_WHATSAPP_NUMBER, with VITE_UNLOCK_* fallbacks).
// Defaults: X_USER_ID '1817816481905680385', X_HANDLE 'RadiusMO', WHATSAPP_NUMBER '2347013892555'.
// They are re-exported here unchanged so existing imports keep working.
export { X_USER_ID, X_HANDLE, WHATSAPP_NUMBER, requestCodeUrl, requestCodeWhatsappUrl } from './unlockConfig.js'

// Must match the limit enforced in api/generate.js (check_rate_limit call).
export const HOURLY_LIMIT = 20

export const KIND_LABELS = { quiz: 'Quiz', summary: 'Summary', hint: 'Hint', solution: 'Solution', explain: 'Explanation', note: 'Note' }

export const TOOLS = [
  { id: 'chat', label: 'Assignment' },
  { id: 'notes', label: 'Study Pack' },
  { id: 'pastq', label: 'Past Qs' },
  { id: 'graph', label: 'Graph' },
  { id: 'cite', label: 'Citation' },
  { id: 'plan', label: 'Exam Plan' },
  { id: 'project', label: 'Project' },
  { id: 'tutor', label: 'Tutor' },
  { id: 'revise', label: 'Revision' },
  { id: 'verify', label: 'Verify' },
  { id: 'research', label: 'Research' },
  { id: 'writer', label: 'Writer' },
  { id: 'format', label: 'Format' },
  { id: 'slides', label: 'Slides' },
  { id: 'proof', label: 'Proofread' },
  { id: 'code', label: 'Code' },
]

export const TOOL_INFO = {
  notes: {
    title: 'Study Pack',
    summary: 'Turn messy lecture notes into clean notes, flashcards and a quiz.',
    steps: [
      'Paste your notes below, or attach photos or a PDF of them.',
      'Send it. RADIUS cleans up the notes and lists the key terms.',
      'You get tap-to-flip flashcards and a quiz that scores you.',
    ],
    tip: 'Tip: add the subject above for better results.',
  },
  pastq: {
    title: 'Past Question Trainer',
    summary: 'Find out what to read first and practise on the topics that keep showing up.',
    steps: [
      'Paste or attach past questions for one course.',
      'RADIUS maps the topics by how often they appear, ranks what to read first, and gives you 5 practice questions.',
      'Reply with your answers. RADIUS marks them and shows your weak topics.',
    ],
    tip: 'Tip: the more past papers you add, the better the topic map.',
  },
  graph: {
    title: 'Graph Mode',
    summary: 'Plot any equation or your own data as a clean, accurate graph.',
    steps: [
      'Type an equation like y = x^2 - 4x + 3, several equations, or paste your data points.',
      'RADIUS draws the graph with labelled axes, intercepts and turning points.',
      'Tap Explore to drag and zoom the graph, or Save image to share it.',
    ],
    tip: 'Example: "Plot sin(x) and cos(x) from -2pi to 2pi"',
  },
  cite: {
    title: 'Citation Fixer',
    summary: 'Get a correctly formatted reference from a link, title or DOI.',
    steps: [
      'Paste a link, book or article title, or DOI.',
      'Name a style (APA, Harvard, IEEE, MLA or Chicago). APA is used if you do not pick one.',
      'You get the reference entry and the in-text citation. Missing details are marked in [brackets], never made up.',
    ],
    tip: 'Example: "Harvard: https://example.com/my-article"',
  },
  plan: {
    title: 'Exam Planner',
    summary: 'Get a day-by-day study plan that fits your exam dates.',
    steps: [
      'List your exams, their dates, the topics, and how many hours you can study a day.',
      'RADIUS builds a day-by-day plan table, putting the sooner exams first.',
      'Missed a day or something changed? Tell RADIUS and it rebuilds the rest of the plan.',
    ],
    tip: 'Example: "Physics Oct 20, Maths Oct 25, 3 hours a day"',
  },
  tutor: {
    title: 'Interactive Tutor',
    summary: 'Learn a hard topic step by step, like a one-on-one lesson.',
    steps: [
      'Name the topic or paste the part you do not understand.',
      'RADIUS explains it simply, gives an example, then asks you one check question.',
      'Answer it or ask a follow-up. RADIUS adapts and tells you where you are struggling.',
    ],
    tip: 'Example: "Teach me Laplace transforms from scratch"',
  },
  revise: {
    title: 'Revision Mode',
    summary: 'Turn any topic or notes into revision notes, flashcards and a scored quiz.',
    steps: [
      'Type a topic or course, or paste or attach your notes.',
      'RADIUS writes a short summary, key formulas and likely exam questions.',
      'Tap through flashcards and take the quiz to see your score.',
    ],
    tip: 'Example: "Revise thermodynamics: first and second law"',
  },
  verify: {
    title: 'Verification Mode',
    summary: 'Check your finished answer before you submit it.',
    steps: [
      'Paste or photograph your solution, with the question if you have it.',
      'RADIUS checks every step and marks it OK or Error.',
      'You get the corrections, a second-method check and a list of anything questionable.',
    ],
    tip: 'Tip: include the original question for the best check.',
  },
  research: {
    title: 'Research and References',
    summary: 'Find credible sources and get ready-made references.',
    steps: [
      'Type your topic or research question.',
      'RADIUS searches the web and lists the real sources it found.',
      'You get key findings and references in APA, Harvard, IEEE, MLA or Chicago. Details that cannot be confirmed are left in [brackets].',
    ],
    tip: 'Example: "Sources on solar panel efficiency, IEEE style"',
  },
  writer: {
    title: 'Academic Writer',
    summary: 'Get an outline and a first draft of your essay or report.',
    steps: [
      'Give the topic, word count, level and citation style.',
      'RADIUS makes an outline, then writes the full draft.',
      'Ask for changes to tone, length or evidence, then make it your own.',
    ],
    tip: 'Example: "1000 words on renewable energy in Nigeria, APA"',
  },
  format: {
    title: 'Assignment Formatter',
    summary: 'Turn a finished assignment into a neat, professional document.',
    steps: [
      'Paste or attach your finished assignment.',
      'RADIUS adds a title block, contents list, numbered headings, numbered equations, table captions and references.',
      'Tap the download icon under the reply and choose Save as PDF.',
    ],
    tip: 'Your content stays the same. Only the layout changes.',
  },
  slides: {
    title: 'Presentation Builder',
    summary: 'Get slide titles, bullet points and speaker notes for your presentation.',
    steps: [
      'Give the topic and how many slides you need.',
      'RADIUS builds each slide with bullets, a visual idea and speaker notes.',
      'Swipe left or right (or tap the arrows) to flip through the slides like a real presentation.',
    ],
    tip: 'Example: "10 slides on 3D printing for a class presentation"',
  },
  proof: {
    title: 'Proofreader',
    summary: 'Fix grammar, spelling and flow without changing your meaning.',
    steps: [
      'Paste your text.',
      'RADIUS returns the corrected version in your own voice.',
      'You also get a short list of what changed and the mistakes to watch for.',
    ],
    tip: 'Tip: ask for a tone, like formal or simple.',
  },
  code: {
    title: 'Code Help',
    summary: 'Fix, write and explain code for your assignments (MATLAB, Python, C and more).',
    steps: [
      'Paste your code or describe the task. Photos of code work too.',
      'RADIUS explains likely bugs or writes code with short comments; its reasoning is not a compile/run test.',
      'Tap Copy under a code block. JavaScript also has a limited ES5 safe runner; other languages are not executed in the app.'
    ],
    tip: 'Example: "MATLAB code for Newton-Raphson on x^3 - 2x - 5"',
  }
}

export const TOOL_PLACEHOLDERS = {
  chat: 'Type your assignment here...',
  notes: 'Paste or attach your lecture notes...',
  pastq: 'Paste or attach past questions for a course...',
  graph: 'Type an equation or paste data to plot...',
  cite: 'Paste a link, title, or DOI to get a reference...',
  plan: 'List your exams, dates, topics and hours per day...',
  project: 'Ask anything about your project material...',
  tutor: 'Name a topic you want to learn...',
  revise: 'Type a topic, or paste or attach your notes...',
  verify: 'Paste or attach your solution to check...',
  research: 'Type a topic or research question...',
  writer: 'Give the topic, word count and citation style...',
  format: 'Paste or attach your finished assignment...',
  slides: 'Give the topic and number of slides...',
  proof: 'Paste the text to proofread...',
  code: 'Paste your code or describe the task...',
}
