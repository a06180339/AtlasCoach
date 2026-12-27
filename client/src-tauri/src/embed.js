;(() => {
  const host = 'http://tauri.localhost'
  const css = document.createElement('style')
  css.textContent = `
 .layout>.navigation,.stage>.topbar,.navigation#atlas-navigation,.topbar{display:none!important}
 .layout{display:block!important;grid-template-columns:1fr!important}
 .stage{margin:0!important;width:100%!important}
 #content{padding:18px clamp(18px,2.4vw,48px)!important;max-width:1750px!important;margin:auto}
 :root[data-theme=dark]{--page:#151b25;--surface:#1c2533;--sidebar:#111821;--raised:#283447;--ink:#e8edf6;--accent:#adc6ff;--action:#5367ce;--line:#394960;--quiet-line:#303d50}
 :root{--lx:#357fbb}
 body{min-height:100vh}
 a[href*="task=import"],a[href*="task=bank"],[data-bank-section=import],[data-bank-section=settings],.bank-luogu-settings{display:none!important}
 `
  document.head.append(css)
  for (const link of document.querySelectorAll('a[href]')) {
    if (
      link.origin === location.origin &&
      /^\/learn\/(journal|ability|review|problem\/pig)(\/|$)/.test(
        link.pathname,
      )
    ) {
      link.hidden = true
    }
  }
  window.addEventListener('message', async (e) => {
    if (e.origin !== host || e.source !== parent) return
    if (e.data?.theme === 'light' || e.data?.theme === 'dark') {
      document.documentElement.dataset.theme =
        document.documentElement.dataset.bsTheme = e.data.theme
      localStorage.setItem('atlas-theme', e.data.theme)
    }
    if (
      ['draft', 'review', 'difficulty'].includes(e.data?.take) &&
      location.pathname.startsWith('/learn/authoring')
    ) {
      const mode = e.data.take
      const title =
        document
          .querySelector('#statement-editor [name="title"]')
          ?.value.trim() || ''
      if (mode !== 'difficulty') {
        const text =
          document.querySelector('textarea[name=solution]')?.value ||
          getSelection()?.toString() ||
          ''
        parent.postMessage({ mode, text, title, source: 'authoring' }, host)
        return
      }
      const fields = {
        background: '背景',
        description: '题目描述',
        input: '输入格式',
        output: '输出格式',
        hint: '提示与数据范围',
      }
      const sections = Object.entries(fields)
        .map(([field, label]) => {
          const value = document
            .querySelector('#statement-editor [name="' + field + '"]')
            ?.value.trim()
          return value && !/^#{1,6}\s+[^\n]+$/.test(value)
            ? '## ' + label + '\n' + value
            : ''
        })
        .filter(Boolean)
      const samples = Array.from(
        document.querySelectorAll('#author-samples .author-sample'),
        (sample, i) => {
          const input = sample.querySelector('[name=sample_input]')?.value || ''
          const output =
            sample.querySelector('[name=sample_output]')?.value || ''
          return input.trim() || output.trim()
            ? '## 样例 ' + (i + 1) + '\n输入\n' + input + '\n输出\n' + output
            : ''
        },
      ).filter(Boolean)
      const missing = !sections.length && !samples.length
      const text = missing
        ? ''
        : [title && '# ' + title, ...sections, ...samples]
            .filter(Boolean)
            .join('\n\n')
      parent.postMessage(
        { mode, text, title, source: 'authoring', missing },
        host,
      )
    } else if (
      e.data?.take === 'difficulty' &&
      location.pathname.startsWith('/learn/problem/atlas/')
    ) {
      let title =
        document.querySelector('#content h1')?.textContent.trim() || ''
      let text = ''
      try {
        const id = decodeURIComponent(
          location.pathname.slice('/learn/problem/atlas/'.length),
        )
        const response = await fetch(
          '/api/atlas-coach/statement?' + new URLSearchParams({ id }),
          { cache: 'no-store' },
        )
        if (response.ok) {
          const result = await response.json()
          title = result.title || title
          text = result.text || ''
        }
      } catch {}
      parent.postMessage(
        {
          mode: 'difficulty',
          text,
          title,
          source: 'personal',
          missing: !text.trim(),
        },
        host,
      )
    }
  })
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target.closest?.('a[href]')
      if (!a) return
      if (a.origin === location.origin && a.pathname.startsWith('/learn/'))
        a.target = '_self'
      else if (
        ['https:', 'http:', 'obsidian:'].includes(a.protocol) &&
        a.origin !== location.origin
      ) {
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
      }
    },
    true,
  )
  const notify = () =>
    parent.postMessage(
      {
        section: location.pathname.startsWith('/learn/authoring')
          ? 'authoring'
          : document.body.dataset.section,
        studioForm: !!document.querySelector('#statement-editor'),
        notesPage: !!document.querySelector('.books'),
        height: innerHeight,
        ready: !!document.querySelector('#content'),
        nodes: document.querySelectorAll('svg text').length,
      },
      host,
    )
  window.addEventListener('load', notify)
  window.addEventListener('resize', notify)
  setTimeout(notify, 1300)
})()
;(() => {
  const id = new URLSearchParams(location.search).get('plan')
  if (id && location.pathname === '/learn/training') {
    const observer = new MutationObserver(focusPlan)
    function focusPlan() {
      const item = document.querySelector(
        '[data-plan-id="' + CSS.escape(id) + '"]',
      )
      if (!item) return
      observer.disconnect()
      item.scrollIntoView({ block: 'center' })
      item.style.outline = '2px solid var(--accent)'
    }
    observer.observe(document.body, { childList: true, subtree: true })
    focusPlan()
    setTimeout(() => observer.disconnect(), 12000)
  }
  for (const a of document.querySelectorAll('a[href]')) {
    if (
      a.origin === location.origin &&
      ['/learn/settings', '/learn/bank'].includes(a.pathname) &&
      ['bank', 'import'].includes(new URL(a.href).searchParams.get('task'))
    )
      a.hidden = true
  }
})()
