import { topic, matchesTopic } from './topics'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus,
  Minus,
  RotateCcw,
  ChevronRight,
  Search,
  PenLine,
  Network,
  ArrowLeft,
  Check,
  BookOpen,
} from 'lucide-react'
const hues = ['#62b6ff', '#82d7bd', '#be9bff', '#eaba78', '#7bcde3', '#f597a3']
export default function Tree({ data, go, t, initial }) {
  const [id, select] = useState(initial || 'root'),
    [q, setQ] = useState(''),
    [scale, zoom] = useState(1)
  const board = useRef(null),
    drag = useRef(null)
  const { nodes, children, parent, problems } = useMemo(() => {
    const nodes = new Map(),
      children = new Map(),
      parent = new Map(),
      problems = new Map()
    for (const n of data?.nodes || []) nodes.set(n.id, n)
    for (const e of data?.edges || [])
      if (e.kind === 'taxonomy' && nodes.has(e.source) && nodes.has(e.target)) {
        if (!children.has(e.source)) children.set(e.source, [])
        children.get(e.source).push(e.target)
        parent.set(e.target, e.source)
      }
    for (const p of data?.problems || [])
      for (const key of p.nodes) {
        if (!problems.has(key)) problems.set(key, new Set())
        problems.get(key).add(p)
      }
    return { nodes, children, parent, problems }
  }, [data])
  const trail = [],
    seen = new Set()
  for (let n = id; n && nodes.has(n) && !seen.has(n); n = parent.get(n)) {
    trail.unshift(n)
    seen.add(n)
  }
  const list = children.get(id) || [],
    focus = nodes.get(id),
    up = parent.get(id)
  const collect = (k, out = new Set(), visited = new Set()) => {
    if (visited.has(k)) return out
    visited.add(k)
    for (const p of problems.get(k) || []) out.add(p)
    for (const n of children.get(k) || []) collect(n, out, visited)
    return out
  }
  const related = [...collect(id)]
  function jump(n) {
    select(n)
    setQ('')
    zoom(1)
  }
  useEffect(() => {
    const el = board.current
    if (el) {
      el.scrollLeft = 0
      el.scrollTop = 0
    }
  }, [id, focus])
  const results = q.trim()
    ? [...nodes.values()].filter((x) => matchesTopic(x, q)).slice(0, 40)
    : []
  const english = t(false, true),
    width = english ? 594 : 540,
    step = english ? 58 : 49,
    height = Math.max(300, list.length * step + 48),
    cy = height / 2
  const resize = (n) =>
    zoom(Math.min(1.8, Math.max(0.7, Math.round(n * 10) / 10)))
  useEffect(() => {
    if (data && !data.failed && !focus && nodes.has('root')) select('root')
  }, [data, focus, nodes])
  if (data && !data.failed && !focus)
    return (
      <article>
        {t('节点不存在，返回根节点', 'Topic missing, returning to root')}
      </article>
    )
  if (!focus)
    return (
      <article>
        {data?.failed || t('正在读取知识树…', 'Loading knowledge tree…')}
      </article>
    )
  return (
    <div className="treePage">
      <div className="heading">
        <h1>{t('知识树', 'Knowledge tree')}</h1>
        <div className="row">
          <button onClick={() => go('topics')}>
            <Network />
            {t('主题关系', 'Relationships')}
          </button>
          <button
            onClick={() => go('editor', { node: id })}
            className="primary"
          >
            <PenLine />
            {t('编辑与加题', 'Edit & add')}
          </button>
        </div>
      </div>
      <div className="treeGrid">
        <div className="treeCanvas">
          <div className="treeTools">
            <button disabled={!up} onClick={() => jump(up)}>
              <ArrowLeft />
            </button>
            <div className="nodeSearch">
              <Search />
              <input
                placeholder={t('搜索知识点或别名', 'Search by name or alias')}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQ('')
                  if (e.key === 'Enter' && results.length) jump(results[0].id)
                }}
              />
              {q.trim() && (
                <div>
                  {results.length ? (
                    results.map((n) => (
                      <button key={n.id} onClick={() => jump(n.id)}>
                        {topic(n.name, t)}
                        <small>
                          {topic(nodes.get(parent.get(n.id))?.name, t)}
                        </small>
                      </button>
                    ))
                  ) : (
                    <p>{t('没有匹配项', 'No matches')}</p>
                  )}
                </div>
              )}
            </div>
            <button onClick={() => resize(scale - 0.1)}>
              <Minus />
            </button>
            <small>{Math.round(scale * 100)}%</small>
            <button onClick={() => resize(scale + 0.1)}>
              <Plus />
            </button>
            <button onClick={() => jump('root')}>
              <RotateCcw />
            </button>
          </div>
          <div className="trail">
            {trail.map((n) => (
              <button key={n} onClick={() => jump(n)}>
                {topic(nodes.get(n).name, t)}
                <ChevronRight />
              </button>
            ))}
          </div>
          <div
            className="board"
            ref={board}
            onPointerDown={(e) => {
              if (e.target.closest('button')) return
              const el = e.currentTarget
              el.setPointerCapture(e.pointerId)
              drag.current = [
                e.clientX + el.scrollLeft,
                e.clientY + el.scrollTop,
              ]
            }}
            onPointerMove={(e) => {
              if (!drag.current) return
              const el = e.currentTarget
              el.scrollTo(
                drag.current[0] - e.clientX,
                drag.current[1] - e.clientY,
              )
            }}
            onLostPointerCapture={() => (drag.current = null)}
          >
            <div
              style={{
                width: width * scale,
                height: height * scale,
                margin: 'auto',
              }}
            >
              <div
                className="branches"
                style={{ height, width, transform: 'scale(' + scale + ')' }}
              >
                <svg width={width} height={height}>
                  {list.map((n, i) => (
                    <path
                      key={n}
                      d={
                        'M190 ' +
                        cy +
                        ' C265 ' +
                        cy +
                        ' 222 ' +
                        (48 + i * step) +
                        ' 300 ' +
                        (48 + i * step)
                      }
                      fill="none"
                      stroke={hues[i % 6]}
                      strokeOpacity=".64"
                      strokeWidth="1.7"
                    />
                  ))}
                </svg>
                <button
                  className="trunk"
                  title={topic(focus.name, t)}
                  style={{ top: cy - (english ? 34 : 24) }}
                  onClick={() => up && jump(up)}
                >
                  {topic(focus.name, t)}
                </button>
                {list.map((n, i) => (
                  <button
                    className="branch"
                    key={n}
                    title={topic(nodes.get(n)?.name, t)}
                    style={{
                      top: (english ? 23 : 29) + i * step,
                      '--dot': hues[i % 6],
                    }}
                    onClick={() => jump(n)}
                  >
                    <span>{topic(nodes.get(n)?.name, t)}</span>
                    <small>{collect(n).size}</small>
                    {children.has(n) && <ChevronRight />}
                  </button>
                ))}
                {!list.length && (
                  <button
                    style={{ left: 287, top: cy - 18 }}
                    onClick={() => go('bank', { tag: focus.name })}
                  >
                    <BookOpen />
                    {t('去题库选题', 'Find problems')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="treeInfo">
          <h2>{topic(focus.name, t)}</h2>
          <p>
            {list.length} {t('个直接分支', 'branches')} · {related.length}{' '}
            {t('道关联题（含子树）', 'problems incl. descendants')}
          </p>
          <div className="row">
            <button onClick={() => go('bank', { tag: focus.name })}>
              {t('选题', 'Practice')}
            </button>
            <button onClick={() => go('editor', { node: id, view: 'tree' })}>
              {t('目录与笔记', 'Notes')}
            </button>
          </div>
          <div className="related">
            {related.map((p) => (
              <button
                className="line"
                key={p.id}
                onClick={() => go('problem', { id: p.id })}
              >
                <span>{p.name}</span>
                {p.passed ? <Check /> : <ChevronRight />}
              </button>
            ))}
            {!related.length && (
              <p>{t('此分支暂无个人题目。', 'No saved problems here.')}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
import './tree.css'
