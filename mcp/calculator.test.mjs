import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { CALCULATOR_NAME, CALCULATOR_PERMISSION, runCalculation } from '../client/src/math-api.mjs'

const script = fileURLToPath(new URL('./calculator.mjs', import.meta.url))
const cases = [
  [{ operation: 'evaluate', args: { expression: 'sin(30) + Ans', angle: 'DEG', answer: 2 } }, '2.5'],
  [{ operation: 'evaluate', args: { expression: 'sqrt(-1) + Ans', answer: { real: 1, imaginary: 2 } } }, '1 + 3i'],
  [{ operation: 'convert_base', args: { value: '-FF', base: 16 } }, '-255'],
  [{ operation: 'gcd', args: { a: '-240', b: '46' } }, '2'],
  [{ operation: 'lcm', args: { a: '9007199254740993', b: '2' } }, '18014398509481986'],
  [{ operation: 'modular_inverse', args: { a: '-3', modulus: '11' } }, '7'],
  [{ operation: 'determinant', args: { matrix: [[0, 3, 0], [1, 0, 0], [0, 0, 2]] } }, '-6'],
  [{ operation: 'determinant', args: { matrix: [[1, 2], [2, 4]] } }, '0'],
]

test('calculator validates schemas and produces exact integer results', () => {
  for (const [input, display] of cases) assert.equal(runCalculation(input).display, display)
  assert.equal(runCalculation({ operation: 'gcd', args: { a: 2 ** 53, b: 2 } }).error.code, 'invalid_input')
  assert.equal(runCalculation({ operation: 'gcd', args: { a: 1, b: 2, extra: true } }).error.code, 'invalid_input')
  assert.equal(runCalculation({ operation: 'modular_inverse', args: { a: 6, modulus: 9 } }).error.code, 'no_inverse')
  assert.equal(runCalculation({ operation: 'determinant', args: { matrix: [[1], [1]] } }).error.code, 'invalid_matrix')
  assert.equal(runCalculation({ operation: 'evaluate', args: { expression: 'Ans = 2' } }).error.code, 'invalid_expression')
  assert.deepEqual(runCalculation(cases[2][0]).bases, { 2: '-11111111', 8: '-377', 10: '-255', 16: '-FF' })
})

test('MCP initialize, list, call and permission revocation', { timeout: 15_000 }, async () => {
  const profile = await mkdtemp(join(tmpdir(), 'atlas-calculator-test-'))
  const pluginDir = join(profile, 'plugins', 'calculator')
  const manifest = JSON.parse(await readFile(new URL('../plugins/calculator.json', import.meta.url), 'utf8'))
  const state = { schema: 1, installed: true, enabled: true, permissions: [CALCULATOR_PERMISSION], manifest }
  const child = spawn(process.execPath, [script, '--state-dir', profile], { stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let sequence = 0
  const notify = method => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n')
  async function request(method, params) {
    const id = ++sequence
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    const line = await lines.next()
    assert.ok(!line.done, 'MCP exited before replying')
    const reply = JSON.parse(line.value)
    assert.equal(reply.id, id)
    assert.equal(reply.jsonrpc, '2.0')
    return reply.result
  }
  const list = () => request('tools/list', {})
  const call = args => request('tools/call', { name: CALCULATOR_NAME, arguments: args })
  const statePath = join(pluginDir, 'state.json')
  const save = data => writeFile(statePath, JSON.stringify(data))
  const closing = new Promise((resolve, reject) => {
    child.once('close', resolve)
    child.once('error', reject)
  })
  try {
    await mkdir(pluginDir, { recursive: true })
    const hello = await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
    assert.equal(hello.protocolVersion, '2025-11-25')
    notify('notifications/initialized')
    assert.deepEqual(await list(), { tools: [] })
    assert.equal((await call(cases[0][0])).structuredContent.error.code, 'permission_denied')
    await save(state)
    const registry = await list()
    assert.equal(registry.tools.length, 1)
    assert.equal(registry.tools[0].name, CALCULATOR_NAME)
    assert.equal(registry.tools[0].inputSchema.oneOf.length, 6)
    for (const [input] of cases) {
      const result = await call(input)
      assert.equal(result.isError, false)
      assert.deepEqual(result.structuredContent, runCalculation(input))
      assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
    }
    const invalid = await call({ operation: 'gcd', args: { a: 'a', b: 1 } })
    assert.equal(invalid.isError, true)
    assert.equal(invalid.structuredContent.error.code, 'invalid_input')
    for (const update of [{ enabled: false }, { installed: false }, { permissions: [] }, { manifest: { ...manifest, permissions: [] } }]) {
      await save({ ...state, ...update })
      assert.deepEqual(await list(), { tools: [] })
      assert.equal((await call(cases[0][0])).structuredContent.error.code, 'permission_denied')
    }
    await writeFile(statePath, '{')
    assert.deepEqual(await list(), { tools: [] })
  } finally {
    child.stdin.end()
    if (await closing !== 0) throw new Error('MCP exited unsuccessfully')
    await rm(statePath, { force: true })
    await rmdir(pluginDir)
    await rmdir(join(profile, 'plugins'))
    await rmdir(profile)
  }
})
