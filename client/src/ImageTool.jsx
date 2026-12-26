import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, RotateCw, Undo2 } from 'lucide-react'
import { download } from './tool-download'

const maximumPixels = 16_000_000
const modes = [
  ['pen', '画笔', 'Brush'],
  ['arrow', '箭头', 'Arrow'],
  ['box', '矩形', 'Rectangle'],
  ['text', '文字', 'Text'],
  ['crop', '裁剪', 'Crop'],
]

function newCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function bounds(a, b) {
  return {
    x: Math.floor(Math.min(a.x, b.x)),
    y: Math.floor(Math.min(a.y, b.y)),
    w: Math.ceil(Math.abs(a.x - b.x)),
    h: Math.ceil(Math.abs(a.y - b.y)),
  }
}

function paint(context, { mode, points, color, width, text }) {
  const start = points[0]
  const end = points.at(-1)
  context.save()
  context.strokeStyle = context.fillStyle = color
  context.lineWidth = width
  context.lineCap = context.lineJoin = 'round'
  context.beginPath()
  if (mode === 'pen') {
    if (points.length === 1) {
      context.arc(start.x, start.y, width / 2, 0, Math.PI * 2)
      context.fill()
    } else {
      context.moveTo(start.x, start.y)
      for (const point of points.slice(1)) context.lineTo(point.x, point.y)
      context.stroke()
    }
  } else if (mode === 'box') {
    const { x, y, w, h } = bounds(start, end)
    context.strokeRect(x, y, w, h)
  } else if (mode === 'arrow') {
    const angle = Math.atan2(end.y - start.y, end.x - start.x)
    const head = Math.min(
      Math.max(12, width * 3),
      Math.hypot(end.x - start.x, end.y - start.y) * 0.45,
    )
    context.moveTo(start.x, start.y)
    context.lineTo(end.x, end.y)
    context.lineTo(
      end.x - head * Math.cos(angle - 0.55),
      end.y - head * Math.sin(angle - 0.55),
    )
    context.moveTo(end.x, end.y)
    context.lineTo(
      end.x - head * Math.cos(angle + 0.55),
      end.y - head * Math.sin(angle + 0.55),
    )
    context.stroke()
  } else if (mode === 'text') {
    context.font = '600 ' + Math.max(14, width * 5) + 'px Segoe UI, sans-serif'
    context.textBaseline = 'top'
    context.fillText(text, start.x, start.y)
  }
  context.restore()
}

