import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Clock3,
  GripVertical,
  LayoutGrid,
  Pin,
  Search,
  X,
} from 'lucide-react'
import { categoryName, PluginPanel, pluginUI, translated } from './PluginPanels'
import { readToolStorage, saveToolStorage } from './tool-download'
import './tools.css'

const empty = []
const orderKey = 'atlas.tools.order'
const recentKey = 'atlas.tools.recent'

function savedIds(key) {
  const values = readToolStorage(key, [])
  return Array.isArray(values)
    ? values.filter((value) => typeof value === 'string')
    : []
}

export default function Tools({
  t,
  plugins = empty,
  open,
  active,
  tabs = empty,
  close,
  pin,
  pinned = empty,
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [order, setOrder] = useState(() => savedIds(orderKey))
  const [recent, setRecent] = useState(() => savedIds(recentKey))
  const [dragOver, setDragOver] = useState(null)
  const dragged = useRef(null)
  const heading = useRef(null)
  const search = useRef(null)
  const available = plugins.filter(
    (plugin) =>
      plugin.installed &&
      plugin.enabled &&
      !(plugin.official && plugin.id === 'coach'),
  )
  const byId = new Map(available.map((plugin) => [plugin.id, plugin]))
  const ids = [...new Set([...order, ...available.map((plugin) => plugin.id)])]
  const opened = tabs.filter((id) => byId.has(id))
  const selected = opened.includes(active) ? active : null
  const categories = [
    ...new Set(available.map((plugin) => plugin.category).filter(Boolean)),
  ].sort()

  useEffect(() => saveToolStorage(orderKey, order), [order])
  useEffect(() => saveToolStorage(recentKey, recent), [recent])
  useEffect(() => {
    if (selected)
      setRecent((current) =>
        current[0] === selected
          ? current
          : [selected, ...current.filter((id) => id !== selected)].slice(0, 20),
      )
  }, [selected])

  const match = query.trim().toLowerCase()
  const matchingIds = filter === 'recent' ? recent : ids
  const visible = matchingIds
    .map((id) => byId.get(id))
    .filter((plugin) => {
      if (!plugin || (filter === 'pinned' && !pinned.includes(plugin.id)))
        return false
      if (filter.startsWith('category:') && plugin.category !== filter.slice(9))
        return false
      return [
        plugin.id,
        plugin.author,
        translated((zh) => zh, plugin.name),
        translated((zh, en) => en, plugin.name),
        translated((zh) => zh, plugin.description),
        translated((zh, en) => en, plugin.description),
      ]
        .join(' ')
        .toLowerCase()
        .includes(match)
    })

  if (filter !== 'recent')
    visible.sort(
      (a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)),
    )

  function enter(id, focusPanel = false) {
    open?.(id)
    if (focusPanel) requestAnimationFrame(() => heading.current?.focus())
  }

  function browse() {
    open?.(null)
    requestAnimationFrame(() => search.current?.focus())
  }

  function move(from, to) {
    if (
      !from ||
      !to ||
      from === to ||
      pinned.includes(from) !== pinned.includes(to)
    )
      return
    const next = ids.filter((id) => id !== from)
    next.splice(ids.indexOf(to), 0, from)
    setOrder(next)
  }

  function endDrag() {
    dragged.current = null
    setDragOver(null)
  }

  function tabKeys(event, id) {
    const index = opened.indexOf(id)
    let target
    if (event.key === 'ArrowLeft')
      target = opened[(index + opened.length - 1) % opened.length]
    if (event.key === 'ArrowRight') target = opened[(index + 1) % opened.length]
    if (event.key === 'Home') target = opened[0]
    if (event.key === 'End') target = opened.at(-1)
    if (event.key === 'Delete') {
      event.preventDefault()
      close?.(id)
    } else if (target) {
      event.preventDefault()
      enter(target)
      document.getElementById('atlas-tool-tab-' + target)?.focus()
    }
  }

  const filters = [
    ['all', t('全部', 'All')],
    ['pinned', t('收藏', 'Favorites'), Pin],
    ['recent', t('最近使用', 'Recent'), Clock3],
    ...categories.map((category) => [
      'category:' + category,
      categoryName(t, category),
    ]),
  ]
  const validFilter = filters.some(([id]) => id === filter)
  useEffect(() => {
    if (!validFilter) setFilter('all')
  }, [validFilter])

  return (
    <article className="toolCenter">
      {opened.length > 0 && (
        <div className="toolTabBar">
          <button
            type="button"
            className={!selected ? 'on' : ''}
            aria-pressed={!selected}
            onClick={browse}
          >
            <LayoutGrid />
            {t('工具目录', 'Tool catalog')}
          </button>
          <div
            className="toolTabs"
            role="tablist"
            aria-label={t('打开的工具', 'Open tools')}
          >
            {opened.map((id) => {
              const plugin = byId.get(id)
              const { icon: Icon } = pluginUI(plugin)
              const title = translated(t, plugin.name, id)
              const closeLabel = t('关闭', 'Close') + ' ' + title
              return (
                <div
                  key={id}
                  role="presentation"
                  className={'toolTab' + (id === selected ? ' on' : '')}
                >
                  <button
                    type="button"
                    id={'atlas-tool-tab-' + id}
                    role="tab"
                    aria-selected={id === selected}
                    aria-controls={'atlas-tool-panel-' + id}
                    tabIndex={!selected ? 0 : id === selected ? 0 : -1}
                    onClick={() => enter(id)}
                    onKeyDown={(event) => tabKeys(event, id)}
                  >
                    <Icon />
                    <span>{title}</span>
                  </button>
                  <button
                    type="button"
                    className="toolTabClose"
                    onClick={() => close?.(id)}
                    aria-label={closeLabel}
                    title={closeLabel}
                  >
                    <X />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
      <div hidden={Boolean(selected)}>
        <div className="toolTop">
          <h1>{t('工具中心', 'Tools')}</h1>
          <label className="toolSearch">
            <Search />
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('搜索工具', 'Search tools')}
              placeholder={t('搜索工具…', 'Search tools…')}
            />
          </label>
        </div>
        <div
          className="toolFilters"
          aria-label={t('工具分类', 'Tool categories')}
        >
          {filters.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className={filter === id ? 'on' : ''}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {Icon && <Icon />}
              {label}
            </button>
          ))}
        </div>
        {visible.length ? (
          <div className="toolCards">
            {visible.map((plugin, index) => {
              const { id } = plugin
              const { icon: Icon, color } = pluginUI(plugin)
              const favorite = pinned.includes(id)
              const title = translated(t, plugin.name, id)
              const pinTitle = favorite
                ? t('取消收藏', 'Remove favorite')
                : t('收藏', 'Favorite')
              const dragTitle = t(
                '拖动或按方向键排序',
                'Drag or use arrow keys to reorder',
              )
              return (
                <section
                  className={
                    'toolCard' + (dragOver === id ? ' toolDragOver' : '')
                  }
                  key={id}
                  onDragOver={(event) => {
                    if (
                      dragged.current &&
                      dragged.current !== id &&
                      pinned.includes(dragged.current) === favorite
                    ) {
                      event.preventDefault()
                      event.dataTransfer.dropEffect = 'move'
                      setDragOver(id)
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    move(dragged.current, id)
                    endDrag()
                  }}
                >
                  <div className="toolCardTop">
                    <span className={'toolGlyph tool-' + color}>
                      <Icon />
                    </span>
                    <span className="toolCardActions">
                      <button
                        type="button"
                        className={favorite ? 'on' : ''}
                        title={pinTitle}
                        aria-label={pinTitle + ' ' + title}
                        aria-pressed={favorite}
                        onClick={() => pin?.(id)}
                      >
                        <Pin />
                      </button>
                      {filter !== 'recent' && (
                        <span
                          className="toolGrip"
                          draggable
                          tabIndex={0}
                          title={dragTitle}
                          aria-label={dragTitle}
                          onKeyDown={(event) => {
                            const offset = ['ArrowUp', 'ArrowLeft'].includes(
                              event.key,
                            )
                              ? -1
                              : ['ArrowDown', 'ArrowRight'].includes(event.key)
                                ? 1
                                : 0
                            if (!offset) return
                            event.preventDefault()
                            move(id, visible[index + offset]?.id)
                          }}
                          onDragStart={(event) => {
                            dragged.current = id
                            event.dataTransfer.effectAllowed = 'move'
                            event.dataTransfer.setData('text/plain', id)
                          }}
                          onDragEnd={endDrag}
                        >
                          <GripVertical />
                        </span>
                      )}
                    </span>
                  </div>
                  <h2>{title}</h2>
                  <p>{translated(t, plugin.description)}</p>
                  <button
                    className="toolOpen"
                    type="button"
                    onClick={() => enter(id, true)}
                    aria-label={t('打开', 'Open') + ' ' + title}
                  >
                    {t('打开', 'Open')}
                    <ArrowRight />
                  </button>
                </section>
              )
            })}
          </div>
        ) : (
          <p className="toolEmpty" role="status">
            {t('没有找到匹配的工具。', 'No tools match your search.')}
          </p>
        )}
      </div>
      {opened.map((id) => {
        const plugin = byId.get(id)
        return (
          <div
            key={id}
            id={'atlas-tool-panel-' + id}
            role="tabpanel"
            aria-labelledby={'atlas-tool-tab-' + id}
            hidden={id !== selected}
          >
            <div className="toolWorkspaceHead">
              <h1 tabIndex={-1} ref={id === selected ? heading : null}>
                {translated(t, plugin.name, id)}
              </h1>
            </div>
            <PluginPanel plugin={plugin} t={t} />
          </div>
        )
      })}
    </article>
  )
}
