;(() => {
  if (location.pathname === '/learn/authoring') {
    window.addEventListener('message', (e) => {
      if (
        e.origin === 'http://tauri.localhost' &&
        e.source === parent &&
        e.data?.studioSmoke
      ) {
        const title = document.querySelector('#statement-editor [name=title]')
        if (!title || title.value) return
        title.value = 'Test preview'
        document.querySelector('[name=description]').value = 'Formula $a+b$'
        document.querySelector('[data-preview=statement]')?.click()
      }
    })
  }
  if (location.pathname != '/learn/personal') return
  const q = (s) => document.querySelector(s)
  const link = q('a[href*="task=edit"][href*="problem="]')
  if (!location.search.includes('problem=') && link) {
    location.assign(link.href)
    return
  }
  parent.postMessage(
    {
      ready: true,
      section: 'personal-detail',
      hasId: location.search.includes('problem='),
    },
    'http://tauri.localhost',
  )
  let ticks = 0
  const check = async () => {
    if (++ticks < 15 && (!q('#atlasProblemModal.show') || !q('.atlas-problem')))
      return
    observer.disconnect()
    clearInterval(timer)
    const bg = (s) => (q(s) ? getComputedStyle(q(s)).backgroundColor : null)
    const result = {
      personalCheck: true,
      opened: !!q('#atlasProblemModal.show'),
      error: !!q('#atlasError:not(.d-none)'),
      rows: document.querySelectorAll('.atlas-problem').length,
    }
    parent.postMessage({ ...result, early: true }, 'http://tauri.localhost')
    for (const theme of ['dark', 'light']) {
      document.documentElement.dataset.theme =
        document.documentElement.dataset.bsTheme = theme
      await new Promise((resolve) => setTimeout(resolve, 450))
      result[theme] = [
        '.workspace',
        '.atlas-problem',
        '#atlasQuery',
        '#atlasStatus',
        '#atlasProblemModal .modal-content',
      ].map(bg)
    }
    parent.postMessage(result, 'http://tauri.localhost')
  }
  const observer = new MutationObserver(() => {
    if (q('#atlasProblemModal.show') && q('.atlas-problem')) check()
  })
  observer.observe(document.body, {
    subtree: true,
    attributes: true,
    childList: true,
  })
  const timer = setInterval(check, 500)
})()
