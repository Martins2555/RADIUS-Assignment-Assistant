// @vitest-environment jsdom
import { expect, test } from 'vitest'
import JSZip from 'jszip'
import { extractPptxText, makePptxTextMarker, readPptxTextMarkers, renderPptxContext, stripPptxTextMarkers } from '../src/pptxText.js'
import { buildHistory, stripAttachmentMarkdown } from '../src/helpers.js'

const slide = (paragraphs) => `<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>${paragraphs.map((line) => `<a:p><a:r><a:t>${line}</a:t></a:r></a:p>`).join('')}</p:spTree></p:cSld></p:sld>`

async function makeDeck() {
  const zip = new JSZip()
  zip.file('ppt/slides/slide2.xml', slide(['Second slide']))
  zip.file('ppt/slides/slide1.xml', slide(['Title &amp; intro', 'First point']))
  const blob = new Blob([await zip.generateAsync({ type: 'uint8array' })], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
  return Object.assign(blob, { name: 'lesson.pptx' })
}

test('extracts slide text in order and decodes XML entities', async () => {
  const text = await extractPptxText(await makeDeck())
  expect(text).toContain('## Slide 1\nTitle & intro\nFirst point')
  expect(text).toContain('## Slide 2\nSecond slide')
  expect(text.indexOf('Slide 1')).toBeLessThan(text.indexOf('Slide 2'))
})

test('saved hidden slide text is available to later turns and stays out of the visible question', () => {
  const marker = makePptxTextMarker('lesson.pptx', '## Slide 1\nNewton\'s second law')
  const content = `What is the formula?\n\n[📊 lesson.pptx](https://example.supabase.co/storage/v1/object/sign/assignment-images/lesson.pptx)\n${marker}`
  expect(readPptxTextMarkers(content)).toEqual([{ name: 'lesson.pptx', text: "## Slide 1\nNewton's second law" }])
  expect(stripPptxTextMarkers(content)).not.toContain('RADIUS_PPTX')
  expect(stripAttachmentMarkdown(content)).toBe('What is the formula?')
  expect(renderPptxContext(readPptxTextMarkers(content))).toContain('Newton\'s second law')
  expect(buildHistory([{ role: 'user', content }])[0].content).toContain('Newton\'s second law')
})
