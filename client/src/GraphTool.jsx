import { useRef, useState, useEffect } from "react";
import {
  Download,
  Play,
  RotateCcw,
  Minus,
  Plus,
  Scan,
  Undo2,
  Redo2,
  Trash2,
} from "lucide-react";
import { download } from "./tool-download";

const W = 820;
const H = 405;
const radius = 19;
const initialNodes = [
  { id: 1, x: 140, y: 202 },
  { id: 2, x: 295, y: 93 },
  { id: 3, x: 295, y: 310 },
  { id: 4, x: 502, y: 93 },
  { id: 5, x: 502, y: 310 },
  { id: 6, x: 681, y: 202 },
];
const initialEdges = [
  { id: 1, a: 1, b: 2, weight: 2 },
  { id: 2, a: 1, b: 3, weight: 4 },
  { id: 3, a: 2, b: 4, weight: 2 },
  { id: 4, a: 2, b: 5, weight: 5 },
  { id: 5, a: 3, b: 5, weight: 1 },
  { id: 6, a: 4, b: 6, weight: 3 },
  { id: 7, a: 5, b: 6, weight: 1 },
];

function algorithmSteps(nodes, edges, directed, start, algorithm) {
  const adjacency = new Map(nodes.map((node) => [node.id, []]));
  for (const edge of edges) {
    adjacency.get(edge.a).push({ to: edge.b, edge });
    if (!directed) adjacency.get(edge.b).push({ to: edge.a, edge });
  }
  for (const list of adjacency.values()) list.sort((a, b) => a.to - b.to);
  const visited = new Set();
  const previous = new Map();
  const distances = new Map([[start, 0]]);
  const steps = [];
  function snapshot(active) {
    steps.push({
      active,
      visited: [...visited],
      edges: [...visited].map((id) => previous.get(id)).filter(Boolean),
      distances: new Map(distances),
    });
  }
  if (algorithm === "dfs") {
    function dfs(node) {
      visited.add(node);
      snapshot(node);
      for (const { to, edge } of adjacency.get(node)) {
        if (visited.has(to)) continue;
        previous.set(to, edge.id);
        dfs(to);
      }
    }
    dfs(start);
    return steps;
  }
  const queue = [start];
  for (let cursor = 0; cursor < nodes.length; cursor++) {
    const current =
      algorithm === "bfs"
        ? queue[cursor]
        : nodes.reduce((best, { id }) => {
            if (visited.has(id) || !distances.has(id)) return best;
            return best == null || distances.get(id) < distances.get(best)
              ? id
              : best;
          }, null);
    if (current == null) break;
    visited.add(current);
    for (const { to, edge } of adjacency.get(current)) {
      if (visited.has(to)) continue;
      const next =
        distances.get(current) + (algorithm === "bfs" ? 1 : edge.weight);
      if (next >= (distances.get(to) ?? Infinity)) continue;
      if (algorithm === "bfs") queue.push(to);
      distances.set(to, next);
      previous.set(to, edge.id);
    }
    snapshot(current);
  }
  return steps;
}

