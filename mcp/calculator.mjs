import { closeSync, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { CALCULATOR_NAME, CALCULATOR_PERMISSION, calculatorTool, runCalculation } from '../client/src/math-api.mjs'

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const maxLine = 512 * 1024
const maxState = 512 * 1024

function stateDirectory(args) {
  if (args.length === 0) return process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'AtlasCoach') : null
  if (args.length === 2 && args[0] === '--state-dir' && args[1].trim()) return resolve(args[1])
  throw new Error('Usage: node mcp/calculator.mjs [--state-dir DIRECTORY]')
}

function canCalculate(statePath) {
  if (!statePath) return false
  try {
    if (!lstatSync(statePath).isFile()) return false
    const handle = openSync(statePath, 'r')
    let state
    try {
      const info = fstatSync(handle)
      if (!info.isFile() || info.size > maxState) return false
      state = JSON.parse(readFileSync(handle, 'utf8'))
    } finally { closeSync(handle) }
    return state?.schema === 1 && state.installed === true && state.enabled === true &&
      state.manifest?.id === 'calculator' && state.manifest?.entry === 'builtin:calculator' &&
      state.manifest?.author === 'Atlas Coach' && state.manifest?.apiVersion === 1 &&
      Array.isArray(state.manifest.tools) && state.manifest.tools.includes(CALCULATOR_NAME) &&
      Array.isArray(state.manifest.permissions) && state.manifest.permissions.length === 1 &&
      state.manifest.permissions[0] === CALCULATOR_PERMISSION &&
      Array.isArray(state.permissions) && state.permissions.length === 1 && state.permissions[0] === CALCULATOR_PERMISSION
  } catch {
    return false
  }
}

function response(id, result) {
  return { jsonrpc: '2.0', id, result }
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function toolResponse(id, result, version) {
  const content = [{ type: 'text', text: JSON.stringify(result) }]
  return response(id, {
    content,
    isError: !result.ok,
    ...(version >= '2025-06-18' ? { structuredContent: result } : {}),
  })
}

function session(statePath) {
  let version
  let initialized = false
  return request => {
    const id = request?.id ?? null
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
        (id !== null && typeof id !== 'string' && !Number.isSafeInteger(id))) {
      return rpcError(null, -32600, 'Invalid Request')
    }
    if (!Object.hasOwn(request, 'id')) {
      if (request.method === 'notifications/initialized' && version) initialized = true
      return null
    }
    const params = request.params
    if (request.method === 'initialize') {
      if (version || typeof params?.protocolVersion !== 'string') return rpcError(id, -32602, 'Invalid initialization parameters')
      version = versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0]
      return response(id, {
        protocolVersion: version,
        capabilities: { tools: {} },
        serverInfo: { name: 'atlas-calculator', version: '1.0.0' },
      })
    }
    if (request.method === 'ping') return response(id, {})
    if (!initialized) return rpcError(id, -32002, 'Server not initialized')
    if (request.method === 'tools/list') {
      return response(id, { tools: canCalculate(statePath) ? [calculatorTool] : [] })
    }
    if (request.method !== 'tools/call') return rpcError(id, -32601, 'Method not found')
    if (params?.name !== CALCULATOR_NAME) return rpcError(id, -32602, 'Unknown tool')
    const result = canCalculate(statePath) ? runCalculation(params.arguments) : {
      ok: false,
      error: { code: 'permission_denied', message: 'Atlas Calculator is disabled or lacks the MCP calculation permission.' },
    }
    return toolResponse(id, result, version)
  }
}

try {
  const directory = stateDirectory(process.argv.slice(2))
  const handle = session(directory && join(directory, 'plugins', 'calculator', 'state.json'))
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  for await (const line of lines) {
    let result
    if (Buffer.byteLength(line) > maxLine) {
      result = rpcError(null, -32600, 'Request exceeds the size limit')
    } else {
      try { result = handle(JSON.parse(line)) }
      catch { result = rpcError(null, -32700, 'Parse error') }
    }
    if (result) process.stdout.write(JSON.stringify(result) + '\n')
  }
} catch (error) {
  process.stderr.write(error.message + '\n')
  process.exitCode = 1
}
