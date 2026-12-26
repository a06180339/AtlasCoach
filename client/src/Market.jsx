import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BadgeCheck,
  Download,
  FileUp,
  Search,
  Settings,
  Shield,
  X,
} from 'lucide-react'
import { categoryName, pluginUI, translated } from './PluginPanels'
import './tools.css'

const empty = []
const permissionNames = {
  'text:display': ['显示纯文本', 'Display plain text'],
  network: ['访问网络', 'Network access'],
  storage: ['使用本地存储', 'Use local storage'],
  'files:read': ['读取文件', 'Read files'],
  'files:write': ['保存文件', 'Save files'],
  'files:choose': ['选择本地文件', 'Choose local files'],
  'files:export': ['导出文件', 'Export files'],
  'mcp:calculate': ['通过 MCP 调用计算器', 'Use the calculator through MCP'],
  'browser:geogebra': ['打开 GeoGebra 官网', 'Open GeoGebra in the browser'],
  'ai:send': [
    '发送已确认的内容给 AI 教练',
    'Send approved content to AI Coach',
  ],
}
const actionNames = {
  install: ['安装', 'Install'],
  enable: ['启用', 'Enable'],
  disable: ['停用', 'Disable'],
  uninstall: ['卸载', 'Uninstall'],
  update: ['更新', 'Update'],
  rollback: ['回退', 'Roll back'],
  settings: ['保存设置', 'Save settings'],
  import: ['确认导入', 'Confirm import'],
}

function listPermissions(permissions) {
  return Array.isArray(permissions)
    ? permissions.filter((item) => typeof item === 'string')
    : []
}

