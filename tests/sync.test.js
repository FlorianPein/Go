// Two computers and a stand-in for GitHub, in Chromium. Run `npm run build` first.
const assert = require('assert')
const crypto = require('crypto')
const {chromium} = require('playwright')
const server = require('../tools/serve')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}
const sha = (text) => crypto.createHash('sha1').update(text).digest('hex')

// The parts of GitHub's API that the app uses, strict about what it is sent
const hub = {private: true, head: null, commits: new Map(), trees: new Map(), blobs: new Map(), requests: [], down: false, before: null}
const files = () => hub.trees.get(hub.commits.get(hub.head).tree)
const text = (path) => hub.blobs.get(files().get(path))
const answer = async (method, path, body, token) => {
  const fail = (status, message) => ({status, body: {message}})
  if (token !== 'Bearer good') return fail(401, 'Bad credentials')
  if (!path.startsWith('/repos/me/go-games')) return fail(404, 'Not Found')
  path = path.slice('/repos/me/go-games'.length).split('?')[0]
  const store = (map, id, value) => (map.set(id, value), id)
  if (path === '') return {status: 200, body: {private: hub.private, full_name: 'me/go-games', default_branch: 'main'}}
  if (path === '/contents/README.md' && method === 'PUT') {
    assert.strictEqual(hub.head, null)
    const content = Buffer.from(body.content, 'base64').toString()
    const tree = store(hub.trees, 'tree0', new Map([['README.md', store(hub.blobs, sha(content), content)]]))
    hub.head = store(hub.commits, 'commit0', {tree})
    return {status: 201, body: {}}
  }
  if (!hub.head) return fail(409, 'Git Repository is empty.')
  if (path === '/git/ref/heads/main') return {status: 200, body: {object: {sha: hub.head}}}
  let id = (/^\/git\/commits\/(\w+)$/.exec(path) || [])[1]
  if (id) return {status: 200, body: {tree: {sha: hub.commits.get(id).tree}}}
  id = (/^\/git\/trees\/(\w+)$/.exec(path) || [])[1]
  if (id) return {status: 200, body: {truncated: false, tree: [...hub.trees.get(id)].map(([path, sha]) => ({path, sha, type: 'blob'}))}}
  id = (/^\/git\/blobs\/(\w+)$/.exec(path) || [])[1]
  if (id) return {status: 200, text: hub.blobs.get(id)}
  if (path === '/git/trees' && method === 'POST') {
    const tree = new Map(hub.trees.get(body.base_tree))
    for (const {path, mode, type, content, sha: known} of body.tree) {
      assert.deepStrictEqual([mode, type], ['100644', 'blob'])
      assert.ok(path.split('/').every((x) => x && !/^\.\.?$/.test(x)), path)
      if (known === null) {
        if (!tree.delete(path)) return fail(422, `nothing to delete at ${path}`)
      } else if (known) {
        assert.ok(hub.blobs.has(known))
        tree.set(path, known)
      } else tree.set(path, store(hub.blobs, sha(content), content))
    }
    return {status: 201, body: {sha: store(hub.trees, `tree${hub.trees.size}`, tree)}}
  }
  if (path === '/git/commits' && method === 'POST') return {status: 201, body: {sha: store(hub.commits, `commit${hub.commits.size}`, {tree: body.tree, parent: body.parents[0], message: body.message})}}
  if (path === '/git/refs/heads/main' && method === 'PATCH') {
    if (hub.before) await hub.before()
    if (hub.commits.get(body.sha).parent !== hub.head) return fail(422, 'Update is not a fast forward')
    hub.head = body.sha
    return {status: 200, body: {}}
  }
  return fail(404, `unknown: ${method} ${path}`)
}
const serve = async (route) => {
  const request = route.request()
  const headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE', 'Access-Control-Expose-Headers': '*'}
  if (hub.down) return route.abort()
  if (request.method() === 'OPTIONS') return route.fulfill({status: 204, headers})
  const url = new URL(request.url())
  hub.requests.push(`${request.method()} ${url.pathname}`)
  const {status, body, text} = await answer(request.method(), url.pathname + url.search, request.postDataJSON(), await request.headerValue('authorization'))
  return route.fulfill({status, headers, contentType: 'application/json', body: text == null ? JSON.stringify(body) : text})
}

