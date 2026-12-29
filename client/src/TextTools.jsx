import { useEffect, useRef, useState } from 'react'
import { Check, Download, FileUp, History } from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import katexStyle from 'katex/dist/katex.min.css?inline'
import { getFontEmbedCSS, toPng } from 'html-to-image'
import { calculatorOperations, runCalculation } from './math-api.mjs'
import CalculatorWorkspace from './FunctionPlot'
import { download, readToolStorage, saveToolStorage } from './tool-download'

const markdownKey = 'atlas.tools.markdown'
const historyKey = 'atlas.tools.calculator'
const markdownCSS = `
  body{margin:0;background:#f0f3f8;color:#182135;font:16px/1.65 system-ui,sans-serif}
  main{background:white;max-width:880px;margin:24px auto;padding:24px 32px;overflow-wrap:anywhere}
  h1,h2,h3{line-height:1.3}p{margin:.65em 0}pre{padding:12px;background:#eef2f8;overflow:auto}
  table{width:100%;border-collapse:collapse}th,td{border:1px solid #d5dce7;padding:6px 9px}
  blockquote{margin-left:0;border-left:3px solid #7998ca;padding-left:12px;color:#425473}
  a{color:#254e9c}img{max-width:100%}hr{border:0;border-top:1px solid #d5dce7}
`

export function MarkdownTool({ t }) {
  const [source, setSource] = useState(() => {
    const saved = readToolStorage(markdownKey, null)
    return typeof saved === 'string'
      ? saved
      : t(
          '# Markdown 编辑器\n\n输入文字、**列表**、表格或 LaTeX 公式。',
          '# Markdown editor\n\nEnter text, **lists**, tables or LaTeX equations.',
        ) + '\n\n$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$'
  })
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const preview = useRef(null)
  const fileInput = useRef(null)

  useEffect(() => saveToolStorage(markdownKey, source), [source])

  async function importFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      setSource(await file.text())
      setStatus('')
    } catch {
      setStatus(t('读取文件失败。', 'Could not read the file.'))
    }
  }

  async function exportFile(kind) {
    setStatus('')
    setBusy(true)
    try {
      await document.fonts.ready
      const node = preview.current
      const fontEmbedCSS = node.querySelector('.katex')
        ? await getFontEmbedCSS(node, { preferredFontFormat: 'woff2' })
        : ''
      if (kind === 'PNG') {
        download(
          await toPng(node, { fontEmbedCSS, pixelRatio: 2 }),
          'markdown.png',
        )
      } else {
        const fontRulesRemoved = katexStyle.replace(
          /@font-face\s*\{[^}]*\}/g,
          '',
        )
        const html =
          '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Markdown</title><style>' +
          markdownCSS +
          fontRulesRemoved +
          fontEmbedCSS +
          '</style></head><body><main>' +
          node.innerHTML +
          '</main></body></html>'
        download(html, 'markdown.html', 'text/html;charset=utf-8')
      }
    } catch {
      setStatus(
        t(
          '导出失败。请检查预览中的外部图片是否可访问。',
          'Export failed. Check whether external images in the preview are accessible.',
        ),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="toolPanel">
      <div className="toolBar">
        <input
          hidden
          ref={fileInput}
          type="file"
          accept=".md,.markdown,.txt,text/plain,text/markdown"
          onChange={importFile}
        />
        <button type="button" onClick={() => fileInput.current.click()}>
          <FileUp />
          {t('打开文件', 'Open file')}
        </button>
        {['HTML', 'PNG'].map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={busy}
            onClick={() => exportFile(kind)}
          >
            <Download />
            {t('导出', 'Export')} {kind}
          </button>
        ))}
        {status && (
          <span className="error" role="status">
            {status}
          </span>
        )}
      </div>
      <div className="toolMarkdown">
        <label className="toolMdSource">
          <h3>{t('原文', 'Source')}</h3>
          <textarea
            value={source}
            onChange={(event) => setSource(event.target.value)}
            spellCheck={false}
          />
        </label>
        <section>
          <h3>{t('预览', 'Preview')}</h3>
          <div ref={preview} className="toolMarkdownPreview">
            <Markdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={{
                a: ({ node, ...props }) => (
                  <a {...props} target="_blank" rel="noreferrer" />
                ),
              }}
            >
              {source}
            </Markdown>
          </div>
        </section>
      </div>
    </section>
  )
}