function PluginDetails({ plugin, t }) {
  const permissions = listPermissions(plugin.permissions)
  const dependencies = Object.entries(plugin.dependencies || {}).filter(
    ([, version]) => typeof version === 'string',
  )
  return (
    <>
      <dl className="marketDetails">
        <div>
          <dt>{t('插件 ID', 'Plugin ID')}</dt>
          <dd>
            <code>{plugin.id}</code>
          </dd>
        </div>
        <div>
          <dt>{t('作者', 'Author')}</dt>
          <dd>{plugin.author || '—'}</dd>
        </div>
        <div>
          <dt>{t('版本', 'Version')}</dt>
          <dd>{plugin.version || '—'}</dd>
        </div>
        <div>
          <dt>{t('来源', 'Source')}</dt>
          <dd>
            {plugin.official ? t('官方', 'Official') : t('社区', 'Community')}
          </dd>
        </div>
      </dl>
      <div className="marketPermissions">
        <h3>
          <Shield />
          {t('申请的权限', 'Requested permissions')}
        </h3>
        {permissions.length ? (
          <ul>
            {permissions.map((permission, index) => (
              <li key={permission + index}>
                {Object.hasOwn(permissionNames, permission)
                  ? t(...permissionNames[permission]) + ' '
                  : ''}
                <code>{permission}</code>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('无', 'None')}</p>
        )}
      </div>
      <div className="marketPermissions">
        <h3>{t('依赖', 'Dependencies')}</h3>
        {dependencies.length ? (
          <ul>
            {dependencies.map(([id, version]) => (
              <li key={id}>
                <code>{id}</code> {version}
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('无', 'None')}</p>
        )}
      </div>
      {typeof plugin.changelog === 'string' && plugin.changelog && (
        <div className="marketPermissions">
          <h3>{t('更新日志', 'Changelog')}</h3>
          <pre>{plugin.changelog}</pre>
        </div>
      )}
    </>
  )
}

function parseImport(source) {
  const candidate = JSON.parse(source)
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate))
    throw new Error()
  if (
    typeof candidate.id !== 'string' ||
    !candidate.id.trim() ||
    typeof candidate.version !== 'string' ||
    !candidate.version.trim()
  )
    throw new Error()
  if (
    typeof candidate.name !== 'string' &&
    ![candidate.name?.zh, candidate.name?.en].some(
      (value) => typeof value === 'string' && value.trim(),
    )
  )
    throw new Error()
  if (
    candidate.permissions !== undefined &&
    (!Array.isArray(candidate.permissions) ||
      candidate.permissions.some((value) => typeof value !== 'string'))
  )
    throw new Error()
  return candidate
}

function previewManifest(candidate) {
  const text = (value) => (typeof value === 'string' ? value : '')
  const locale = (value) =>
    typeof value === 'string'
      ? value
      : { zh: text(value?.zh), en: text(value?.en) }
  return {
    id: text(candidate.id),
    name: locale(candidate.name),
    description: locale(candidate.description),
    version: text(candidate.version),
    author: text(candidate.author),
    category: text(candidate.category),
    permissions: listPermissions(candidate.permissions),
    dependencies: candidate.dependencies,
    changelog: text(candidate.changelog),
    content: text(candidate.content),
  }
}

export default function Market({
  t,
  plugins = empty,
  action,
  open,
  pin,
  pinned = empty,
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [category, setCategory] = useState('')
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(false)
  const [source, setSource] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const modal = useRef(null)
  const picker = useRef(null)
  const returnFocus = useRef(null)
  const importVersion = useRef(0)
  const isOpen = Boolean(dialog)

  useEffect(() => {
    if (isOpen && !modal.current.open) modal.current.showModal()
    if (!isOpen && modal.current.open) modal.current.close()
  }, [isOpen])

  const match = query.trim().toLowerCase()
  const categories = [
    ...new Set(plugins.map((plugin) => plugin.category).filter(Boolean)),
  ].sort()
  const filters = [
    ['all', t('全部', 'All')],
    ['official', t('官方', 'Official')],
    ['community', t('社区', 'Community')],
    ['installed', t('已安装', 'Installed')],
    ['updates', t('可更新', 'Updates available')],
  ]
  const visible = plugins.filter((plugin) => {
    if (
      category &&
      categories.includes(category) &&
      plugin.category !== category
    )
      return false
    if (
      (filter === 'official' && !plugin.official) ||
      (filter === 'community' && plugin.official) ||
      (filter === 'installed' && !plugin.installed) ||
      (filter === 'updates' && !plugin.update)
    )
      return false
    return [
      plugin.id,
      plugin.author,
      categoryName(t, plugin.category),
      translated((zh) => zh, plugin.name),
      translated((zh, en) => en, plugin.name),
      translated((zh) => zh, plugin.description),
      translated((zh, en) => en, plugin.description),
    ]
      .join(' ')
      .toLowerCase()
      .includes(match)
  })

  function show(next) {
    returnFocus.current = document.activeElement
    setError('')
    setNotice('')
    if (next.verb === 'settings') setNote(next.plugin.settings?.note || '')
    if (next.verb === 'source') setSource('')
    setDialog(next)
  }

  function dismiss() {
    importVersion.current++
    setDialog(null)
    setError('')
    requestAnimationFrame(() => returnFocus.current?.focus())
  }

  function inspectImport(event) {
    event.preventDefault()
    importVersion.current++
    if (new TextEncoder().encode(source).length > 160 * 1024) {
      setError(t('清单文件超过 160 KiB。', 'The manifest exceeds 160 KiB.'))
      return
    }
    try {
      const raw = parseImport(source)
      setError('')
      setDialog({ verb: 'import', plugin: previewManifest(raw), raw })
    } catch {
      setError(
        t(
          '清单必须是包含插件 ID、名称和版本的有效 JSON 对象。',
          'The manifest must be a valid JSON object with a plugin ID, name and version.',
        ),
      )
    }
  }

  async function loadFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const version = ++importVersion.current
    if (file.size > 160 * 1024) {
      setError(t('清单文件超过 160 KiB。', 'The manifest exceeds 160 KiB.'))
      return
    }
    try {
      const content = await file.text()
      if (version === importVersion.current) {
        setSource(content)
        setError('')
      }
    } catch {
      if (version === importVersion.current)
        setError(t('无法读取该文件。', 'Could not read the file.'))
    }
  }

  async function confirm(event) {
    event.preventDefault()
    if (busy || !dialog || !action) return
    const { verb, plugin, raw } = dialog
    setBusy(true)
    setError('')
    try {
      let result
      if (verb === 'import') result = await action('import', '', raw)
      else if (verb === 'settings')
        result = await action(verb, plugin.id, { note })
      else if (verb === 'rollback')
        result = await action('update', plugin.id, { rollback: true })
      else result = await action(verb, plugin.id)
      if (result === false || result?.ok === false || result?.error)
        throw new Error(result?.error || '')
      setNotice(t('插件操作已完成。', 'Plugin action completed.'))
      dismiss()
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message
          ? failure.message
          : t('插件操作失败，请重试。', 'The plugin action failed. Try again.'),
      )
    } finally {
      setBusy(false)
    }
  }

  const verb = dialog?.verb
  const plugin = dialog?.plugin
  const replacement =
    verb === 'update'
      ? plugin.updateDetails
      : verb === 'rollback'
        ? plugin.rollbackDetails
        : null
  const details = replacement ? { ...plugin, ...replacement } : plugin
  const modalTitle =
    verb === 'source'
      ? t('导入社区插件', 'Import community plugin')
      : verb === 'import'
        ? t('预览社区插件', 'Preview community plugin')
        : verb === 'details'
          ? translated(t, plugin?.name, plugin?.id)
          : verb === 'settings'
            ? t('插件设置', 'Plugin settings')
            : verb
              ? t(...actionNames[verb]) +
                ' ' +
                translated(t, plugin.name, plugin.id)
              : ''

  return (
    <article className="toolCenter marketCenter">
      <div className="toolTop">
        <h1>{t('插件市场', 'Plugin marketplace')}</h1>
        <div className="marketToolbar">
          <label className="toolSearch">
            <Search />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('搜索插件', 'Search plugins')}
              placeholder={t('搜索插件…', 'Search plugins…')}
            />
          </label>
          <button
            type="button"
            className="primary"
            onClick={() => show({ verb: 'source' })}
          >
            <FileUp />
            {t('导入插件', 'Import plugin')}
          </button>
        </div>
      </div>
      <div className="toolFilters" aria-label={t('插件筛选', 'Plugin filters')}>
        {filters.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={filter === id ? 'on' : ''}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
        {categories.length > 0 && (
          <select
            aria-label={t('插件分类', 'Plugin category')}
            value={categories.includes(category) ? category : ''}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">{t('全部分类', 'All categories')}</option>
            {categories.map((value) => (
              <option key={value} value={value}>
                {categoryName(t, value)}
              </option>
            ))}
          </select>
        )}
      </div>
      {notice && (
        <p className="marketNotice" role="status">
          {notice}
        </p>
      )}
      {visible.length ? (
        <div className="toolCards marketCards">
          {visible.map((item) => {
            const { id } = item
            const title = translated(t, item.name, id)
            const { icon: Icon, color } = pluginUI(item)
            const mainVerb = !item.installed
              ? 'install'
              : !item.enabled
                ? 'enable'
                : 'open'
            const marked = pinned.includes(id)
            return (
              <section className="toolCard" key={id}>
                <div className="toolCardTop">
                  <span className={'toolGlyph tool-' + color}>
                    <Icon />
                  </span>
                  <span className="marketSource">
                    {item.official && <BadgeCheck />}
                    {item.official
                      ? t('官方', 'Official')
                      : t('社区', 'Community')}
                  </span>
                </div>
                <h2>{title}</h2>
                <small>
                  {categoryName(t, item.category)} · {item.author || '—'} · v
                  {item.version}
                </small>
                <p>{translated(t, item.description)}</p>
                <div className="marketStatus">
                  {item.enabled
                    ? t('已启用', 'Enabled')
                    : item.installed
                      ? t('已安装，未启用', 'Installed, disabled')
                      : t('未安装', 'Available')}
                  {item.update && (
                    <span>
                      {t('可更新', 'Update available')}
                      {typeof item.update === 'string'
                        ? ' · ' + item.update
                        : ''}
                    </span>
                  )}
                </div>
                <div className="toolBar marketCardActions">
                  {mainVerb === 'open' ? (
                    <button
                      type="button"
                      className="primary"
                      aria-label={t('打开', 'Open') + ' ' + title}
                      onClick={() => open?.(id)}
                    >
                      {t('打开', 'Open')}
                      <ArrowRight />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="primary"
                      aria-label={t(...actionNames[mainVerb]) + ' ' + title}
                      onClick={() => show({ verb: mainVerb, plugin: item })}
                    >
                      {mainVerb === 'install' && <Download />}
                      {t(...actionNames[mainVerb])}
                    </button>
                  )}
                  {item.update && item.installed && (
                    <button
                      type="button"
                      onClick={() => show({ verb: 'update', plugin: item })}
                    >
                      {t('更新', 'Update')}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t('详情', 'Details') + ' ' + title}
                    onClick={() => show({ verb: 'details', plugin: item })}
                  >
                    {t('详情', 'Details')}
                  </button>
                  {item.installed && (
                    <button
                      type="button"
                      aria-label={t('设置', 'Settings') + ' ' + title}
                      title={t('设置', 'Settings')}
                      onClick={() => show({ verb: 'settings', plugin: item })}
                    >
                      <Settings />
                    </button>
                  )}
                  {item.enabled && (
                    <button
                      type="button"
                      aria-pressed={marked}
                      onClick={() => pin?.(id)}
                    >
                      {marked
                        ? t('已收藏', 'Favorited')
                        : t('收藏', 'Favorite')}
                    </button>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        <p className="toolEmpty" role="status">
          {t('没有找到匹配的插件。', 'No plugins match your search.')}
        </p>
      )}

      <dialog
        ref={modal}
        className="marketDialog toolPanel"
        aria-labelledby="market-dialog-title"
        onCancel={(event) => {
          event.preventDefault()
          if (!busy) dismiss()
        }}
      >
        {dialog && (
          <>
            <div className="marketDialogHeading">
              <h2 id="market-dialog-title">{modalTitle}</h2>
              <button
                type="button"
                disabled={busy}
                onClick={dismiss}
                aria-label={t('关闭', 'Close')}
              >
                <X />
              </button>
            </div>
            {verb === 'source' ? (
              <form onSubmit={inspectImport}>
                <p>
                  {t(
                    '选择 JSON 清单文件，或粘贴清单内容。',
                    'Choose a JSON manifest file or paste the manifest.',
                  )}
                </p>
                <input
                  ref={picker}
                  hidden
                  type="file"
                  accept=".json,application/json"
                  onChange={loadFile}
                />
                <div className="toolBar">
                  <button type="button" onClick={() => picker.current.click()}>
                    <FileUp />
                    {t('选择 JSON 文件', 'Choose JSON file')}
                  </button>
                </div>
                <textarea
                  aria-label={t('JSON 清单', 'JSON manifest')}
                  value={source}
                  onChange={(event) => {
                    setSource(event.target.value)
                    setError('')
                  }}
                  spellCheck={false}
                />
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <div className="toolBar marketDialogActions">
                  <button
                    type="submit"
                    className="primary"
                    disabled={!source.trim()}
                  >
                    {t('预览清单', 'Preview manifest')}
                  </button>
                </div>
              </form>
            ) : verb === 'settings' ? (
              <form onSubmit={confirm}>
                <p>{translated(t, plugin.name, plugin.id)}</p>
                <label className="marketNote">
                  {t('备注', 'Note')}
                  <textarea
                    maxLength={2000}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </label>
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <div className="toolBar marketDialogActions">
                  <button type="submit" className="primary" disabled={busy}>
                    {t(...actionNames.settings)}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={confirm}>
                <p>{translated(t, plugin.description)}</p>
                {(verb === 'update' || verb === 'rollback') && !replacement && (
                  <p>
                    {t(
                      '以下为当前版本的权限和依赖。权限变化后需重新启用插件。',
                      'The permissions and dependencies below are for the current version. A permission change requires enabling the plugin again.',
                    )}
                  </p>
                )}
                <PluginDetails plugin={details} t={t} />
                {verb === 'update' && typeof plugin.update === 'string' && (
                  <p>
                    {t('更新到', 'Update to')} {plugin.update}
                  </p>
                )}
                {verb === 'rollback' && typeof plugin.rollback === 'string' && (
                  <p>
                    {t('回退到', 'Roll back to')} {plugin.rollback}
                  </p>
                )}
                {verb === 'import' && plugin.content && (
                  <details>
                    <summary>{t('内容预览', 'Content preview')}</summary>
                    <pre>{plugin.content}</pre>
                  </details>
                )}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <div className="toolBar marketDialogActions">
                  {verb === 'details' ? (
                    <>
                      {plugin.enabled && (
                        <button
                          type="button"
                          onClick={() => setDialog({ verb: 'disable', plugin })}
                        >
                          {t('停用', 'Disable')}
                        </button>
                      )}
                      {plugin.installed && (
                        <button
                          type="button"
                          onClick={() =>
                            setDialog({ verb: 'uninstall', plugin })
                          }
                        >
                          {t('卸载', 'Uninstall')}
                        </button>
                      )}
                      {plugin.installed && plugin.rollback && (
                        <button
                          type="button"
                          onClick={() =>
                            setDialog({ verb: 'rollback', plugin })
                          }
                        >
                          {t('回退', 'Roll back')}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={
                          verb === 'import'
                            ? () => {
                                setError('')
                                setDialog({ verb: 'source' })
                              }
                            : dismiss
                        }
                      >
                        {verb === 'import'
                          ? t('返回编辑', 'Back to editing')
                          : t('取消', 'Cancel')}
                      </button>
                      <button type="submit" className="primary" disabled={busy}>
                        {t(...actionNames[verb])}
                      </button>
                    </>
                  )}
                </div>
              </form>
            )}
          </>
        )}
      </dialog>
    </article>
  )
}
