import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Calculator,
  ChartSpline,
  ExternalLink,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { compileCurve, sampleCurve } from './function-plot.mjs'
import { readToolStorage, saveToolStorage } from './tool-download'
import './function-plot.css'

const quick = 'https://quick-math-calc.surge.sh/?tab=fngraph'
const original = { x: 0, y: 0, scale: 48 }
const key = 'atlas.tools.calculator.plot'
const colors = ['var(--accent)', 'var(--plot-green)', 'var(--plot-orange)']
const fmt = (n) =>
  !Number.isFinite(n)
    ? '—'
    : Math.abs(n) < 1e-8
      ? '0'
      : String(+n.toPrecision(5))
function ticks(center, limit, scale) {
  const size = 10 ** Math.floor(Math.log10(75 / scale))
  const step = size * [1, 2, 5, 10].find((n) => n * size * scale >= 75)
  const first = Math.ceil((center - limit / 2 / scale) / step)
  return Array.from(
    { length: Math.ceil(limit / scale / step) + 1 },
    (_, i) => (first + i) * step,
  )
}
function Online({ t }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <section className="toolPanel quickMath">
      <div className="toolBar">
        <button
          className={loaded ? '' : 'primary'}
          onClick={() => setLoaded(!loaded)}
        >
          {loaded
            ? t('关闭网页', 'Close website')
            : t('加载在线工具', 'Load online tools')}
        </button>
        <a className="toolButton" href={quick} target="_blank" rel="noreferrer">
          {t('在浏览器打开', 'Open in browser')}
          <ExternalLink />
        </a>
        <small>quick-math-calc.surge.sh</small>
      </div>
      {loaded ? (
        <iframe
          title="Quick Math Calc"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin"
          src={quick}
        />
      ) : (
        <p>
          {t(
            '加载后连接第三方网站，从「函数图像」进入完整工具集。',
            'Connect to the external website to use its full suite, starting with Function Graph.',
          )}
        </p>
      )}
    </section>
  )
}

