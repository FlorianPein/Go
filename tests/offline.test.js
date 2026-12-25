// The app without a connection: what docs/sw.js keeps. Run `npm run build` first.
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const {chromium} = require('playwright')
const server = require('../tools/serve')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}

async function main() {
  // The real server's answers, unless a test wants something else.
  const [usual] = server.listeners('request')
  let special = () => false
  server.removeAllListeners('request')
  server.on('request', (req, res) => special(req, res) || usual(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const {port} = server.address()
  const url = `http://localhost:${port}/`
  const down = () => (server.closeAllConnections(), new Promise((resolve) => server.close(resolve)))
  const up = () => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))

  const browser = await chromium.launch()
  const context = await browser.newContext({viewport: {width: 1200, height: 760}})
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  const ready = () => page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('#goban .shudan-vertex'))
  const kept = () => page.evaluate(async () => {
    const files = []
    for (const name of await caches.keys()) for (const {url} of await (await caches.open(name)).keys()) files.push(url.slice(document.baseURI.length) || './')
    return files
  })
  const files = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/files.json')))
  const play = (x, y) => page.locator(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"]`).click()

  await check('one visit keeps every file but KataGo’s', async () => {
    special = (req, res) => req.url.startsWith('/engine/') && (res.writeHead(404).end(), true)
    await page.goto(url)
    await ready()
    for (let tries = 0; ; tries++) {
      const missing = await kept().then((have) => files.filter((x) => !have.includes(x)))
      if (!missing.length) break
      assert(tries < 50, `not kept: ${missing}`)
      await page.waitForTimeout(200)
    }
    assert(!(await kept()).some((x) => x.startsWith('engine/')))
    special = () => false
  })

  await check('the page asks for KataGo’s files', async () => {
    const answer = await page.evaluate(() => new Promise((resolve) => {
      const {port1, port2} = new MessageChannel()
      port1.onmessage = ({data}) => resolve(data)
      navigator.serviceWorker.controller.postMessage('keep-engine', [port2])
    }))
    assert.deepStrictEqual(answer, {ok: true})
    assert.strictEqual((await kept()).filter((x) => x.startsWith('engine/')).length, 5)
  })

  const session = await context.newCDPSession(page)
  await check('without a connection the app starts, plays moves and KataGo analyses', async () => {
    await down()
    // Only sw.js can help, not what the browser keeps itself.
    await session.send('Network.clearBrowserCache')
    const missing = []
    const failed = (request) => missing.push(request.url())
    page.on('requestfailed', failed)
    await page.reload()
    await ready()
    await play(3, 3)
    assert.strictEqual(await page.evaluate(() => window.__sabaki.inferredState.board.get([3, 3])), 1)
    await page.waitForFunction(() => {
      const {analysis} = window.__sabaki.state
      return analysis && analysis.variations.reduce((n, x) => n + x.visits, 0) >= 50
    }, null, {timeout: 20000})
    page.off('requestfailed', failed)
    assert.deepStrictEqual(missing, [])
  })

  await check('with a connection the newest files are used, not the kept ones', async () => {
    await up()
    const html = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8').replace('<title>', '<title>New ')
    special = (req, res) => req.url === '/' && (res.writeHead(200, {'Content-Type': 'text/html'}).end(html), true)
    page.on('dialog', (dialog) => dialog.accept())
    await page.reload()
    assert.match(await page.evaluate(() => fetch('./').then((x) => x.text())), /<title>New /)
    await ready()
  })

  await check('a server that is down or doesn’t answer: the kept file, which is the newest', async () => {
    for (const [problem, least] of [
      [(req, res) => (res.writeHead(503).end('down'), true), 0],
      [() => true, 2500], // never answers
    ]) {
      special = problem
      const start = Date.now()
      assert.match(await page.evaluate(() => fetch('./', {cache: 'no-store'}).then((x) => x.text())), /<title>New /)
      assert(Date.now() - start >= least)
    }
    // An error is passed on when there is no copy, and not kept.
    special = (req, res) => (res.writeHead(404).end(), true)
    assert.strictEqual(await page.evaluate(() => fetch('nothing.txt').then((x) => x.status)), 404)
    assert(!(await kept()).includes('nothing.txt'))
  })

  assert.deepStrictEqual(errors, [])
  console.log('ok   no errors on the page')
  await browser.close()
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
