/**
 * Conservative Markdown-aware recognition for mixed multiline display math:
 * $$ + \begin{env} on one line, and \end{env} + $$ on a later line.
 * Converted delimiters are two characters on both sides, so all source offsets
 * and every non-delimiter character remain unchanged.
 */

// List markers accept one to four spaces. Five or more leaves indented-code
// content after the marker; tab-containing list prefixes stay conservative.
const FLOW_PREFIX = /^ {0,3}(?:(?:>[ \t]?)+)?(?:(?:[-+*]|\d{1,9}[.)]) {1,4})?/
const ENVIRONMENT = /^[ \t]*\\begin\{([A-Za-z][A-Za-z0-9*]*)\}/
const COMMAND = /\\(?:begin|end)\{([A-Za-z][A-Za-z0-9*]*)\}/g

function readLine(text, start) {
  let end = start
  while (end < text.length && text[end] !== '\r' && text[end] !== '\n') end++
  let next = end
  if (end < text.length) next += text[end] === '\r' && text[end + 1] === '\n' ? 2 : 1
  return { start, end, next, hasEnding: end < text.length, value: text.slice(start, end) }
}

function flowContentStart(line) {
  return FLOW_PREFIX.exec(line)[0].length
}

function quotePrefix(line) {
  return /^ {0,3}(?:(?:>[ \t]?)+)?/.exec(line)[0]
}

function quoteDepth(line) {
  return (quotePrefix(line).match(/>/g) ?? []).length
}

function openingFence(line) {
  const match = /^(`{3,}|~{3,})(.*)$/.exec(line.slice(flowContentStart(line)))
  if (match === null) return null
  // CommonMark forbids a backtick in a backtick-fence info string. Treat such
  // a line as possible inline code instead of accidentally hiding later math.
  if (match[1][0] === '`' && match[2].includes('`')) return null
  return { marker: match[1][0], length: match[1].length, quoteDepth: quoteDepth(line) }
}

function closesFence(line, fence) {
  // A new list/quote marker belongs to code content, not to the opening fence's
  // container. Only indentation may close a top-level/list fence. A blockquote
  // fence additionally requires its original quote depth on the closing line.
  const container = fence.quoteDepth === 0 ? '' : `(?:>[ \\t]?){${fence.quoteDepth}} {0,3}`
  const match = new RegExp(`^ {0,3}${container}(\`+|~+)[ \\t]*$`).exec(line)
  return match !== null && match[1][0] === fence.marker && match[1].length >= fence.length
}

function scanInlineCode(line, openRun) {
  let index = 0
  while (index < line.length) {
    if (line[index] !== '`') {
      index++
      continue
    }
    let end = index + 1
    while (line[end] === '`') end++
    const length = end - index
    if (openRun === null) openRun = length
    else if (openRun === length) openRun = null
    index = end
  }
  return openRun
}

function parseOpening(line, absoluteStart) {
  const contentStart = flowContentStart(line.value)
  if (line.value.slice(contentStart, contentStart + 2) !== '$$') return null
  const match = ENVIRONMENT.exec(line.value.slice(contentStart + 2))
  if (match === null) return null
  const openStart = absoluteStart + contentStart
  const prefix = line.value.slice(0, contentStart)
  const depth = quoteDepth(prefix)
  const inList = /(?:[-+*]|\d{1,9}[.)]) {1,4}$/.test(prefix)
  return {
    openStart,
    environment: match[1],
    beginEnd: openStart + 2 + match[0].length,
    quoteDepth: depth,
    listIndent: inList ? depth === 0 ? contentStart : contentStart - quotePrefix(prefix).length : null,
  }
}

function escapedByBackslash(text, index) {
  let backslashes = 0
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor--) backslashes++
  return backslashes % 2 === 1
}

function insideTeXComment(text, index) {
  const lineStart = Math.max(text.lastIndexOf('\n', index - 1), text.lastIndexOf('\r', index - 1)) + 1
  for (let cursor = lineStart; cursor < index; cursor++) {
    if (text[cursor] === '%' && !escapedByBackslash(text, cursor)) return true
  }
  return false
}

