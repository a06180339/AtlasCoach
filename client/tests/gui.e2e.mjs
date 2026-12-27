import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const client = fileURLToPath(new URL('../', import.meta.url))
const fixture = fileURLToPath(new URL('./gui_registry.py', import.meta.url))
const project = resolve(client, '..')
const origin = 'http://atlas.test'
const browserPath =
  process.env.ATLAS_GUI_BROWSER ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find(existsSync)
assert.ok(
  browserPath,
  'Set ATLAS_GUI_BROWSER to an installed Chrome, Chromium or Edge executable.',
)
const temp = await mkdtemp(join(tmpdir(), 'atlas-gui-test-'))
const dist = join(temp, 'dist')
const profile = join(temp, 'atlas-profile')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}
const children = []
const timeout = 15_000

function start(executable, args, stdio) {
  const process = spawn(executable, args, {
    cwd: project,
    stdio,
    windowsHide: true,
  })
  const done = new Promise((resolve, reject) => {
    process.once('error', reject)
    process.once('close', (code, signal) => resolve({ code, signal }))
  })
  done.catch(() => {})
  const child = { process, done }
  children.push(child)
  return child
}

function jsonLines(child) {
  const read = createInterface({ input: child.process.stdout })[
    Symbol.asyncIterator
  ]()
  let pending = Promise.resolve()
  const send = async (payload, notification = false) => {
    child.process.stdin.write(JSON.stringify(payload) + '\n')
    if (notification) return
    const reply = await read.next()
    assert.ok(!reply.done, 'Fixture exited before replying')
    return JSON.parse(reply.value)
  }
  return (payload, notification) => {
    const next = pending.then(() => send(payload, notification))
    pending = next.catch(() => {})
    return next
  }
}

function browserPipe(child) {
  let index = 0
  let buffer = ''
  let onEvent = () => {}
  const pending = new Map()
  child.process.stdio[4].setEncoding('utf8').on('data', (data) => {
    buffer += data
    let delimiter
    while ((delimiter = buffer.indexOf('\0')) >= 0) {
      const message = JSON.parse(buffer.slice(0, delimiter))
      buffer = buffer.slice(delimiter + 1)
      if (!message.id) {
        onEvent(message)
        continue
      }
      const job = pending.get(message.id)
      if (!job) continue
      pending.delete(message.id)
      clearTimeout(job.timer)
      if (message.error) job.reject(new Error(message.error.message))
      else job.resolve(message.result)
    }
  })
  child.process.stdio[3].on('error', () => {})
  const fail = (failure) => {
    for (const { timer, reject } of pending.values()) {
      clearTimeout(timer)
      reject(failure)
    }
    pending.clear()
  }
  child.done.then(
    ({ code }) => fail(new Error('Browser exited with code ' + code)),
    fail,
  )
  return {
    listen(fn) {
      onEvent = fn
    },
    send(method, params = {}, sessionId) {
      const id = ++index
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error('Timed out waiting for ' + method))
        }, timeout)
        pending.set(id, { resolve, reject, timer })
        child.process.stdio[3].write(
          JSON.stringify({ id, method, params, sessionId }) + '\0',
        )
      })
    },
  }
}

async function until(description, check) {
  const start = Date.now()
  do {
    const result = await check()
    if (result) return result
    await delay(45)
  } while (Date.now() - start < timeout)
  assert.fail('Timed out waiting for ' + description)
}

function tauriFixture() {
  window.__TAURI__ = {
    core: {
      async invoke(command, parameters) {
        const response = await fetch('/fixture-api', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ command, ...parameters }),
        })
        const message = await response.json()
        if (message.error) throw message.error
        return message.result
      },
    },
  }
}

function buttonAt(scope, name) {
  const button = [...document.querySelectorAll(scope)].find(
    (node) =>
      !node.disabled &&
      node.getClientRects().length > 0 &&
      (node.getAttribute('aria-label') === name ||
        node.textContent.trim() === name ||
        name === null),
  )
  if (!button) return null
  button.scrollIntoView({ block: 'center', inline: 'center' })
  const { left, top, width, height } = button.getBoundingClientRect()
  return { x: left + width / 2, y: top + height / 2 }
}

