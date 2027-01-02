// Word (.docx) and PowerPoint (.pptx) export for a RADIUS reply.
// Everything heavy is loaded only when the student taps the button, so the
// rest of the app is not slower. Equations are drawn as sharp images (MathJax),
// diagrams and graphs are embedded as pictures.

import { markdownUrlTransform } from './urlSafety.js'
import { stripStorageRefs } from './storageRefs.js'

const DRAWING_RE = /```(diagram|graph|svg)[^\n]*\n([\s\S]*?)(?:```|$)/g

function saveBlob(blob, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function fileSafe(s) {
  return (String(s || 'RADIUS').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40)) || 'RADIUS'
}

function plain(s) {
  return String(s || '')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\\(text|mathrm|mathbf)\{([^}]*)\}/g, '$2')
    .replace(/\\(?:cdot|times)/g, 'x')
    .replace(/\\(?:le|leq)\b/g, '<=')
    .replace(/\\(?:ge|geq)\b/g, '>=')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

// ---------------------------------------------------------------- equations
let mathEngine = null
async function getMath() {
  if (mathEngine) return mathEngine
  // MathJax reads its version from package.json with require(), which a browser does not have.
  // Giving it the version up front skips that step.
  if (typeof globalThis.PACKAGE_VERSION === 'undefined') globalThis.PACKAGE_VERSION = '3.2.1'
  const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }, { AllPackages }] = await Promise.all([
    import('mathjax-full/js/mathjax.js'),
    import('mathjax-full/js/input/tex.js'),
    import('mathjax-full/js/output/svg.js'),
    import('mathjax-full/js/adaptors/liteAdaptor.js'),
    import('mathjax-full/js/handlers/html.js'),
    import('mathjax-full/js/input/tex/AllPackages.js'),
  ])
  const adaptor = liteAdaptor()
  RegisterHTMLHandler(adaptor)
  const doc = mathjax.document('', {
    InputJax: new TeX({ packages: AllPackages.filter((p) => p !== 'bussproofs' && p !== 'html') }),
    OutputJax: new SVG({ fontCache: 'none' }),
  })
  mathEngine = { adaptor, doc }
  return mathEngine
}

// LaTeX -> standalone SVG text with pixel width and height, or null when it cannot be drawn.
export async function texToSvg(tex, display) {
  const { adaptor, doc } = await getMath()
  const node = doc.convert(String(tex || ''), { display: !!display, em: 15, ex: 7.5, containerWidth: 640 })
  let svg = adaptor.innerHTML(node)
  if (!svg || /data-mjx-error|merror/.test(svg)) return null
  const root = /<svg[^>]*>/.exec(svg)
  if (!root) return null
  const num = (name) => {
    const m = new RegExp(`${name}="([0-9.]+)(ex|px)?"`).exec(root[0])
    return m ? parseFloat(m[1]) * (m[2] === 'ex' ? 7.5 : 1) : null
  }
  const width = num('width')
  const height = num('height')
  if (!width || !height) return null
  let tag = root[0].replace(/\swidth="[^"]*"/, ` width="${width}"`).replace(/\sheight="[^"]*"/, ` height="${height}"`).replace(/\sstyle="[^"]*"/, '')
  if (!/\sxmlns=/.test(tag)) tag = tag.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  svg = svg.replace(root[0], tag).replace(/currentColor/g, '#000000')
  return { svg, width, height }
}

// SVG text -> PNG bytes (drawn at 4x so it stays sharp when printed).
export async function svgToPng(svg, width, height, scale = 4, background = null) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image()
      im.onload = () => resolve(im)
      im.onerror = () => reject(new Error('image'))
      im.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')
    if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height) }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('no image')
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function mathImage(tex, display) {
  try {
    const s = await texToSvg(tex, display)
    if (!s) return null
    const data = await svgToPng(s.svg, s.width, s.height, 4)
    return { data, width: Math.round(s.width), height: Math.round(s.height) }
  } catch (e) {
    return null
  }
}

// ---------------------------------------------------------------- word
export async function parseMarkdown(text) {
  const [{ unified }, { default: remarkParse }, { default: remarkGfm }, { default: remarkMath }] = await Promise.all([
    import('unified'),
    import('remark-parse'),
    import('remark-gfm'),
    import('remark-math'),
  ])
  return unified().use(remarkParse).use(remarkGfm, { singleTilde: false }).use(remarkMath).parse(text)
}