const buttonRows = [
  ['sin(', 'cos(', 'tan(', 'sqrt(', '^', 'π'],
  ['asin(', 'acos(', 'atan(', 'ln(', 'log10(', 'e'],
  ['7', '8', '9', '÷', '(', ')'],
  ['4', '5', '6', '×', 'abs(', '!'],
  ['1', '2', '3', '−', 'Ans', '⌫'],
  ['0', '.', '+', ' mod ', 'C', '='],
]
const bases = [
  [2, 'BIN'],
  [8, 'OCT'],
  [10, 'DEC'],
  [16, 'HEX'],
]
const exactOperations = calculatorOperations.filter(
  ({ id }) => id !== 'evaluate' && id !== 'convert_base',
)

function ExactCalculator({ t }) {
  const [operation, setOperation] = useState('gcd')
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [matrix, setMatrix] = useState('')
  const [calculation, setCalculation] = useState(null)
  const secondLabel =
    operation === 'modular_inverse' ? t('模数', 'Modulus') : 'b'
  function submit(event) {
    event.preventDefault()
    let args
    if (operation === 'determinant') {
      args = {
        matrix: matrix
          .trim()
          .split(/\r?\n/)
          .map((row) => row.trim().split(/[ \t,]+/)),
      }
    } else {
      const key = operation === 'modular_inverse' ? 'modulus' : 'b'
      args = { a: first.trim(), [key]: second.trim() }
    }
    setCalculation(runCalculation({ operation, args }))
  }
  const messages = {
    invalid_input: t(
      '请输入有效整数。矩阵最多为 16 × 16。',
      'Enter valid integers and a matrix up to 16 × 16.',
    ),
    invalid_matrix: t('请输入非空方阵。', 'Enter a nonempty square matrix.'),
    invalid_modulus: t('模数须大于 1。', 'The modulus must be greater than 1.'),
    no_inverse: t(
      '整数与模数不互质，无模逆元。',
      'The inverse does not exist because the integer and modulus share a factor.',
    ),
  }
  return (
    <section className="toolPanel">
      <h2>{t('竞赛数学', 'Contest math')}</h2>
      <form onSubmit={submit}>
        <label className="toolBar">
          {t('运算', 'Operation')}
          <select
            value={operation}
            onChange={(event) => {
              setOperation(event.target.value)
              setCalculation(null)
            }}
          >
            {exactOperations.map(({ id, title }) => (
              <option key={id} value={id}>
                {t(...title)}
              </option>
            ))}
          </select>
        </label>
        {operation === 'determinant' ? (
          <label>
            <textarea
              rows={4}
              maxLength={70_000}
              value={matrix}
              required
              aria-label={t(
                '矩阵，每行一行，可用空格或逗号分隔。',
                'Matrix, one row per line with spaces or commas.',
              )}
              placeholder={'1 2\n3 4'}
              onChange={(event) => {
                setMatrix(event.target.value)
                setCalculation(null)
              }}
            />
          </label>
        ) : (
          <div className="toolBar">
            <label>
              a{' '}
              <input
                value={first}
                maxLength={257}
                required
                onChange={(event) => {
                  setFirst(event.target.value)
                  setCalculation(null)
                }}
              />
            </label>
            <label>
              {secondLabel}{' '}
              <input
                value={second}
                maxLength={257}
                required
                onChange={(event) => {
                  setSecond(event.target.value)
                  setCalculation(null)
                }}
              />
            </label>
          </div>
        )}
        <div className="toolBar">
          <button className="primary">{t('计算', 'Calculate')}</button>
        </div>
        {calculation?.ok && (
          <pre>
            <output aria-live="polite">{calculation.display}</output>
          </pre>
        )}
        {calculation && !calculation.ok && (
          <p className="error" role="status">
            {messages[calculation.error.code] || calculation.error.message}
          </p>
        )}
      </form>
    </section>
  )
}

export function CalculatorTool({ t }) {
  return (
    <CalculatorWorkspace t={t}>
      <ScientificCalculator t={t} />
    </CalculatorWorkspace>
  )
}

