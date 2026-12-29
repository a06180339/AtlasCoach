import { parse } from 'mathjs'

const unary = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  exp: Math.exp,
  log: Math.log,
  ln: Math.log,
  log2: Math.log2,
  log10: Math.log10,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
}
const binary = {
  '+': (x, y) => x + y,
  '-': (x, y) => x - y,
  '*': (x, y) => x * y,
  '/': (x, y) => x / y,
  '^': Math.pow,
  '%': (x, y) => x % y,
  min: Math.min,
  max: Math.max,
}

// Only numeric operations on x. Never resolve properties or names in user scope.
function real(node) {
  if (node.isParenthesisNode) return real(node.content)
  if (node.isConstantNode && Number.isFinite(node.value))
    return () => node.value
  if (node.isSymbolNode) {
    if (node.name === 'x') return (x) => x
    if (node.name === 'pi') return () => Math.PI
    if (node.name === 'e') return () => Math.E
  }
  if (node.isOperatorNode || (node.isFunctionNode && node.fn.isSymbolNode)) {
    const name = node.isOperatorNode ? node.op : node.name
    if (node.args.length === 1) {
      const arg = real(node.args[0])
      if (name === '-') return (x) => -arg(x)
      if (name === '+') return arg
      if (Object.hasOwn(unary, name)) return (x) => unary[name](arg(x))
    }
    if (node.args.length === 2 && Object.hasOwn(binary, name)) {
      const [a, b] = node.args.map(real)
      return (x) => binary[name](a(x), b(x))
    }
  }
  throw new Error('Unsupported expression')
}
export function compileCurve(text) {
  return real(
    parse(
      text
        .replace(/^\s*y\s*=/i, '')
        .replaceAll('π', 'pi')
        .replaceAll('×', '*')
        .replaceAll('÷', '/')
        .replaceAll('−', '-'),
    ),
  )
}

export function sampleCurve(fn, view, width, height) {
  const { x, y, scale } = view
  const screenY = (value) => height / 2 - (value - y) * scale
  const from = x - width / 2 / scale
  const at = (i) => fn(from + i / scale)
  const points = []
  let path = '',
    connected = false
  let prev = NaN,
    prev2 = NaN
  const marker = (kind, i, v) => {
    const py = screenY(v)
    if (
      py >= 0 &&
      py <= height &&
      points.length < 60 &&
      !points.some((p) => Math.abs(p.px - i) < 4 && Math.abs(p.py - py) < 4)
    ) {
      points.push({ kind, px: i, py, x: from + i / scale, y: v })
    }
  }
  for (let i = 0; i <= width; i++) {
    const value = at(i)
    const py = screenY(value)
    if (!Number.isFinite(py)) {
      connected = false
      prev = prev2 = NaN
      continue
    }
    if (Number.isFinite(prev)) {
      const delta = Math.abs(value - prev) * scale
      // A steep straight line is valid. Test curvature before connecting across a pole.
      if (
        delta > 12 &&
        Math.abs(at(i - 0.5) - (prev + value) / 2) * scale > delta * 0.16
      ) {
        connected = false
        prev2 = NaN
      } else {
        if (prev * value < 0) {
          let l = i - 1,
            r = i
          for (let k = 0; k < 32; k++) {
            const mid = (l + r) / 2
            if (at(mid) * prev > 0) l = mid
            else r = mid
          }
          if (Math.abs(at(r)) * scale < 0.05) marker('root', r, 0)
        } else if (prev !== 0 && value === 0) marker('root', i, 0)
        if ((prev > value && prev > prev2) || (prev < value && prev < prev2)) {
          const sign = prev > value ? 1 : -1
          let l = i - 2,
            r = i
          for (let k = 0; k < 22; k++) {
            const a = l + (r - l) / 3,
              b = r - (r - l) / 3
            if (at(a) * sign > at(b) * sign) r = b
            else l = a
          }
          const mid = (l + r) / 2
          marker(sign === 1 ? 'max' : 'min', mid, at(mid))
        }
        prev2 = prev
      }
    }
    if (Math.abs(py) < 1e6) {
      path += (connected ? 'L' : 'M') + i + ',' + py.toFixed(2)
      connected = true
    } else connected = false
    prev = value
  }
  return { path, points }
}
