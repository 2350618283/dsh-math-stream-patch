import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../index.js'
import { normalizeHybridMath } from '../normalizer.js'
import { normalizeHybridMathStream } from '../stream.js'

const hybrid = String.raw`$$\begin{aligned}
x&=1\\
&=2
\end{aligned}$$`
const converted = normalizeHybridMath(hybrid)

async function* from(chunks) {
  for (const chunk of chunks) yield chunk
}

async function collect(source) {
  const chunks = []
  for await (const chunk of source) chunks.push(chunk)
  return chunks
}

test('normalizes only the authoritative block-end and preserves its input', async () => {
  const delta = { type: 'text-delta', index: 0, text: hybrid }
  const block = Object.freeze({ type: 'text', text: hybrid })
  const end = Object.freeze({ type: 'block-end', index: 0, block })
  const chunks = await collect(normalizeHybridMathStream(from([
    { type: 'block-start', index: 0, blockType: 'text' },
    delta,
    end,
    { type: 'finish', reason: { kind: 'stop' } },
  ])))
  assert.deepEqual(chunks.map(chunk => chunk.type), ['block-start', 'text-delta', 'block-end', 'finish'])
  assert.equal(chunks[1], delta)
  assert.equal(chunks[1].text, hybrid)
  assert.equal(chunks[2].block.text, converted)
  assert.notEqual(chunks[2], end)
  assert.equal(block.text, hybrid)
})

test('ordinary text deltas and unchanged blocks retain their object identity', async () => {
  const start = { type: 'block-start', index: 0, blockType: 'text' }
  const delta = { type: 'text-delta', index: 0, text: 'Plain prose without math.' }
  const end = { type: 'block-end', index: 0, block: { type: 'text', text: delta.text } }
  const chunks = await collect(normalizeHybridMathStream(from([start, delta, end])))
  assert.deepEqual(chunks, [start, delta, end])
  assert.equal(chunks[0], start)
  assert.equal(chunks[1], delta)
  assert.equal(chunks[2], end)
})

test('delta-only streams pass through unchanged at finish and EOF', async () => {
  for (const withFinish of [true, false]) {
    const input = [
      { type: 'text-delta', index: 0, text: hybrid.slice(0, 9) },
      { type: 'text-delta', index: 0, text: hybrid.slice(9) },
    ]
    if (withFinish) input.push({ type: 'finish', reason: { kind: 'stop' } })
    const chunks = await collect(normalizeHybridMathStream(from(input)))
    assert.deepEqual(chunks, input)
    chunks.forEach((chunk, index) => assert.equal(chunk, input[index]))
  }
})

test('the Agent abort check cannot hide an already-delivered candidate delta', async () => {
  const controller = new AbortController()
  const failure = new Error('cancelled')
  const delta = { type: 'text-delta', index: 0, text: hybrid }
  async function* interrupted() {
    yield delta
    controller.abort(failure)
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const delivered = []
  let observed
  try {
    for await (const chunk of normalizeHybridMathStream(interrupted())) {
      // This is the same ordering used by ReactLoopAgent: check, then live.push.
      controller.signal.throwIfAborted()
      delivered.push(chunk)
    }
  } catch (error) {
    observed = error
  }
  assert.equal(observed, failure)
  assert.deepEqual(delivered, [delta])
  assert.equal(delivered[0].text, hybrid)
})

test('reasoning, tool calls, usage, finish and replay metadata pass through', async () => {
  const values = [
    { type: 'reasoning-delta', index: 1, text: hybrid },
    { type: 'tool-call-delta', index: 2, id: 'call-1', name: 'read', argumentsDelta: '{"path":"$$"}' },
    { type: 'block-end', index: 2, block: { type: 'tool-call', id: 'call-1', name: 'read', arguments: '{}' } },
    { type: 'usage', usage: { inputTokens: 1, outputTokens: 2 } },
    { type: 'finish', reason: { kind: 'stop' }, replayState: { response: { text: hybrid }, blocks: [{}] } },
  ]
  const chunks = await collect(normalizeHybridMathStream(from(values)))
  assert.deepEqual(chunks, values)
  values.forEach((value, index) => assert.equal(chunks[index], value))
})

test('multiple text blocks normalize only their own completed text', async () => {
  const delta0 = { type: 'text-delta', index: 0, text: hybrid.slice(0, 12) }
  const delta1 = { type: 'text-delta', index: 0, text: hybrid.slice(12) }
  const other = { type: 'text-delta', index: 1, text: 'Other block' }
  const chunks = await collect(normalizeHybridMathStream(from([
    delta0,
    other,
    delta1,
    { type: 'block-end', index: 0, block: { type: 'text', text: hybrid } },
    { type: 'block-end', index: 1, block: { type: 'text', text: 'Other block' } },
    { type: 'finish', reason: { kind: 'stop' } },
  ])))
  assert.equal(chunks[0], delta0)
  assert.equal(chunks[1], other)
  assert.equal(chunks[2], delta1)
  assert.equal(chunks[3].block.text, converted)
  assert.equal(chunks[4].block.text, 'Other block')
})

test('the Host listener wraps only ordinary session replies and calls next once', async () => {
  let listener
  const dispose = () => {}
  const context = { on(name, callback) { listener = { name, callback }; return dispose } }
  assert.equal(apply(context), dispose)
  assert.equal(listener.name, 'llm/stream')
  const source = from([])
  for (const [options, wrapped] of [
    [{ purpose: 'session-title' }, false],
    [{}, false],
    [{ sessionId: 'session-1' }, true],
  ]) {
    let calls = 0
    const result = listener.callback(options, () => { calls++; return source })
    assert.equal(calls, 1)
    assert.equal(result === source, !wrapped)
  }
})