function ScientificCalculator({ t }) {
  const [expression, setExpression] = useState('')
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [angle, setAngle] = useState('RAD')
  const [base, setBase] = useState(10)
  const [integer, setInteger] = useState('')
  const [history, setHistory] = useState(() => {
    const saved = readToolStorage(historyKey, [])
    return Array.isArray(saved) ? saved : []
  })
  const [historyOpen, setHistoryOpen] = useState(false)
  const input = useRef(null)
  const answer = useRef(0)
  const converted = integer
    ? runCalculation({
        operation: 'convert_base',
        args: { value: integer, base },
      })
    : null

  useEffect(() => saveToolStorage(historyKey, history), [history])

  function submit(event) {
    event?.preventDefault()
    if (!expression.trim()) return
    const calculation = runCalculation({
      operation: 'evaluate',
      args: { expression, angle, answer: answer.current },
    })
    if (calculation.ok) {
      answer.current = calculation.value
      setResult(calculation.display)
      setError('')
      setHistory((current) =>
        [{ expression, result: calculation.display, angle }, ...current].slice(
          0,
          40,
        ),
      )
    } else {
      setError(t('无法计算该表达式。', 'Could not evaluate this expression.'))
    }
  }

  function press(key) {
    if (key === '=') {
      submit()
      return
    }
    setError('')
    if (key === 'C') {
      setExpression('')
      setResult('')
      input.current.focus()
      return
    }
    const field = input.current
    let start = field.selectionStart ?? expression.length
    const end = field.selectionEnd ?? start
    const inserted = key === '⌫' ? '' : key
    if (key === '⌫' && start === end) start = Math.max(0, start - 1)
    setExpression(expression.slice(0, start) + inserted + expression.slice(end))
    requestAnimationFrame(() => {
      field.focus()
      field.setSelectionRange(start + inserted.length, start + inserted.length)
    })
  }

  return (
    <div className="toolCalculator">
      <section className="toolPanel">
        <div className="toolBar">
          <button
            type="button"
            aria-pressed={angle === 'RAD'}
            className={angle === 'RAD' ? 'on' : ''}
            onClick={() => setAngle('RAD')}
          >
            RAD
          </button>
          <button
            type="button"
            aria-pressed={angle === 'DEG'}
            className={angle === 'DEG' ? 'on' : ''}
            onClick={() => setAngle('DEG')}
          >
            DEG
          </button>
          <button
            type="button"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            <History />
            {t('历史记录', 'History')}
          </button>
        </div>
        <form className="toolCalcDisplay" onSubmit={submit}>
          <input
            ref={input}
            value={expression}
            maxLength={500}
            onChange={(event) => {
              setExpression(event.target.value)
              setError('')
            }}
            placeholder="sin(pi / 6) + 2^3"
            aria-label={t('表达式', 'Expression')}
          />
          <output aria-live="polite">{result}</output>
        </form>
        {error && (
          <p className="error" role="status">
            {error}
          </p>
        )}
        <div className="toolKeypad">
          {buttonRows.flat().map((key) => (
            <button
              key={key}
              type="button"
              className={key === '=' ? 'primary' : undefined}
              onClick={() => press(key)}
            >
              {key}
            </button>
          ))}
        </div>
        {historyOpen && (
          <div className="toolCalcHistory">
            <div className="toolBar">
              <h3>{t('历史记录', 'History')}</h3>
              {history.length > 0 && (
                <button type="button" onClick={() => setHistory([])}>
                  {t('清空', 'Clear')}
                </button>
              )}
            </div>
            {history.length ? (
              history.map((entry, index) => (
                <button
                  key={index}
                  type="button"
                  className="toolHistoryEntry"
                  onClick={() => {
                    setExpression(entry.expression)
                    setResult(entry.result)
                    setAngle(entry.angle)
                    setError('')
                    input.current.focus()
                  }}
                >
                  <code>
                    {entry.expression} = {entry.result}
                  </code>
                  <small>{entry.angle}</small>
                </button>
              ))
            ) : (
              <p>{t('暂无记录。', 'No calculations yet.')}</p>
            )}
          </div>
        )}
      </section>
      <section className="toolPanel">
        <h2>{t('进制转换', 'Base conversion')}</h2>
        <label className="toolBar">
          {t('输入进制', 'Input base')}
          <select
            value={base}
            onChange={(event) => setBase(Number(event.target.value))}
          >
            {bases.map(([radix, name]) => (
              <option key={radix} value={radix}>
                {name} ({radix})
              </option>
            ))}
          </select>
        </label>
        <input
          value={integer}
          onChange={(event) => setInteger(event.target.value)}
          maxLength={256}
          placeholder={t('输入整数', 'Enter an integer')}
          aria-label={t('待转换整数', 'Integer to convert')}
        />
        {integer && !converted?.ok && (
          <p className="error">
            {t(
              '输入包含当前进制不支持的字符。',
              'The input contains digits outside the selected base.',
            )}
          </p>
        )}
        <dl className="toolBaseResults">
          {bases.map(([radix, name]) => (
            <div key={radix}>
              <dt>{name}</dt>
              <dd>{converted?.ok ? converted.bases[radix] : '—'}</dd>
              {radix === base && (
                <Check aria-label={t('当前输入进制', 'Current input base')} />
              )}
            </div>
          ))}
        </dl>
      </section>
      <ExactCalculator t={t} />
    </div>
  )
}
