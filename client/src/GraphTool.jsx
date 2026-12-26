import { useRef, useState } from 'react'
import { Download, Play, RotateCcw } from 'lucide-react'
import { download } from './tool-download'

const W = 820
const H = 405
const radius = 19
const initialNodes = [
  { id: 1, x: 140, y: 202 },
  { id: 2, x: 295, y: 93 },
  { id: 3, x: 295, y: 310 },
  { id: 4, x: 502, y: 93 },
  { id: 5, x: 502, y: 310 },
  { id: 6, x: 681, y: 202 },
]
const initialEdges = [
  { id: 1, a: 1, b: 2, weight: 2 },
  { id: 2, a: 1, b: 3, weight: 4 },
  { id: 3, a: 2, b: 4, weight: 2 },
  { id: 4, a: 2, b: 5, weight: 5 },
  { id: 5, a: 3, b: 5, weight: 1 },
  { id: 6, a: 4, b: 6, weight: 3 },
  { id: 7, a: 5, b: 6, weight: 1 },
]

function algorithmSteps(nodes, edges, directed, start, algorithm) {
  const adjacency = new Map(nodes.map((node) => [node.id, []]))
  for (const edge of edges) {
    adjacency.get(edge.a).push({ to: edge.b, edge })
    if (!directed) adjacency.get(edge.b).push({ to: edge.a, edge })
  }
  for (const list of adjacency.values()) list.sort((a, b) => a.to - b.to)
  const visited = new Set()
  const previous = new Map()
  const distances = new Map([[start, 0]])
  const steps = []
  function snapshot(active) {
    steps.push({
      active,
      visited: [...visited],
      edges: [...visited].map((id) => previous.get(id)).filter(Boolean),
      distances: new Map(distances),
    })
  }
  if (algorithm === 'dfs') {
    function dfs(node) {
      visited.add(node)
      snapshot(node)
      for (const { to, edge } of adjacency.get(node)) {
        if (visited.has(to)) continue
        previous.set(to, edge.id)
        dfs(to)
      }
    }
    dfs(start)
    return steps
  }
  const queue = [start]
  for (let cursor = 0; cursor < nodes.length; cursor++) {
    const current =
      algorithm === 'bfs'
        ? queue[cursor]
        : nodes.reduce((best, { id }) => {
            if (visited.has(id) || !distances.has(id)) return best
            return best == null || distances.get(id) < distances.get(best)
              ? id
              : best
          }, null)
    if (current == null) break
    visited.add(current)
    for (const { to, edge } of adjacency.get(current)) {
      if (visited.has(to)) continue
      const next =
        distances.get(current) + (algorithm === 'bfs' ? 1 : edge.weight)
      if (next >= (distances.get(to) ?? Infinity)) continue
      if (algorithm === 'bfs') queue.push(to)
      distances.set(to, next)
      previous.set(to, edge.id)
    }
    snapshot(current)
  }
  return steps
}