const GAME = '(;GM[1]FF[4]SZ[9]KM[6.5]PB[Müller]PW[Rival]DT[2026-12-20];B[ee];W[cc];B[gg])'
const pages = []
async function computer(browser, port, errors) {
  const context = await browser.newContext({viewport: {width: 1300, height: 800}})
  await context.route('https://api.github.com/**', serve)
  const page = await context.newPage()
  pages.push(page)
  page.setDefaultTimeout(6000)
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('console', (msg) => msg.type() === 'error' && !/Failed to load resource/.test(msg.text()) && errors.push(msg.text()))
  page.on('dialog', (dialog) => dialog.accept())
  const ready = () => page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('.status'))
  await page.goto(`http://localhost:${port}/`)
  await ready()
  const dialog = page.locator('.web-dialog')
  const side = page.locator('#web-menubar .side')
  const lib = page.locator('#web-library')
  const menu = async (title, entry) => {
    await page.locator('#web-menubar > .menu', {hasText: new RegExp(`^${title}`)}).click({position: {x: 10, y: 10}})
    await page.locator('#web-menubar .open li', {hasText: entry}).first().click()
  }
  const store = (name) => page.evaluate(async (name) => {
    const db = await new Promise((resolve) => (indexedDB.open('go-study').onsuccess = (evt) => resolve(evt.target.result)))
    const all = await new Promise((resolve) => (db.transaction(name).objectStore(name).getAll().onsuccess = (evt) => resolve(evt.target.result)))
    db.close()
    return all
  }, name)
  const put = (name, value) => page.evaluate(async ([name, value]) => {
    const db = await new Promise((resolve) => (indexedDB.open('go-study').onsuccess = (evt) => resolve(evt.target.result)))
    await new Promise((resolve) => (db.transaction(name, 'readwrite').objectStore(name).put(value).onsuccess = resolve))
    db.close()
  }, [name, value])
  return {
    page, dialog, side, lib, menu, store, put, ready,
    connect: async (token, repo, device) => {
      await menu('Library', 'Sync between')
      await dialog.locator('[name=repo]').fill(repo)
      await dialog.locator('[name=token]').fill(token)
      await dialog.locator('[name=device]').fill(device)
      if (process.env.SHOT) await page.screenshot({path: `${process.env.SHOT}-connect.png`})
      await dialog.getByRole('button', {name: 'Connect'}).click()
    },
    sync: async () => {
      await page.waitForTimeout(800) // the open game is saved
      await side.click()
      await dialog.getByRole('button', {name: 'Sync now'}).click()
      await page.waitForFunction(() => !/Syncing/.test(document.querySelector('.side').textContent))
    },
    open: async (name) => {
      await menu('Library', 'Open Library')
      await lib.locator('tbody tr', {hasText: name}).first().click()
      await page.waitForFunction((name) => window.__sabaki.inferredState.gameInfo.blackName === name, name)
    },
    play: (x, y) => page.locator(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"]`).click(),
    end: () => page.evaluate(() => window.__sabaki.goToEnd()),
    moves: () => page.evaluate(() => {
      const list = []
      for (let node = window.__sabaki.inferredState.gameTree.root.children[0]; node; node = node.children[0]) list.push((node.data.B || node.data.W)[0])
      return list.join(' ')
    }),
  }
}

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const {port} = server.address()
  const browser = await chromium.launch()
  const errors = []
  const [a, b] = await Promise.all([computer(browser, port, errors), computer(browser, port, errors)])
  const sgfs = () => [...files().keys()].filter((path) => path.startsWith('games/')).sort()
  const drill = {id: 'drill', sgf: '(;SZ[9];B[ee]TE[1])', start: 0, side: 'B', text: 'Middle', tag: '', note: '', rotate: false, game: null, created: 1, changed: 1}

  await check('a wrong token and a public repository are refused', async () => {
    await a.connect('bad', 'me/go-games', 'desk')
    await a.dialog.getByText('didn’t accept the token').waitFor()
    await a.dialog.getByRole('button', {name: 'OK'}).click()
    await a.dialog.getByRole('button', {name: 'Cancel'}).click()
    hub.private = false
    await a.connect('good', 'https://github.com/me/go-games', 'desk')
    await a.dialog.getByText('is public').waitFor()
    await a.dialog.getByRole('button', {name: 'OK'}).click()
    await a.dialog.getByRole('button', {name: 'Cancel'}).click()
    hub.private = true
    assert.strictEqual(hub.head, null, 'nothing was written')
    assert.strictEqual(await a.page.evaluate(() => localStorage.getItem('go-study:sync')), null)
  })

  await check('the first computer fills an empty repository', async () => {
    const chooser = a.page.waitForEvent('filechooser')
    await a.menu('Library', 'Import SGF')
    await (await chooser).setFiles([{name: 'a.sgf', mimeType: 'x', buffer: Buffer.from(GAME)}])
    await a.dialog.locator('[name=folder]').fill('Club/2026: x')
    await a.dialog.getByRole('button', {name: 'Import'}).click()
    await a.page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.whiteName === 'Rival')
    const [game] = await a.store('games')
    await a.put('reviews', {id: game.id, at: 7, depth: 'quick', me: 'B', moves: [], positions: []})
    await a.put('games', {...game, reviewed: 7})
    await a.put('drills', drill)
    await a.put('progress', {id: 'drill', step: 1, due: '2026-12-26', learning: 0, at: 5})
    await a.page.reload() // the open game would be saved again without the review
    await a.ready()
    await a.connect('good', 'https://github.com/me/go-games/', 'desk')
    await a.side.filter({hasText: 'Synced'}).waitFor()
    assert.strictEqual(sgfs().length, 1)
    assert.match(sgfs()[0], /^games\/Club\/2026- x\/2026-12-20 Müller - Rival .{8}\.sgf$/)
    assert.match(text(sgfs()[0]), /PB\[Müller\].*;B\[ee\]/)
    assert.ok(text(`reviews/${game.id}.json`) && text('README.md'))
    assert.strictEqual(JSON.parse(text('drills.json'))[0].text, 'Middle')
    assert.ok(![...hub.blobs.values()].some((x) => x.includes('good')), 'the token is nowhere')
  })

  await check('the second one gets everything', async () => {
    await b.connect('good', 'me/go-games', 'laptop')
    await b.side.filter({hasText: 'Synced'}).waitFor()
    const [[ga], [gb]] = [await a.store('games'), await b.store('games')]
    const plain = ({sgf, ...x}) => ({...x, sgf: sgf.replace(/SBK[VS]\[[^\]]*\]/g, '')})
    assert.deepStrictEqual(plain(gb), plain(ga))
    for (const name of ['reviews', 'drills', 'progress']) assert.deepStrictEqual(await b.store(name), await a.store(name))
    await b.menu('Library', 'Open Library')
    await b.lib.locator('td.reviewed', {hasText: '✓'}).waitFor()
    if (process.env.SHOT) await b.page.screenshot({path: `${process.env.SHOT}-library.png`})
    await b.page.keyboard.press('Escape')
  })

  await check('without changes there is one question and nothing is written', async () => {
    const head = hub.head
    await a.sync()
    hub.requests.length = 0
    await a.sync()
    assert.deepStrictEqual(hub.requests, ['GET /repos/me/go-games', 'GET /repos/me/go-games/git/ref/heads/main'])
    assert.strictEqual(hub.head, head)
  })

  await check('moves arrive on the open board of the other one', async () => {
    await b.open('Müller')
    await b.end()
    await b.page.waitForTimeout(500)
    await a.open('Müller')
    await a.end()
    await a.play(2, 6)
    await a.sync()
    await b.sync()
    await b.page.waitForFunction(() => [...window.__sabaki.inferredState.gameTree.listNodes()].length === 5)
    assert.strictEqual(await b.moves(), 'ee cc gg cg')
    assert.strictEqual(await b.page.evaluate(() => window.__sabaki.inferredState.board.signMap.flat().filter(Boolean).length), 3, 'still at move 3')
    await b.page.waitForTimeout(800)
    assert.strictEqual((await b.store('games')).length, 1)
  })

  await check('a game changed on both is kept twice', async () => {
    await a.end()
    await b.end()
    await a.play(0, 0)
    await b.play(8, 8)
    await a.sync()
    await b.sync()
    await a.sync()
    for (const one of [a, b]) {
      const games = await one.store('games')
      assert.strictEqual(games.length, 2)
      assert.deepStrictEqual(games.map((game) => game.tags.join()).sort(), ['', 'conflict'])
      assert.deepStrictEqual(games.map((game) => /;B\[(aa|ii)\][^;]*\)$/.exec(game.sgf)[1]).sort(), ['aa', 'ii'])
    }
    assert.strictEqual(sgfs().length, 2)
    const head = hub.head
    await b.sync()
    await a.sync()
    assert.strictEqual(hub.head, head, 'and no more after that')
  })

  await check('deleting, tags and new folders go both ways', async () => {
    await a.menu('Library', 'Open Library')
    await a.lib.locator('tbody tr', {hasText: 'conflict'}).getByRole('checkbox').check()
    await a.lib.locator('.selection').getByRole('button', {name: 'Delete'}).click()
    await a.dialog.getByRole('button', {name: 'Delete'}).click()
    await a.lib.locator('tbody tr', {hasText: 'conflict'}).waitFor({state: 'detached'})
    await a.page.keyboard.press('Escape')
    await b.menu('Library', 'Open Library')
    await b.lib.locator('tbody tr').filter({hasNotText: 'conflict'}).getByRole('checkbox').check()
    await b.lib.locator('.selection').getByRole('button', {name: 'Move to folder'}).click()
    await b.dialog.locator('input, select').first().waitFor()
    await b.dialog.locator('[name=folder]').fill('Best')
    await b.dialog.getByRole('button').first().click()
    await b.page.keyboard.press('Escape')
    await a.sync()
    await b.sync()
    await a.sync()
    for (const one of [a, b]) assert.deepStrictEqual((await one.store('games')).map((game) => game.folder), ['Best'])
    assert.strictEqual(sgfs().length, 1)
    assert.match(sgfs()[0], /^games\/Best\//)
  })

  await check('if both write at once, nothing is lost', async () => {
    await a.put('drills', {...drill, id: 'from-a'})
    await b.put('drills', {...drill, id: 'from-b'})
    let waiting = 0 // both have read before one writes
    let go = null
    const both = new Promise((resolve) => (go = resolve))
    hub.before = () => (++waiting === 2 && go(), Promise.race([both, new Promise((resolve) => setTimeout(resolve, 2500))]))
    await Promise.all([a.sync(), b.sync()])
    hub.before = null
    assert.ok(hub.requests.filter((x) => x.startsWith('PATCH')).length >= 3)
    assert.deepStrictEqual(JSON.parse(text('drills.json')).map((x) => x.id), ['drill', 'from-a', 'from-b'])
    await Promise.all([a.sync(), b.sync()])
    for (const one of [a, b]) assert.strictEqual((await one.store('drills')).length, 3)
  })

  await check('a drill that is being made is left alone', async () => {
    await b.menu('Drills', 'Create Drill from This Position')
    await b.page.locator('#web-drill').waitFor()
    await a.end()
    await a.play(1, 1)
    await a.sync()
    await b.sync()
    assert.ok(await b.page.locator('#web-drill').isVisible())
    const before = await b.store('games')
    assert.ok(!/bb/.test(before[0].sgf))
    await b.page.locator('#web-drill').getByRole('button', {name: 'Cancel'}).first().click()
    await b.sync()
    await b.page.waitForFunction(() => /bb/.test(JSON.stringify([...window.__sabaki.inferredState.gameTree.listNodes()].map((x) => x.data))))
    await a.sync()
    assert.strictEqual((await a.store('games')).length, 1, 'no conflict')
  })

  await check('without network it says so, and changes go by themselves later', async () => {
    hub.down = true
    await a.sync()
    await a.side.filter({hasText: 'Not synced'}).waitFor()
    hub.down = false
    await a.page.evaluate(() => window.dispatchEvent(new Event('online')))
    await a.side.filter({hasText: /^Synced/}).waitFor()
    const head = hub.head
    await a.end()
    await a.play(0, 8)
    for (let i = 0; i < 40 && hub.head === head; i++) await a.page.waitForTimeout(500)
    assert.notStrictEqual(hub.head, head)
    assert.strictEqual(hub.commits.get(hub.head).message, 'Sync from desk')
  })

  await check('it goes on after a reload, until it is disconnected', async () => {
    await b.page.reload()
    await b.ready()
    await b.side.filter({hasText: /^Synced/}).waitFor()
    assert.ok(/ai/.test((await b.store('games'))[0].sgf))
    await b.side.click()
    await b.dialog.getByRole('button', {name: 'Disconnect'}).click()
    await b.dialog.getByRole('button', {name: 'Disconnect'}).click()
    await b.side.waitFor({state: 'hidden'})
    assert.strictEqual((await b.store('games')).length, 1)
    assert.strictEqual(await b.page.evaluate(() => localStorage.getItem('go-study:sync')), null)
  })

  assert.deepStrictEqual(errors, [])
  console.log('ok   no errors on the page')
  process.exit(0)
}

main().catch(async (err) => {
  if (process.env.SHOT) await Promise.all(pages.map((page, i) => page.screenshot({path: `${process.env.SHOT}-fail${i}.png`})))
  console.error('FAIL', err)
  process.exit(1)
})