function Plot({ t }) {
  const [text, setText] = useState(() => {
    const s = readToolStorage(key, null)
    return typeof s === 'string' ? s : 'sin(x); x/4'
  })
  const [view, setView] = useState(original)
  const [size, setSize] = useState({ width: 800, height: 420 })
  const [pointer, setPointer] = useState(null)
  const [marks, setMarks] = useState(true)
  const svg = useRef(null),
    drag = useRef(null)
  const { width: w, height: h } = size
  const { x, y, scale } = view
  const sx = (v) => w / 2 + (v - x) * scale,
    sy = (v) => h / 2 - (v - y) * scale
  function zoom(factor, dx = 0, dy = 0) {
    setView((old) => {
      const scale = Math.min(100000, Math.max(0.001, old.scale * factor))
      const shift = 1 / old.scale - 1 / scale
      return { scale, x: old.x + dx * shift, y: old.y - dy * shift }
    })
  }
  useEffect(() => {
    const el = svg.current
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height)
        setSize({ width: Math.round(width), height: Math.round(height) })
    })
    resize.observe(el)
    function wheel(e) {
      e.preventDefault()
      const box = el.getBoundingClientRect()
      zoom(
        Math.exp(-Math.sign(e.deltaY) * 0.18),
        e.clientX - box.left - box.width / 2,
        e.clientY - box.top - box.height / 2,
      )
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      resize.disconnect()
      el.removeEventListener('wheel', wheel)
    }
  }, [])
  const functions = useMemo(() => {
    try {
      const rows = text.split(/[;；]/).filter((s) => s.trim())
      if (rows.length > 3) return null
      return rows.map(compileCurve)
    } catch {
      return null
    }
  }, [text])
  useEffect(() => {
    if (functions) saveToolStorage(key, text)
  }, [functions, text])
  const curves = useMemo(
    () => (functions || []).map((fn) => sampleCurve(fn, view, w, h)),
    [functions, view, w, h],
  )
  const read = pointer ? x + (pointer.x - w / 2) / scale : x
  const labels = {
    root: t('零点', 'Zero'),
    max: t('极大值', 'Local maximum'),
    min: t('极小值', 'Local minimum'),
  }
  return (
    <section className="toolPanel atlasPlot">
      <div className="toolBar">
        <label>
          y ={' '}
          <input
            aria-label={t('函数表达式', 'Functions')}
            value={text}
            maxLength={240}
            spellCheck={false}
            onChange={(e) => setText(e.target.value)}
            placeholder="x^2 - 4; sin(x)"
          />
        </label>
        <button
          aria-pressed={marks}
          className={marks ? 'on' : ''}
          onClick={() => setMarks(!marks)}
        >
          {t('零点与极值', 'Zeros & extrema')}
        </button>
        <button aria-label={t('缩小', 'Zoom out')} onClick={() => zoom(0.75)}>
          <Minus />
        </button>
        <button aria-label={t('放大', 'Zoom in')} onClick={() => zoom(4 / 3)}>
          <Plus />
        </button>
        <button
          aria-label={t('重置视图', 'Reset view')}
          onClick={() => setView(original)}
        >
          <RotateCcw />
        </button>
      </div>
      {functions ? (
        <small>
          {t(
            '分号分隔，最多三条曲线 · 弧度制 · 滚轮缩放，拖动画布 · 标记为采样估计',
            'Up to 3 curves separated by ; · Radians · Scroll to zoom, drag to pan · Approximate markers',
          )}
        </small>
      ) : (
        <small role="alert">
          {t(
            '检查表达式，最多输入三个实函数。例如 sin(x); x^2',
            'Check the expression. Enter up to three real functions, e.g. sin(x); x^2',
          )}
        </small>
      )}
      <svg
        ref={svg}
        aria-label={t('函数图像', 'Function graph')}
        viewBox={['0', '0', w, h].join(' ')}
        onPointerDown={(e) => {
          svg.current.setPointerCapture(e.pointerId)
          drag.current = { px: e.clientX, py: e.clientY, x, y }
        }}
        onPointerMove={(e) => {
          const box = svg.current.getBoundingClientRect()
          setPointer({ x: e.clientX - box.left, y: e.clientY - box.top })
          const d = drag.current
          if (d)
            setView({
              scale,
              x: d.x - (e.clientX - d.px) / scale,
              y: d.y + (e.clientY - d.py) / scale,
            })
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onPointerLeave={() => setPointer(null)}
      >
        {ticks(x, w, scale).map((v) => (
          <g key={v}>
            <line
              x1={sx(v)}
              x2={sx(v)}
              y2={h}
              stroke={v ? 'var(--line)' : 'var(--dim)'}
            />
            <text x={sx(v) + 4} y={Math.max(14, Math.min(h - 6, sy(0) + 15))}>
              {fmt(v)}
            </text>
          </g>
        ))}
        {ticks(y, h, scale).map((v) => (
          <g key={v}>
            <line
              y1={sy(v)}
              y2={sy(v)}
              x2={w}
              stroke={v ? 'var(--line)' : 'var(--dim)'}
            />
            {v !== 0 && (
              <text x={Math.max(5, Math.min(w - 50, sx(0) + 4))} y={sy(v) - 4}>
                {fmt(v)}
              </text>
            )}
          </g>
        ))}
        {pointer && (
          <path
            d={'M' + pointer.x + ' 0V' + h + ' M0 ' + pointer.y + 'H' + w}
            stroke="var(--dim)"
            strokeDasharray="4 4"
          />
        )}
        {curves.map(({ path, points }, i) => (
          <g key={i} stroke={colors[i]} strokeWidth="2" fill="var(--card)">
            <path d={path} fill="none" />
            {marks &&
              points.map((p, j) => (
                <circle key={j} cx={p.px} cy={p.py} r="4">
                  <title>
                    {labels[p.kind]} ({fmt(p.x)}, {fmt(p.y)})
                  </title>
                </circle>
              ))}
            {pointer && Number.isFinite(sy(functions[i](read))) && (
              <circle
                cx={pointer.x}
                cy={sy(functions[i](read))}
                r="5"
                fill={colors[i]}
              />
            )}
          </g>
        ))}
      </svg>
      <div className="toolBar">
        <code>x = {fmt(read)}</code>
        {functions?.map((fn, i) => (
          <code key={i} style={{ color: colors[i] }}>
            {text
              .split(/[;；]/)
              .filter((s) => s.trim())
              [i].trim()}{' '}
            = {fmt(fn(read))}
          </code>
        ))}
      </div>
    </section>
  )
}

export default function CalculatorWorkspace({ t, children }) {
  const [tab, setTab] = useState(0)
  const [opened, setOpened] = useState([true, false, false])
  return (
    <div>
      <div className="toolFilters">
        {[
          t('计算器', 'Calculator'),
          t('函数图像', 'Function graph'),
          'Quick Math Calc',
        ].map((name, i) => (
          <button
            key={i}
            className={tab === i ? 'on' : ''}
            aria-pressed={tab === i}
            onClick={() => {
              setTab(i)
              setOpened((old) => old.map((v, k) => v || i === k))
            }}
          >
            {i === 0 ? (
              <Calculator />
            ) : i === 1 ? (
              <ChartSpline />
            ) : (
              <ExternalLink />
            )}
            {name}
          </button>
        ))}
      </div>
      <div hidden={tab !== 0}>{children}</div>
      {opened[1] && (
        <div hidden={tab !== 1}>
          <Plot t={t} />
        </div>
      )}
      {opened[2] && (
        <div hidden={tab !== 2}>
          <Online t={t} />
        </div>
      )}
    </div>
  )
}
