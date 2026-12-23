import { describe, expect, it } from 'vitest'
import { isSelfQuestion, isSelfConversation, RADIUS_GUIDE } from '../api/_radiusGuide.js'

describe('RADIUS app capability guidance', () => {
  it('routes upload capability questions to the app guide', () => {
    expect(isSelfQuestion('Can I upload a file in PPTX?')).toBe(true)
    expect(isSelfQuestion('Can I attach a PDF here?')).toBe(true)
  })

  it('keeps follow-up file questions in the app-guide context', () => {
    expect(isSelfConversation('What about pdf or ppt?', [{ role: 'user', content: 'Can I upload a file in PPTX?' }])).toBe(true)
  })

  it('documents supported uploads and legacy PPT conversion', () => {
    expect(RADIUS_GUIDE).toContain('Legacy .ppt files are not supported; save them as .pptx first.')
    expect(RADIUS_GUIDE).toContain('chat accepts photos, PDFs and PowerPoint .pptx files')
  })
})