// Each fenced drawing becomes a numbered marker; the picture is made later.
export async function pullDrawings(text) {
  const items = []
  const body = String(text || '').replace(DRAWING_RE, (m, kind, source) => {
    items.push({ kind, source })
    return `\n\nRADIUSDRAWING${items.length - 1}END\n\n`
  })
  let pictures = []
  if (items.length) {
    try {
      const { drawingToPng } = await import('./DiagramBlock.jsx')
      pictures = await Promise.all(items.map((it) => drawingToPng(it.kind, it.source).catch(() => null)))
    } catch (e) {
      pictures = items.map(() => null)
    }
  }
  return { body, pictures }
}

export async function exportWord(rawText, title = 'RADIUS') {
  const docx = await import('docx')
  const { Document, Packer, Paragraph, TextRun, ImageRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, Footer, PageNumber, LevelFormat, Tab, TabStopType } = docx

  const cleaned = stripStorageRefs(String(rawText || '').replace(/<!--STUDY:[\s\S]*?-->/g, '').replace(/\u2014/g, ','))
  const { body, pictures } = await pullDrawings(cleaned)
  const tree = await parseMarkdown(body)

  const orderedLists = []
  const MAX_W = 600 // pixels of usable page width (about 15.6 cm)

  const imageRun = (img, maxW = MAX_W) => {
    const k = img.width > maxW ? maxW / img.width : 1
    return new ImageRun({ type: 'png', data: img.data, transformation: { width: Math.round(img.width * k), height: Math.round(img.height * k) } })
  }

  async function inline(nodes, style = {}) {
    const out = []
    for (const n of nodes || []) {
      if (n.type === 'text') out.push(new TextRun({ text: n.value, ...style }))
      else if (n.type === 'strong') out.push(...(await inline(n.children, { ...style, bold: true })))
      else if (n.type === 'emphasis') out.push(...(await inline(n.children, { ...style, italics: true })))
      else if (n.type === 'delete') out.push(...(await inline(n.children, { ...style, strike: true })))
      else if (n.type === 'inlineCode') out.push(new TextRun({ text: n.value, font: 'Consolas', ...style }))
      else if (n.type === 'link') out.push(...(await inline(n.children, { ...style, color: '1d4ed8', underline: {} })))
      else if (n.type === 'break') out.push(new TextRun({ text: '', break: 1 }))
      else if (n.type === 'inlineMath') {
        const img = await mathImage(n.value, false)
        out.push(img ? imageRun(img, 300) : new TextRun({ text: n.value, italics: true, ...style }))
      } else if (n.children) out.push(...(await inline(n.children, style)))
      else if (typeof n.value === 'string') out.push(new TextRun({ text: n.value, ...style }))
    }
    return out
  }

  const spacing = { after: 120, line: 300 }

  async function block(n, ctx = {}) {
    const out = []
    switch (n.type) {
      case 'heading': {
        const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6]
        out.push(new Paragraph({ heading: levels[Math.min(5, n.depth - 1)], children: await inline(n.children), spacing: { before: 240, after: 120 }, keepNext: true }))
        break
      }
      case 'paragraph': {
        const m = n.children.length === 1 && n.children[0].type === 'text' && /^RADIUSDRAWING(\d+)END$/.exec(n.children[0].value.trim())
        if (m) {
          const pic = pictures[Number(m[1])]
          out.push(pic
            ? new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 160 }, children: [imageRun(pic, 520)] })
            : new Paragraph({ children: [new TextRun({ text: '[Diagram: see it in RADIUS]', italics: true, color: '6b7280' })], spacing }))
        } else {
          out.push(new Paragraph({ children: await inline(n.children), spacing, indent: ctx.indent ? { left: ctx.indent } : undefined }))
        }
        break
      }
      case 'math': {
        // An equation number (tag 1) is taken out and written at the right margin, because
        // MathJax draws a tagged equation at full page width, which cannot be placed as a picture.
        const tagMatch = /\\tag\*?\{([^}]*)\}/.exec(n.value)
        const tex = n.value.replace(/\\tag\*?\{[^}]*\}/g, '').trim()
        const img = await mathImage(tex, true)
        if (tagMatch) {
          out.push(new Paragraph({
            spacing: { before: 100, after: 140 },
            tabStops: [{ type: TabStopType.CENTER, position: 4706 }, { type: TabStopType.RIGHT, position: 9412 }],
            children: [
              new TextRun({ children: [new Tab()] }),
              img ? imageRun(img, 460) : new TextRun({ text: tex, italics: true }),
              new TextRun({ children: [new Tab(), `(${tagMatch[1]})`] }),
            ],
          }))
        } else {
          out.push(new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 140 },
            children: [img ? imageRun(img, 560) : new TextRun({ text: tex, italics: true })],
          }))
        }
        break
      }
      case 'code': {
        for (const line of String(n.value).split('\n')) {
          out.push(new Paragraph({ shading: { type: ShadingType.CLEAR, fill: 'f3f4f6' }, spacing: { after: 0, line: 260 }, children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 20 })] }))
        }
        out.push(new Paragraph({ spacing: { after: 120 }, children: [] }))
        break
      }
      case 'blockquote': {
        for (const c of n.children) {
          const ps = await block(c, ctx)
          ps.forEach((p) => out.push(p))
        }
        break
      }
      case 'thematicBreak':
        out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'bbbbbb', space: 1 } }, spacing: { after: 160 }, children: [] }))
        break
      case 'list': {
        let ref = 'bullets'
        if (n.ordered) {
          ref = `num-${orderedLists.length}`
          orderedLists.push(ref)
        }
        const level = ctx.level || 0
        for (const li of n.children) {
          let first = true
          for (const child of li.children) {
            if (child.type === 'list') {
              out.push(...(await block(child, { level: Math.min(level + 1, 3) })))
            } else if (child.type === 'paragraph' && first) {
              out.push(new Paragraph({ numbering: { reference: ref, level }, children: await inline(child.children), spacing: { after: 80, line: 290 } }))
              first = false
            } else {
              out.push(...(await block(child, { indent: 720 + level * 360 })))
            }
          }
        }
        break
      }
      case 'table': {
        const cols = Math.max(...n.children.map((r) => r.children.length))
        const rows = []
        for (let r = 0; r < n.children.length; r++) {
          const cells = []
          for (let c = 0; c < cols; c++) {
            const cell = n.children[r].children[c]
            const children = cell ? await inline(cell.children, r === 0 ? { bold: true } : {}) : []
            cells.push(new TableCell({
              shading: r === 0 ? { type: ShadingType.CLEAR, fill: 'e5e7eb' } : undefined,
              margins: { top: 60, bottom: 60, left: 100, right: 100 },
              children: [new Paragraph({ children, spacing: { after: 0 } })],
            }))
          }
          rows.push(new TableRow({ tableHeader: r === 0, cantSplit: true, children: cells }))
        }
        out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }))
        out.push(new Paragraph({ spacing: { after: 160 }, children: [] }))
        break
      }
      default:
        if (n.children) for (const c of n.children) out.push(...(await block(c, ctx)))
    }
    return out
  }

  const children = []
  for (const n of tree.children) children.push(...(await block(n)))
  if (!children.length) children.push(new Paragraph({ children: [new TextRun({ text: ' ' })] }))

  const bulletLevels = [0, 1, 2, 3].map((lv) => ({ level: lv, format: LevelFormat.BULLET, text: ['\u2022', '\u25E6', '\u25AA', '\u2022'][lv], alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540 + lv * 360, hanging: 270 } } } }))
  const numLevels = [0, 1, 2, 3].map((lv) => ({ level: lv, format: LevelFormat.DECIMAL, text: `%${lv + 1}.`, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540 + lv * 360, hanging: 360 } } } }))

  const doc = new Document({
    creator: 'RADIUS',
    title,
    styles: {
      default: { document: { run: { font: 'Calibri', size: 22 } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 34, bold: true, color: '111827' } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 28, bold: true, color: '111827' } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 24, bold: true, color: '1f2937' } },
        { id: 'Heading4', name: 'Heading 4', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 22, bold: true, color: '1f2937' } },
      ],
    },
    numbering: { config: [{ reference: 'bullets', levels: bulletLevels }, ...orderedLists.map((reference) => ({ reference, levels: numLevels }))] },
    sections: [{
      properties: { page: { margin: { top: 1134, bottom: 1134, left: 1247, right: 1247 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '6b7280' })] })] }) },
      children,
    }],
  })
  const blob = await Packer.toBlob(doc)
  saveBlob(blob, `${fileSafe(title)}.docx`)
}