export default function ImageTool({ t }) {
  const [dimensions, setDimensions] = useState(null)
  const [mode, setMode] = useState('pen')
  const [color, setColor] = useState('#f44055')
  const [width, setWidth] = useState(4)
  const [text, setText] = useState('')
  const [crop, setCrop] = useState(null)
  const [undoCount, setUndoCount] = useState(0)
  const [status, setStatus] = useState('')
  const picker = useRef(null)
  const view = useRef(null)
  const image = useRef(null)
  const history = useRef([])
  const drag = useRef(null)
  const pending = useRef(0)
  const fileVersion = useRef(0)

  function redraw(selection = crop) {
    const canvas = view.current
    const base = image.current
    if (!canvas || !base) return
    if (canvas.width !== base.width || canvas.height !== base.height) {
      canvas.width = base.width
      canvas.height = base.height
    }
    const context = canvas.getContext('2d')
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.drawImage(base, 0, 0)
    if (drag.current && drag.current.mode !== 'crop')
      paint(context, drag.current)
    if (selection) {
      const { x, y, w, h } = selection
      context.fillStyle = '#141d3080'
      context.fillRect(0, 0, canvas.width, y)
      context.fillRect(0, y, x, h)
      context.fillRect(x + w, y, canvas.width - x - w, h)
      context.fillRect(0, y + h, canvas.width, canvas.height - y - h)
      context.strokeStyle = '#fff'
      context.lineWidth = Math.max(2, canvas.width / 500)
      context.setLineDash([canvas.width / 120, canvas.width / 145])
      context.strokeRect(x, y, w, h)
      context.setLineDash([])
    }
  }

  useEffect(() => {
    redraw(crop)
  }, [dimensions, crop])
  useEffect(() => () => cancelAnimationFrame(pending.current), [])

  function saveVersion(next) {
    history.current = [...history.current, image.current].slice(
      -Math.max(
        1,
        Math.min(
          8,
          Math.floor(
            (maximumPixels * 3) / (image.current.width * image.current.height),
          ),
        ),
      ),
    )
    setUndoCount(history.current.length)
    image.current = next
    setDimensions([next.width, next.height])
    setCrop(null)
  }

  function undo() {
    if (!history.current.length) return
    drag.current = null
    image.current = history.current.pop()
    setUndoCount(history.current.length)
    setDimensions([image.current.width, image.current.height])
    setCrop(null)
  }

  async function load(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const version = ++fileVersion.current
    try {
      const bitmap = new window.Image()
      bitmap.src = await readImage(file)
      await bitmap.decode()
      if (version !== fileVersion.current) return
      const factor = Math.min(
        1,
        8192 / Math.max(bitmap.naturalWidth, bitmap.naturalHeight),
        Math.sqrt(maximumPixels / (bitmap.naturalWidth * bitmap.naturalHeight)),
      )
      const canvas = newCanvas(
        Math.max(1, Math.floor(bitmap.naturalWidth * factor)),
        Math.max(1, Math.floor(bitmap.naturalHeight * factor)),
      )
      canvas
        .getContext('2d')
        .drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      image.current = canvas
      drag.current = null
      history.current = []
      setUndoCount(0)
      setCrop(null)
      setDimensions([canvas.width, canvas.height])
      setStatus(
        factor < 1 ? t('已缩小超大图片。', 'The large image was resized.') : '',
      )
    } catch {
      if (version === fileVersion.current)
        setStatus(t('无法读取此图片。', 'Could not read this image.'))
    }
  }

  function point(event) {
    const rect = view.current.getBoundingClientRect()
    return {
      x: Math.max(
        0,
        Math.min(
          view.current.width,
          ((event.clientX - rect.left) * view.current.width) / rect.width,
        ),
      ),
      y: Math.max(
        0,
        Math.min(
          view.current.height,
          ((event.clientY - rect.top) * view.current.height) / rect.height,
        ),
      ),
    }
  }

  function begin(event) {
    if (event.button !== 0 || !image.current) return
    if (mode === 'text' && !text.trim()) {
      setStatus(t('请先输入批注文字。', 'Enter annotation text first.'))
      return
    }
    const relativeWidth =
      (width * image.current.width) /
      Math.max(1, view.current.getBoundingClientRect().width)
    drag.current = {
      mode,
      points: [point(event)],
      color,
      width: relativeWidth,
      text,
    }
    setStatus('')
    if (crop) setCrop(null)
    event.currentTarget.setPointerCapture(event.pointerId)
    redraw(null)
  }

  function move(event) {
    const current = drag.current
    if (!current) return
    if (current.mode === 'pen') current.points.push(point(event))
    else current.points[1] = point(event)
    if (pending.current) return
    pending.current = requestAnimationFrame(() => {
      pending.current = 0
      if (drag.current !== current) return
      redraw(
        current.mode === 'crop'
          ? bounds(current.points[0], current.points.at(-1))
          : null,
      )
    })
  }

  function end(event) {
    const current = drag.current
    if (!current) return
    if (current.mode === 'pen') {
      const endPoint = point(event)
      const last = current.points.at(-1)
      if (endPoint.x !== last.x || endPoint.y !== last.y)
        current.points.push(endPoint)
    } else current.points[1] = point(event)
    drag.current = null
    if (current.mode === 'crop') {
      const selection = bounds(current.points[0], current.points.at(-1))
      selection.w = Math.min(selection.w, image.current.width - selection.x)
      selection.h = Math.min(selection.h, image.current.height - selection.y)
      if (selection.w < 1 || selection.h < 1) redraw(null)
      else setCrop(selection)
      return
    }
    const next = newCanvas(image.current.width, image.current.height)
    const context = next.getContext('2d')
    context.drawImage(image.current, 0, 0)
    paint(context, current)
    saveVersion(next)
  }

  function rotate() {
    const { width, height } = image.current
    const next = newCanvas(height, width)
    const context = next.getContext('2d')
    context.translate(height, 0)
    context.rotate(Math.PI / 2)
    context.drawImage(image.current, 0, 0)
    saveVersion(next)
  }

  function applyCrop() {
    if (!crop) return
    const { x, y, w, h } = crop
    const next = newCanvas(w, h)
    next.getContext('2d').drawImage(image.current, x, y, w, h, 0, 0, w, h)
    saveVersion(next)
  }

  function exportPng() {
    image.current.toBlob((blob) => {
      if (blob) download(blob, 'image.png')
      else setStatus(t('图片导出失败。', 'Could not export the image.'))
    }, 'image/png')
  }

  return (
    <section className="toolPanel">
      <div className="toolBar">
        <input
          hidden
          ref={picker}
          type="file"
          accept="image/*"
          onChange={load}
        />
        <button
          type="button"
          className={dimensions ? '' : 'primary'}
          onClick={() => picker.current.click()}
        >
          <FileUp />
          {t('打开图片', 'Open image')}
        </button>
        {dimensions && (
          <>
            <button type="button" disabled={!undoCount} onClick={undo}>
              <Undo2 />
              {t('撤销', 'Undo')}
            </button>
            <button type="button" onClick={rotate}>
              <RotateCw />
              {t('顺时针旋转 90°', 'Rotate 90° clockwise')}
            </button>
            <button type="button" onClick={exportPng}>
              <Download />
              {t('导出 PNG', 'Export PNG')}
            </button>
            <small>
              {dimensions[0]} × {dimensions[1]} px
            </small>
          </>
        )}
      </div>
      {status && <p role="status">{status}</p>}
      {dimensions && (
        <>
          <div className="toolBar toolImageModes">
            {modes.map(([id, zh, en]) => (
              <button
                key={id}
                type="button"
                className={mode === id ? 'on' : ''}
                aria-pressed={mode === id}
                onClick={() => {
                  setMode(id)
                  setCrop(null)
                }}
              >
                {t(zh, en)}
              </button>
            ))}
            {mode !== 'crop' && (
              <>
                <label>
                  {t('颜色', 'Color')}
                  <input
                    type="color"
                    value={color}
                    onChange={(event) => setColor(event.target.value)}
                  />
                </label>
                <label>
                  {mode === 'text'
                    ? t('字大小', 'Text size')
                    : t('线宽', 'Width')}
                  <input
                    type="range"
                    min="1"
                    max="14"
                    value={width}
                    onChange={(event) => setWidth(Number(event.target.value))}
                  />
                </label>
              </>
            )}
            {mode === 'text' && (
              <input
                value={text}
                onChange={(event) => setText(event.target.value)}
                aria-label={t('批注文字', 'Annotation text')}
                placeholder={t(
                  '输入批注后点击图片',
                  'Type, then click the image',
                )}
              />
            )}
            {mode === 'crop' && (
              <button
                type="button"
                disabled={!crop}
                className="primary"
                onClick={applyCrop}
              >
                {t('应用裁剪', 'Apply crop')}
              </button>
            )}
          </div>
          {mode === 'crop' && (
            <p>{t('拖动选取裁剪区域。', 'Drag to select a crop area.')}</p>
          )}
          <div className="toolImageStage">
            <canvas
              ref={view}
              aria-label={t('图片编辑画布', 'Image editing canvas')}
              onPointerDown={begin}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={() => {
                drag.current = null
                redraw()
              }}
            />
          </div>
        </>
      )}
      {!dimensions && (
        <p>
          {t(
            '打开一张本地图片以开始编辑。',
            'Open an image from your device to start editing.',
          )}
        </p>
      )}
    </section>
  )
}
