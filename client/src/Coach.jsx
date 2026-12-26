import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  ChevronLeft,
  Copy,
  History,
  Paperclip,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import './coach.css'

const STORAGE = 'atlas-coach-conversations-v1'
const PROVIDER = 'atlas-coach-provider'
const MODES = {
  coach: ['解题教练', 'Problem coach'],
  difficulty: ['难度估计', 'Difficulty estimate'],
  review: ['题解审阅', 'Editorial review'],
  draft: ['题解草稿', 'Editorial draft'],
}
const KINDS = {
  statement: ['题面', 'Statement'],
  editorial: ['题解', 'Editorial'],
  code: ['代码', 'Code'],
  notes: ['笔记', 'Notes'],
}
const HINTS = {
  observe: ['给观察方向', 'Suggest an observation'],
  nudge: ['补一条关系', 'Give a nudge'],
  explain: ['讲清这一步', 'Explain this step'],
  full: ['完整解法', 'Full solution'],
}
const HINT_ORDER = Object.keys(HINTS)
const DEFAULT_MESSAGE = {
  review: [
    '按洛谷主题库题解规范审阅这份题解。',
    'Review this editorial against the Luogu guidelines.',
  ],
  draft: [
    '将已有材料整理为题解草稿。',
    'Organize this material into a draft editorial.',
  ],
  difficulty: [
    '估计这道题的难度，请包含置信度。',
    'Estimate this problem’s difficulty and include your confidence.',
  ],
}
const uid = () =>
  globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`
const titleOf = (text) => text.trim().split('\n')[0].slice(0, 64)

function readLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

function newSession(seed, t) {
  const mode = Object.hasOwn(MODES, seed.mode) ? seed.mode : 'coach'
  const kind = mode === 'review' || mode === 'draft' ? 'editorial' : 'statement'
  const attachments = seed.text
    ? { [kind]: { text: seed.text, include: true } }
    : {}
  return {
    id: uid(),
    mode,
    hint: 'observe',
    draft:
      DEFAULT_MESSAGE[mode] && (attachments[kind] || seed.missing)
        ? t(...DEFAULT_MESSAGE[mode])
        : '',
    title: seed.title || '',
    created: Date.now(),
    updated: Date.now(),
    turns: [],
    attachments,
    includeHistory: true,
    excludedHistory: [],
    missing: Boolean(seed.missing),
  }
}

function markdown(text) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex]}
      components={{
        a: ({ node, ...props }) => (
          <a {...props} target="_blank" rel="noopener noreferrer" />
        ),
        img: ({ alt }) => (alt ? <span>{alt}</span> : null),
      }}
    >
      {text}
    </ReactMarkdown>
  )
}

function reviewPatches(text, original) {
  const fence = /(?:^|\n)```atlas-review\s*\n([\s\S]*?)\n```\s*$/.exec(text)
  if (!fence) return { text, patches: [] }
  try {
    const items = JSON.parse(fence[1])
    if (!Array.isArray(items)) return { text, patches: [] }
    return {
      text: text.slice(0, fence.index),
      patches: items
        .slice(0, 30)
        .filter(
          (item) =>
            item &&
            typeof item.before === 'string' &&
            item.before.trim() &&
            typeof item.after === 'string' &&
            typeof item.reason === 'string' &&
            original.includes(item.before),
        ),
    }
  } catch {
    return { text, patches: [] }
  }
}

function Answer({ result, original, t, copy, copied, id }) {
  const review =
    result.mode === 'review' ? reviewPatches(result.text, original) : null
  const [picked, setPicked] = useState([])
  const [patchNote, setPatchNote] = useState('')
  const patches = review?.patches || []
  function copySelection() {
    const selected = picked
      .map((index) => {
        const { before, after } = patches[index]
        return {
          from: original.indexOf(before),
          length: before.length,
          after,
          unique: original.indexOf(before) === original.lastIndexOf(before),
        }
      })
      .sort((a, b) => b.from - a.from)
    if (
      selected.some(
        (edit, index) =>
          !edit.unique ||
          (index && edit.from + edit.length > selected[index - 1].from),
      )
    ) {
      setPatchNote(
        t(
          '所选改动重叠，或原文片段有多处匹配。请取消这些项。',
          'Selected edits overlap or match more than once. Deselect those edits.',
        ),
      )
      return
    }
    setPatchNote('')
    const revised = selected.reduce(
      (text, edit) =>
        text.slice(0, edit.from) +
        edit.after +
        text.slice(edit.from + edit.length),
      original,
    )
    copy(revised, `${id}-revised`)
  }
  return (
    <>
      <div className="coach-markdown">
        {markdown(review?.text ?? result.text)}
      </div>
      {patches.length > 0 && (
        <div className="coach-card coach-diff">
          <strong>{t('逐条核对修改', 'Review suggested edits')}</strong>
          {patches.map((item, index) => (
            <div key={index} className="coach-patch">
              <label>
                <input
                  type="checkbox"
                  checked={picked.includes(index)}
                  onChange={(event) => {
                    setPatchNote('')
                    setPicked(
                      event.target.checked
                        ? [...picked, index]
                        : picked.filter((value) => value !== index),
                    )
                  }}
                />
                {item.reason}
              </label>
              <div className="coach-diff-grid">
                <div>
                  <small>{t('原文', 'Original')}</small>
                  <pre className="coach-removed">{item.before}</pre>
                </div>
                <div>
                  <small>{t('建议', 'Suggested')}</small>
                  <pre className="coach-added">
                    {item.after || t('删除该片段', 'Delete this excerpt')}
                  </pre>
                </div>
              </div>
            </div>
          ))}
          <button disabled={!picked.length} onClick={copySelection}>
            {copied === `${id}-revised` ? <Check /> : <Copy />}
            {copied === `${id}-revised`
              ? t('已复制', 'Copied')
              : t('复制应用所选修改后的全文', 'Copy text with selected edits')}
          </button>
          {patchNote && <p role="status">{patchNote}</p>}
        </div>
      )}
      {result.notice && (
        <div className="coach-card">
          <p>{result.notice}</p>
          {result.references?.map((ref) => (
            <a
              key={ref.url}
              href={ref.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {ref.title}
            </a>
          ))}
        </div>
      )}
      <button
        className="coach-copy"
        onClick={() => copy(review?.text ?? result.text, id)}
      >
        {copied === id ? <Check /> : <Copy />}
        {copied === id ? t('已复制', 'Copied') : t('复制回复', 'Copy reply')}
      </button>
    </>
  )
}

export default function Coach({ seed, close, t, api }) {
  const [view, setView] = useState(() => {
    const saved = readLocal(STORAGE, [])
    const sessions = Array.isArray(saved) ? saved : []
    const active =
      seed.mode === 'coach' && !seed.text && !seed.title ? sessions[0] : null
    if (active) return { sessions, active: active.id }
    const session = newSession(seed, t)
    return { sessions: [session, ...sessions], active: session.id }
  })
  const [status, setStatus] = useState(null)
  const [selection, selectProvider] = useState(() => readLocal(PROVIDER, ''))
  const [model, setModel] = useState('')
  const [sidebar, setSidebar] = useState(true)
  const [panel, setPanel] = useState(seed.settings ? 'settings' : '')
  const [key, setKey] = useState('')
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [storageError, setStorageError] = useState(false)
  const [copied, setCopied] = useState('')
  const [deleteId, setDeleteId] = useState('')
  const copyTimer = useRef()
  const end = useRef()
  const dialog = useRef()
  const composer = useRef()
  const previewHeading = useRef()
  const session = view.sessions.find((item) => item.id === view.active)
  const providers =
    status?.providers.filter(
      (item) => session.mode !== 'difficulty' || item.kind === 'api',
    ) || []
  const selected = providers.find((item) => item.id === selection)
  const provider = selected?.configured
    ? selected
    : providers.find((item) => item.configured && item.kind === 'api') ||
      providers.find((item) => item.configured) ||
      selected ||
      providers.find((item) => item.id === 'gemini')
  const [configProvider, setConfigProvider] = useState('')
  const config =
    providers.find((item) => item.id === configProvider) || provider
  const allowEditorial = session.mode !== 'coach' || session.hint === 'full'
  const nextHint =
    session.hint === 'observe'
      ? 'nudge'
      : session.hint === 'nudge'
        ? 'explain'
        : null
  const canShowTurn = (turn) =>
    session.mode !== 'coach' ||
    HINT_ORDER.indexOf(turn.hint) <= HINT_ORDER.indexOf(session.hint)
  const historyCandidates = session.turns.filter(canShowTurn)
  const history = session.includeHistory
    ? historyCandidates
        .filter((turn) => !session.excludedHistory.includes(turn.id))
        .slice(-6)
        .flatMap((turn) => [
          { role: 'user', content: turn.question },
          { role: 'assistant', content: turn.result.text },
        ])
    : []
  const context = Object.keys(KINDS)
    .filter(
      (kind) =>
        (kind !== 'editorial' || allowEditorial) &&
        session.attachments[kind]?.include &&
        session.attachments[kind]?.text.trim(),
    )
    .map((kind) => ({ kind, text: session.attachments[kind].text }))

  useEffect(() => {
    try {
      if (!window.__atlasSmoke)
        localStorage.setItem(STORAGE, JSON.stringify(view.sessions))
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }, [view.sessions])
  useEffect(() => {
    let active = true
    api('coach/status')
      .then((result) => {
        if (active) setStatus(result)
      })
      .catch((reason) => {
        if (active) setError(reason.message)
      })
    return () => {
      active = false
      clearTimeout(copyTimer.current)
    }
  }, [api])
  useEffect(() => {
    const previousFocus = document.activeElement
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [])
  useEffect(() => {
    if (preview) previewHeading.current?.focus()
    else composer.current?.focus()
  }, [preview, session.id])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [session.id, session.turns.length])
  useEffect(() => {
    function dismissPanel(event) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      if (busy) return
      if (deleteId) setDeleteId('')
      else if (preview) setPreview(null)
      else if (panel) setPanel('')
    }
    document.addEventListener('keydown', dismissPanel, true)
    return () => document.removeEventListener('keydown', dismissPanel, true)
  }, [busy, deleteId, panel, preview])

  function containFocus(event) {
    if (event.key !== 'Tab') return
    const controls = [
      ...dialog.current.querySelectorAll(
        'button, input, select, textarea, a[href], summary',
      ),
    ].filter((el) => !el.disabled && el.getClientRects().length)
    if (!controls.length) return
    const edge = event.shiftKey ? controls[0] : controls.at(-1)
    if (event.target === edge) {
      event.preventDefault()
      const opposite = event.shiftKey ? controls.at(-1) : controls[0]
      opposite.focus()
    }
  }

  function edit(update) {
    setView((current) => ({
      ...current,
      sessions: current.sessions.map((item) =>
        item.id === session.id ? { ...item, ...update } : item,
      ),
    }))
  }

  function open(id, newItem) {
    setError('')
    setDeleteId('')
    setPanel('')
    setView((current) => ({
      active: id,
      sessions: newItem
        ? [newItem, ...current.sessions]
        : [
            ...current.sessions.filter((item) => item.id === id),
            ...current.sessions.filter((item) => item.id !== id),
          ],
    }))
  }

  function start(mode = 'coach') {
    if (
      session.mode === mode &&
      !session.title &&
      !session.draft &&
      !Object.keys(session.attachments).length &&
      !session.turns.length
    )
      return
    const item = newSession({ mode }, t)
    open(item.id, item)
  }

  function remove() {
    setView((current) => {
      const remaining = current.sessions.filter((item) => item.id !== deleteId)
      if (!remaining.length) remaining.push(newSession({ mode: 'coach' }, t))
      return {
        sessions: remaining,
        active: current.active === deleteId ? remaining[0].id : current.active,
      }
    })
    setDeleteId('')
    setPanel('')
  }

  async function localAction(action, task) {
    if (busy) return
    setBusy(action)
    setError('')
    try {
      await task()
    } catch (reason) {
      setError(reason.message || String(reason))
    } finally {
      setBusy('')
    }
  }

  function choose(id) {
    selectProvider(id)
    setConfigProvider(id)
    setModel('')
    try {
      localStorage.setItem(PROVIDER, JSON.stringify(id))
    } catch {}
  }

  function credentials(value) {
    localAction('credentials', async () => {
      await api('coach/credentials', { provider: config.id, api_key: value })
      setKey('')
      setStatus(await api('coach/status'))
      choose(config.id)
    })
  }

  function prepare(question = session.draft) {
    if (!provider?.configured || !question.trim()) return
    localAction('prepare', async () => {
      const response = await api('coach/prepare', {
        provider: provider.id,
        mode: session.mode,
        text: question,
        model,
        context,
        history,
        ...(session.mode === 'coach' ? { hint: session.hint } : {}),
      })
      setPreview(response)
    })
  }

  function confirm() {
    const request = preview
    localAction('run', async () => {
      setPreview(null)
      const result = await api('coach/run', {
        token: request.token,
        confirm: true,
      })
      const original =
        request.context.find((item) => item.kind === 'editorial')?.text ||
        request.text
      const turn = {
        id: uid(),
        question: request.text,
        hint: request.hint,
        result,
        original: request.mode === 'review' ? original : '',
      }
      edit({
        draft: '',
        title: session.title || titleOf(request.text),
        turns: [...session.turns, turn],
        updated: Date.now(),
      })
    })
  }

  async function copy(text, id) {
    setError('')
    try {
      if (!navigator.clipboard?.writeText) throw new Error()
      await navigator.clipboard.writeText(text)
    } catch {
      const field = document.createElement('textarea')
      field.value = text
      field.style.cssText = 'position:fixed;left:-10000px;top:0'
      document.body.append(field)
      field.select()
      try {
        if (!document.execCommand('copy')) throw new Error()
      } catch {
        setError(
          t(
            '无法写入剪贴板，请选中文本并手动复制。',
            'Clipboard unavailable. Select the text to copy it manually.',
          ),
        )
        return
      } finally {
        field.remove()
      }
    }
    clearTimeout(copyTimer.current)
    setCopied(id)
    copyTimer.current = setTimeout(() => setCopied(''), 2500)
  }

  function attachment(kind, change) {
    edit({
      attachments: {
        ...session.attachments,
        [kind]: { ...session.attachments[kind], ...change },
      },
    })
  }

  const historyList = (
    <div className="coach-history-toggles">
      <label>
        <input
          type="checkbox"
          checked={session.includeHistory}
          onChange={(event) => edit({ includeHistory: event.target.checked })}
        />
        {t('附加最近问答', 'Include recent conversation')}
      </label>
      <small>
        {t(
          '最多随请求附上六轮。',
          'Up to six turns are sent with the request.',
        )}
      </small>
      {session.includeHistory && historyCandidates.length > 0 && (
        <details>
          <summary>{t('选择历史轮次', 'Choose conversation turns')}</summary>
          {historyCandidates.map((turn) => (
            <label key={turn.id}>
              <input
                type="checkbox"
                checked={!session.excludedHistory.includes(turn.id)}
                onChange={(event) =>
                  edit({
                    excludedHistory: event.target.checked
                      ? session.excludedHistory.filter((id) => id !== turn.id)
                      : [...session.excludedHistory, turn.id],
                  })
                }
              />
              {titleOf(turn.question)}
            </label>
          ))}
        </details>
      )}
    </div>
  )

  return (
    <div className="overlay coach-overlay">
      <section
        className="coach-shell"
        ref={dialog}
        onKeyDown={containFocus}
        role="dialog"
        aria-modal="true"
        aria-label="AI Coach"
      >
        <header className="coach-header">
          <button
            title={t('会话历史', 'Conversation history')}
            aria-expanded={sidebar}
            onClick={() => setSidebar(!sidebar)}
          >
            <History />
          </button>
          <h2>
            <Sparkles /> AI Coach
          </h2>
          <span className="coach-provider" title={provider?.label}>
            {provider?.configured && provider.label}
          </span>
          <button
            title={t('模型和密钥设置', 'Model and API key settings')}
            disabled={Boolean(busy) || Boolean(preview)}
            aria-expanded={panel === 'settings'}
            onClick={() => setPanel(panel === 'settings' ? '' : 'settings')}
          >
            <Settings />
          </button>
          <button
            title={t('关闭教练', 'Close coach')}
            disabled={Boolean(busy)}
            onClick={close}
          >
            <X />
          </button>
        </header>
        <div className={`coach-body${sidebar ? ' coach-with-history' : ''}`}>
          {sidebar && (
            <section
              className="coach-history"
              aria-label={t('本机会话', 'Local conversations')}
            >
              <button
                className="coach-new"
                disabled={Boolean(busy) || Boolean(preview)}
                onClick={() => start()}
              >
                <Plus />
                {t('新会话', 'New conversation')}
              </button>
              {view.sessions.map((item) => (
                <div
                  key={item.id}
                  className={`coach-session${item.id === session.id ? ' active' : ''}`}
                >
                  <button
                    disabled={Boolean(busy) || Boolean(preview)}
                    onClick={() => open(item.id)}
                    title={item.title || t(...MODES[item.mode])}
                  >
                    {item.title ||
                      titleOf(item.draft) ||
                      t(...MODES[item.mode])}
                  </button>
                  <button
                    className="coach-delete"
                    title={t('删除会话', 'Delete conversation')}
                    disabled={Boolean(busy) || Boolean(preview)}
                    onClick={() => setDeleteId(item.id)}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </section>
          )}
          <div className="coach-main">
            {deleteId && (
              <div className="coach-banner" role="alert">
                {t(
                  '删除此会话及其本地历史？',
                  'Delete this conversation and its local history?',
                )}
                <button onClick={() => setDeleteId('')}>
                  {t('取消', 'Cancel')}
                </button>
                <button onClick={remove}>{t('删除', 'Delete')}</button>
              </div>
            )}
            {error && (
              <div className="coach-banner" role="alert">
                {error}
                <button
                  onClick={() => setError('')}
                  aria-label={t('关闭提示', 'Dismiss')}
                >
                  <X />
                </button>
              </div>
            )}
            {storageError && (
              <div className="coach-banner" role="alert">
                {t(
                  '无法保存会话到本机，关闭可能丢失改动。',
                  'Could not save this conversation locally. Closing may lose changes.',
                )}
              </div>
            )}
            {preview ? (
              <div className="coach-preview coach-scroll">
                <h3 tabIndex={-1} ref={previewHeading}>
                  {t('发送预览', 'Request preview')}
                </h3>
                <p>
                  {t(
                    '确认后会将下列内容发给所选服务，可能产生费用。',
                    'Confirmation sends the content below to the selected service. Charges may apply.',
                  )}
                </p>
                <small>
                  {
                    providers.find((item) => item.id === preview.provider)
                      ?.label
                  }{' '}
                  · {preview.model || t('默认模型', 'Default model')}
                  {preview.hint && ` · ${t(...HINTS[preview.hint])}`}
                </small>
                <div className="coach-card">
                  <strong>{t('本轮要求', 'Your message')}</strong>
                  <pre>{preview.text}</pre>
                </div>
                {preview.context.map((item) => (
                  <details className="coach-card" open key={item.kind}>
                    <summary>{t(...KINDS[item.kind])}</summary>
                    <pre>{item.text}</pre>
                  </details>
                ))}
                {preview.history.length > 0 && (
                  <details className="coach-card" open>
                    <summary>
                      {t('此次附带的问答', 'Conversation turns included')} ·{' '}
                      {preview.history.length / 2}
                    </summary>
                    {preview.history.map((item, index) => (
                      <div key={index}>
                        <small>
                          {item.role === 'user' ? t('你', 'You') : 'AI Coach'}
                        </small>
                        <pre>{item.content}</pre>
                      </div>
                    ))}
                  </details>
                )}
                <div className="coach-preview-actions">
                  <button onClick={() => setPreview(null)}>
                    <ChevronLeft />
                    {t('继续编辑', 'Keep editing')}
                  </button>
                  <button className="primary" onClick={confirm}>
                    <ArrowUp />
                    {t('确认发送', 'Confirm send')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div
                  className="coach-scroll"
                  aria-label={t('对话', 'Conversation')}
                >
                  {!session.turns.length && (
                    <div className="coach-empty">
                      <Sparkles />
                      <h3>{session.title || t(...MODES[session.mode])}</h3>
                      <p>
                        {session.missing
                          ? t(
                              '本机题库没有这道题的题面。可以从「附加资料」手动粘贴。',
                              'The statement is missing from the local bank. Paste it under “Attachments.”',
                            )
                          : session.mode === 'difficulty'
                            ? t(
                                '附上题面和数据范围，可以选择附上题解。',
                                'Attach the statement and constraints. An editorial is optional.',
                              )
                            : session.mode === 'coach'
                              ? t(
                                  '告诉我你已确认的推导，以及现在卡在哪一步。',
                                  'Share the reasoning you have confirmed and where you are stuck.',
                                )
                              : t(
                                  '附上需要处理的题解或已有构思。',
                                  'Attach the editorial or your existing ideas.',
                                )}
                      </p>
                    </div>
                  )}
                  {session.turns.map((turn) => (
                    <div className="coach-turn" key={turn.id}>
                      <div className="coach-question">
                        <small>{t('你', 'You')}</small>
                        <p>{turn.question}</p>
                      </div>
                      <div className="coach-reply">
                        <small>
                          <Sparkles />
                          AI Coach
                          {turn.result.model && ` · ${turn.result.model}`}
                        </small>
                        {!canShowTurn(turn) ? (
                          <details className="coach-card">
                            <summary>
                              {t(
                                '包含超出当前提示范围的内容',
                                'Contains spoilers beyond the current hint scope',
                              )}
                            </summary>
                            <Answer
                              id={turn.id}
                              result={turn.result}
                              original={turn.original}
                              t={t}
                              copy={copy}
                              copied={copied}
                            />
                          </details>
                        ) : (
                          <Answer
                            id={turn.id}
                            result={turn.result}
                            original={turn.original}
                            t={t}
                            copy={copy}
                            copied={copied}
                          />
                        )}
                      </div>
                    </div>
                  ))}
                  {busy === 'run' && (
                    <p className="coach-working" role="status">
                      {t('正在等待模型回复…', 'Waiting for the model…')}
                    </p>
                  )}
                  {session.mode === 'coach' &&
                    nextHint &&
                    session.turns.at(-1)?.hint === session.hint &&
                    !busy && (
                      <button
                        className="coach-next-hint"
                        type="button"
                        onClick={() => {
                          edit({
                            hint: nextHint,
                            draft:
                              session.draft ||
                              t(
                                '我还卡在这里，请再给一点提示。',
                                'I’m still stuck here. Please give me another hint.',
                              ),
                          })
                          composer.current?.focus()
                        }}
                      >
                        {t(...HINTS[nextHint])}
                      </button>
                    )}
                  <div ref={end} />
                </div>
                {panel === 'settings' && (
                  <div className="coach-panel">
                    <div className="coach-fields">
                      <label>
                        {t('服务', 'Provider')}
                        <select
                          value={config?.id || ''}
                          disabled={Boolean(busy)}
                          onChange={(event) => {
                            setConfigProvider(event.target.value)
                            setKey('')
                            if (
                              providers.find(
                                (item) => item.id === event.target.value,
                              )?.configured
                            )
                              choose(event.target.value)
                          }}
                        >
                          {providers.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                              {item.configured
                                ? ''
                                : t(' · 未配置', ' · Not configured')}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {t('模型 ID', 'Model ID')}
                        <input
                          value={model}
                          disabled={
                            Boolean(busy) || config?.id !== provider?.id
                          }
                          onChange={(event) => setModel(event.target.value)}
                          placeholder={
                            provider?.default_model ||
                            t('默认模型', 'Default model')
                          }
                        />
                      </label>
                    </div>
                    {config?.reason && <small>{config.reason}</small>}
                    {config?.inherited_key && (
                      <small>
                        {t(
                          '使用现有 Atlas Gemini 配置。',
                          'Using your existing Atlas Gemini configuration.',
                        )}
                      </small>
                    )}
                    {config?.kind === 'api' && config.can_save_key && (
                      <form
                        className="coach-key"
                        onSubmit={(event) => {
                          event.preventDefault()
                          credentials(key)
                        }}
                      >
                        <input
                          aria-label="API Key"
                          type="password"
                          autoComplete="off"
                          disabled={Boolean(busy)}
                          value={key}
                          onChange={(event) => setKey(event.target.value)}
                          placeholder="API Key"
                        />
                        <button disabled={!key || Boolean(busy)}>
                          {t('加密保存', 'Save encrypted')}
                        </button>
                        {config.local_key && (
                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => credentials(null)}
                          >
                            {t('移除教练密钥', 'Remove coach key')}
                          </button>
                        )}
                      </form>
                    )}
                  </div>
                )}
                {panel === 'context' && (
                  <fieldset className="coach-panel" disabled={Boolean(busy)}>
                    <legend>{t('附加资料', 'Attachments')}</legend>
                    {Object.keys(KINDS).map((kind) => (
                      <details
                        className="coach-attachment"
                        key={kind}
                        open={
                          session.attachments[kind]?.include &&
                          (kind !== 'editorial' || allowEditorial)
                        }
                      >
                        <summary>
                          {t(...KINDS[kind])}
                          {session.attachments[kind]?.text &&
                            (session.attachments[kind]?.include &&
                            (kind !== 'editorial' || allowEditorial)
                              ? t(' · 已附加', ' · Included')
                              : t(' · 未附加', ' · Excluded'))}
                        </summary>
                        {kind === 'editorial' && !allowEditorial ? (
                          <small>
                            {t(
                              '切到完整解法后可附题解。',
                              'Editorials can be attached in full-solution mode.',
                            )}
                          </small>
                        ) : (
                          <>
                            <label>
                              <input
                                type="checkbox"
                                checked={Boolean(
                                  session.attachments[kind]?.include,
                                )}
                                onChange={(event) =>
                                  attachment(kind, {
                                    include: event.target.checked,
                                  })
                                }
                              />
                              {t('随请求附加', 'Include with request')}
                            </label>
                            <textarea
                              rows={3}
                              value={session.attachments[kind]?.text || ''}
                              aria-label={t(...KINDS[kind])}
                              onChange={(event) =>
                                attachment(kind, {
                                  text: event.target.value,
                                  include:
                                    session.attachments[kind]?.include ?? true,
                                })
                              }
                            />
                          </>
                        )}
                      </details>
                    ))}
                    {historyList}
                  </fieldset>
                )}
                <form
                  className="coach-compose"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (!busy) prepare()
                  }}
                >
                  <div className="coach-fields">
                    <select
                      aria-label={t('模式', 'Mode')}
                      disabled={Boolean(busy)}
                      value={session.mode}
                      onChange={(event) => {
                        const mode = event.target.value
                        if (session.turns.length) start(mode)
                        else {
                          const oldDefault = DEFAULT_MESSAGE[session.mode]
                          const nextDefault = DEFAULT_MESSAGE[mode]
                          const draft =
                            oldDefault && session.draft === t(...oldDefault)
                              ? nextDefault
                                ? t(...nextDefault)
                                : ''
                              : session.draft
                          edit({ mode, draft })
                        }
                        setModel('')
                      }}
                    >
                      {Object.entries(MODES).map(([id, name]) => (
                        <option key={id} value={id}>
                          {t(...name)}
                        </option>
                      ))}
                    </select>
                    {session.mode === 'coach' && (
                      <select
                        aria-label={t('提示范围', 'Hint scope')}
                        disabled={Boolean(busy)}
                        value={session.hint}
                        onChange={(event) => edit({ hint: event.target.value })}
                      >
                        {Object.entries(HINTS).map(([id, name]) => (
                          <option key={id} value={id}>
                            {t(...name)}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      aria-expanded={panel === 'context'}
                      onClick={() =>
                        setPanel(panel === 'context' ? '' : 'context')
                      }
                    >
                      <Paperclip />
                      {t('附加资料', 'Attachments')}
                      {context.length + history.length / 2 > 0 && (
                        <span>{context.length + history.length / 2}</span>
                      )}
                    </button>
                  </div>
                  <textarea
                    ref={composer}
                    aria-label={t('本轮要求', 'Your message')}
                    value={session.draft}
                    disabled={Boolean(busy)}
                    placeholder={t(
                      '输入你的问题或下一步推导',
                      'Write a question or describe your next step',
                    )}
                    onChange={(event) => edit({ draft: event.target.value })}
                  />
                  <div className="coach-compose-actions">
                    {status && !provider?.configured && (
                      <button
                        type="button"
                        onClick={() => setPanel('settings')}
                      >
                        {t('配置模型服务', 'Configure a provider')}
                      </button>
                    )}
                    <button
                      className="primary"
                      disabled={
                        !provider?.configured ||
                        !session.draft.trim() ||
                        Boolean(busy)
                      }
                    >
                      <ArrowUp />
                      {busy === 'prepare'
                        ? t('正在准备…', 'Preparing…')
                        : t('预览发送', 'Preview request')}
                    </button>
                  </div>
                </form>
              </>
            )}
            <span className="coach-sr" role="status">
              {copied && t('已复制到剪贴板', 'Copied to the clipboard')}
            </span>
          </div>
        </div>
      </section>
    </div>
  )
}