export default function GraphTool({ t }) {
  const [nodes, setNodes] = useState(initialNodes)
  const [edges, setEdges] = useState(initialEdges)
  const [directed, setDirected] = useState(false)
  const [mode, setMode] = useState('move')
  const [algorithm, setAlgorithm] = useState('bfs')
  const [start, setStart] = useState(1)
  const [selected, setSelected] = useState(null)
  const [weight, setWeight] = useState('1')
  const [steps, setSteps] = useState([])
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const svg = useRef(null)
  const moving = useRef(null)
  const nextNode = useRef(7)
  const nextEdge = useRef(8)
  const frame = steps[step]
  const byId = new Map(nodes.map((node) => [node.id, node]))

  function resetResult() {
    setSteps([])
    setStep(0)
    setError('')
  }

  function point(event) {
    const transform = svg.current.getScreenCTM()
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      transform.inverse(),
    )
    return {
      x: Math.min(W - radius, Math.max(radius, x)),
      y: Math.min(H - radius, Math.max(radius, y)),
    }
  }

  function addNode(place) {
    if (nodes.length >= 60) {
      setError(
        t('图的节点上限为 60。', 'The graph supports up to 60 vertices.'),
      )
      return
    }
    resetResult()
    setNodes([...nodes, { id: nextNode.current++, ...place }])
  }

  function selectNode(event, id) {
    if (event.button !== 0) return
    event.stopPropagation()
    if (mode === 'move') {
      moving.current = id
      svg.current.setPointerCapture(event.pointerId)
    } else if (mode === 'erase') {
      resetResult()
      setNodes(nodes.filter((node) => node.id !== id))
      setEdges(edges.filter((edge) => edge.a !== id && edge.b !== id))
    } else if (mode === 'edge') {
      if (selected === null) {
        setSelected(id)
        return
      }
      if (selected === id) {
        setSelected(null)
        return
      }
      const value = Number(weight)
      if (
        !weight.trim() ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > 1e9
      ) {
        setError(
          t(
            '边权须为 0 至 10⁹ 之间的数。',
            'Edge weight must be between 0 and 10⁹.',
          ),
        )
        return
      }
      const existing = edges.find(
        (edge) =>
          (edge.a === selected && edge.b === id) ||
          (!directed && edge.b === selected && edge.a === id),
      )
      resetResult()
      if (existing)
        setEdges(
          edges.map((edge) =>
            edge.id === existing.id ? { ...edge, weight: value } : edge,
          ),
        )
      else
        setEdges([
          ...edges,
          { id: nextEdge.current++, a: selected, b: id, weight: value },
        ])
      setSelected(null)
    }
  }

  function clear(useExample) {
    resetResult()
    setSelected(null)
    setNodes(useExample ? initialNodes : [])
    setEdges(useExample ? initialEdges : [])
    setDirected(false)
    setStart(1)
    nextNode.current = useExample ? 7 : 1
    nextEdge.current = useExample ? 8 : 1
  }

  function changeDirection(value) {
    setDirected(value)
    resetResult()
  }

  function run() {
    resetResult()
    setSteps(
      algorithmSteps(
        nodes,
        edges,
        directed,
        byId.has(start) ? start : nodes[0].id,
        algorithm,
      ),
    )
  }

  async function exportPng() {
    setError('')
    const xml = new XMLSerializer().serializeToString(svg.current)
    try {
      const image = new window.Image()
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = W * 2
      canvas.height = H * 2
      canvas
        .getContext('2d')
        .drawImage(image, 0, 0, canvas.width, canvas.height)
      download(canvas.toDataURL(), 'graph.png')
    } catch {
      setError(t('导出图像失败。', 'Could not export the graph.'))
    }
  }

  const modes = [
    ['move', '移动', 'Move'],
    ['node', '加节点', 'Add vertex'],
    ['edge', '连边／改权', 'Add edge / weight'],
    ['erase', '删除', 'Delete'],
  ]
  const instructions = {
    move: t('拖动节点调整位置。', 'Drag vertices to position them.'),
    node: t('点击画布空白处添加节点。', 'Click the canvas to add a vertex.'),
    edge: t(
      '设置边权后，依次点击两个节点。重复选择已有边可改权。',
      'Set a weight and click two vertices. Select the endpoints of an existing edge to change its weight.',
    ),
    erase: t('点击要删除的节点或边。', 'Click a vertex or edge to delete it.'),
  }

  return (
    <section className="toolPanel">
      <div className="toolBar">
        {modes.map(([id, zh, en]) => (
          <button
            key={id}
            type="button"
            className={mode === id ? 'on' : ''}
            aria-pressed={mode === id}
            onClick={() => {
              setMode(id)
              setSelected(null)
            }}
          >
            {t(zh, en)}
          </button>
        ))}
        <label>
          <input
            type="checkbox"
            checked={directed}
            onChange={(event) => changeDirection(event.target.checked)}
          />
          {t('有向图', 'Directed')}
        </label>
        {mode === 'edge' && (
          <label>
            {t('边权', 'Weight')}{' '}
            <input
              type="number"
              min="0"
              max="1000000000"
              step="any"
              value={weight}
              onChange={(event) => setWeight(event.target.value)}
            />
          </label>
        )}
      </div>
      <p>{instructions[mode]}</p>
      <svg
        className="toolGraph"
        ref={svg}
        width={W}
        height={H}
        viewBox={'0 0 ' + W + ' ' + H}
        fontFamily="Segoe UI, sans-serif"
        aria-label={t('图论画布', 'Graph canvas')}
        onPointerDown={(event) => {
          if (event.button === 0 && mode === 'node') addNode(point(event))
        }}
        onPointerMove={(event) => {
          if (moving.current === null) return
          const id = moving.current
          const place = point(event)
          setNodes((current) =>
            current.map((node) =>
              node.id === id ? { ...node, ...place } : node,
            ),
          )
        }}
        onLostPointerCapture={() => {
          moving.current = null
        }}
      >
        <defs>
          <pattern
            id="toolGraphGrid"
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="2" cy="2" r="1.2" fill="#354a68" />
          </pattern>
          {['#839abc', '#ffce7e'].map((color, index) => (
            <marker
              key={color}
              id={'toolGraphArrow' + index}
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M0 0 L8 4 L0 8 Z" fill={color} />
            </marker>
          ))}
        </defs>
        <rect width={W} height={H} fill="#172334" />
        <rect width={W} height={H} fill="url(#toolGraphGrid)" />
        {edges.map((edge) => {
          const a = byId.get(edge.a),
            b = byId.get(edge.b)
          const distance = Math.hypot(b.x - a.x, b.y - a.y) || 1
          const x = (b.x - a.x) / distance,
            y = (b.y - a.y) / distance
          const reciprocal = edges.some(
            (other) => other.a === edge.b && other.b === edge.a,
          )
          const offset = reciprocal ? 28 : 0
          const cx = (a.x + b.x) / 2 - y * offset,
            cy = (a.y + b.y) / 2 + x * offset
          const closeA = Math.hypot(cx - a.x, cy - a.y) || 1,
            closeB = Math.hypot(cx - b.x, cy - b.y) || 1
          const startX = a.x + ((cx - a.x) * radius) / closeA,
            startY = a.y + ((cy - a.y) * radius) / closeA
          const endX = b.x + ((cx - b.x) * (radius + 2)) / closeB,
            endY = b.y + ((cy - b.y) * (radius + 2)) / closeB
          const path =
            'M' +
            startX +
            ' ' +
            startY +
            ' Q' +
            cx +
            ' ' +
            cy +
            ' ' +
            endX +
            ' ' +
            endY
          const active = frame?.edges.includes(edge.id)
          return (
            <g
              key={edge.id}
              onPointerDown={(event) => {
                if (event.button !== 0 || mode !== 'erase') return
                event.stopPropagation()
                resetResult()
                setEdges(edges.filter((item) => item.id !== edge.id))
              }}
            >
              <path
                d={path}
                fill="none"
                stroke="transparent"
                strokeWidth="16"
              />
              <path
                d={path}
                fill="none"
                stroke={active ? '#ffce7e' : '#839abc'}
                strokeWidth={active ? 3.5 : 2}
                markerEnd={
                  directed
                    ? 'url(#toolGraphArrow' + Number(Boolean(active)) + ')'
                    : undefined
                }
              />
              <text
                x={(a.x + b.x) / 2 - y * (offset / 2 + 12)}
                y={(a.y + b.y) / 2 + x * (offset / 2 + 12)}
                fill="#f2f6fe"
                fontSize="13"
                textAnchor="middle"
                paintOrder="stroke"
                stroke="#172334"
                strokeWidth="3"
                pointerEvents="none"
              >
                {edge.weight}
              </text>
            </g>
          )
        })}
        {nodes.map((node) => {
          const active = frame?.active === node.id || selected === node.id
          const visited = frame?.visited.includes(node.id)
          return (
            <g
              key={node.id}
              onPointerDown={(event) => selectNode(event, node.id)}
            >
              <circle
                cx={node.x}
                cy={node.y}
                r={radius}
                fill={active ? '#ffce7e' : visited ? '#9bccff' : '#273e5d'}
                stroke={active ? '#ffe4b2' : '#8dbaff'}
                strokeWidth="2"
              />
              <text
                x={node.x}
                y={node.y + 5}
                fill={active || visited ? '#182334' : '#f2f6fe'}
                fontSize="14"
                fontWeight="600"
                textAnchor="middle"
                pointerEvents="none"
              >
                {node.id}
              </text>
              {algorithm === 'dijkstra' && frame?.distances.has(node.id) && (
                <text
                  x={node.x}
                  y={node.y + 34}
                  fill="#ffd88f"
                  fontSize="12"
                  textAnchor="middle"
                  pointerEvents="none"
                >
                  {Number(frame.distances.get(node.id).toPrecision(10))}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <div className="toolBar">
        <label>
          {t('算法', 'Algorithm')}{' '}
          <select
            value={algorithm}
            onChange={(event) => {
              setAlgorithm(event.target.value)
              resetResult()
            }}
          >
            <option value="bfs">BFS</option>
            <option value="dfs">DFS</option>
            <option value="dijkstra">Dijkstra</option>
          </select>
        </label>
        <label>
          {t('起点', 'Start')}{' '}
          <select
            value={byId.has(start) ? start : (nodes[0]?.id ?? '')}
            disabled={!nodes.length}
            onChange={(event) => {
              setStart(Number(event.target.value))
              resetResult()
            }}
          >
            {nodes.map((node) => (
              <option key={node.id}>{node.id}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="primary"
          disabled={!nodes.length}
          onClick={run}
        >
          <Play />
          {t('运行', 'Run')}
        </button>
        <button type="button" onClick={exportPng}>
          <Download />
          {t('导出 PNG', 'Export PNG')}
        </button>
        <button type="button" onClick={() => clear(true)}>
          <RotateCcw />
          {t('载入示例', 'Load example')}
        </button>
        <button type="button" onClick={() => clear(false)}>
          {t('清空', 'Clear')}
        </button>
      </div>
      {frame && (
        <div className="toolBar toolGraphSteps">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep(step - 1)}
          >
            {t('上一步', 'Previous')}
          </button>
          <input
            type="range"
            min="0"
            max={steps.length - 1}
            value={step}
            onChange={(event) => setStep(Number(event.target.value))}
            aria-label={t('算法步骤', 'Algorithm step')}
          />
          <button
            type="button"
            disabled={step === steps.length - 1}
            onClick={() => setStep(step + 1)}
          >
            {t('下一步', 'Next')}
          </button>
          <output aria-live="polite">
            {step + 1}/{steps.length} · {frame.visited.join(' → ')}
          </output>
        </div>
      )}
      {error && (
        <p className="error" role="status">
          {error}
        </p>
      )}
    </section>
  )
}
