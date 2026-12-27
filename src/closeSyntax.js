// A reply that breaks off can stop inside a code block or a formula. Close whatever
// is open, so a note added after it is not swallowed into a code box.
export function closeOpenSyntax(t) {
  let out = String(t || '')
  let open = null // the code fence we are currently inside
  const outside = []
  for (const line of out.split('\n')) {
    const m = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(line)
    if (!open) {
      // A backtick fence cannot have another backtick on its opening line.
      if (m && !(m[2][0] === '`' && m[3].includes('`'))) open = { indent: m[1], mark: m[2] }
      else outside.push(line)
    } else if (m && m[2][0] === open.mark[0] && m[2].length >= open.mark.length && !m[3].trim()) {
      open = null
    }
  }
  if (open) return `${out}\n${open.indent}${open.mark}`
  const text = outside.join('\n')
  if ((text.match(/\$\$/g) || []).length % 2 === 1) out += '\n$$'
  else if ((text.replace(/\$\$/g, '').replace(/\\\$/g, '').match(/\$/g) || []).length % 2 === 1) out += '$'
  return out
}