import "./graph-editor.css";
const example = { nodes: initialNodes, edges: initialEdges, directed: false };
const home = { x: 0, y: 0, k: 1 };
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function layout(nodes, edges, mode, root) {
  const n = nodes.length;
  const arranged = nodes.map(({ id }, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    return {
      id,
      x: W / 2 + (n > 1 ? W * 0.38 * Math.cos(angle) : 0),
      y: H / 2 + (n > 1 ? H * 0.37 * Math.sin(angle) : 0),
    };
  });
  const byId = new Map(arranged.map((node) => [node.id, node]));
  if (mode === "tree") {
    const depth = new Map(),
      layers = [];
    for (const id of new Set([root, ...byId.keys()])) {
      if (depth.has(id) || !byId.has(id)) continue;
      depth.set(id, 0);
      const queue = [id];
      for (const here of queue) {
        const d = depth.get(here);
        (layers[d] ??= []).push(here);
        for (const { a, b } of edges) {
          const next = a === here ? b : b === here ? a : null;
          if (next !== null && !depth.has(next)) {
            depth.set(next, d + 1);
            queue.push(next);
          }
        }
      }
    }
    layers.forEach((row, i) =>
      row.forEach((id, j) => {
        Object.assign(byId.get(id), {
          x: (W * (j + 1)) / (row.length + 1),
          y:
            layers.length === 1
              ? H / 2
              : 44 + ((H - 88) * i) / (layers.length - 1),
        });
      }),
    );
  }
  if (mode === "auto" && n > 1) {
    const ideal = Math.sqrt((W * H) / n) * 0.76;
    for (let iter = 0; iter < 110; iter++) {
      const delta = new Map(
        arranged.map((p) => [
          p,
          { x: (W / 2 - p.x) * 0.18, y: (H / 2 - p.y) * 0.28 },
        ]),
      );
      function pull(a, b, connected) {
        const dx = b.x - a.x,
          dy = b.y - a.y,
          d = Math.max(0.1, Math.hypot(dx, dy));
        const f = connected ? d / ideal : (-ideal * ideal) / (d * d);
        const u = delta.get(a),
          v = delta.get(b);
        u.x += dx * f;
        u.y += dy * f;
        v.x -= dx * f;
        v.y -= dy * f;
      }
      arranged.forEach((a, i) => {
        for (let j = 0; j < i; j++) pull(a, arranged[j], false);
      });
      for (const e of edges) pull(byId.get(e.a), byId.get(e.b), true);
      for (const [p, { x, y }] of delta) {
        const scale = Math.min(
          1,
          ((110 - iter) * 0.16) / Math.max(0.001, Math.hypot(x, y)),
        );
        p.x = clamp(p.x + scale * x, 40, W - 40);
        p.y = clamp(p.y + scale * y, 44, H - 44);
      }
    }
  }
  return arranged;
}

function serialize({ nodes, edges }) {
  const used = new Set(edges.flatMap((e) => [e.a, e.b]));
  return [
    ...edges.map(({ a, b, weight }) =>
      [a, b, ...(weight === 1 ? [] : [weight])].join(" "),
    ),
    ...nodes.filter((n) => !used.has(n.id)).map((n) => n.id),
  ].join("\n");
}

function parseGraph(text, header, t) {
  const rows = text.trim()
    ? text
        .trim()
        .split(/\n+/)
        .map((line) => line.trim().split(/[\s,]+/))
    : [];
  const ids = new Set();
  let offset = 0;
  if (header) {
    const first = rows.shift() || [],
      [n, m] = first.map(Number);
    if (
      first.length !== 2 ||
      !Number.isInteger(n) ||
      n < 0 ||
      n > 60 ||
      m !== rows.length
    )
      throw Error(
        t(
          "首行应为 n m，n ≤ 60，m 等于边数。",
          "Expected n m, n ≤ 60 and m matching the edge count.",
        ),
      );
    const base = rows.some((row) => row.slice(0, 2).includes("0")) ? 0 : 1;
    for (let i = 0; i < n; i++) ids.add(base + i);
    offset = 1;
  }
  if (rows.length > 660)
    throw Error(t("最多 600 条边。", "Maximum 600 edges."));
  const edges = [];
  rows.forEach((row, i) => {
    const [a, b, weight = 1] = row.map(Number);
    if (
      row.length > 3 ||
      row.length < (header ? 2 : 1) ||
      row
        .slice(0, 2)
        .some(
          (s) =>
            !/^\d+$/.test(s) ||
            Number(s) > 9999 ||
            (header && !ids.has(Number(s))),
        ) ||
      !Number.isFinite(weight) ||
      Math.abs(weight) > 1e9 ||
      row.includes("")
    )
      throw Error(
        t("请检查第 ", "Check line ") +
          (i + 1 + offset) +
          t(
            " 行，节点 0–9999，权值绝对值 ≤ 10⁹。",
            ": vertex 0–9999, |weight| ≤ 10⁹.",
          ),
      );
    ids.add(a);
    if (b != null) {
      ids.add(b);
      edges.push({ id: edges.length + 1, a, b, weight });
    }
  });
  if (ids.size > 60 || edges.length > 600)
    throw Error(
      t("最多 60 个点、600 条边。", "Maximum 60 vertices and 600 edges."),
    );
  const nodes = [...ids].sort((a, b) => a - b).map((id) => ({ id }));
  return { nodes: layout(nodes, edges, "auto"), edges };
}

