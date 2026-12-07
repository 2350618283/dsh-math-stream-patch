import { normalizeHybridMath } from './normalizer.js'

/**
 * Preserve every incoming delta exactly. Only a completed text block carries
 * enough authoritative text to normalize safely without delaying live output
 * or losing already-received prose when the Agent's abort signal is checked.
 */
export async function* normalizeHybridMathStream(source) {
  for await (const chunk of source) {
    if (chunk.type !== 'block-end' || chunk.block.type !== 'text') {
      yield chunk
      continue
    }
    const text = normalizeHybridMath(chunk.block.text)
    yield text === chunk.block.text
      ? chunk
      : { ...chunk, block: { ...chunk.block, text } }
  }
}
