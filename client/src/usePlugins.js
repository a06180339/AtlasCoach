import { useEffect, useState } from 'react'

function savedPins() {
  try {
    const ids = JSON.parse(localStorage.getItem('atlas.pluginPins'))
    if (Array.isArray(ids)) return ids.filter((x) => typeof x === 'string')
  } catch {}
  return []
}

export function usePlugins(api, go, coach, fail) {
  const [plugins, set] = useState([]),
    [pinned, setPinned] = useState(savedPins)
  const [tabs, changeTabs] = useState([]),
    [active, select] = useState(null)
  const available = (id) =>
    plugins.some((p) => p.id === id && p.enabled && p.installed)
  function apply(result) {
    if (!Array.isArray(result?.plugins))
      throw new Error('Invalid plugin catalog')
    set(result.plugins)
    const enabled = (id) =>
      result.plugins.some((p) => p.id === id && p.installed && p.enabled)
    changeTabs((items) => items.filter(enabled))
    select((id) => (enabled(id) ? id : null))
    if (!enabled('coach')) coach(null)
  }
  useEffect(() => {
    api('plugins').then(apply).catch(fail)
  }, [])
  async function action(verb, id, extra) {
    const result = await api('plugins', { verb, id, extra })
    apply(result)
    return result
  }
  function open(id) {
    if (id && !available(id)) {
      go('market')
      return
    }
    if (id === 'coach') {
      coach({ mode: 'coach' })
      return
    }
    if (id) changeTabs((items) => (items.includes(id) ? items : [...items, id]))
    select(id)
    go('tools')
  }
  function close(id) {
    const next = tabs.filter((x) => x !== id)
    changeTabs(next)
    if (id === active) select(next.at(-1) || null)
  }
  function pin(id) {
    const next = pinned.includes(id)
      ? pinned.filter((x) => x !== id)
      : [...pinned, id]
    setPinned(next)
    localStorage.setItem('atlas.pluginPins', JSON.stringify(next))
  }
  return { plugins, pinned, available, open, close, pin, tabs, active, action }
}
