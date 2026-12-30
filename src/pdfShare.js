// Turns one RADIUS reply into a real PDF file on the phone, so Share can send the
// file itself. Pages are drawn on a canvas (A4 at 150 dpi) and wrapped in a small
// PDF, so no extra library is needed. Equations and drawings reuse the Word export.

const W = 1240
const H = 1754
const M = 96
const BODY = 23
const FONT = 'Inter, Arial, sans-serif'
const MATH_SCALE = BODY / 15 // equations are measured at 15px

// ---------------------------------------------------------------- PDF file
export function jpegsToPdf(pages) {
  const enc = new TextEncoder()
  const parts = []
  const offsets = []
  let length = 0
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.length }
  const obj = (n, ...body) => { offsets[n] = length; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n') }
  push('%PDF-1.4\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`)
  pages.forEach((p, i) => {
    const n = 3 + i * 3
    const draw = 'q 595 0 0 842 0 0 cm /Im0 Do Q'
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`)
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.data.length} >>\nstream\n`, p.data, '\nendstream')
  })
  const total = 3 + pages.length * 3
  const xref = length
  push(`xref\n0 ${total}\n0000000000 65535 f \n`)
  for (let n = 1; n < total; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
  return new Blob(parts, { type: 'application/pdf' })
}

// ---------------------------------------------------------------- page layout
const fontOf = (s) => `${s.italic ? 'italic ' : ''}${s.bold ? '700 ' : '400 '}${s.size || BODY}px ${s.mono ? 'monospace' : FONT}`
const toBitmap = (pic) => createImageBitmap(new Blob([pic.data], { type: 'image/png' }))

export async function layoutPages(tree, { pictures = [], mathImage }) {
  const pages = []
  let ctx = null
  let y = M

  const newPage = () => {
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, W, H)
    ctx.textBaseline = 'alphabetic'
    pages.push(canvas)
    y = M
  }
  const room = (h) => { if (y + h > H - M && y > M) newPage() }

  async function picture(pic, maxW, k, maxH = H - 2 * M) {
    const scale = Math.min(k, maxW / pic.width, maxH / pic.height)
    return { image: await toBitmap(pic), w: pic.width * scale, h: pic.height * scale }
  }

  // Inline markdown -> a flat list of words and equation images.
  async function tokens(nodes, style, maxW, out = []) {
    for (const n of nodes || []) {
      if (n.type === 'strong') await tokens(n.children, { ...style, bold: true }, maxW, out)
      else if (n.type === 'emphasis') await tokens(n.children, { ...style, italic: true }, maxW, out)
      else if (n.type === 'break') out.push({ br: true })
      else if (n.type === 'inlineMath') {
        const pic = await mathImage(n.value, false)
        if (pic) out.push(await picture(pic, maxW, MATH_SCALE))
        else out.push({ text: n.value, style })
      } else if (n.children) await tokens(n.children, style, maxW, out)
      else if (typeof n.value === 'string') {
        const s = n.type === 'inlineCode' ? { ...style, mono: true } : style
        for (const t of n.value.split(/(\s+)/)) if (t) out.push({ text: /^\s+$/.test(t) ? ' ' : t, style: s })
      }
    }
    return out
  }

  // Wraps tokens into lines that fit maxW.
  function wrap(list, maxW) {
    const lines = []
    let line = { items: [], w: 0, up: BODY, down: BODY * 0.45 }
    const flush = () => { lines.push(line); line = { items: [], w: 0, up: BODY, down: BODY * 0.45 } }
    const add = (t, w) => {
      if (line.items.length && line.w + w > maxW) flush()
      if (t.text === ' ' && !line.items.length) return
      line.items.push({ ...t, x: line.w, w })
      line.w += w
      if (t.image) {
        line.up = Math.max(line.up, t.h / 2 + BODY * 0.35)
        line.down = Math.max(line.down, t.h / 2 - BODY * 0.2)
      } else line.up = Math.max(line.up, t.style.size || BODY)
    }
    for (const t of list) {
      if (t.br) { flush(); continue }
      if (t.image) { add(t, t.w); continue }
      ctx.font = fontOf(t.style)
      const w = ctx.measureText(t.text).width
      if (w <= maxW) { add(t, w); continue }
      for (const ch of t.text) add({ ...t, text: ch }, ctx.measureText(ch).width) // very long word
    }
    if (line.items.length) flush()
    return lines
  }

  function paint(line, x, top) {
    const base = top + line.up
    for (const it of line.items) {
      if (it.image) ctx.drawImage(it.image, x + it.x, base - BODY * 0.35 - it.h / 2, it.w, it.h)
      else {
        ctx.font = fontOf(it.style)
        ctx.fillStyle = '#111827'
        ctx.fillText(it.text, x + it.x, base)
      }
    }
  }
  const heightOf = (lines) => lines.reduce((n, l) => n + l.up + l.down + 6, 0)

  function write(lines, x) {
    for (const line of lines) {
      room(line.up + line.down)
      paint(line, x, y)
      y += line.up + line.down + 6
    }
  }

  async function table(n, x, width) {
    const cols = Math.max(1, ...n.children.map((r) => r.children.length))
    const cw = width / cols
    for (let r = 0; r < n.children.length; r++) {
      const cells = []
      for (let c = 0; c < cols; c++) {
        const cell = n.children[r].children[c]
        cells.push(wrap(await tokens(cell?.children, { bold: r === 0, size: cols > 8 ? 15 : cols > 6 ? 17 : 20 }, cw - 20), cw - 20))
      }
      const h = Math.max(30, ...cells.map(heightOf)) + 12
      room(h)
      ctx.strokeStyle = '#9ca3af'
      cells.forEach((lines, c) => {
        if (r === 0) { ctx.fillStyle = '#e5e7eb'; ctx.fillRect(x + c * cw, y, cw, h) }
        ctx.strokeRect(x + c * cw, y, cw, h)
        let top = y + 6
        for (const line of lines) { paint(line, x + c * cw + 10, top); top += line.up + line.down + 6 }
      })
      y += h
    }
    y += 18
  }

  // How much of the next block must fit on this page for a heading to stay
  // with it: a drawing needs its full height, text needs its first lines.
  async function nextNeed(n, x) {
    if (!n) return 0
    const width = W - M - x
    try {
      if (n.type === 'paragraph') {
        const only = n.children?.length === 1 && n.children[0].type === 'text' && /^RADIUSDRAWING(\d+)END$/.exec(n.children[0].value.trim())
        if (only) {
          const pic = pictures[Number(only[1])]
          if (pic) return (await picture(pic, width, (W - 2 * M) / 600)).h + 14
        }
        const lines = wrap(await tokens(n.children, {}, width), width)
        return heightOf(lines.slice(0, 2)) + 14
      }
      if (n.type === 'math') {
        const tex = String(n.value || '').replace(/\\tag\*?\{[^}]*\}/g, '').trim()
        const pic = await mathImage(tex, true)
        if (pic) return (await picture(pic, width, MATH_SCALE)).h + 24
        return 80
      }
      if (n.type === 'table') return 110
      if (n.type === 'heading') return 90
      return 70
    } catch { return 70 }
  }

  async function block(n, x, next = null) {
    const width = W - M - x
    if (n.type === 'heading') {
      const size = [38, 32, 28, 25, 23, 23][n.depth - 1] || 23
      const lines = wrap(await tokens(n.children, { bold: true, size }, width), width)
      y += 14
      // Keep the heading with what follows: reserve its own height plus the
      // start (or the full height, for a drawing) of the next block, so a
      // heading is never stranded at a page bottom above its graph.
      room(heightOf(lines) + 80 + Math.min(await nextNeed(next, x), H - 2 * M))
      write(lines, x)
      y += 8
    } else if (n.type === 'paragraph') {
      const only = n.children.length === 1 && n.children[0].type === 'text' && /^RADIUSDRAWING(\d+)END$/.exec(n.children[0].value.trim())
      if (only) {
        const pic = pictures[Number(only[1])]
        if (!pic) write(wrap([{ text: '[Diagram: see it in RADIUS]', style: { italic: true } }], width), x)
        else {
          let p = await picture(pic, width, (W - 2 * M) / 600)
          // A heading just above (top of a fresh page) must not be split from
          // a near-full-page drawing: shrink the drawing to the room left.
          if (y + p.h > H - M && y < M + 320 && H - M - y > 200) p = await picture(pic, width, (W - 2 * M) / 600, H - M - y)
          room(p.h)
          ctx.drawImage(p.image, x + (width - p.w) / 2, y, p.w, p.h)
          y += p.h
        }
      } else write(wrap(await tokens(n.children, {}, width), width), x)
      y += 14
    } else if (n.type === 'math') {
      const tag = /\\tag\*?\{([^}]*)\}/.exec(n.value)
      const tex = n.value.replace(/\\tag\*?\{[^}]*\}/g, '').trim()
      const pic = await mathImage(tex, true)
      if (!pic) write(wrap([{ text: tex, style: { italic: true } }], width), x)
      else {
        const p = await picture(pic, width - (tag ? 70 : 0), MATH_SCALE)
        room(p.h + 16)
        ctx.drawImage(p.image, x + (width - p.w) / 2, y + 4, p.w, p.h)
        if (tag) { ctx.font = fontOf({}); ctx.fillStyle = '#111827'; ctx.fillText(`(${tag[1]})`, W - M - 50, y + p.h / 2 + 12) }
        y += p.h + 24
      }
    } else if (n.type === 'code') {
      for (const text of String(n.value).split('\n')) write(wrap([{ text: text || ' ', style: { mono: true, size: 19 } }], width), x)
      y += 14
    } else if (n.type === 'list') {
      let number = n.start || 1
      for (const item of n.children) {
        // Reserve room for the item's first paragraph (or drawing) BEFORE drawing
        // the bullet, so the bullet is never stranded alone at the bottom of a page
        // while its text starts on the next one. Empty items draw nothing at all.
        let need = BODY * 2
        let empty = false
        const first = (item.children || [])[0]
        if (first?.type === 'paragraph') {
          const only = first.children?.length === 1 && first.children[0].type === 'text' && /^RADIUSDRAWING(\d+)END$/.exec(first.children[0].value.trim())
          if (only) {
            const pic = pictures[Number(only[1])]
            if (pic) need = (await picture(pic, width - 40, (W - 2 * M) / 600)).h + 10
          } else {
            const lines = wrap(await tokens(first.children, {}, width - 40), width - 40)
            if (!lines.length) empty = true
            else need = heightOf(lines) + BODY + 14
          }
        } else if (!item.children?.length) empty = true
        if (empty) { if (n.ordered) number++; continue }
        room(Math.min(need, H - 2 * M))
        ctx.font = fontOf({})
        ctx.fillStyle = '#111827'
        ctx.fillText(n.ordered ? `${number++}.` : '\u2022', x + 4, y + BODY)
        for (let ci = 0; ci < item.children.length; ci++) await block(item.children[ci], x + 40, item.children[ci + 1] || null)
      }
    } else if (n.type === 'table') {
      await table(n, x, width)
    } else if (n.type === 'thematicBreak') {
      room(30)
      ctx.strokeStyle = '#d1d5db'
      ctx.beginPath()
      ctx.moveTo(x, y + 8)
      ctx.lineTo(W - M, y + 8)
      ctx.stroke()
      y += 30
    } else if (n.children) {
      for (let ci = 0; ci < n.children.length; ci++) await block(n.children[ci], x + (n.type === 'blockquote' ? 30 : 0), n.children[ci + 1] || null)
    } else if (n.value) {
      write(wrap([{ text: n.value, style: {} }], width), x)
    }
  }

  newPage()
  for (let i = 0; i < tree.children.length; i++) await block(tree.children[i], M, tree.children[i + 1] || null)
  write(wrap([{ text: 'Generated by RADIUS', style: { size: 18, italic: true } }], W - 2 * M), M)
  return pages
}

export async function buildReplyPdf(text) {
  const { pullDrawings, parseMarkdown, mathImage, cleanExportText, titleFrom } = await import('./exportDocs.js')
  const { body, pictures } = await pullDrawings(cleanExportText(text))
  const tree = await parseMarkdown(body)
  const canvases = await layoutPages(tree, { pictures, mathImage })
  const pages = []
  for (const canvas of canvases) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) throw new Error('Could not draw the PDF page')
    pages.push({ data: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height })
    canvas.width = canvas.height = 0 // give the memory back on low-end phones
  }
  const name = String(titleFrom(text) || 'RADIUS').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'RADIUS'
  return new File([jpegsToPdf(pages)], `${name}.pdf`, { type: 'application/pdf' })
}
