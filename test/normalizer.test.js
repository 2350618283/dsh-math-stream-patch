import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeHybridMath } from '../normalizer.js'

const hybrid = String.raw`$$\begin{aligned}
x&=1\\
&=2
\end{aligned}$$`
const converted = String.raw`\[\begin{aligned}
x&=1\\
&=2
\end{aligned}\]`

function convertDelimiters(text) {
  return text.replace('$$\\begin', '\\[\\begin').replace('\\end{aligned}$$', '\\end{aligned}\\]')
}

test('converts only the two mixed multiline delimiter pairs', () => {
  const result = normalizeHybridMath(hybrid)
  assert.equal(result, converted)
  assert.equal(result.length, hybrid.length)
  assert.equal(normalizeHybridMath(result), result)
})

test('preserves existing math forms and ordinary dollar text', () => {
  const samples = [
    '$$x=1$$',
    '$$\nx=1\n$$',
    '$x=1$',
    String.raw`\(x=1\)`,
    String.raw`\[
x=1
\]`,
    String.raw`\$x=1$ and $5 + $6`,
    'price is $$5, not an environment',
  ]
  for (const sample of samples) assert.equal(normalizeHybridMath(sample), sample)
})

test('keeps following Markdown and supports several formulas', () => {
  const source = `Before\n\n${hybrid}\n\n---\n\n#### After\n\n${hybrid}\n`
  const result = normalizeHybridMath(source)
  assert.equal(result, `Before\n\n${converted}\n\n---\n\n#### After\n\n${converted}\n`)
  assert.equal(result.length, source.length)
})

test('does not alter fenced, inline, or indented code', () => {
  const samples = [
    `\`\`\`tex\n${hybrid}\n\`\`\``,
    `\`\`\`\n${hybrid}\n\`\`\``,
    `Before \`code\n${hybrid}\nafter\` end`,
    `    ${hybrid}`,
    `\`\`\`tex\n- \`\`\`\n${hybrid}\n\`\`\``,
    `\`\`\`tex\n> \`\`\`\n${hybrid}\n\`\`\``,
    `-     ${hybrid.split('\n').join('\n      ')}`,
    `Before \`\`\`\n\n\`\`\`tex\n${hybrid}\n\`\`\``,
    `$$\\begin{aligned}\n\`\`\`tex\n\\end{aligned}$$\n\`\`\``,
  ]
  for (const sample of samples) assert.equal(normalizeHybridMath(sample), sample)
})

test('supports flow prefixes without moving source offsets', () => {
  const samples = [
    `Paragraph\n\n  ${hybrid}`,
    `- ${hybrid.split('\n').join('\n  ')}`,
    `1. ${hybrid.split('\n').join('\n   ')}`,
    hybrid.split('\n').map(line => `> ${line}`).join('\n'),
  ]
  for (const sample of samples) {
    assert.equal(normalizeHybridMath(sample), convertDelimiters(sample))
    assert.equal(normalizeHybridMath(sample).length, sample.length)
  }
})

test('matches nested environments and rejects mismatched environments', () => {
  const nested = String.raw`$$\begin{aligned}
x&=\begin{matrix}1&2\\3&4\end{matrix}\\
&=2
\end{aligned}$$`
  const expected = String.raw`\[\begin{aligned}
x&=\begin{matrix}1&2\\3&4\end{matrix}\\
&=2
\end{aligned}\]`
  assert.equal(normalizeHybridMath(nested), expected)
  const mismatch = hybrid.replace('\\end{aligned}$$', '\\end{gathered}$$')
  assert.equal(normalizeHybridMath(mismatch), mismatch)
})

test('leaves unfinished, invalid, and trailing-text candidates unchanged', () => {
  const samples = [
    String.raw`$$\begin{aligned}
x&=1`,
    hybrid.replace('\\end{aligned}$$', '\\end{aligned}$$ trailing'),
    hybrid.replace('\\end{aligned}$$', '\\end{aligned}\n$$'),
    String.raw`> $$\begin{aligned}
x=1
\end{aligned}$$`,
  ]
  for (const sample of samples) assert.equal(normalizeHybridMath(sample), sample)
})

test('ignores environment commands inside TeX comments', () => {
  const source = String.raw`$$\begin{aligned}
x=1 % \end{aligned}$$
\end{aligned}$$`
  const expected = String.raw`\[\begin{aligned}
x=1 % \end{aligned}$$
\end{aligned}\]`
  assert.equal(normalizeHybridMath(source), expected)
  assert.equal(normalizeHybridMath(source).length, source.length)
})

test('recognizes closing fences only in their original quote container', () => {
  const quotedFence = `> \`\`\`tex\n${hybrid.split('\n').map(line => `> ${line}`).join('\n')}\n> \`\`\``
  const source = `${quotedFence}\n\n${hybrid}`
  assert.equal(normalizeHybridMath(source), `${quotedFence}\n\n${converted}`)
})

test('preserves CRLF line endings', () => {
  const source = hybrid.split('\n').join('\r\n')
  const expected = converted.split('\n').join('\r\n')
  assert.equal(normalizeHybridMath(source), expected)
  assert.equal(normalizeHybridMath(source).length, source.length)
})

test('random delimiter samples never change length or non-delimiter text', () => {
  let seed = 0x9e3779b9
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed }
  const tokens = ['$$', '$', '\\begin{aligned}', '\\end{aligned}', '\n', '\r\n', '`', '```', 'x', ' ', '> ', '- ', '\\']
  for (let sample = 0; sample < 1000; sample++) {
    let source = ''
    const count = 1 + random() % 60
    for (let index = 0; index < count; index++) source += tokens[random() % tokens.length]
    const normalized = normalizeHybridMath(source)
    assert.equal(normalized.length, source.length)
    assert.equal(normalized.replaceAll('\\[', '$$').replaceAll('\\]', '$$').length, source.length)
  }
})
