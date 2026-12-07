import { normalizeHybridMathStream } from './stream.js'

/** Host-only compatibility patch for newly generated session replies. */
export function apply(ctx) {
  return ctx.on('llm/stream', (options, next) => {
    const source = next()
    // Main Agent Loop requests carry a session and no auxiliary purpose. Keep
    // titles, compaction, summaries and hand-built non-session calls untouched.
    if (options.purpose !== undefined || options.sessionId === undefined) return source
    return normalizeHybridMathStream(source)
  })
}
