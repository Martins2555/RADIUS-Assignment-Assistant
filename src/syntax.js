// VS Code style syntax colouring for code blocks. highlight.js (a few languages only) does the
// tokenising and the colours come from the VS Code Dark+ / Light+ themes (see codeBlock.jsx).
// Loaded only when a code block is on screen, so the rest of the app is not slower.

const ALIASES = {
  py: 'python', python3: 'python', js: 'javascript', jsx: 'javascript', mjs: 'javascript', node: 'javascript',
  ts: 'typescript', tsx: 'typescript', 'c++': 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', h: 'c', ino: 'cpp', arduino: 'cpp',
  cs: 'csharp', 'c#': 'csharp', golang: 'go', rs: 'rust', rb: 'ruby', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash',
  html: 'xml', svg: 'xml', xhtml: 'xml', yml: 'yaml', octave: 'matlab', m: 'matlab', tex: 'latex', md: 'markdown',
  vb: 'vbnet', vba: 'vbscript', ps1: 'powershell', pwsh: 'powershell', f90: 'fortran', f95: 'fortran', kt: 'kotlin',
  pl: 'perl', jl: 'julia', excel: 'excel',
}
const PLAIN = new Set(['', 'text', 'txt', 'plaintext', 'output', 'console-output', 'log', 'excel'])

// Languages where identifiers are coloured as variables (light blue), like VS Code does.
const VAR_LANGS = new Set(['python', 'javascript', 'typescript', 'c', 'cpp', 'java', 'csharp', 'go', 'rust', 'matlab', 'php', 'kotlin', 'swift', 'dart', 'r', 'julia', 'scala', 'lua', 'ruby', 'perl'])

const CTRL = 'if|else|elif|elseif|for|foreach|while|do|return|break|continue|switch|case|default|try|except|catch|finally|throw|throws|raise|yield|await|import|from|export|with|goto|pass|assert|end|endif|endfor|endwhile|endfunction|endswitch|otherwise|using|package|match|when'
const CTRL_RE = new RegExp(`<span class="hljs-keyword">(${CTRL})</span>`, 'g')
const BLOCKED = /hljs-(comment|string|regexp|number|keyword|ctrl|literal|built_in|title|meta|tag|name|attr|attribute|symbol|doctag|type|template-tag|selector|section|bullet|quote|link|code|formula|deletion|addition|variable|property|char)/

let loading = null

export function loadHighlighter() {
  if (!loading) {
    loading = (async () => {
      const [core, ...mods] = await Promise.all([
        import('highlight.js/lib/core'),
        import('highlight.js/lib/languages/python'),
        import('highlight.js/lib/languages/javascript'),
        import('highlight.js/lib/languages/typescript'),
        import('highlight.js/lib/languages/c'),
        import('highlight.js/lib/languages/cpp'),
        import('highlight.js/lib/languages/csharp'),
        import('highlight.js/lib/languages/java'),
        import('highlight.js/lib/languages/go'),
        import('highlight.js/lib/languages/rust'),
        import('highlight.js/lib/languages/php'),
        import('highlight.js/lib/languages/ruby'),
        import('highlight.js/lib/languages/sql'),
        import('highlight.js/lib/languages/bash'),
        import('highlight.js/lib/languages/xml'),
        import('highlight.js/lib/languages/css'),
        import('highlight.js/lib/languages/json'),
        import('highlight.js/lib/languages/yaml'),
        import('highlight.js/lib/languages/matlab'),
        import('highlight.js/lib/languages/r'),
        import('highlight.js/lib/languages/kotlin'),
        import('highlight.js/lib/languages/swift'),
        import('highlight.js/lib/languages/dart'),
        import('highlight.js/lib/languages/lua'),
        import('highlight.js/lib/languages/perl'),
        import('highlight.js/lib/languages/scala'),
        import('highlight.js/lib/languages/latex'),
        import('highlight.js/lib/languages/markdown'),
        import('highlight.js/lib/languages/vbnet'),
        import('highlight.js/lib/languages/vbscript'),
        import('highlight.js/lib/languages/powershell'),
        import('highlight.js/lib/languages/fortran'),
        import('highlight.js/lib/languages/julia'),
        import('highlight.js/lib/languages/diff'),
        import('highlight.js/lib/languages/ini'),
      ])
      const hljs = core.default
      const names = ['python', 'javascript', 'typescript', 'c', 'cpp', 'csharp', 'java', 'go', 'rust', 'php', 'ruby', 'sql', 'bash', 'xml', 'css', 'json', 'yaml', 'matlab', 'r', 'kotlin', 'swift', 'dart', 'lua', 'perl', 'scala', 'latex', 'markdown', 'vbnet', 'vbscript', 'powershell', 'fortran', 'julia', 'diff', 'ini']
      names.forEach((n, i) => hljs.registerLanguage(n, mods[i].default))
      return (code, lang) => highlightWith(hljs, code, lang)
    })().catch((e) => { loading = null; throw e })
  }
  return loading
}

export function resolveLang(lang) {
  const k = String(lang || '').toLowerCase().trim()
  return ALIASES[k] || k
}

const AUTO = ['python', 'javascript', 'cpp', 'java', 'bash', 'sql', 'xml', 'css', 'json', 'matlab', 'c', 'csharp', 'go']

function highlightWith(hljs, code, lang) {
  const raw = String(code || '')
  if (!raw.trim() || raw.length > 60000) return null
  const name = resolveLang(lang)
  if (PLAIN.has(name)) return null
  let html = null
  let used = name
  try {
    if (name && hljs.getLanguage(name)) {
      html = hljs.highlight(raw, { language: name, ignoreIllegals: true }).value
    } else if (!name) {
      const r = hljs.highlightAuto(raw, AUTO)
      if (!r || !r.language || r.relevance < 7) return null
      html = r.value
      used = r.language
    } else return null
  } catch (e) {
    return null
  }
  return recolor(html, used)
}


// Control-flow keywords purple, function calls yellow, variables light blue (as in VS Code).
export function recolor(html, lang) {
  let out = html.replace(CTRL_RE, '<span class="hljs-ctrl">$1</span>')
  out = out.replace(/<span class="hljs-built_in">([^<]+)<\/span>(?=\()/g, '<span class="hljs-call">$1</span>')
  const vars = VAR_LANGS.has(lang) && out.length < 120000
  const parts = out.split(/(<\/?span[^>]*>)/)
  const stack = []
  let blocked = 0
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (i % 2 === 1) {
      if (p.startsWith('</')) {
        const was = stack.pop()
        if (was) blocked--
      } else {
        const isBlock = BLOCKED.test(p)
        stack.push(isBlock)
        if (isBlock) blocked++
      }
      continue
    }
    if (!p || blocked > 0) continue
    parts[i] = p.replace(/(&[a-z#0-9]+;)|([A-Za-z_$][\w$]*)(\s*\()?/g, (m, ent, id, paren) => {
      if (ent) return ent
      if (paren) return `<span class="hljs-call">${id}</span>${paren}`
      return vars ? `<span class="hljs-var">${id}</span>` : m
    })
  }
  return parts.join('')
}