function validContinuation(text, opening, openingLine, end) {
  if (opening.quoteDepth === 0 && opening.listIndent === null) return true
  const requiredIndent = opening.listIndent ?? 0
  let cursor = openingLine.next
  while (cursor < end) {
    const line = readLine(text, cursor)
    if (opening.quoteDepth === 0 && line.value.trim() === '') {
      cursor = line.next
      continue
    }
    let indent
    if (opening.quoteDepth === 0) {
      indent = /^ */.exec(line.value)[0].length
    } else {
      const match = new RegExp(`^ {0,3}(?:>[ \\t]?){${opening.quoteDepth}}( *)`).exec(line.value)
      indent = match === null ? -1 : match[1].length
    }
    if (indent < requiredIndent) return false
    cursor = line.next
  }
  return true
}

function findClosing(text, opening, openingLine) {
  if (!openingLine.hasEnding) return { kind: 'invalid' }
  const stack = [opening.environment]
  COMMAND.lastIndex = opening.beginEnd
  let match
  while ((match = COMMAND.exec(text)) !== null) {
    // The regex sees the last slash in a run. Odd preceding slashes escape a
    // command; an unescaped percent also comments it out through the line end.
    if (escapedByBackslash(text, match.index) || insideTeXComment(text, match.index)) continue
    if (match[0].startsWith('\\begin')) {
      stack.push(match[1])
      continue
    }
    if (stack.at(-1) !== match[1]) return { kind: 'invalid' }
    stack.pop()
    if (stack.length > 0) continue

    const commandEnd = match.index + match[0].length
    let tailEnd = commandEnd
    while (tailEnd < text.length && text[tailEnd] !== '\r' && text[tailEnd] !== '\n') tailEnd++
    const tail = text.slice(commandEnd, tailEnd)
    const closing = /^[ \t]*(\$\$)[ \t]*$/.exec(tail)
    if (closing === null) return { kind: 'invalid' }
    const closeStart = commandEnd + closing[0].indexOf('$$')
    // Never let an unfinished candidate reach into a later code span or fence
    // for its closing environment. TeX containing backticks is left untouched.
    if (text.slice(opening.openStart, closeStart + 2).includes('`')) return { kind: 'invalid' }
    // A single-line environment is already supported and is not our target.
    if (closeStart < openingLine.next) return { kind: 'invalid' }
    const next = tailEnd < text.length
      ? tailEnd + (text[tailEnd] === '\r' && text[tailEnd + 1] === '\n' ? 2 : 1)
      : tailEnd
    if (!validContinuation(text, opening, openingLine, next)) return { kind: 'invalid' }
    return { kind: 'closed', closeStart, next }
  }
  return { kind: 'invalid' }
}

function analyze(text) {
  const replacements = []
  let cursor = 0
  let fence = null
  let inlineCode = null

  while (cursor < text.length) {
    const line = readLine(text, cursor)
    if (fence !== null) {
      if (closesFence(line.value, fence)) fence = null
      cursor = line.next
      continue
    }

    // A blank line ends the paragraph that contained any unmatched inline-code
    // delimiter. A real flow fence also takes precedence over inline state.
    if (line.value.slice(flowContentStart(line.value)).trim() === '') inlineCode = null
    const opened = openingFence(line.value)
    if (opened !== null) {
      fence = opened
      inlineCode = null
      cursor = line.next
      continue
    }

    if (inlineCode === null) {
      const opening = parseOpening(line, cursor)
      if (opening !== null) {
        const closing = findClosing(text, opening, line)
        if (closing.kind === 'closed') {
          replacements.push(
            { start: opening.openStart, value: '\\[' },
            { start: closing.closeStart, value: '\\]' },
          )
          cursor = closing.next
          continue
        }
      }
    }

    inlineCode = scanInlineCode(line.value, inlineCode)
    cursor = line.next
  }

  return replacements
}

/**
 * Convert only complete mixed multiline environment formulas. Fenced code,
 * inline code, escaped/isolated dollars, single-line math and canonical blocks
 * remain byte-for-byte unchanged. Unfinished or invalid candidates are ignored.
 */
export function normalizeHybridMath(text) {
  const replacements = analyze(text)
  const parts = []
  let cursor = 0
  for (const replacement of replacements) {
    parts.push(text.slice(cursor, replacement.start), replacement.value)
    cursor = replacement.start + 2
  }
  parts.push(text.slice(cursor))
  return parts.join('')
}
