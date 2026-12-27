import { topic, matchesTopic, bankTag } from './topics'
const DocumentPreview = React.lazy(() => import('./DocumentPreview'))
const Tools = React.lazy(() => import('./Tools'))
import { usePlugins } from './usePlugins'
import { Package, Pin, Wrench } from 'lucide-react'
const Coach = React.lazy(() => import('./Coach'))
const Market = React.lazy(() => import('./Market'))
import { Background, PreferencesPanel, notify } from './Resident'
import { luoguError } from './errors'
import levels from '../../luogu.json'
import React, { useEffect as effect, useState as state, useRef } from 'react'
import { createRoot } from 'react-dom/client'
function go(section, options = {}) {
  location.hash = '/' + section + '?' + new URLSearchParams(options)
}
function useRoute() {
  const [url, set] = state(window.location.hash)
  effect(() => {
    function changed() {
      set(location.hash)
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  const [route, query] = url.slice(2).split('?')
  return { path: route || 'dashboard', params: new URLSearchParams(query) }
}
function Sparkline({ values, color }) {
  const v = values.filter(Number.isFinite).slice(-40)
  if (v.length < 2) return null
  const lo = Math.min(...v),
    range = Math.max(1, Math.max(...v) - lo)
  return (
    <svg width="132" height="44" aria-label="CF Rating">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        points={v
          .map((y, i) =>
            [2 + (128 * i) / (v.length - 1), 40 - (36 * (y - lo)) / range].join(
              ',',
            ),
          )
          .join(' ')}
      />
    </svg>
  )
}
import {
  House,
  CalendarDays,
  Timer,
  ListChecks,
  BookOpen,
  Library,
  Network,
  NotebookPen,
  History,
  ChartNoAxesCombined,
  Brain,
  Settings,
  Sun,
  Moon,
  PanelLeft,
  Search,
  ArrowRight,
  ArrowUpRight,
  RefreshCw,
  Plus,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  X,
  Check,
  Trash2,
  Play,
  Pause,
  RotateCcw,
  Globe,
  Target,
  PenLine,
  Clock,
  Activity,
  Folder,
  Download,
} from 'lucide-react'
import './desktop.css'
import { OjTotals, OjReport } from './OjReport'
import Tree from './Tree'
import mark from './mark.svg'
import es from './es.json'
let language = 'zh'
let en = false,
  zone
const t = (a, b) => (language === 'es' && typeof b === 'string' && Object.hasOwn(es, b) ? es[b] : en ? b : a),
  now = () => Math.floor(Date.now() / 1000)
const fmt = (
  s,
  opt = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
) =>
  new Date(s * 1000).toLocaleString(t('zh-CN', 'en-GB'), {
    timeZone: zone,
    ...opt,
  })
const day = (s) =>
  new Date(s * 1000).toLocaleDateString('sv-SE', { timeZone: zone })
function timeInZone(v) {
  let target = Date.parse(v + 'Z') / 1000,
    s = target
  for (let i = 0; i < 3; i++)
    s +=
      target -
      Date.parse(
        day(s) +
          'T' +
          fmt(s, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) +
          'Z',
      ) /
        1000
  return s
}
const safe = (u) => (/^https?:\/\//i.test(u || '') ? u : undefined)
async function api(route, payload = null) {
  try {
    return await window.__TAURI__.core.invoke('query', { route, payload })
  } catch (reason) {
    throw new Error(
      reason === 'conflict'
        ? t(
            '计划已在别处更新，请核对后重试',
            'Plan updated elsewhere. Please retry.',
          )
        : String(reason),
    )
  }
}
function useData(url, rev = 0) {
  const [value, set] = state(null)
  effect(() => {
    let on = true
    set(null)
    api(url)
      .then((v) => on && set(v))
      .catch((e) => on && set({ failed: e.message }))
    return () => (on = false)
  }, [url, rev])
  return value
}
const difficulty = (p) =>
  p.source === 'Luogu' ? levels[p.difficulty] || '—' : p.difficulty || '—'
function Mountain() {
  return (
    <svg className="art" viewBox="0 0 400 240" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="fade">
          <stop stopColor="currentColor" stopOpacity="0" />
          <stop offset=".7" stopColor="currentColor" />
        </linearGradient>
      </defs>
      {Array.from({ length: 28 }, (_, i) => (
        <path
          key={i}
          stroke="url(#fade)"
          opacity={0.8 - i * 0.02}
          d={
            'M0 ' +
            (180 + i * 3) +
            ' Q55 ' +
            (100 + i * 4) +
            ' 122 ' +
            (146 + i * 3) +
            ' T246 ' +
            (75 + 5 * i) +
            ' Q272 ' +
            (26 + i * 7) +
            ' 307 ' +
            (83 + i * 5) +
            ' T412 ' +
            (99 + 4 * i)
          }
        />
      ))}
      <circle cx="274" cy="55" r="13" fill="currentColor" opacity=".17" />
      <circle cx="274" cy="55" r="5" fill="currentColor" />
    </svg>
  )
}
function App() {
  const { path, params } = useRoute(),
    [planner, P] = state({ prefs: {}, items: [] }),
    [sync, S] = state({}),
    [error, E] = state(''),
    [ai, A] = state(null),
    [preview, showPreview] = state(null),
    [framePage, setFramePage] = state(''),
    [rev, R] = state(0)
  const frame = useRef(),
    main = useRef(),
    q = useRef(),
    prefs = planner.prefs
  language = ['en', 'es'].includes(prefs.lang) ? prefs.lang : 'zh'
  en = language !== 'zh'
  zone = prefs.zone || Intl.DateTimeFormat().resolvedOptions().timeZone
  const light = prefs.theme === 'light',
    compact = prefs.compact === '1'
  const refresh = () => R((n) => n + 1),
    fail = (e) => E(e.message)
  const update = (x) =>
    api('planner', { rev: planner.rev, ...x })
      .then((v) => {
        P(v)
        return true
      })
      .catch((e) => {
        fail(e)
        api('planner').then(P)
      })
  const pref = (x) => update({ action: 'prefs', ...x })
  const d = useData('insights/dashboard', rev),
    local = useData('local', rev) || {}
  const poll = () =>
    api('sync/status')
      .then((v) => {
        S(v)
        if (!v.syncing && sync.syncing) refresh()
      })
      .catch(fail)
  effect(() => {
    api('planner').then(P).catch(fail)
    poll()
    const key = (e) => {
      if (e.ctrlKey && e.key === 'k') {
        e.preventDefault()
        q.current.focus()
      }
      if (e.altKey && e.key === 'ArrowLeft') history.back()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  effect(() => {
    if (sync.syncing) {
      let h = setTimeout(poll, 2600)
      return () => clearTimeout(h)
    }
  }, [sync])
  effect(() => {
    setFramePage('')
    showPreview(null)
    main.current.scrollTop = 0
    if (path === 'dashboard' && planner.rev != null) refresh()
  }, [path])
  effect(() => {
    document.documentElement.lang = language
    localStorage.setItem('atlas-theme', light ? 'light' : 'dark')
    skin()
  }, [light, language])
  function skin() {
    frame.current?.contentWindow?.postMessage(
      { theme: light ? 'light' : 'dark', lang: language },
      'http://atlas.localhost',
    )
  }
  effect(() => {
    function receive(e) {
      if (
        e.origin !== 'http://atlas.localhost' ||
        e.source !== frame.current?.contentWindow
      )
        return
      if (
        (framePage === 'authoring' ||
          path === 'authoring' ||
          path === 'problem') &&
        ['review', 'draft', 'difficulty'].includes(e.data?.mode) &&
        typeof e.data.text === 'string'
      )
        A({ ...e.data })
      if (
        typeof e.data?.atlasPreview === 'string' &&
        e.data.atlasPreview.length < 400000
      )
        showPreview(e.data.atlasPreview)
      if (e.data?.ready) {
        setFramePage(e.data.section)
        skin()
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [path, light, framePage, language])
  const syncNow = (x) =>
    api('sync/refresh', x)
      .then((v) => {
        S(v)
        refresh()
      })
      .catch((e) => {
        if (x.luogu_cookie) S((old) => ({ ...old, luogu_error: e.message }))
        else fail(e)
      })
  const workspace = usePlugins(api, go, A, fail)
  const inStudio =
    framePage === 'authoring' || (path === 'authoring' && !framePage)
  const coachOn = workspace.available('coach')
  const [pendingMode, requestCoach] = state(null)
  effect(() => requestCoach(null), [path])
  function startStudioAction(mode) {
    if (coachOn) take(mode)
    else requestCoach(mode)
  }
  const [query, search] = state('')
  const matches = workspace.plugins.filter(
    (p) =>
      p.enabled &&
      query.trim() &&
      [p.id, p.name.zh, p.name.en, ...p.tools]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const nav = [
    ['dashboard', House, '今日概览', 'Today'],
    ['sessions', Timer, '训练与专注', 'Sessions'],
    ['calendar', CalendarDays, '比赛日历', 'Calendar'],
    ['bank', Library, '题库', 'Problems'],
    ['personal', BookOpen, '我的题目', 'My Problems'],
    ['knowledge', Network, '知识树', 'Knowledge tree'],
    ['files', Folder, '文件中心', 'File Center'],
    ['authoring', PenLine, '出题台', 'Problem Studio'],
    ['tools', Wrench, '工具工作区', 'Tools'],
    ['market', Package, '插件市场', 'Plugins'],
    ['reports', ChartNoAxesCombined, 'OJ 做题周报', 'OJ activity report'],
    ['ability', Brain, '做题分析', 'Analytics'],
    ['settings', Settings, '偏好与来源', 'Preferences'],
  ]
  const groups = {
    0: t('训练', 'Practice'),
    3: t('工作区', 'Workspace'),
    [nav.findIndex(([key]) => key === 'reports')]: t(
      '分析与设置',
      'Analytics & settings',
    ),
  }
  const active =
    {
      managebank: 'bank',
      plans: 'sessions',
      timetable: 'sessions',
      contests: 'calendar',
      topics: 'knowledge',
      editor: 'knowledge',
      problem: 'personal',
      options: 'settings',
      overview: 'dashboard',
    }[path] || path
  const page = nav.find((x) => x[0] === (inStudio ? 'authoring' : active))
  const legacy = Object.assign(Object.create(null), {
    plans: 'training',
    managebank: 'bank',
    options: 'settings',
    personal: 'personal',
    editor: 'knowledge',
    problem: 'problem/atlas/' + encodeURIComponent(params.get('id') || ''),
    files: 'files',
    authoring: 'authoring',
    contests: 'contests',
    search: 'search',
  })[path]
  const events = [
    ...(sync.contests || []),
    ...(local.calendar || []).map((e) => ({
      ...e,
      start_time: Date.parse(e.start_time) / 1000,
    })),
    ...planner.items
      .filter((x) => x.kind === 'contest')
      .map((x) => ({
        ...x,
        platform: t('自定', 'Custom'),
        start_time: x.start,
      })),
  ]
    .filter(
      (e, i, a) =>
        e.start_time > now() - 21600 &&
        a.findIndex(
          (y) => y.platform === e.platform && String(e.id) === String(y.id),
        ) === i,
    )
    .sort((a, b) => a.start_time - b.start_time)
  const profile =
    sync.handle &&
    sync.handle.toLowerCase() === sync.cached_handle?.toLowerCase()
      ? sync.profile
      : null
  const [timer, setTimer] = state(() => {
    try {
      return window.__atlasSmoke
        ? null
        : JSON.parse(localStorage.getItem('coach.timer'))
    } catch {
      return null
    }
  })
  function T(v) {
    setTimer(v)
    if (!window.__atlasSmoke)
      localStorage.setItem('coach.timer', JSON.stringify(v))
  }
  effect(() => {
    if (
      timer &&
      planner.rev != null &&
      !planner.items.some((x) => x.id === timer.x.id && x.status !== 'done')
    )
      T(null)
  }, [planner.rev])
  const props = {
    timer,
    T,
    local,
    d,
    sync,
    syncNow,
    update,
    planner,
    pref,
    events,
    fail,
    profile,
  }
  function take(mode) {
    frame.current?.contentWindow?.postMessage(
      { take: mode },
      'http://atlas.localhost',
    )
  }
  return (
    <div
      className={'shell ' + (light ? 'light ' : '') + (compact ? 'mini' : '')}
    >
      <aside>
        <div className="brand">
          <img width="34" height="34" alt="" src={mark} />
          <strong>
            Atlas <span>Coach</span>
          </strong>
        </div>
        <nav>
          {nav.map(([key, Icon, cn, eng], i) => (
            <React.Fragment key={key}>
              {groups[i] && <small>{groups[i]}</small>}
              <button
                title={t(cn, eng)}
                className={active === key ? 'on' : ''}
                onClick={() => go(key)}
              >
                <Icon />
                <span>{t(cn, eng)}</span>
              </button>
            </React.Fragment>
          ))}
          {workspace.pinned.filter(workspace.available).map((id) => {
            const p = workspace.plugins.find((p) => p.id === id)
            return (
              <button
                key={id}
                onClick={() => workspace.open(id)}
                title={t(p.name.zh, p.name.en)}
              >
                <Pin />
                <span>{t(p.name.zh, p.name.en)}</span>
              </button>
            )
          })}
        </nav>
        {coachOn && (
          <button
            className="assistant"
            title="AI Coach"
            onClick={() => A({ mode: 'coach' })}
          >
            <Sparkles />
            <span>AI Coach</span>
          </button>
        )}
      </aside>
      <section className="body">
        <header>
          <button onClick={() => pref({ compact: compact ? '0' : '1' })}>
            <PanelLeft />
          </button>
          <b>{page ? t(page[2], page[3]) : t('搜索', 'Search')}</b>
          {inStudio && (
            <div className="actions">
              <button onClick={() => startStudioAction('review')}>
                <Sparkles />
                {t('审阅题解', 'Review editorial')}
              </button>
              <button onClick={() => startStudioAction('difficulty')}>
                {t('估难度', 'Estimate')}
              </button>
              <button onClick={() => startStudioAction('draft')}>
                {t('起草题解', 'Draft editorial')}
              </button>
            </div>
          )}
          {(path === 'editor' || path === 'problem') && (
            <button onClick={() => history.back()}>
              <ChevronLeft />
              {t('返回', 'Back')}
            </button>
          )}
          {coachOn && path === 'problem' && (
            <button onClick={() => take('difficulty')}>
              <Sparkles />
              {t('估难度', 'Estimate')}
            </button>
          )}
          {['problem', 'personal', 'bank', 'authoring'].includes(path) && (
            <button
              title={t('打开工具', 'Tools')}
              onClick={() =>
                workspace.open(
                  workspace.pinned.find(workspace.available) || null,
                )
              }
            >
              <Wrench />
            </button>
          )}
          <form
            className="search"
            style={{ position: 'relative' }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) search('')
            }}
            onSubmit={(e) => {
              e.preventDefault()
              if (matches.length === 1) workspace.open(matches[0].id)
              else go('search', { q: q.current.value })
              search('')
            }}
          >
            <Search />
            <input
              ref={q}
              onChange={(e) => search(e.target.value)}
              onFocus={(e) => search(e.target.value)}
              placeholder={t(
                '搜索题目、知识点、笔记',
                'Search problems, topics, notes',
              )}
            />
            {matches.length > 0 && (
              <div className="pluginResults">
                {matches.slice(0, 6).map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => {
                      workspace.open(p.id)
                      search('')
                    }}
                  >
                    <Wrench />
                    {t(p.name.zh, p.name.en)}
                  </button>
                ))}
              </div>
            )}
            <kbd>Ctrl K</kbd>
          </form>
          <button title={t('刷新数据', 'Refresh data')} onClick={refresh}>
            <RefreshCw />
          </button>
          <button title={language === 'es' ? 'English' : 'Español'} onClick={() => pref({ lang: language === 'es' ? 'en' : 'es' })}>
            {language === 'es' ? 'EN' : 'ES'}
          </button>
          <button onClick={() => pref({ lang: en ? 'zh' : 'en' })}>
            <Globe />
            {en ? '中文' : 'EN'}
          </button>
          <button onClick={() => pref({ theme: light ? 'dark' : 'light' })}>
            {light ? <Moon /> : <Sun />}
          </button>
        </header>
        <Banner
          key={rev + path + String(error)}
          message={error || d?.failed || local.failed}
          reset={() => E('')}
        />
        <main ref={main}>
          {legacy && (
            <>
              <iframe
                key={legacy + params.toString()}
                title="Atlas"
                ref={frame}
                onLoad={skin}
                src={'http://atlas.localhost/learn/' + legacy + '?' + params}
              />
            </>
          )}
          {(path === 'tools' || workspace.tabs.length > 0) && (
            <div hidden={path !== 'tools'}>
              <React.Suspense fallback={<p>…</p>}>
                <Tools
                  t={t}
                  {...workspace}
                  plugins={workspace.plugins.filter((p) => p.id !== 'coach')}
                />
              </React.Suspense>
            </div>
          )}
          {path === 'market' && (
            <React.Suspense fallback={<p>…</p>}>
              <Market t={t} {...workspace} />
            </React.Suspense>
          )}
          {path === 'dashboard' && <Home {...props} />}
          {path === 'bank' && (
            <Bank
              {...props}
              key={params.toString()}
              estimate={
                coachOn ? (text) => A({ mode: 'difficulty', text }) : null
              }
            />
          )}
          {['reports', 'ability'].includes(path) && (
            <OjReport
              key={path}
              data={d}
              t={t}
              go={go}
              sync={sync}
              syncNow={syncNow}
              analysis={path === 'ability'}
            />
          )}
          {path === 'topics' && <Graph />}
          {path === 'knowledge' && (
            <TreeLoader key={params + rev} initial={params.get('node')} />
          )}
          {['sessions', 'calendar', 'timetable'].includes(path) && (
            <Schedule
              {...props}
              key={path + params}
              path={path}
              initial={params.get('title') || ''}
            />
          )}
          {path === 'settings' && (
            <Preferences
              {...props}
              open={() =>
                coachOn ? A({ mode: 'coach', settings: true }) : go('market')
              }
            />
          )}
        </main>
      </section>
      <Background
        events={events}
        api={api}
        t={t}
        fail={fail}
        refresh={() =>
          api('sync/status')
            .then((v) => {
              S(v)
              refresh()
            })
            .catch(fail)
        }
      />
      {timer && <ClockWidget key={timer.x.id} {...{ timer, T, update }} />}
      {preview !== null && (
        <Boundary>
          <React.Suspense fallback={null}>
            <DocumentPreview
              text={preview}
              close={() => showPreview(null)}
              t={t}
            />
          </React.Suspense>
        </Boundary>
      )}
      {pendingMode && inStudio && (
        <StudioPermission
          plugin={workspace.plugins.find((p) => p.id === 'coach' && p.official)}
          action={workspace.action}
          cancel={() => requestCoach(null)}
          proceed={() => {
            requestCoach(null)
            take(pendingMode)
          }}
        />
      )}
      {coachOn && ai && (
        <React.Suspense fallback={null}>
          <Boundary>
            <Coach t={t} api={api} seed={ai} close={() => A(null)} />
          </Boundary>
        </React.Suspense>
      )}
    </div>
  )
}
function StudioPermission({ plugin, action, cancel, proceed }) {
  const ref = useRef()
  const [busy, setBusy] = state(false)
  const [error, setError] = state('')
  const valid =
    plugin?.permissions?.length === 1 && plugin.permissions[0] === 'ai:send'
  effect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  async function enable() {
    setBusy(true)
    setError('')
    try {
      if (!plugin.installed) await action('install', 'coach')
      const { plugins } = await action('enable', 'coach')
      if (!plugins.some((p) => p.id === 'coach' && p.installed && p.enabled))
        throw new Error(t('启用失败，请重试。', 'Could not enable AI Coach.'))
      if (ref.current?.open) proceed()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={ref}
      className="studioPermission"
      aria-labelledby="studioTitle"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2 id="studioTitle">{t('启用 AI 教练？', 'Enable AI Coach?')}</h2>
      <p>
        {t(
          '出题台会保留当前草稿，启用后继续刚才的操作。',
          'Your draft stays open. Enable the plugin to resume this action.',
        )}
      </p>
      <p>
        {t(
          '授权向你选择的 AI 服务发送内容。每次发送前都需要你预览并确认。',
          'Allow sending content to your chosen AI provider. You preview and confirm each request.',
        )}
      </p>
      {!valid && (
        <p role="alert">
          {t(
            '无法确认教练权限，请检查插件市场。',
            'Check AI Coach permissions in Plugins.',
          )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy} onClick={cancel}>
          {t('取消', 'Cancel')}
        </button>
        <button className="primary" disabled={!valid || busy} onClick={enable}>
          {busy
            ? t('正在启用…', 'Enabling…')
            : plugin?.installed
              ? t('启用并继续', 'Enable and continue')
              : t('安装并启用', 'Install and enable')}
        </button>
      </footer>
    </dialog>
  )
}
function TreeLoader({ initial }) {
  const data = useData('insights/graph')
  return <Tree {...{ data, initial, go, t }} />
}
function Home({ local, d, sync, planner, profile, events }) {
  const [idx, I] = state(0),
    p = d?.recommendations?.[idx] || d?.recommendations?.[0],
    w = d?.weaknesses || []
  const todos = [
    ...planner.items.filter(
      (x) =>
        x.kind === 'session' &&
        x.status !== 'done' &&
        day(x.start) <= day(now()),
    ),
    ...(local.plans || [])
      .map((x) => ({ ...x, atlas: true }))
      .filter((x) => !x.due_date || x.due_date <= day(now())),
  ]
  return (
    <article className="home">
      <div className="heading">
        <div>
          <small>
            {fmt(now(), { weekday: 'long', month: 'long', day: 'numeric' })}
          </small>
          <h1>{t('学习概览', 'Training overview')}</h1>
        </div>
        <button onClick={() => go('reports')}>
          {t('学习动态', 'Activity')}
          <ArrowRight />
        </button>
      </div>
      <div className="columns">
        <div className="stack">
          <section className="hero">
            <Mountain />
            <label>
              <Target />
              {t('下一道推荐', 'Up next')}
            </label>
            <h2>
              {p
                ? p.number + ' · ' + p.title
                : d
                  ? t('自由选题', 'Find a problem')
                  : t('正在分析训练记录…', 'Reading practice history…')}
            </h2>
            <p>
              {p
                ? p.source + '　/　' + difficulty(p)
                : t('从题库开始今天的练习', 'Start from the problem library')}
            </p>
            <div className="row">
              {p && safe(p.url) ? (
                <a className="primary" href={safe(p.url)} target="_blank">
                  {t('打开题面', 'Open problem')}
                  <ArrowUpRight />
                </a>
              ) : (
                <button className="primary" onClick={() => go('bank')}>
                  {t('去选题', 'Browse')}
                </button>
              )}
              {p && (
                <>
                  <button
                    onClick={() =>
                      go('sessions', { title: p.number + ' ' + p.title })
                    }
                  >
                    <Plus />
                    {t('安排训练', 'Plan session')}
                  </button>
                  <button
                    disabled={d.recommendations.length < 2}
                    onClick={() => I((idx + 1) % d.recommendations.length)}
                  >
                    <RefreshCw />
                    {t('换一道', 'Next')}
                  </button>
                </>
              )}
            </div>
            {p && (
              <details>
                <summary>
                  {t('查看推荐理由（含标签）', 'Why this? Contains hints')}
                </summary>
                {p.topic} · {p.reason}
              </details>
            )}
          </section>
          <section>
            <div className="heading">
              <h3>
                {t('今日任务', 'Today')}{' '}
                {todos.length > 0 && <em>{todos.length}</em>}
              </h3>
              <button onClick={() => go('sessions')}>
                <Plus />
                {t('新建', 'New')}
              </button>
            </div>
            {todos.slice(0, 4).map((x) => (
              <button
                key={(x.atlas ? 'atlas' : 'local') + x.id}
                className="line"
                onClick={() =>
                  x.atlas
                    ? go('plans', { task: 'plans', plan: x.id })
                    : go('sessions', { focus: x.id })
                }
              >
                <Clock />
                {x.title}
                <ArrowRight />
              </button>
            ))}
            {local.due > 0 && (
              <button
                className="line"
                onClick={() => go('personal', { flag: 'due', order: 'review' })}
              >
                <Clock />
                {t('间隔复习 · 按需选题', 'Spaced practice')}{' '}
                <em>{local.due}</em>
                <ArrowRight />
              </button>
            )}
          </section>
          <section>
            <div className="heading">
              <h3>{t('近期比赛', 'Upcoming contests')}</h3>
              <button onClick={() => go('calendar')}>
                {t('日历', 'Calendar')}
                <ChevronRight />
              </button>
            </div>
            <Agenda events={events.slice(0, 3)} />
          </section>
        </div>
        <div className="stack">
          <section>
            <div className="heading">
              <h3>Codeforces</h3>
              <button onClick={() => go('settings')}>
                {profile?.handle || t('绑定账号', 'Connect')}
                <ChevronRight />
              </button>
            </div>
            {profile ? (
              <div className="heading">
                <strong className="big">{profile.rating ?? '—'}</strong>
                <Sparkline
                  color="var(--accent)"
                  values={sync.rating_history.map((x) => x.newRating)}
                />
              </div>
            ) : (
              <p>
                {sync.handle
                  ? t('等待账号同步', 'Awaiting sync')
                  : t(
                      '填写 handle 自动同步 Rating 和通过记录。',
                      'Enter a handle to sync rating and solves.',
                    )}
              </p>
            )}
          </section>
          <section>
            <div className="heading">
              <h3>{t('平台通过题数', 'Solved by platform')}</h3>
              <button onClick={() => go('reports')}>
                <Activity />
              </button>
            </div>
            <OjTotals data={d?.by_source} t={t} />
          </section>
          <section>
            <div className="heading">
              <h3>{t('优先突破', 'Top weaknesses')}</h3>
              <button onClick={() => go('reports')}>
                <ArrowRight />
              </button>
            </div>
            <Weak rows={w.slice(0, 3)} />
          </section>
          <button className="line" onClick={() => go('bank')}>
            <Library />
            {t('Atlas 题库', 'Atlas bank')}{' '}
            <b>{d?.summary?.bank_size?.toLocaleString() || '…'}</b>
            <ArrowRight />
          </button>
        </div>
      </div>
    </article>
  )
}
function Agenda({ events }) {
  return events.length ? (
    events.map((e) => (
      <a
        target="_blank"
        key={e.platform + e.id}
        href={safe(e.url)}
        className="line"
      >
        <time>{fmt(e.start_time)}</time>
        <span>
          {e.name || e.title}
          <small>{e.platform}</small>
        </span>
        {e.url && <ArrowUpRight />}
      </a>
    ))
  ) : (
    <p>{t('暂无赛程，日历可手动添加。', 'No scheduled contests.')}</p>
  )
}
function Weak({ rows }) {
  return rows.length ? (
    rows.map((x, i) => (
      <button
        className="line"
        key={i}
        title={x.reason}
        onClick={() => go('bank', { source: x.source, tag: x.tag })}
      >
        <span>
          {topic(x.tag, t)}
          <small>
            {x.source} · {x.unresolved + t(' 题待解决', ' open')}
          </small>
        </span>
        <ChevronRight />
      </button>
    ))
  ) : (
    <p>{t('证据不足，暂不判断短板。', 'Not enough evidence yet.')}</p>
  )
}
function Graph() {
  const g = useData('insights/graph'),
    { params } = useRoute(),
    [group, G] = state(params.get('group') || ''),
    [key, K] = state(''),
    [q, Q] = state('')
  const nodes = g?.nodes || [],
    list = nodes.filter(
      (n) => (!group || n.group === group) && matchesTopic(n, q),
    ),
    current = nodes.find((n) => n.id === key) || list[0],
    edges =
      g?.edges?.filter((e) => [e.source, e.target].includes(current?.id)) || []
  if (g?.failed) return <article role="alert">{g.failed}</article>
  return (
    <article className="stack">
      <h1>{t('主题关系', 'Topic relationships')}</h1>
      <div className="row">
        <select
          value={group}
          onChange={(e) => {
            G(e.target.value)
            K('')
          }}
        >
          <option value="">{t('全部主题', 'All groups')}</option>
          {g?.groups?.map((n) => (
            <option key={n.id} value={n.id}>
              {topic(n.name, t)}
            </option>
          ))}
        </select>
        <input
          placeholder={t('搜索节点', 'Find topic')}
          value={q}
          onChange={(e) => {
            Q(e.target.value)
            K('')
          }}
        />
      </div>
      <div className="columns">
        <section style={{ maxHeight: '65vh', overflow: 'auto' }}>
          {list.map((n) => (
            <button
              className={'line ' + (current === n ? 'on' : '')}
              key={n.id}
              onClick={() => K(n.id)}
            >
              {topic(n.name, t)}
            </button>
          ))}
        </section>
        {current && (
          <section>
            <h2>{topic(current.name, t)}</h2>
            <button onClick={() => go('knowledge', { node: current.id })}>
              {t('知识树画布', 'Open canvas')}
              <Network />
            </button>
            {edges.map((e, i) => {
              const from = current.id === e.source,
                n = nodes.find((n) => n.id === (from ? e.target : e.source))
              if (!n) return null
              return (
                <button key={i} className="line" onClick={() => K(n.id)}>
                  {t(
                    {
                      taxonomy: '分类',
                      prerequisite: '前置',
                      uses: '使用',
                      extends: '扩展',
                      alternative: '替代',
                      related: '相关',
                    }[e.kind],
                    e.kind,
                  )}{' '}
                  {from ? '→' : '←'} {topic(n.name, t)}
                </button>
              )
            })}
          </section>
        )}
      </div>
    </article>
  )
}
function Bank({ planner, estimate }) {
  const { params } = useRoute(),
    [filter, F] = state({
      q: params.get('q') || '',
      completion: params.get('completion') || 'all',
      tag: params.get('tag') || '',
      source: params.get('source') || '',
    }),
    [page, P] = state(1),
    [show, H] = state(false)
  const a = useData(
    'insights/bank' + '?' + new URLSearchParams({ ...filter, page }),
  )
  const set = (x) => {
    P(1)
    F(x)
  }
  return (
    <article className="stack">
      <div className="heading">
        <h1>
          {t('题库', 'Problems')} <em>{a?.total?.toLocaleString()}</em>
        </h1>
        <div className="row">
          <button onClick={() => go('managebank')}>
            {t('管理与标注', 'Manage & tag')}
            <ArrowRight />
          </button>
        </div>
      </div>
      <div className="row">
        <select
          value={filter.source || ''}
          onChange={(e) => set({ ...filter, source: e.target.value })}
        >
          <option value="">{t('全部来源', 'All sources')}</option>
          {['Luogu', 'Codeforces', 'AtCoder']?.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const input = Object.fromEntries(new FormData(e.target))
            set({
              ...filter,
              ...input,
              tag: en ? bankTag(input.tag, filter.tag) : input.tag,
            })
          }}
          className="row"
        >
          <input
            name="q"
            defaultValue={filter.q}
            placeholder={t('题号或标题', 'ID or title')}
          />
          {
            <input
              name="tag"
              key={language + filter.tag}
              defaultValue={topic(filter.tag, t)}
              placeholder={t('知识点', 'Topic')}
            />
          }
          <button className="primary">
            <Search />
            {t('搜索', 'Search')}
          </button>
        </form>
        {
          <>
            <select
              value={filter.completion}
              onChange={(e) => set({ ...filter, completion: e.target.value })}
            >
              <option value="all">{t('全部状态', 'All')}</option>
              <option value="open">{t('未通过', 'Open')}</option>
              <option value="passed">{t('已通过', 'Solved')}</option>
            </select>
            <label>
              <input type="checkbox" checked={show} onChange={() => H(!show)} />
              {t('显示标签', 'Show tags')}
            </label>
          </>
        }
      </div>
      <section>
        {a?.failed}
        <table>
          <tbody>
            {a?.items?.map((x, i) => (
              <tr key={i}>
                <td>{x.source}</td>
                <td>
                  <a target="_blank" href={safe(x.url)}>
                    {x.number}　{x.title}
                  </a>
                  {show && (
                    <small>
                      {x.tags?.map((tag) => topic(tag, t)).join(' · ')}
                    </small>
                  )}
                </td>
                <td>{difficulty(x)}</td>
                <td>{x.solved && <Check />}</td>
                <td>
                  <button
                    onClick={() =>
                      go('sessions', {
                        title: x.number + ' ' + x.title,
                        problem: x.url || x.number,
                      })
                    }
                  >
                    <Plus />
                    {t('训练', 'Train')} ·{' '}
                    {
                      planner.items.filter(
                        (y) => y.problem === (x.url || x.number),
                      ).length
                    }
                  </button>
                  {estimate && (
                    <button
                      onClick={() =>
                        estimate(
                          x.number +
                            ' ' +
                            x.title +
                            '\n' +
                            (safe(x.url) || '') +
                            '\n\n' +
                            t('题面（请粘贴）', 'Statement (paste here)') +
                            '\n',
                        )
                      }
                    >
                      <Sparkles />
                      {t('估难度', 'Estimate')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          <button disabled={page <= 1} onClick={() => P(page - 1)}>
            <ChevronLeft />
          </button>
          {page} / {Math.ceil((a?.total || 0) / 25)}
          <button
            disabled={!a || page * 25 >= a.total}
            onClick={() => P(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </section>
    </article>
  )
}
function Schedule({
  timer,
  T,
  planner,
  path,
  initial,
  update,
  events,
  syncNow,
  sync,
}) {
  const cal = path === 'calendar',
    slot = path === 'timetable',
    kind = cal ? 'contest' : slot ? 'slot' : 'session'
  const [month, M] = state(day(now()).slice(0, 7)),
    [date, D] = state('')
  const { params } = useRoute()
  const focus = params.get('focus'),
    problem = params.get('problem') || ''
  effect(() => {
    if (problem) {
      const matched = planner.items.find((x) => x.problem === problem)
      if (matched)
        document
          .getElementById('task-' + matched.id)
          ?.scrollIntoView({ block: 'center' })
    }
    if (focus)
      document
        .getElementById('task-' + focus)
        ?.scrollIntoView({ block: 'center' })
  }, [focus, planner.rev])
  const first = new Date(month + '-01T00:00:00Z'),
    offset = (first.getUTCDay() + 6) % 7
  const change = (i) => {
    first.setUTCMonth(first.getUTCMonth() + i)
    M(first.toISOString().slice(0, 7))
    D('')
  }
  const [project, setProject] = state('')
  const projects = [
    ...new Set(
      planner.items
        .filter((x) => x.kind === 'session' && x.project)
        .map((x) => x.project),
    ),
  ]
  const items = planner.items
    .filter((x) => x.kind === kind && (!project || x.project === project))
    .sort((a, b) =>
      slot ? a.day - b.day || a.clock - b.clock : a.start - b.start,
    )
  const days = t(
    '一二三四五六日'.split(''),
    'Mon Tue Wed Thu Fri Sat Sun'.split(' '),
  )

  function add(e) {
    e.preventDefault()
    const f = e.target,
      v = Object.fromEntries(new FormData(f)),
      start = slot ? now() : timeInZone(v.start)
    update({
      ...v,
      action: 'add',
      kind,
      start,
      minutes: +v.minutes,
      day: +v.day,
      clock: slot ? +v.clock.slice(0, 2) * 60 + +v.clock.slice(3) : 0,
    })
    f.elements.title.value = ''
  }
  return (
    <article className="stack">
      <div className="heading">
        <h1>
          {cal
            ? t('比赛日历', 'Contest calendar')
            : slot
              ? t('每周课表', 'Timetable')
              : t('训练与专注', 'Sessions')}
        </h1>
        <div className="row">
          {cal ? (
            <>
              <button disabled={sync.syncing} onClick={() => syncNow({})}>
                <RefreshCw />
                {t('更新赛程', 'Sync')}
              </button>
              <button onClick={() => go('contests')}>
                {t('比赛记录与补题', 'Contest history')}
              </button>
            </>
          ) : (
            <button onClick={() => go(slot ? 'sessions' : 'timetable')}>
              {slot ? t('训练', 'Sessions') : t('课表', 'Timetable')}
              <ArrowRight />
            </button>
          )}
        </div>
      </div>
      {cal && (
        <div className="columns">
          <section>
            <div className="heading">
              <button onClick={() => change(-1)}>
                <ChevronLeft />
              </button>
              <h3>{month}</h3>
              <button onClick={() => change(1)}>
                <ChevronRight />
              </button>
            </div>
            <div className="calendar">
              {days.map((x) => (
                <small key={x}>{x}</small>
              ))}
              {Array.from({ length: 42 }, (_, i) => {
                const a = new Date(+first + (i - offset) * 86400000)
                    .toISOString()
                    .slice(0, 10),
                  n = events.filter((e) => day(e.start_time) === a).length
                return (
                  <button
                    key={a}
                    className={
                      a === date ? 'on' : a === day(now()) ? 'today' : ''
                    }
                    disabled={!a.startsWith(month)}
                    onClick={() => D(a === date ? '' : a)}
                  >
                    {+a.slice(8)}
                    {n > 0 && <em>{n}</em>}
                  </button>
                )
              })}
            </div>
            <small>{zone}</small>
          </section>
          <section className="scroll">
            <h3>{date || t('接下来', 'Upcoming')}</h3>
            <Agenda
              events={
                date ? events.filter((e) => day(e.start_time) === date) : events
              }
            />
          </section>
        </div>
      )}
      <section>
        <h3>
          {slot
            ? t('添加固定时段', 'Recurring block')
            : cal
              ? t('添加比赛', 'Add contest')
              : t('新建训练', 'New session')}
        </h3>
        <form className="row" onSubmit={add}>
          <input
            required
            name="title"
            maxLength="150"
            placeholder={t('名称', 'Title')}
            defaultValue={initial.slice(0, 150)}
          />
          {kind === 'session' && (
            <>
              <input
                name="problem"
                placeholder={t('关联题号或网址', 'Problem ID or URL')}
                defaultValue={problem}
                maxLength="512"
              />
              <input
                name="project"
                placeholder={t('项目标签', 'Project tag')}
                maxLength="80"
              />
            </>
          )}
          {slot ? (
            <>
              <select name="day">
                {days.map((x, i) => (
                  <option value={i} key={x}>
                    {x}
                  </option>
                ))}
              </select>
              <input name="clock" required type="time" defaultValue="19:00" />
            </>
          ) : (
            <input
              required
              type="datetime-local"
              name="start"
              defaultValue={
                day(now()) +
                'T' +
                fmt(now(), {
                  hour: '2-digit',
                  minute: '2-digit',
                  hourCycle: 'h23',
                })
              }
            />
          )}
          <input
            type="number"
            min="1"
            max="1440"
            name="minutes"
            required
            defaultValue={cal ? 120 : 45}
          />{' '}
          min{' '}
          <button className="primary">
            <Plus />
            {t('添加', 'Add')}
          </button>
        </form>
      </section>
      <section>
        {kind === 'session' && projects.length > 0 && (
          <select value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">{t('全部项目', 'All projects')}</option>
            {projects.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
        {!items.length && <p>{t('还没有手动安排。', 'No entries yet.')}</p>}
        {items.map((x) => (
          <div
            id={'task-' + x.id}
            key={x.id}
            className={
              'line ' +
              (focus === x.id || (problem && problem === x.problem) ? 'on' : '')
            }
          >
            <span>
              {x.title} {x.project && <em>{x.project}</em>}
              {x.problem &&
                (safe(x.problem) ? (
                  <a href={safe(x.problem)} target="_blank" rel="noreferrer">
                    {' '}
                    ↗ {t('关联题目', 'Problem')}
                  </a>
                ) : (
                  <button onClick={() => go('bank', { q: x.problem })}>
                    {x.problem}
                  </button>
                ))}
              <small>
                {slot
                  ? days[x.day] +
                    ' ' +
                    String(Math.floor(x.clock / 60)).padStart(2, '0') +
                    ':' +
                    String(x.clock % 60).padStart(2, '0')
                  : fmt(x.start)}{' '}
                · {x.minutes} min　{x.note}
              </small>
            </span>
            {kind === 'session' &&
              (x.status === 'done' ? (
                <button onClick={() => update({ id: x.id, action: 'planned' })}>
                  <Check />
                  {t('已完成 · 重开', 'Done · reopen')}
                </button>
              ) : (
                <>
                  <button
                    disabled={!!timer}
                    onClick={() =>
                      update({ action: 'active', id: x.id }).then(
                        (ok) => ok && T({ x, end: now() + x.minutes * 60 }),
                      )
                    }
                  >
                    <Play />
                    {t('专注', 'Focus')}
                  </button>
                  <button disabled={!!timer} onClick={() => T({ x, left: 0 })}>
                    <Check />
                  </button>
                </>
              ))}
            <button
              onClick={() =>
                confirm(t('移除此安排？', 'Remove entry?')) &&
                update({ action: 'delete', id: x.id })
              }
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </section>
    </article>
  )
}
function ClockWidget({ timer, T, update }) {
  const [tick, B] = state(now()),
    [expanded, F] = state(timer.left === 0)
  effect(() => {
    if (!timer.end) return
    B(now())
    const h = setInterval(() => B(now()), 1000)
    return () => clearInterval(h)
  }, [timer.end])
  const remaining = timer.end ? Math.max(0, timer.end - tick) : timer.left
  effect(() => {
    if (timer.end && !remaining) {
      notify(t('专注结束 · ', 'Time up · ') + timer.x.title)
      T({ x: timer.x, left: 0 })
      F(true)
    }
  }, [remaining, timer.end])
  return (
    <section className="floatingClock">
      <div className="row">
        <button
          onClick={() => {
            if (confirm(t('取消专注？', 'Cancel focus?')))
              update({ id: timer.x.id, action: 'planned' }).then(
                (ok) => ok && T(null),
              )
          }}
        >
          <X />
        </button>
        <b>{timer.x.title}</b>
        <strong>
          {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
        </strong>
        <button
          onClick={() =>
            T(
              timer.end
                ? { x: timer.x, left: remaining }
                : { x: timer.x, end: now() + remaining },
            )
          }
        >
          {timer.end ? <Pause /> : <Play />}
        </button>
        <button onClick={() => T({ x: timer.x, left: timer.x.minutes * 60 })}>
          <RotateCcw />
        </button>
        <button onClick={() => F(!expanded)}>
          <Check />
        </button>
      </div>
      {expanded && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            update({
              ...Object.fromEntries(new FormData(e.target)),
              action: 'done',
              id: timer.x.id,
            }).then((ok) => ok && T(null))
          }}
        >
          <textarea
            name="note"
            maxLength="2000"
            placeholder={t('写下本次收获或卡点', 'Reflection')}
          />
          <select name="assistance">
            <option value="">{t('帮助情况未知', 'Unknown')}</option>
            <option value="solo">{t('独立', 'Solo')}</option>
            <option value="hint">{t('提示', 'Hint')}</option>
            <option value="solution">{t('题解', 'Editorial')}</option>
          </select>
          <button className="primary">{t('结束训练', 'Finish')}</button>
        </form>
      )}
    </section>
  )
}
function LuoguAccount({ sync, syncNow }) {
  const uid = sync.luogu_uid

  return (
    <section>
      <h3>{t('洛谷', 'Luogu')}</h3>
      <p>
        {sync.luogu_cookie
          ? t('当前使用 Cookie · 近 90 天提交', 'Cookie · last 90 days')
          : t('公开 UID · 累计通过', 'Public UID · all-time solves')}
      </p>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          syncNow({
            luogu_cookie: true,
            cookie: e.target.elements.cookie.value,
          })
          e.target.reset()
        }}
      >
        <input
          type="password"
          autoComplete="off"
          name="cookie"
          required
          placeholder="Luogu Cookie"
          maxLength="8192"
        />
        <button>{t('加密保存并同步', 'Encrypt and sync')}</button>
        <button type="button" onClick={() => syncNow({ forget_cookie: true })}>
          {t('清除本机绑定', 'Clear binding')}
        </button>
      </form>
      <div className="row">
        <button
          disabled={sync.syncing}
          onClick={() => syncNow({ luogu_cookie: true })}
        >
          {t('用已保存的 Cookie 绑定并同步', 'Connect via saved Cookie')}
        </button>
      </div>
      <small>
        {t(
          '使用本机题库设置中保存的登录信息，按 Cookie 所属账号同步。下方保存 UID 可切回公开模式。',
          'Syncs the account in local bank settings. Save a UID below to switch to public mode.',
        )}
      </small>
      <form
        className="row"
        key={uid}
        onSubmit={(e) => {
          e.preventDefault()
          syncNow({ luogu_uid: e.target.elements.uid.value })
        }}
      >
        <input
          name="uid"
          inputMode="numeric"
          pattern="[1-9][0-9]{0,15}"
          required
          aria-label={t('洛谷 UID', 'Luogu UID')}
          defaultValue={uid || ''}
          placeholder={t('洛谷数字 UID', 'Numeric Luogu UID')}
        />
        <button className="primary">
          <RefreshCw />
          {t('保存并同步', 'Save and sync')}
        </button>
        <button
          type="button"
          disabled={!uid}
          onClick={() => syncNow({ luogu_uid: '' })}
        >
          {t('解除绑定', 'Disconnect')}
        </button>
      </form>
      <p>
        {t(
          '按 UID 读取公开练习页上的通过题目。',
          'Syncs solved problems from the public practice page by UID.',
        )}
      </p>
      {uid && (
        <div className="row">
          <a
            href={'https://www.luogu.com.cn/user/' + uid + '/practice'}
            target="_blank"
            rel="noreferrer"
          >
            {sync.luogu_name || 'UID ' + uid}
            <ArrowUpRight />
          </a>
          {sync.luogu_solved_count != null && (
            <span>
              {sync.luogu_solved_count.toLocaleString()}{' '}
              {t('道公开通过题目', 'public solves')}
            </span>
          )}
        </div>
      )}
      {(sync.luogu_error ||
        (uid && (sync.syncing || !sync.luogu_last_success_at))) && (
        <p role="status">
          {sync.syncing
            ? t('同步中…', 'Syncing…')
            : sync.luogu_error
              ? luoguError(sync.luogu_error, t) ||
                t('同步失败，请重试。', 'Sync failed. Try again.')
              : t('等待账号同步', 'Awaiting account sync')}
        </p>
      )}
    </section>
  )
}
function Preferences({ planner, pref, local, sync, syncNow, profile, open }) {
  return (
    <article className="stack">
      <h1>{t('偏好与来源', 'Preferences')}</h1>
      <section>
        <h3>{t('语言和地区', 'Language & region')}</h3>
        <form
          key={planner.rev}
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            pref(Object.fromEntries(new FormData(e.target)))
          }}
        >
          <select name="lang" key={language} defaultValue={language}>
            <option value="zh">简体中文</option>
            <option value="en">English</option>
            <option value="es">Español</option>
          </select>
          <input
            name="region"
            defaultValue={planner.prefs.region}
            placeholder={t('国家或地区（可选）', 'Region (optional)')}
          />
          <select name="zone" defaultValue={zone}>
            {[
              ...new Set([zone, 'UTC', ...Intl.supportedValuesOf('timeZone')]),
            ].map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
          <button className="primary">{t('保存', 'Save')}</button>
        </form>
        <p>
          {t(
            'Atlas 原有编辑器和内容沿用原语言。',
            'Custom labels and existing content keep their original language. Some legacy editors use Chinese.',
          )}
        </p>
      </section>
      <section>
        <h3>Codeforces</h3>
        <form
          className="row"
          key={sync.handle}
          onSubmit={(e) => {
            e.preventDefault()
            syncNow({ handle: e.target.elements.handle.value })
          }}
        >
          <input
            name="handle"
            defaultValue={sync.handle || ''}
            placeholder="handle"
          />
          <button className="primary">
            <RefreshCw />
            {t('保存并同步', 'Sync')}
          </button>
          <button type="button" onClick={() => syncNow({ handle: '' })}>
            {t('解除绑定', 'Disconnect')}
          </button>
        </form>
        <p>
          {sync.syncing
            ? t('同步中…', 'Syncing…')
            : sync.error ||
              (profile &&
                [
                  profile.handle,
                  profile.rating,
                  profile.rank,
                  'Peak ' + profile.maxRating,
                ].join(' · '))}
        </p>
        <small>
          {t(
            '自动同步公开评级、提交记录和赛历。解除绑定会保留本机缓存。',
            'Syncs public rating, submissions and calendar. Disconnect keeps local cache.',
          )}
        </small>
      </section>
      <section>
        <h3>AtCoder</h3>
        <form
          className="row"
          key={sync.atcoder_handle}
          onSubmit={(e) => {
            e.preventDefault()
            syncNow({ atcoder_handle: e.target.elements.handle.value })
          }}
        >
          <input
            name="handle"
            defaultValue={sync.atcoder_handle || ''}
            placeholder="handle"
          />
          <button className="primary">
            <RefreshCw />
            {t('保存并同步', 'Sync')}
          </button>
          <button type="button" onClick={() => syncNow({ atcoder_handle: '' })}>
            {t('解除绑定', 'Disconnect')}
          </button>
        </form>
        <p>
          {sync.atcoder_error ||
            t(
              '通过 AtCoder Problems 同步公开提交。',
              'Syncs public submissions via AtCoder Problems.',
            )}
        </p>
      </section>
      <PreferencesPanel api={api} t={t} />
      <LuoguAccount sync={sync} syncNow={syncNow} />
      <section>
        <h3>{t('数据来源', 'Sources')}</h3>
        <p>
          Atlas · {local.personal} {t('道个人题目', 'personal problems')} ·{' '}
          {local.tree} {t('个知识点', 'nodes')}
        </p>

        {Object.entries(sync.calendar_errors || {}).map(([k, v]) => (
          <p key={k}>
            {k} · {String(v)}
          </p>
        ))}
        <div className="row">
          <button onClick={open}>
            <Sparkles />
            AI Coach · API / CLI
          </button>
          <button onClick={() => go('options')}>
            Atlas · Git / Obsidian <ArrowRight />
          </button>
        </div>
      </section>
    </article>
  )
}
function Banner({ message, reset }) {
  const [hidden, H] = state('')
  return message && message !== hidden ? (
    <button
      className="error"
      onClick={() => {
        H(message)
        reset()
      }}
    >
      {message}
      <X />
    </button>
  ) : null
}
class Boundary extends React.Component {
  state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  render() {
    return this.state.broken ? (
      <button
        onClick={() => {
          location.hash = '/dashboard'
          location.reload()
        }}
      >
        页面加载失败，返回首页 / Reload
      </button>
    ) : (
      this.props.children
    )
  }
}
createRoot(document.getElementById('root')).render(
  <Boundary>
    <App />
  </Boundary>,
)
