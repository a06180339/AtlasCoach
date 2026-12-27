// Called only by Atlas' embedded pages. Labels change in place without reloading forms.
function installLibraryLanguage(labels, topics) {
  const personal = /^\/learn\/(personal|problem\/atlas)(\/|$)/.test(
    location.pathname,
  )
  const files = /^\/learn\/(files|preview)(\/|$)/.test(location.pathname)
  if (!personal && !files && document.body.dataset.section !== 'personal')
    return

  const original = new WeakMap()
  const lookup = (table, key) => (Object.hasOwn(table, key) ? table[key] : key)
  const spanish = (value) => language === 'es' ? lookup(window.atlasSpanish || {}, value) : value
  const topic = (name) => spanish(lookup(topics, name))
  const translate = (text) => {
    const key = text.trim()
    let value = lookup(labels, key)
    if (value === key) value = lookup(labels, key.replaceAll('−', '-'))
    if (value === key)
      value = key
        .replace(
          /^(\d+) 份文档( · (\d+) 份文件无法读取)?$/,
          (_, n, err, m) =>
            n +
            (n === '1' ? ' document' : ' documents') +
            (err ? ' · ' + m + ' unreadable' : ''),
        )
        .replace(
          /^(\d+) 个匹配文件$/,
          (_, n) => n + (n === '1' ? ' matching file' : ' matching files'),
        )
        .replace(/^(\d+) 份 Markdown$/, '$1 Markdown files')
        .replace(/^\/ (\d+) 题\s*·\s*已通过 (\d+)$/, '/ $1 · $2 solved')
        .replace(
          /^同类参考 · (.+) (\d+) 题$/,
          (_, name, n) => topic(name) + ' · ' + n + ' similar problems',
        )
        .replace(
          /^当前复习 (.+)$/,
          (_, date) => 'Next review: ' + lookup(labels, date),
        )
        .replace(
          /^复习 (\d+) 次 · (.*)$/,
          (_, count, next) =>
            'Reviews: ' +
            count +
            ' · ' +
            lookup(labels, next).replace(/^下次 /, 'Next: '),
        )
        .replace(/^下次复习 /, 'Next review: ')
        .replace(/ · 间隔 (\d+) 天/g, ' · $1 days')
        .replace(/ · 更新于 /, ' · Updated ')
        .replace(/ · 待复习$/, ' · Due for review')
        .replace(/ · 估算$/, ' · Estimate')
        .replace(
          /^(学校 OJ|洛谷|待做|只写思路|已跳过|Atlas 已通过|已通过|个人题解|知识笔记|独立笔记|自编题|归档)(?= · )/,
          (m) => lookup(labels, m),
        )
        .replace(/(已写题解|待写题解)$/, (m) => lookup(labels, m))
    return text.replace(key, () => spanish(value))
  }
  let language = 'zh'
  let english = false
  function update(node, attr, render) {
    const value = attr ? node.getAttribute(attr) : node.data
    if (!value?.trim()) return
    const saved = original.get(node) || new Map()
    const prior = saved.get(attr)
    const source = prior?.display === value ? prior.source : value
    const display = english ? render(source) : source
    if (display === value) return
    if (node.parentElement?.matches('option:not([value])'))
      node.parentElement.value = source
    saved.set(attr, { source, display })
    original.set(node, saved)
    if (attr) node.setAttribute(attr, display)
    else node.data = display
  }
  const skip =
    'pre,code,script,style,textarea,dd,.atlas-problem-title,#atlasProblemTitle,.book strong,.book:not([href*="/authoring/"]) small:not(:first-of-type),#lx-notes label span,.file-item div>a:not(.button,.lx-chip),.lx-problem strong,.timeline,.markdown,.file-preview-text,.atlas-event-title,.atlas-problem-main strong'
  function render(el) {
    if (!el || el.closest('script,style,code,pre')) return
    for (const attr of ['aria-label', 'placeholder', 'title'])
      if (el.hasAttribute(attr)) update(el, attr, translate)
    if (el.closest(skip)) return
    if (
      el.matches('h1') &&
      /^\/learn\/(preview|problem)/.test(location.pathname)
    )
      return
    if (el.matches('.bar h2') && !location.pathname.includes('/files/note-'))
      return
    if (
      el.matches('section>a:not(.button)') &&
      el.href.includes('/problem/atlas/')
    )
      return
    if (el.matches('option[value*="/files/problem-"]')) return
    const isTopic = el.matches(
      '.lx-problem .lx-chip, .file-item .lx-chip,select[name=node] option,option[value*="/files/topic-"],#atlasNodeFilter option,#atlasEditNode option,#atlasExtraNodes label,#atlasTagEditors label:has(input[type=checkbox]),.atlas-problem-main>small,.file-item small a,.atlas-node-option,.atlas-tag',
    )
    for (const node of el.childNodes) {
      if (node.nodeType !== 3) continue
      update(node, null, (text) => {
        if (isTopic) {
          if (Object.hasOwn(topics, text.trim())) return topic(text.trim())
          return text
            .trim()
            .split(/( \/ | · | > )/)
            .map((s) => lookup(labels, topic(s)))
            .join('')
        }
        return translate(text)
      })
    }
  }
  const observer = new MutationObserver((records) => {
    observer.disconnect()
    const changed = new Set()
    for (const r of records) {
      changed.add(r.target.nodeType === 3 ? r.target.parentElement : r.target)
      for (const node of r.addedNodes)
        if (node.nodeType === 1) {
          changed.add(node)
          node.querySelectorAll('*').forEach((child) => changed.add(child))
        }
    }
    changed.forEach(render)
    observe()
  })
  function observe() {
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    })
  }
  window.addEventListener('message', (e) => {
    if (
      e.origin !== 'http://tauri.localhost' ||
      e.source !== parent ||
      !['zh', 'en', 'es'].includes(e.data?.lang)
    )
      return
    if (language === e.data.lang) return
    language = e.data.lang
    english = language !== 'zh'
    observer.disconnect()
    document.body.querySelectorAll('*').forEach(render)
    if (english) observe()
  })
}