function edgePaths(edges, byId) {
  const groups = new Map();
  for (const edge of edges) {
    const key = [edge.a, edge.b].sort().join(":");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(edge);
  }
  return [...groups.values()].flatMap((group) =>
    group.map((edge, i) => {
      const a = byId.get(edge.a),
        b = byId.get(edge.b);
      if (a === b) {
        const h = (a.y < 90 ? 1 : -1) * (57 + 26 * i);
        return {
          edge,
          d:
            "M" +
            (a.x - 16) +
            " " +
            (a.y + Math.sign(h) * 11) +
            " c-48 " +
            h +
            " 80 " +
            h +
            " 32 0",
          x: a.x,
          y: a.y + h * 0.75 + Math.sign(h) * 11,
        };
      }
      const offset = (i - (group.length - 1) / 2) * 60 * (a.id < b.id ? 1 : -1);
      const length = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const x = (a.x + b.x) / 2,
        y = (a.y + b.y) / 2;
      const cx = x + ((a.y - b.y) * offset) / length,
        cy = y + ((b.x - a.x) * offset) / length;
      function end(p) {
        const f = radius / (Math.hypot(cx - p.x, cy - p.y) || 1);
        return [p.x + (cx - p.x) * f, p.y + (cy - p.y) * f];
      }
      const u = end(a),
        v = end(b);
      return {
        edge,
        d: "M" + u + " Q" + cx + " " + cy + " " + v,
        x: (u[0] + 2 * cx + v[0]) / 4,
        y: (u[1] + 2 * cy + v[1]) / 4,
      };
    }),
  );
}