// ---------------------------------------------------------------- powerpoint
// slides: the list from the slide viewer's parser: { n, title, bullets[], visual, notes }
export async function exportPowerPoint(slidesIn, title = 'RADIUS') {
  const slides = (Array.isArray(slidesIn) ? slidesIn : []).map((x) => ({
    title: plain(x.title) || 'Slide',
    bullets: (x.bullets || []).map(plain).filter(Boolean),
    visual: plain(x.visual),
    notes: plain(x.notes),
  }))
  if (!slides.length) throw new Error('no slides')
  const { default: PptxGenJS } = await import('pptxgenjs')
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_16x9' // 10 x 5.625 in
  pptx.author = 'RADIUS'
  pptx.title = title
  const NAVY = '0F172A'
  const GREEN = '16A34A'

  pptx.defineSlideMaster({
    title: 'RADIUS_CONTENT',
    background: { color: 'FFFFFF' },
    objects: [
      { rect: { x: 0, y: 0, w: 0.22, h: 5.625, fill: { color: GREEN } } },
      { text: { text: 'RADIUS', options: { x: 8.6, y: 5.25, w: 1.2, h: 0.3, fontSize: 9, color: '9CA3AF', align: 'right', fontFace: 'Calibri' } } },
    ],
    slideNumber: { x: 0.45, y: 5.25, w: 0.6, h: 0.3, fontSize: 9, color: '9CA3AF', fontFace: 'Calibri' },
  })

  slides.forEach((s, i) => {
    if (i === 0) {
      const slide = pptx.addSlide()
      slide.background = { color: NAVY }
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.3, h: 5.625, fill: { color: GREEN }, line: { color: GREEN } })
      slide.addText(s.title, { x: 0.9, y: 1.5, w: 8.3, h: 1.6, fontSize: 38, bold: true, color: 'FFFFFF', fontFace: 'Calibri', valign: 'middle', fit: 'shrink' })
      if (s.bullets.length) slide.addText(s.bullets.slice(0, 3).join('\n'), { x: 0.9, y: 3.2, w: 8.3, h: 1.2, fontSize: 18, color: 'CBD5E1', fontFace: 'Calibri', valign: 'top', fit: 'shrink' })
      if (s.notes) slide.addNotes(s.notes)
      return
    }
    const slide = pptx.addSlide({ masterName: 'RADIUS_CONTENT' })
    slide.addText(s.title, { x: 0.6, y: 0.35, w: 8.9, h: 0.9, fontSize: 28, bold: true, color: NAVY, fontFace: 'Calibri', valign: 'middle', fit: 'shrink' })
    slide.addShape(pptx.ShapeType.rect, { x: 0.6, y: 1.25, w: 1.2, h: 0.05, fill: { color: GREEN }, line: { color: GREEN } })
    const items = s.bullets.length ? s.bullets : ['']
    const fs = items.length > 5 ? 16 : 20
    slide.addText(
      items.map((b) => ({ text: b, options: { bullet: { indent: 18 }, breakLine: true, paraSpaceAfter: 8 } })),
      { x: 0.6, y: 1.5, w: 8.9, h: s.visual ? 2.9 : 3.5, fontSize: fs, color: '1F2937', fontFace: 'Calibri', valign: 'top', fit: 'shrink' }
    )
    if (s.visual) {
      slide.addText(`Visual idea: ${s.visual}`, { x: 0.6, y: 4.45, w: 8.9, h: 0.65, fontSize: 12, italic: true, color: '6B7280', fontFace: 'Calibri', valign: 'middle', fit: 'shrink' })
    }
    if (s.notes) slide.addNotes(s.notes)
  })

  const blob = await pptx.write({ outputType: 'blob' })
  saveBlob(blob, `${fileSafe(title)}.pptx`)
}