let cdp
try {
  await build({
    root: client,
    configFile: join(client, 'desktop.config.ts'),
    logLevel: 'error',
    build: { outDir: dist },
  })
  const registry = start(
    process.env.ATLAS_GUI_PYTHON || 'python',
    ['-B', '-u', fixture, profile],
    ['pipe', 'pipe', 'inherit'],
  )
  const registryCall = jsonLines(registry)
  const initial = await registryCall(null)
  assert.ok(
    initial.result.plugins.some(
      (plugin) => plugin.id === 'calculator' && plugin.enabled,
    ),
  )

  const mcp = start(
    process.execPath,
    [join(project, 'mcp', 'calculator.mjs'), '--state-dir', profile],
    ['pipe', 'pipe', 'inherit'],
  )
  const rpc = jsonLines(mcp)
  let rpcId = 0
  async function mcpRequest(method, params) {
    const id = ++rpcId
    const reply = await rpc({ jsonrpc: '2.0', id, method, params })
    assert.equal(reply.id, id)
    assert.ok(reply.result, method + ' returned an MCP error')
    return reply.result
  }
  await mcpRequest('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'atlas-gui-test', version: '1' },
  })
  await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, true)

  const browser = start(
    browserPath,
    [
      '--headless=new',
      '--remote-debugging-pipe',
      '--no-first-run',
      '--disable-gpu',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-default-apps',
      '--no-default-browser-check',
      '--no-proxy-server',
      '--window-size=1280,900',
      '--user-data-dir=' + join(temp, 'browser'),
      ...(process.env.ATLAS_GUI_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
      'about:blank',
    ],
    ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
  )
  let browserLogs = ''
  browser.process.stderr.on('data', (data) => {
    browserLogs = (browserLogs + data).slice(-6000)
  })
  cdp = browserPipe(browser)
  const { targetId } = await cdp
    .send('Target.createTarget', { url: 'about:blank' })
    .catch((error) => {
      throw new Error(error.message + '\n' + browserLogs)
    })
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  })
  const send = (method, params) => cdp.send(method, params, sessionId)
  const errors = []
  const actions = []
  let planner = { rev: 0, prefs: { theme: 'dark', lang: 'zh' }, items: [] }

  async function response(request) {
    const url = new URL(request.url)
    if (url.origin !== origin) return [404, 'text/plain', '']
    if (url.pathname === '/fixture-api') {
      const { command, route, payload } = JSON.parse(request.postData)
      if (command === 'resident_mode')
        return [200, 'application/json', '{"result":null}']
      assert.equal(command, 'query')
      if (route === 'insights/graph') {
        return [200, 'application/json', JSON.stringify({result:{
          nodes:[{id:'root',name:'核心算法知识图谱'},{id:'dp',name:'动态规划'},{id:'custom',name:'My topic'}],
          edges:['dp','custom'].map(target=>({source:'root',target,kind:'taxonomy'})),
        }})]
      }
      if (route === 'plugins') {
        if (payload) actions.push(payload)
        return [
          200,
          'application/json',
          JSON.stringify(await registryCall(payload)),
        ]
      }
      if (route === 'planner') {
        if (payload) {
          const { action, rev, ...prefs } = payload
          assert.equal(action, 'prefs')
          assert.equal(rev, planner.rev)
          planner = {
            ...planner,
            rev: rev + 1,
            prefs: { ...planner.prefs, ...prefs },
          }
        }
        return [200, 'application/json', JSON.stringify({ result: planner })]
      }
      return [200, 'application/json', '{"result":{}}']
    }
    const pathname =
      url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)
    const file = resolve(dist, '.' + pathname)
    const target = relative(dist, file)
    if (target === '..' || target.startsWith('..' + sep))
      return [404, 'text/plain', '']
    try {
      return [
        200,
        mime[extname(file)] || 'application/octet-stream',
        await readFile(file),
      ]
    } catch {
      return [404, 'text/plain', '']
    }
  }

  cdp.listen((message) => {
    if (message.method === 'Runtime.exceptionThrown')
      errors.push(
        message.params.exceptionDetails.exception?.description ||
          message.params.exceptionDetails.text,
      )
    if (message.method !== 'Fetch.requestPaused') return
    const { requestId, request } = message.params
    response(request)
      .then(([responseCode, type, body]) =>
        send('Fetch.fulfillRequest', {
          requestId,
          responseCode,
          responseHeaders: [{ name: 'Content-Type', value: type }],
          body: Buffer.from(body).toString('base64'),
        }),
      )
      .catch((error) => {
        errors.push(error.message)
        send('Fetch.failRequest', { requestId, errorReason: 'Failed' }).catch(
          () => {},
        )
      })
  })

  await send('Runtime.enable')
  await send('Page.enable')
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + tauriFixture.toString() + ')()',
  })
  await send('Page.navigate', { url: origin + '/#/market' })

  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails)
      throw new Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text,
      )
    return result.result.value
  }
  const text = (selector) =>
    evaluate(
      'document.querySelector(' +
        JSON.stringify(selector) +
        ')?.textContent?.trim()',
    )
  async function click(scope, name) {
    const point = await until('button ' + (name || scope), () =>
      evaluate(
        '(' +
          buttonAt.toString() +
          ')(' +
          JSON.stringify(scope) +
          ',' +
          JSON.stringify(name) +
          ')',
      ),
    )
    for (const [type, buttons] of [
      ['mousePressed', 1],
      ['mouseReleased', 0],
    ]) {
      await send('Input.dispatchMouseEvent', {
        type,
        ...point,
        button: 'left',
        buttons,
        clickCount: 1,
      })
    }
  }
  async function type(selector, value) {
    await until(selector, () =>
      evaluate('!!document.querySelector(' + JSON.stringify(selector) + ')'),
    )
    await evaluate(
      'document.querySelector(' + JSON.stringify(selector) + ').focus()',
    )
    await send('Input.insertText', { text: value })
  }
  const button = (name) => click('main button', name)
  const dialogButton = (name) => click('dialog[open] button', name)
  const waitText = (selector, expected) =>
    until(expected, async () => (await text(selector))?.includes(expected))

  await waitText('main h1', '插件市场')
  await click('header button', 'ES')
  await waitText('main h1', 'Catálogo de extensiones')
  assert.equal(await evaluate('document.documentElement.lang'), 'es')
  await click('header button', 'EN')
  await waitText('main h1', 'Plugin marketplace')
  assert.equal(await evaluate('document.documentElement.lang'), 'en')
  await evaluate("location.hash='/knowledge'")
  await waitText('.trunk','Core Algorithms')
  await waitText('.branches','My topic')
  await type('.nodeSearch input','DYNAMIC')
  await waitText('.nodeSearch','Dynamic Programming')
  await click('.nodeSearch button',null)
  await waitText('.trail','Dynamic Programming')
  await waitText('.treeInfo h2','Dynamic Programming')
  const studioScript = await readFile(join(client,'src-tauri/src/studio-language.js'),'utf8')
  await evaluate(`{
    const fixture=document.createElement('div')
    fixture.className='authoring'
    fixture.innerHTML='<h1>出题台</h1><form id="statement-editor"><input name="title" value="题面"><label>题目描述 <textarea>样例</textarea></label><div id="author-samples"></div></form>'
    document.body.append(fixture)
    window.atlasSpanish = ${await readFile(join(client,'src/es.json'),'utf8')}
    ${studioScript}
    window.testLanguage=lang=>dispatchEvent(new MessageEvent('message',{source:parent,origin:'http://tauri.localhost',data:{lang}}))
    window.testLanguage('en')
    fixture.querySelector('#author-samples').innerHTML='<h3>样例 #2</h3>'
    true
  }`)
  await waitText('.authoring h1','Problem Studio')
  await waitText('.authoring h3','Sample #2')
  await evaluate("window.testLanguage('es')")
  await waitText('.authoring h1','Editor de problemas')
  await waitText('.authoring h3','Ejemplo #2')
  assert.equal(await evaluate("document.querySelector('.authoring textarea').value"),'样例')
  await evaluate("window.testLanguage('zh')")
  await waitText('.authoring h1','出题台')
  await evaluate("document.querySelector('.authoring').remove();document.documentElement.lang='en';location.hash='/market'")
  await waitText('main h1','Plugin marketplace')
  await click('header button:has(.lucide-sun)', null)
  await until('light theme', () =>
    evaluate('document.querySelector(".shell").classList.contains("light")'),
  )
  assert.equal(await evaluate('localStorage.getItem("atlas-theme")'), 'light')
  await click('header button:has(.lucide-moon)', null)
  await until('dark theme', () =>
    evaluate('!document.querySelector(".shell").classList.contains("light")'),
  )

  const community = JSON.parse(
    await readFile(join(project, 'example.atlas-plugin.json'), 'utf8'),
  )
  community.content = 'Fixture content <b>literal</b>'
  await button('Import plugin')
  await type('dialog[open] textarea', JSON.stringify(community))
  await dialogButton('Preview manifest')
  await waitText('dialog[open]', 'text:display')
  assert.equal(actions.length, 0, 'Preview must not mutate the registry')
  await dialogButton('Confirm import')
  await waitText('.marketNotice', 'Plugin action completed')
  assert.equal(actions.at(-1).verb, 'import')
  await button('Enable Practice checklist')
  await waitText('dialog[open]', 'Display plain text')
  await dialogButton('Enable')
  await button('Open Practice checklist')
  await waitText('.toolCommunity pre', community.content)
  assert.equal(
    await evaluate('document.querySelector(".toolCommunity pre b")'),
    null,
  )

  await click('nav button', 'Plugins')
  await button('Details Scientific calculator')
  await dialogButton('Disable')
  await waitText('dialog[open]', 'mcp:calculate')
  await dialogButton('Disable')
  const call = (request) =>
    mcpRequest('tools/call', { name: 'atlas_calculate', arguments: request })
  const request = {
    operation: 'evaluate',
    args: { expression: 'sin(30) + 2', angle: 'DEG', answer: 0 },
  }
  await until('live MCP permission revocation', async () => {
    const result = await call(request)
    return result.structuredContent.error?.code === 'permission_denied'
  })
  await button('Enable Scientific calculator')
  await waitText('dialog[open]', 'mcp:calculate')
  await dialogButton('Enable')
  await button('Open Scientific calculator')
  await button('DEG')
  await type('.toolCalcDisplay input', request.args.expression)
  await button('=')
  const mcpResult = await call(request)
  assert.equal(mcpResult.structuredContent.display, '2.5')
  await waitText('.toolCalcDisplay output', mcpResult.structuredContent.display)
  assert.equal(
    await text('.toolCalcDisplay output'),
    mcpResult.structuredContent.display,
  )
  assert.equal(
    await evaluate('document.querySelectorAll(".toolTabs [role=tab]").length'),
    2,
  )

  await click('header button', '中文')
  await waitText(
    '[role=tabpanel]:not([hidden]) .toolWorkspaceHead h1',
    '科学计算器',
  )
  assert.equal(
    await text('.toolCalcDisplay output'),
    mcpResult.structuredContent.display,
  )
  await button('关闭 科学计算器')
  await waitText('.toolCommunity pre', community.content)
  await evaluate("location.hash='/authoring'")
  await waitText('header .actions', '估难度')
  await evaluate(`window.studioFrame = document.querySelector('iframe');
true`)
  for (const label of ['审阅题解', '起草题解']) {
    await click('header .actions button', label)
    await dialogButton('取消')
    await until('permission dialog closed', () =>
      evaluate('!document.querySelector("dialog[open]")'),
    )
  }
  await click('header .actions button', '估难度')
  await dialogButton('启用并继续')
  await until('permission accepted', () =>
    evaluate('!document.querySelector("dialog[open]")'),
  )
  assert.equal(actions.at(-1).id, 'coach')
  assert.equal(actions.at(-1).verb, 'enable')
  assert.equal(
    await evaluate('window.studioFrame===document.querySelector("iframe")'),
    true,
  )
  await click('header .actions button', '估难度')
  assert.equal(
    await evaluate('!!document.querySelector("dialog[open]")'),
    false,
  )
  const frameSource = async file => readFile(join(client, 'src-tauri/src', file), 'utf8')
  const libScript = await frameSource('library-language.js')
  const labels = await frameSource('library.en.json')
  const topics = await readFile(join(client,'src/topics.en.json'),'utf8')
  await evaluate(`{
    history.replaceState(null,'','/learn/personal'+location.hash)
    const fixture=document.createElement('div')
    fixture.id='libTest'
    fixture.innerHTML='<div class="lx-problem"><strong><a>保存</a></strong><a class="lx-chip">动态规划</a><small>洛谷 · P1001　已写题解</small><span>Atlas 已通过 · 待复习</span></div><select name="category"><option>个人题解</option></select><button>筛选</button><a class="book"><strong>复习</strong></a><textarea placeholder="笔记 / Notes">个人题库</textarea>'
    document.body.append(fixture)
    ${libScript}
    installLibraryLanguage(${labels},${topics})
    window.testLanguage('en')
    fixture.insertAdjacentHTML('beforeend','<button class="more">管理与复习</button>')
    true
  }`)
  await waitText('#libTest .more','Manage & review')
  await waitText('#libTest .lx-chip','Dynamic Programming')
  await waitText('#libTest small','Luogu · P1001　Editorial written')
  await waitText('#libTest span','Solved in Atlas · Due for review')
  await waitText('#libTest option','Personal editorials')
  assert.equal(await evaluate("document.querySelector('#libTest select').value"),'个人题解')
  assert.equal(await text('#libTest strong'),'保存')
  assert.equal(await text('#libTest .book strong'),'复习')
  assert.equal(await evaluate("document.querySelector('#libTest textarea').value"),'个人题库')
  await evaluate("window.testLanguage('zh')")
  await waitText('#libTest .more','管理与复习')
  await waitText('#libTest option','个人题解')
  await waitText('#libTest .lx-chip','动态规划')
  await evaluate("document.querySelector('#libTest').remove()")

  const libraryJs = await readFile(join(project,'static/library.js'),'utf8')
  const result = await evaluate(`(()=>{
    const form=document.createElement('form')
    form.innerHTML='<p id="library-error" hidden></p><textarea name="note" maxlength="50000"></textarea>'
    document.body.append(form)
    ${libraryJs}
    const note=form.elements.note
    const clipboardData=new DataTransfer()
    clipboardData.setData('text/plain','a'.repeat(50000)+'Z')
    note.dispatchEvent(new ClipboardEvent('paste',{cancelable:true,clipboardData}))
    const preserved=note.value.length===50001 && note.value.endsWith('Z')
    const blocked=!form.checkValidity() && !form.querySelector('p').hidden
    note.value=note.value.slice(0,50000)
    note.dispatchEvent(new Event('input'))
    const corrected=form.checkValidity() && form.querySelector('p').hidden
    form.remove()
    return {preserved,blocked,corrected}
  })()`)
  assert.deepEqual(result,{preserved:true,blocked:true,corrected:true})

  assert.deepEqual(errors, [])
  console.log(
    'PASS Marketplace permission preview and installation, theme and language switches, two workspace tabs, MCP revocation and matching calculator result.',
  )
} finally {
  if (cdp) await cdp.send('Browser.close').catch(() => {})
  for (const child of children.reverse()) {
    child.process.stdin?.end()
    const closed = await Promise.race([
      child.done.catch(() => null),
      delay(3000, null, { ref: false }),
    ])
    if (!closed && child.process.pid) {
      child.process.kill()
      await child.done.catch(() => {})
    }
  }
  assert.equal(dirname(resolve(temp)), resolve(tmpdir()))
  await rm(temp, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 120,
  })
}