export default function GraphTool({ t }) {
  const [graph, setGraph] = useState(example);
  const { nodes, edges, directed } = graph;
  const [history, setHistory] = useState([]);
  const [redo, setRedo] = useState([]);
  const [selection, select] = useState(null);
  const [draft, setDraft] = useState(null);
  const [header, setHeader] = useState(false);
  const [view, setView] = useState(home);
  const [weights, setWeights] = useState(true);
  const [weight, setWeight] = useState("1");
  const [algorithm, setAlgorithm] = useState("bfs");
  const [start, setStart] = useState(1);
  const [steps, setSteps] = useState([]);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const svg = useRef(null),
    moving = useRef(null);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const frame = steps[step];
  const focus = byId.has(start) ? start : nodes[0]?.id;
  const selectedEdge = edges.find((e) => e.id === selection?.edge);
  const viewBox = [view.x, view.y, W / view.k, H / view.k].join(" ");
  function resetResult() {
    setSteps([]);
    setStep(0);
    setError("");
  }
  function restore(next) {
    moving.current = null;
    select(null);
    setGraph(next);
    resetResult();
  }
  function commit(next, previous = graph) {
    setHistory([...history.slice(-49), previous]);
    setRedo([]);
    restore(next);
  }
  function undo() {
    if (!history.length) return;
    setRedo([...redo, graph]);
    setHistory(history.slice(0, -1));
    restore(history.at(-1));
  }
  function forward() {
    if (!redo.length) return;
    setHistory([...history, graph]);
    setRedo(redo.slice(0, -1));
    restore(redo.at(-1));
  }
  function erase(target) {
    if (!target) return;
    commit({
      ...graph,
      nodes: nodes.filter((n) => n.id !== target.node),
      edges: edges.filter(
        (e) =>
          e.id !== target.edge && e.a !== target.node && e.b !== target.node,
      ),
    });
  }
  function world(e) {
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.current.getScreenCTM().inverse(),
    );
  }
  function zoom(
    factor,
    p = { x: view.x + W / view.k / 2, y: view.y + H / view.k / 2 },
  ) {
    const k = clamp(view.k * factor, 0.3, 5);
    setView({
      x: p.x + ((view.x - p.x) * view.k) / k,
      y: p.y + ((view.y - p.y) * view.k) / k,
      k,
    });
  }
  useEffect(() => {
    const el = svg.current;
    function wheel(event) {
      event.preventDefault();
      zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12, world(event));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [view]);
  function interact(e, target) {
    if (e.button !== 0) return;
    e.stopPropagation();
    svg.current.focus();
    svg.current.setPointerCapture(e.pointerId);
    moving.current = {
      pointer: e.pointerId,
      target,
      p: world(e),
      sx: e.clientX,
      sy: e.clientY,
      view,
      graph,
    };
  }
  function drag(e) {
    const m = moving.current;
    if (!m || m.pointer !== e.pointerId || m.target?.edge) return;
    const dx = e.clientX - m.sx,
      dy = e.clientY - m.sy;
    if (!m.moved && Math.hypot(dx, dy) < 4) return;
    m.moved = true;
    const scale = svg.current.getScreenCTM().a;
    if (!m.target)
      setView({
        ...m.view,
        x: m.view.x - dx / scale,
        y: m.view.y - dy / scale,
      });
    else
      setGraph({
        ...m.graph,
        nodes: m.graph.nodes.map((n) =>
          n.id === m.target.node
            ? { ...n, x: n.x + dx / scale, y: n.y + dy / scale }
            : n,
        ),
      });
  }
  function finish(e) {
    const m = moving.current;
    if (!m || m.pointer !== e.pointerId) return;
    moving.current = null;
    if (m.moved) {
      if (m.target) commit(graph, m.graph);
      return;
    }
    const target = m.target;
    if (!target) {
      if (selection) {
        select(null);
        return;
      }
      if (nodes.length >= 60) {
        setError(t("最多 60 个点。", "Maximum 60 vertices."));
        return;
      }
      let id = byId.has(0) ? 0 : 1;
      while (byId.has(id)) id++;
      commit({ ...graph, nodes: [...nodes, { id, x: m.p.x, y: m.p.y }] });
    } else if (target.edge != null) {
      setWeight(String(edges.find((e) => e.id === target.edge).weight));
      select(target);
    } else if (selection?.node != null && selection.node !== target.node) {
      if (edges.length >= 600) {
        setError(t("最多 600 条边。", "Maximum 600 edges."));
        return;
      }
      commit({
        ...graph,
        edges: [
          ...edges,
          {
            id: (edges.at(-1)?.id ?? 0) + 1,
            a: selection.node,
            b: target.node,
            weight: 1,
          },
        ],
      });
    } else select(selection?.node === target.node ? null : target);
  }
  function run() {
    resetResult();
    if (algorithm === "dijkstra" && edges.some((e) => e.weight < 0)) {
      setError(
        t("Dijkstra 要求边权非负。", "Dijkstra requires nonnegative weights."),
      );
      return;
    }
    setSteps(algorithmSteps(nodes, edges, directed, focus, algorithm));
  }
  function clear(useExample) {
    commit(useExample ? example : { ...graph, nodes: [], edges: [] });
    setView(home);
  }
  function fit() {
    if (!nodes.length) {
      setView(home);
      return;
    }
    const xs = nodes.map((n) => n.x),
      ys = nodes.map((n) => n.y);
    const left = Math.min(...xs),
      right = Math.max(...xs),
      top = Math.min(...ys),
      bottom = Math.max(...ys);
    const k = Math.min(2, W / (right - left + 120), H / (bottom - top + 160));
    setView({
      x: (left + right - W / k) / 2,
      y: (top + bottom - H / k) / 2,
      k,
    });
  }
  async function exportPng() {
    setError("");
    const xml = new XMLSerializer().serializeToString(svg.current);
    try {
      const image = new window.Image();
      image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = W * 2;
      canvas.height = H * 2;
      canvas
        .getContext("2d")
        .drawImage(image, 0, 0, canvas.width, canvas.height);
      download(canvas.toDataURL(), "graph.png");
    } catch {
      setError(t("导出图像失败。", "Could not export the graph."));
    }
  }

  function shortcut(e) {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
    if (e.key === "Escape") select(null);
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      erase(selection);
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? forward() : undo();
      }
      if (e.key.toLowerCase() === "y") {
        e.preventDefault();
        forward();
      }
    }
  }
  function applyText() {
    try {
      const data = parseGraph(draft, header, t);
      commit({ ...graph, ...data });
      setDraft(null);
      setHeader(false);
      setView(home);
    } catch (err) {
      setError(err.message);
    }
  }
  const help = t(
    "点空白处加点 · 依次点两点连边 · 点边改权 · 右键删除 · 拖动平移",
    "Click to add · Click two vertices to connect · Click an edge to edit · Right-click to delete · Drag to pan",
  );
  return (
    <section className="toolPanel graphEditor" onKeyDown={shortcut}>
      <div className="toolBar geTop">
        <button
          title={t("撤销", "Undo") + " (Ctrl+Z)"}
          disabled={!history.length}
          onClick={undo}
        >
          <Undo2 />
        </button>
        <button
          title={t("重做", "Redo") + " (Ctrl+Y)"}
          disabled={!redo.length}
          onClick={forward}
        >
          <Redo2 />
        </button>
        <label>
          <input
            type="checkbox"
            checked={directed}
            onChange={() => commit({ ...graph, directed: !directed })}
          />
          {t("有向图", "Directed")}
        </label>
        <label>
          <input
            type="checkbox"
            checked={weights}
            onChange={() => setWeights(!weights)}
          />
          {t("显示边权", "Weights")}
        </label>
        <div className="geSpacer" />
        {["auto", "tree", "circle"].map((mode, i) => (
          <button
            key={mode}
            onClick={() => {
              commit({ ...graph, nodes: layout(nodes, edges, mode, focus) });
              setView(home);
            }}
          >
            {
              [
                t("自动布局", "Auto layout"),
                t("树形", "Tree"),
                t("环形", "Circle"),
              ][i]
            }
          </button>
        ))}
        <button
          disabled={!selection}
          onClick={() => erase(selection)}
          title={t("删除所选", "Delete selection")}
        >
          <Trash2 />
        </button>
      </div>
      <div className="geBody">
        <div className="geSource">
          <div>
            <strong>{t("边表", "Edge list")}</strong>
            <small>
              {nodes.length} {t("点", "V")} · {edges.length} {t("边", "E")}
            </small>
          </div>
          <textarea
            spellCheck={false}
            aria-label={t("边表", "Edge list")}
            value={draft ?? serialize(graph)}
            onChange={(e) => {
              const text = e.target.value;
              setDraft(text);
              setError("");
              if (e.nativeEvent.inputType === "insertFromPaste") {
                const lines = text.trim().split(/\n+/),
                  first = lines[0].trim().split(/\s+/);
                setHeader(
                  first.length === 2 && Number(first[1]) === lines.length - 1,
                );
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setDraft(null);
                setHeader(false);
                setError("");
              }
              if (
                (e.ctrlKey || e.metaKey) &&
                e.key === "Enter" &&
                draft != null
              )
                applyText();
            }}
          />
          <small>
            {t(
              "每行 u v [权值]，孤立点单独一行。",
              "One u v [weight] per line, or a single vertex.",
            )}
          </small>
          {draft != null && (
            <label>
              <input
                type="checkbox"
                checked={header}
                onChange={() => setHeader(!header)}
              />
              {t("首行是 n m", "n m header")}
            </label>
          )}
          <div>
            <button
              disabled={draft == null}
              className="primary"
              onClick={applyText}
            >
              {t("绘制", "Draw")}
            </button>
            {draft != null ? (
              <button
                onClick={() => {
                  setDraft(null);
                  setHeader(false);
                  setError("");
                }}
              >
                {t("取消", "Cancel")}
              </button>
            ) : (
              <button
                onClick={() =>
                  download(serialize(graph), "edges.txt", "text/plain")
                }
              >
                TXT <Download />
              </button>
            )}
          </div>
        </div>
        <div className="geCanvas">
          <svg
            ref={svg}
            tabIndex={0}
            width={W}
            height={H}
            viewBox={viewBox}
            fontFamily="Segoe UI, sans-serif"
            aria-label={t("图论画布", "Graph canvas")}
            onPointerDown={(e) => interact(e, null)}
            onPointerMove={drag}
            onPointerUp={finish}
            onContextMenu={(e) => {
              e.preventDefault();
              select(null);
            }}
            onLostPointerCapture={() => {
              if (moving.current) {
                setGraph(moving.current.graph);
                moving.current = null;
              }
            }}
          >
            <defs>
              {["#8296b2", "#eb973c", "#5383ed"].map((color, index) => (
                <marker
                  key={color}
                  id={"geArrow" + index}
                  markerWidth="10"
                  markerHeight="10"
                  refX="10"
                  refY="5"
                  orient="auto"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M0 0 L10 5 L0 10Z" fill={color} />
                </marker>
              ))}
            </defs>
            {edgePaths(edges, byId).map(({ edge, d, x, y }) => {
              const index =
                selectedEdge === edge
                  ? 2
                  : frame?.edges.includes(edge.id)
                    ? 1
                    : 0;
              const color = ["#8296b2", "#eb973c", "#5383ed"][index];
              return (
                <g
                  key={edge.id}
                  onPointerDown={(e) => interact(e, { edge: edge.id })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    erase({ edge: edge.id });
                  }}
                >
                  <path
                    d={d}
                    stroke="transparent"
                    strokeWidth="18"
                    fill="none"
                  />
                  <path
                    d={d}
                    stroke={color}
                    strokeWidth={index ? 3.5 : 2}
                    fill="none"
                    markerEnd={
                      directed ? "url(#geArrow" + index + ")" : undefined
                    }
                  />
                  {weights && (
                    <g>
                      <rect
                        x={x - 6 - String(edge.weight).length * 4}
                        y={y - 10}
                        rx="6"
                        width={12 + String(edge.weight).length * 8}
                        height="20"
                        fill="#324661"
                      />
                      <text
                        x={x}
                        y={y + 4}
                        fill="white"
                        textAnchor="middle"
                        fontSize="13"
                      >
                        {edge.weight}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
            {nodes.map(({ id, x, y }) => {
              const active = frame?.active === id || selection?.node === id,
                visited = frame?.visited.includes(id);
              return (
                <g
                  key={id}
                  onPointerDown={(e) => interact(e, { node: id })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    erase({ node: id });
                  }}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={radius}
                    fill={active ? "#ffcf84" : visited ? "#99dbce" : "#2b4770"}
                    stroke={active ? "#e79b38" : "#80aff1"}
                    strokeWidth="2"
                  />
                  <text
                    x={x}
                    y={y + 5}
                    fill={active || visited ? "#152032" : "white"}
                    textAnchor="middle"
                    fontSize={id > 999 ? 12 : 15}
                    fontWeight="600"
                  >
                    {id}
                  </text>
                  {algorithm === "dijkstra" && frame?.distances.has(id) && (
                    <text
                      x={x}
                      y={y + 34}
                      fill="#e59436"
                      fontSize="13"
                      textAnchor="middle"
                    >
                      {Number(frame.distances.get(id).toPrecision(10))}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <div className="geZoom">
            <button title={t("缩小", "Zoom out")} onClick={() => zoom(0.8)}>
              <Minus />
            </button>
            <button onClick={() => setView(home)}>
              {Math.round(view.k * 100)}%
            </button>
            <button title={t("放大", "Zoom in")} onClick={() => zoom(1.25)}>
              <Plus />
            </button>
            <button title={t("适应画布", "Fit graph")} onClick={fit}>
              <Scan />
            </button>
          </div>
          {selectedEdge && (
            <form
              key={selectedEdge.id}
              className="geWeight"
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  !weight.trim() ||
                  !Number.isFinite(Number(weight)) ||
                  Math.abs(Number(weight)) > 1e9
                )
                  return;
                commit({
                  ...graph,
                  edges: edges.map((edge) =>
                    edge === selectedEdge
                      ? { ...edge, weight: Number(weight) }
                      : edge,
                  ),
                });
                setWeights(true);
              }}
            >
              <label>
                {selectedEdge.a}
                {directed ? " → " : " — "}
                {selectedEdge.b} · {t("边权", "Weight")}{" "}
                <input
                  type="number"
                  step="any"
                  min="-1000000000"
                  max="1000000000"
                  required
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") select(null);
                  }}
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                />
              </label>
              <button className="primary">{t("确定", "Apply")}</button>
              <button type="button" onClick={() => erase(selection)}>
                <Trash2 />
              </button>
            </form>
          )}
        </div>
      </div>
      <p>
        {selection?.node != null
          ? t(
              "选择终点以连边，Esc 取消。",
              "Choose a destination or press Esc.",
            )
          : help}
      </p>
      <div className="toolBar">
        <label>
          {t("算法", "Algorithm")}{" "}
          <select
            value={algorithm}
            onChange={(event) => {
              setAlgorithm(event.target.value);
              resetResult();
            }}
          >
            <option value="bfs">BFS</option>
            <option value="dfs">DFS</option>
            <option value="dijkstra">Dijkstra</option>
          </select>
        </label>
        <label>
          {t("起点", "Start")}{" "}
          <select
            value={byId.has(start) ? start : (nodes[0]?.id ?? "")}
            disabled={!nodes.length}
            onChange={(event) => {
              setStart(Number(event.target.value));
              resetResult();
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
          {t("运行", "Run")}
        </button>
        <button
          type="button"
          onClick={() =>
            download(
              new XMLSerializer().serializeToString(svg.current),
              "graph.svg",
              "image/svg+xml",
            )
          }
        >
          <Download /> SVG
        </button>
        <button type="button" onClick={exportPng}>
          <Download />
          {t("导出 PNG", "Export PNG")}
        </button>
        <button type="button" onClick={() => clear(true)}>
          <RotateCcw />
          {t("载入示例", "Load example")}
        </button>
        <button type="button" onClick={() => clear(false)}>
          {t("清空", "Clear")}
        </button>
      </div>
      {frame && (
        <div className="toolBar toolGraphSteps">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep(step - 1)}
          >
            {t("上一步", "Previous")}
          </button>
          <input
            type="range"
            min="0"
            max={steps.length - 1}
            value={step}
            onChange={(event) => setStep(Number(event.target.value))}
            aria-label={t("算法步骤", "Algorithm step")}
          />
          <button
            type="button"
            disabled={step === steps.length - 1}
            onClick={() => setStep(step + 1)}
          >
            {t("下一步", "Next")}
          </button>
          <output aria-live="polite">
            {step + 1}/{steps.length} · {frame.visited.join(" → ")}
          </output>
        </div>
      )}
      {error && (
        <p className="error" role="status">
          {error}
        </p>
      )}
    </section>
  );
}