// A file name from the reply: the first heading, else the first words.
export function titleFrom(text) {
  const t = String(text || '').replace(/<!--STUDY:[\s\S]*?-->/g, '')
  const h = /^\s{0,3}#{1,2}\s+(.+)$/m.exec(t)
  const first = h ? h[1] : t.replace(/[#*`$>\-]/g, ' ').trim().split(/\n/)[0]
  return plain(first).slice(0, 40) || 'RADIUS'
}

// ---------------------------------------------------------------- whole-chat export
// Pure helpers are at the top of this section so they can be unit-tested without a
// DOM or print dialog. exportChatMarkdown saves a .md blob; exportChatPdf renders
// ReactMarkdown + KaTeX + diagrams in a hidden iframe and opens the print sheet
// (same technique as handleExportPdf in App.jsx).

const DIAGRAM_BLOCK_RE = /```(?:diagram|graph)[^\n]*\n[\s\S]*?(?:```|$)/g

// Attachment references export as their label only (audit H3): a markdown or
// Word file must not carry a storage path or a signed URL. The PDF print
// path passes keepStorageRefs after resolving own files to a fresh
// short-lived signed URL, so pictures still print.
export function cleanExportText(content, { keepStorageRefs = false } = {}) {
  let text = (keepStorageRefs ? String(content || '') : stripStorageRefs(String(content || '')))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<study_data>[\s\S]*$/, '')
    .replace(/^\s*\[TYPE:\s*[A-Za-z_]+\s*\]\s*/i, '')
    // Internal identification lines from older saved answers never export.
    .replace(/^\s*Problem ID:[^\n]*\n+/i, '')
    .replace(/\n[ \t]*Problem ID:[^\n]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  // Trailing internal-verification lines ("_Checked by code ..._", "Generated
  // by RADIUS") from older saved answers are dropped the same way.
  const META_LINE = /(computed by code|re-?computed independently|checked by code|verified by code|before being shown|generated by radius)/i
  for (let guard = 0; guard < 3; guard++) {
    const lines = text.split('\n')
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
    const last = lines[lines.length - 1] || ''
    if (!META_LINE.test(last) || last.length > 400) break
    lines.pop()
    text = lines.join('\n').trim()
  }
  return text
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function cleanChatTitle(title, fallback = 'RADIUS chat') {
  const t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120)
  return t || fallback
}

// Turns raw message rows ({ role, content }) or pre-cleaned ({ role, text }) into
// clean export turns, skipping <!--STOPPED--> markers and blank messages.
// keepDiagrams = true keeps ```diagram / ```graph blocks for PDF drawing.
export function selectExportMessages(messages, { keepDiagrams = false, keepStorageRefs = false } = {}) {
  const list = Array.isArray(messages) ? messages : []
  const out = []
  for (const m of list) {
    if (!m || typeof m !== 'object') continue
    const raw = String(typeof m.text === 'string' ? m.text : m.content ?? '')
    if (raw.trim() === '<!--STOPPED-->') continue
    let text = cleanExportText(raw, { keepStorageRefs })
    if (!keepDiagrams) text = text.replace(DIAGRAM_BLOCK_RE, '[Diagram]').replace(/\n{3,}/g, '\n\n').trim()
    if (!text) continue
    out.push({ role: m.role === 'user' ? 'user' : 'assistant', text })
  }
  return out
}

// Deterministic Markdown string for the whole conversation.
export function buildChatMarkdown(messages, { title = 'RADIUS chat' } = {}) {
  const turns = selectExportMessages(messages)
  if (!turns.length) return ''
  const blocks = [`# ${cleanChatTitle(title)}`]
  for (const turn of turns) {
    blocks.push(`## ${turn.role === 'user' ? 'You' : 'RADIUS'}\n\n${turn.text}`)
  }
  return blocks.join('\n\n---\n\n') + '\n'
}

// Pure HTML document wrapper for chat PDF printing (bodyMarkup comes from ReactMarkdown).
export function buildChatPdfHtml(bodyMarkup, { title = 'RADIUS chat', pageCss = '' } = {}) {
  const safeTitle = cleanChatTitle(title)
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(safeTitle)}</title>${pageCss}<style>html,body{background:#fff !important;color:#111827 !important;font-family:Inter,Arial,sans-serif;line-height:1.6;margin:0}body{padding:24px}@page{margin:18mm 16mm 20mm}h1,h2,h3,h4{break-after:avoid;margin:0.9em 0 0.35em}h1.radius-export-title{font-size:22px;margin-top:0;padding-bottom:8px;border-bottom:2px solid #16a34a;color:#111827 !important}section.radius-export-msg{margin:0 0 14px;padding:10px 12px;border-radius:10px;background:#fff;border:1px solid #e5e7eb;page-break-inside:auto}.radius-export-label{font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#15803d;margin-bottom:4px}.radius-markdown p{margin:0 0 0.5rem 0}.radius-markdown pre{white-space:pre-wrap;word-break:break-word;background:#f6f8fa;padding:8px;border-radius:6px}.radius-markdown code{font-size:12px}table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #999;padding:3px 5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eee}@media print{table{font-size:10px}th,td{padding:2px 4px}}.katex-display{overflow-x:auto}p.radius-export-foot{margin-top:2em;font-size:12px;color:#666;border-top:1px solid #ddd;padding-top:8px}</style></head><body>${bodyMarkup}<p class="radius-export-foot">Exported from RADIUS</p></body></html>`
}

export function exportChatMarkdown(messages, { title = 'RADIUS chat' } = {}) {
  const md = buildChatMarkdown(messages, { title })
  if (!md) return null
  const filename = `${fileSafe(cleanChatTitle(title))}.md`
  saveBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), filename)
  return { filename, markdown: md }
}

