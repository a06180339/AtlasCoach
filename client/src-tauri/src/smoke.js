if (window === top && !window.__atlasSmoke) {
  window.__atlasSmoke = true
  const report = { messages: [], errors: [] }
  addEventListener('error', (e) =>
    report.errors.push(String(e.message).slice(0, 200)),
  )
  addEventListener('unhandledrejection', (e) =>
    report.errors.push(String(e.reason).slice(0, 200)),
  )
  addEventListener('message', (e) => {
    if (e.origin === 'http://atlas.localhost' && e.data?.ready)
      report.messages.push(e.data)
  })
  const wait = (n) => new Promise((r) => setTimeout(r, n))
  addEventListener('load', async () => {
    const invoke = window.__TAURI__.core.invoke
    report.viewport = [innerWidth, innerHeight, devicePixelRatio]
    report.initial = location.hash
    report.routes = []
    addEventListener('hashchange', () =>
      report.routes.push(location.hash.split('?')[0]),
    )
    await wait(4200)
    report.initialTitle = document.querySelector('header b')?.textContent
    report.dashboard = !!document.querySelector('.hero')
    for (const route of [
      'planner',
      'local',
      'insights/dashboard',
      'insights/graph',
      'insights/bank?q=P1001',
    ]) {
      try {
        const x = await invoke('query', { route, payload: null })
        report[route] =
          x.summary?.bank_size || x.nodes?.length || x.items?.length || true
      } catch (e) {
        report.errors.push(String(e).slice(0, 100))
      }
    }
    for (const path of [
      'dashboard',
      'bank',
      'sessions',
      'calendar',
      'reports',
      'ability',
      'knowledge',
      'editor',
      'files',
      'authoring',
    ]) {
      location.hash = '/' + path
      await wait(700)
      for (let n = 0; n < 40; n++) {
        if (
          (path !== 'bank' || document.querySelector('tr')) &&
          (path !== 'knowledge' || document.querySelector('.branch')) &&
          (path !== 'editor' ||
            report.messages.find((m) => m.section === 'knowledge'))
        )
          break
        await wait(150)
      }
      await wait(600)
      if (
        path === 'authoring' &&
        report.messages.some((m) => m.studioForm && m.notesPage === false) &&
        report.messages.some((m) => m.notesPage)
      ) {
        const before = document.querySelector('iframe')
        const preview = async () => {
          for (let i = 0; i < 35; i++) {
            const element = document.querySelector('.documentPreview[open]')
            if (element) {
              element.querySelector('button').click()
              return true
            }
            await wait(100)
          }
          return false
        }
        before.contentWindow.postMessage(
          { studioSmoke: true },
          'http://atlas.localhost',
        )
        report.previewOpened = await preview()
      }
      const f = document.querySelector('iframe')?.getBoundingClientRect()
      report[path] = {
        actions: document.querySelectorAll('header .actions button').length,
        title: document.querySelector('header b')?.textContent,
        hash: location.hash,
        hero: !!document.querySelector('.hero'),
        branches: document.querySelectorAll('.branch').length,
        visible: !!document.querySelector('main'),
        rows: document.querySelectorAll('tr').length,
        gap: f ? innerHeight - f.bottom : null,
        width: f?.width,
        height: f?.height,
      }
    }
    report.journalEntry = !![...document.querySelectorAll('nav button')].find(
      (x) => /学习档案|Journal/.test(x.textContent),
    )
    location.hash = '/reports'
    await wait(600)
    report.tqi = !!document.querySelector('.quality')
    report.week = document.querySelectorAll('.days>div').length
    location.hash = '/ability'
    await wait(1450)
    report.calibration = document.querySelectorAll('.bands h4').length
    report.groups = document.querySelectorAll('.group.meter').length
    location.hash = '/reports'
    await wait(650)
    report.ojNames = [...document.querySelectorAll('.ojTotals h3')].map(
      (e) => e.textContent,
    )
    location.hash = '/market'
    await wait(1600)
    report.market = !!document.querySelector('main input')
    const catalog = await invoke('query', { route: 'plugins', payload: null })
    report.pluginCount = catalog.plugins.length
    report.active = catalog.plugins.filter((p) => p.enabled).length
    location.hash = '/tools'
    await wait(1600)
    report.tools = !!document.querySelector('main input')
    const launch = async (text) => {
      const el = [...document.querySelectorAll('main button.toolOpen')].find(
        (b) => text.test(b.getAttribute('aria-label')),
      )
      if (el) {
        el.click()
        await wait(1800)
        return true
      }
      return false
    }
    report.calc = await launch(/计算器|Calculator/i)
    report.calcOpened = !!document.querySelector(
      '#atlas-tool-panel-calculator input',
    )
    location.hash = '/dashboard'
    await wait(450)
    location.hash = '/knowledge?node=missing-check'
    for (let i = 0; i < 35 && !document.querySelector('.trunk'); i++)
      await wait(160)
    await wait(700)
    report.fallback = !!document.querySelector('.trunk')
    location.hash = '/topics'
    await wait(1450)
    report.graph = !!document.querySelector('main>article select')
    addEventListener('message', (e) => {
      if (e.origin === 'http://atlas.localhost' && e.data?.personalCheck) {
        if (e.data.early) report.personalEarly = e.data
        else report.personalCheck = e.data
      }
    })
    location.hash = '/settings'
    await wait(800)
    const uid = document.querySelector('input[name=uid]')
    report.luoguInput =
      !!uid && uid.required && uid.form.querySelectorAll('button').length >= 2
    location.hash = '/personal'
    for (let i = 0; i < 125 && !report.personalCheck; i++) await wait(180)
    await invoke('inspect', { report })
  })
}
