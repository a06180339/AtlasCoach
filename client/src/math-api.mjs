import { complex, format, parse } from 'mathjs'

export const CALCULATOR_NAME = 'atlas_calculate'
export const CALCULATOR_PERMISSION = 'mcp:calculate'

const exactInteger = {
  anyOf: [
    { type: 'string', pattern: '^[+-]?[0-9]{1,256}$', maxLength: 257 },
    { type: 'integer', minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER },
  ],
}
const complexNumber = {
  type: 'object',
  properties: { real: { type: 'number' }, imaginary: { type: 'number' } },
  required: ['real', 'imaginary'],
  additionalProperties: false,
}
const exactResult = value => ({ value: value.toString(), display: value.toString(), exact: true })
const integerPair = { a: exactInteger, b: exactInteger }
const baseDigits = '0123456789ABCDEF'
const bases = [2, 8, 10, 16]
const numericFunctions = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sqrt', 'ln', 'log10', 'abs', 'exp', 'factorial']
const validNodes = ['ConstantNode', 'SymbolNode', 'OperatorNode', 'ParenthesisNode', 'FunctionNode']
const validOperators = ['+', '-', '*', '/', '^', '%', 'mod', '!']

class CalculationError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function evaluate({ expression, angle = 'RAD', answer = 0 }) {
  const tree = parse(expression.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').replaceAll('π', 'pi'))
  if (!expression.trim()) throw new CalculationError('invalid_expression', 'Enter a mathematical expression.')
  tree.traverse(node => {
    const reject = () => { throw new CalculationError('invalid_expression', 'The expression contains an unsupported operation or symbol.') }
    if (!validNodes.includes(node.type)) reject()
    if (node.isSymbolNode && ![...numericFunctions, 'pi', 'e', 'Ans'].includes(node.name)) reject()
    if (node.isFunctionNode && (!node.fn.isSymbolNode || !numericFunctions.includes(node.name))) reject()
    if (node.isConstantNode && typeof node.value !== 'number') reject()
    if (node.isOperatorNode && !validOperators.includes(node.op)) reject()
  })
  const angleIn = value => angle === 'DEG' ? (value * Math.PI) / 180 : value
  const angleOut = value => angle === 'DEG' ? (value * 180) / Math.PI : value
  const result = tree.evaluate({
    Ans: typeof answer === 'number' ? answer : complex(answer.real, answer.imaginary),
    sin: value => Math.sin(angleIn(value)), cos: value => Math.cos(angleIn(value)),
    tan: value => Math.tan(angleIn(value)), asin: value => angleOut(Math.asin(value)),
    acos: value => angleOut(Math.acos(value)), atan: value => angleOut(Math.atan(value)),
    ln: Math.log,
  })
  if (Number.isFinite(result)) return { value: result, display: format(result, { precision: 14 }), exact: false }
  if (result?.isComplex && Number.isFinite(result.re) && Number.isFinite(result.im)) {
    return { value: { real: result.re, imaginary: result.im }, display: format(result, { precision: 14 }), exact: false }
  }
  throw new CalculationError('undefined_result', 'The expression has no finite result.')
}

function convertBase({ value, base }) {
  const normalized = value.trim().toUpperCase()
  const unsigned = normalized.replace(/^[+-]/, '')
  if (!unsigned || !/^[0-9A-F]+$/.test(unsigned) || [...unsigned].some(digit => baseDigits.indexOf(digit) >= base)) {
    throw new CalculationError('invalid_digits', 'The input contains digits outside the selected base.')
  }
  let integer = 0n
  for (const digit of unsigned) integer = integer * BigInt(base) + BigInt(baseDigits.indexOf(digit))
  if (normalized.startsWith('-')) integer = -integer
  const values = Object.fromEntries(bases.map(radix => [radix, integer.toString(radix).toUpperCase()]))
  return { ...exactResult(integer), bases: values }
}

export function gcd(a, b) {
  let left = a < 0n ? -a : a
  let right = b < 0n ? -b : b
  while (right !== 0n) {
    const remainder = left % right
    left = right
    right = remainder
  }
  return left
}

export function lcm(a, b) {
  const divisor = gcd(a, b)
  if (divisor === 0n) return 0n
  const value = (a / divisor) * b
  return value < 0n ? -value : value
}

export function modularInverse(a, modulus) {
  if (modulus <= 1n) throw new CalculationError('invalid_modulus', 'The modulus must be greater than 1.')
  let oldR = modulus
  let r = ((a % modulus) + modulus) % modulus
  let oldX = 0n
  let x = 1n
  while (r !== 0n) {
    const quotient = oldR / r
    const nextR = oldR - quotient * r
    const nextX = oldX - quotient * x
    oldR = r
    r = nextR
    oldX = x
    x = nextX
  }
  if (oldR !== 1n) throw new CalculationError('no_inverse', 'The integer and modulus must be coprime.')
  return ((oldX % modulus) + modulus) % modulus
}

export function determinant(matrix) {
  const size = matrix.length
  if (!size || matrix.some(row => row.length !== size)) {
    throw new CalculationError('invalid_matrix', 'Enter a nonempty square matrix.')
  }
  const values = matrix.map(row => [...row])
  let sign = 1n
  let previousPivot = 1n
  // Bareiss elimination keeps every intermediate value an exact integer.
  for (let column = 0; column < size - 1; column += 1) {
    const pivotRow = values.findIndex((row, index) => index >= column && row[column] !== 0n)
    if (pivotRow === -1) return 0n
    if (pivotRow !== column) {
      const current = values[column]
      values[column] = values[pivotRow]
      values[pivotRow] = current
      sign = -sign
    }
    const pivot = values[column][column]
    for (let row = column + 1; row < size; row += 1) {
      for (let index = column + 1; index < size; index += 1) {
        values[row][index] = (values[row][index] * pivot - values[row][column] * values[column][index]) / previousPivot
      }
      values[row][column] = 0n
    }
    previousPivot = pivot
  }
  return sign * values[size - 1][size - 1]
}

const operations = {
  evaluate: {
    title: ['科学计算', 'Scientific calculation'],
    properties: {
      expression: { type: 'string', minLength: 1, maxLength: 500 },
      angle: { type: 'string', enum: ['RAD', 'DEG'] },
      answer: { anyOf: [{ type: 'number' }, complexNumber] },
    },
    required: ['expression'],
    run: evaluate,
  },
  convert_base: {
    title: ['进制转换', 'Base conversion'],
    properties: { value: { type: 'string', minLength: 1, maxLength: 256 }, base: { type: 'integer', enum: bases } },
    run: convertBase,
  },
  gcd: {
    title: ['最大公约数（GCD）', 'Greatest common divisor (GCD)'],
    properties: integerPair,
    run: ({ a, b }) => exactResult(gcd(BigInt(a), BigInt(b))),
  },
  lcm: {
    title: ['最小公倍数（LCM）', 'Least common multiple (LCM)'],
    properties: integerPair,
    run: ({ a, b }) => exactResult(lcm(BigInt(a), BigInt(b))),
  },
  modular_inverse: {
    title: ['模逆元', 'Modular inverse'],
    properties: { a: exactInteger, modulus: exactInteger },
    run: ({ a, modulus }) => exactResult(modularInverse(BigInt(a), BigInt(modulus))),
  },
  determinant: {
    title: ['整数矩阵的行列式', 'Integer matrix determinant'],
    properties: {
      matrix: {
        type: 'array', minItems: 1, maxItems: 16,
        items: { type: 'array', minItems: 1, maxItems: 16, items: exactInteger },
      },
    },
    run: ({ matrix }) => exactResult(determinant(matrix.map(row => row.map(value => BigInt(value))))),
  },
}

function object(properties, required = Object.keys(properties)) {
  return { type: 'object', properties, required, additionalProperties: false }
}

const branches = Object.fromEntries(Object.entries(operations).map(([name, operation]) => [
  name, object({ operation: { type: 'string', enum: [name] }, args: object(operation.properties, operation.required) }),
]))

export const calculatorTool = {
  name: CALCULATOR_NAME,
  title: 'Atlas Calculator',
  description: 'Local scientific calculations, base conversion, GCD, LCM, modular inverses and exact integer matrix determinants. Use decimal strings for large integers.',
  inputSchema: { type: 'object', oneOf: Object.values(branches) },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

export const calculatorOperations = Object.entries(operations).map(([id, { title }]) => ({ id, title }))

function validationIssue(value, schema, field) {
  if (schema.anyOf) return schema.anyOf.some(branch => !validationIssue(value, branch, field)) ? '' :
    field + ' has an unsupported value.'
  switch (schema.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return field + ' must be an object.'
      for (const key of schema.required) {
        if (!Object.hasOwn(value, key)) return field + '.' + key + ' is required.'
      }
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(schema.properties, key)) return field + ' contains an unknown field.'
        const issue = validationIssue(value[key], schema.properties[key], field + '.' + key)
        if (issue) return issue
      }
      break
    }
    case 'array': {
      if (!Array.isArray(value) || value.length < schema.minItems || value.length > schema.maxItems) {
        return field + ' must be an array with ' + schema.minItems + ' to ' + schema.maxItems + ' items.'
      }
      for (const [index, item] of value.entries()) {
        const issue = validationIssue(item, schema.items, field + '[' + index + ']')
        if (issue) return issue
      }
      break
    }
    case 'string':
      if (typeof value !== 'string' || value.length < (schema.minLength ?? 0) || value.length > (schema.maxLength ?? Infinity) ||
          (schema.pattern && !new RegExp(schema.pattern).test(value))) return field + ' must be a valid string.'
      break
    case 'integer':
    case 'number':
      if (!Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value)) ||
          value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) return field + ' must be a valid number.'
      break
  }
  if (schema.enum && !schema.enum.includes(value)) return field + ' has an unsupported value.'
  return ''
}

export function runCalculation(input) {
  const operation = input?.operation
  if (typeof operation !== 'string' || !Object.hasOwn(operations, operation)) {
    return { ok: false, error: { code: 'invalid_operation', message: 'Select a registered calculator operation.' } }
  }
  const issue = validationIssue(input, branches[operation], 'input')
  if (issue) return { ok: false, operation, error: { code: 'invalid_input', message: issue } }
  try {
    return { ok: true, operation, ...operations[operation].run(input.args) }
  } catch (error) {
    const known = error instanceof CalculationError
    return { ok: false, operation, error: {
      code: known ? error.code : 'calculation_failed',
      message: known ? error.message : 'The calculation could not be completed.',
    } }
  }
}