export async function exportChatPdf(messages, { title = 'RADIUS chat', accentColor = 'green', resolveRefs = null } = {}) {
  // Own attachments print via a fresh short-lived signed URL minted by the
  // caller; without a resolver they export as labels, never as stored paths
  // or old long-lived URLs.
  let prepared = messages
  if (typeof resolveRefs === 'function' && Array.isArray(messages)) {
    prepared = await Promise.all(messages.map(async (m) => {
      if (!m || typeof m !== 'object') return m
      const raw = String(typeof m.text === 'string' ? m.text : m.content ?? '')
      try { return { ...m, content: await resolveRefs(raw), text: undefined } } catch (e) { return { ...m, content: stripStorageRefs(raw), text: undefined } }
    }))
  }
  const turns = selectExportMessages(prepared, { keepDiagrams: true, keepStorageRefs: typeof resolveRefs === 'function' })
  if (!turns.length) return false

  const [{ createElement }, { renderToStaticMarkup }, rmMod, gfmMod, mathMod, katexMod, diagramMod, themeMod] = await Promise.all([
    import('react'),
    import('react-dom/server'),
    import('react-markdown'),
    import('remark-gfm'),
    import('remark-math'),
    import('rehype-katex'),
    import('./DiagramBlock.jsx'),
    import('./theme.js'),
  ])
  const ReactMarkdown = rmMod.default
  const remarkGfm = gfmMod.default
  const remarkMath = mathMod.default
  const rehypeKatex = katexMod.default
  const { diagramComponents } = diagramMod
  const { getPalette } = themeMod

  const comps = {
    ...diagramComponents(getPalette('light', accentColor), true),
    img: ({ node, ...props }) => (props.src ? createElement('img', props) : createElement('span', null, props.alt || '')),
  }
  const renderedSections = turns.map((m, i) =>
    createElement(
      'section',
      { key: i, className: m.role === 'user' ? 'radius-export-msg user' : 'radius-export-msg assistant' },
      createElement('div', { className: 'radius-export-label' }, m.role === 'user' ? 'You' : 'RADIUS'),
      createElement(
        'div',
        { className: 'radius-markdown' },
        createElement(ReactMarkdown, {
          urlTransform: markdownUrlTransform,
          remarkPlugins: [[remarkGfm, { singleTilde: false }], remarkMath],
          rehypePlugins: [[rehypeKatex, { errorColor: '#b45309' }]],
          components: comps,
        }, m.text)
      )
    )
  )
  const bodyMarkup = renderToStaticMarkup(
    createElement('div', { className: 'radius-export-body' },
      createElement('h1', { className: 'radius-export-title' }, cleanChatTitle(title)),
      renderedSections
    )
  )
  const pageCss = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join('\n')
  const fullHtml = buildChatPdfHtml(bodyMarkup, { title, pageCss })

  return new Promise((resolve) => {
    let iframe = null
    try {
      iframe = document.createElement('iframe')
      iframe.setAttribute('data-radius-export', 'pdf')
      iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
      document.body.appendChild(iframe)
      const doc = iframe.contentDocument || iframe.contentWindow?.document
      if (!doc) { iframe.remove(); resolve(false); return }
      doc.open()
      doc.write(fullHtml)
      doc.close()
      setTimeout(() => {
        try {
          iframe.contentWindow.focus()
          iframe.contentWindow.print()
          setTimeout(() => { try { iframe.remove() } catch (e) { /* ignore */ } }, 3000)
          resolve(true)
        } catch (err) {
          try { iframe.remove() } catch (e) { /* ignore */ }
          resolve(false)
        }
      }, 800)
    } catch (e) {
      try { iframe?.remove() } catch (err) { /* ignore */ }
      resolve(false)
    }
  })
}
