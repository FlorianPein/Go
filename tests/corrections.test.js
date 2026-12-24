// Corrects recorded games in Chromium. Run `npm run build` first.
const assert = require('assert')
const {chromium} = require('playwright')
const server = require('../tools/serve')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}
// White's A9 is captured by move 3; from move 5 there is a variation.
const GAME = '(;GM[1]FF[4]SZ[9]KM[6.5]PB[Me]PW[Rival];B[ba];W[aa];B[ab]C[takes];W[ee](;B[gg];W[gc];B[cg])(;B[cc]))'

let shown = null
async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch()
  const page = await (await browser.newContext({viewport: {width: 1300, height: 800}})).newPage()
  shown = page
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
  page.on('dialog', (dialog) => dialog.accept())

  const state = (f, arg) => page.evaluate(f, arg)
  const place = (text) => [text.charCodeAt(0) - 97, text.charCodeAt(1) - 97]
  const click = (text, options = {}) => {
    const [x, y] = place(text)
    return page.locator(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"]`).click(options)
  }
  const jump = (text) => click(text, {modifiers: ['Shift']})
  const bar = page.locator('#web-recording')
  const dialog = page.locator('.web-dialog')
  const button = (name) => bar.getByRole('button', {name, exact: true})
  const see = (text) => bar.locator('.text', {hasText: text}).waitFor()
  const menu = async (entry) => {
    await page.locator('#web-menubar > .menu', {hasText: /^Library/}).click({position: {x: 10, y: 10}})
    await page.locator('#web-menubar .open li', {hasText: entry}).first().click()
  }
  const moves = () => state(() => {
    const list = []
    for (let node = window.__sabaki.inferredState.gameTree.root.children[0]; node; node = node.children[0]) list.push((node.data.B || node.data.W)[0])
    return list.join(' ')
  })
  const number = () => state(() => [...window.__sabaki.inferredState.gameTree.listNodesVertically(window.__sabaki.state.treePosition, -1, {})].length - 1)
  const at = (text) => state(([x, y]) => window.__sabaki.inferredState.board.get([x, y]), place(text))
  const go = (n) => state((n) => window.__sabaki.goToMoveNumber(n), n)
  const stored = (name) => state(async (name) => {
    const db = await new Promise((resolve) => (indexedDB.open('go-study').onsuccess = (evt) => resolve(evt.target.result)))
    const all = await new Promise((resolve) => (db.transaction('games').objectStore('games').getAll().onsuccess = (evt) => resolve(evt.target.result)))
    db.close()
    return all.find((game) => game.black === name).sgf
  }, name)

  await page.goto(`http://localhost:${server.address().port}/`)
  await page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('.status'))
  await menu('Record a Game')
  await dialog.locator('[name=black]').fill('Kid')
  await dialog.locator('[name=size]').selectOption('9')
  await dialog.getByRole('button', {name: 'Start recording'}).click()
  await see('move 0')
  for (const move of ['cc', 'gc', 'cg', 'gg', 'ee', 'ec']) await click(move)
  await see('move 6')

  await check('Shift+click goes to the move of a stone, and to later ones', async () => {
    await jump('cg')
    await see('move 3')
    assert.strictEqual(await moves(), 'cc gc cg gg ee ec', 'nothing is played')
    await jump('ec') // not on the board yet
    await see('move 6')
    await jump('aa')
    await page.getByText('No move at A9').waitFor()
    assert.strictEqual(await number(), 6)
  })

  await check('a stone is moved, but not to a place where one is ever played', async () => {
    await jump('ee') // at move 5; move 6 comes later
    await button('Move a stone').click()
    await click('aa')
    await see('There is no stone here')
    await click('gc')
    await see('Move 2 (G7): click where it belongs')
    if (process.env.SHOT) await page.screenshot({path: `${process.env.SHOT}-move.png`})
    await click('cc')
    await see('C7 is taken: move 1 is played there')
    await click('ec')
    await see('E7 is taken: move 6 is played there')
    assert.strictEqual(await moves(), 'cc gc cg gg ee ec')
    await click('gd')
    await see('move 5')
    assert.strictEqual(await moves(), 'cc gd cg gg ee ec')
    assert.deepStrictEqual([await at('gc'), await at('gd')], [0, -1])
    await go(2)
    assert.deepStrictEqual([await at('gc'), await at('gd'), await at('cg')], [0, -1, 0])
  })

  await check('a missed exchange is added in the middle', async () => {
    await button('Add exchange').click()
    await see('after move 2: click Black’s move')
    await click('ec')
    await see('E7 is taken: move 6')
    await click('dd')
    await see('Black D6. Now click White’s answer')
    await click('dd')
    await see('D6 is the first stone')
    await click('ee')
    await see('E5 is taken: move 5')
    await click('de')
    await see('move 4 · Black to play')
    assert.strictEqual(await moves(), 'cc gd dd de cg gg ee ec')
    assert.deepStrictEqual([await at('dd'), await at('de')], [1, -1])
    await button('To the end').click()
    await see('move 8 · Black to play')
    assert.deepStrictEqual([await at('dd'), await at('de'), await at('ec')], [1, -1, -1])
    assert.ok(!(await button('To the end').isVisible()))
    await click('hh') // recording goes on
    await see('move 9')
    await page.waitForTimeout(1000)
    assert.match(await stored('Kid'), /;B\[cc\];W\[gd\];B\[dd\];W\[de\];B\[cg\];W\[gg\];B\[ee\];W\[ec\];B\[hh\]\)$/)
  })

  await check('Undo takes a correction back, and Cancel or Escape stop one', async () => {
    await button('Move a stone').click()
    await click('hh')
    await click('hg')
    assert.strictEqual(await at('hg'), 1)
    await page.keyboard.press('Control+z')
    await page.waitForFunction(() => window.__sabaki.inferredState.board.get([7, 7]) === 1)
    assert.strictEqual(await at('hg'), 0)
    await button('Move a stone').click()
    await click('hh')
    await page.keyboard.press('Escape')
    await see('move 9')
    assert.strictEqual(await state(() => window.__sabaki.state.highlightVertices.length), 0)
    await button('Add exchange').click()
    await button('Cancel').click()
    await see('move 9')
  })

  await check('Undo move in the middle of the game asks first', async () => {
    await go(4)
    await button('Undo move').click()
    await dialog.getByText('5 more moves follow').waitFor()
    await dialog.getByRole('button', {name: 'Cancel'}).click()
    assert.strictEqual((await moves()).split(' ').length, 9)
  })

  await check('finished games are corrected by right click, with their variations', async () => {
    const chooser = page.waitForEvent('filechooser')
    await menu('Import SGF')
    await (await chooser).setFiles([{name: 'a.sgf', mimeType: 'x', buffer: Buffer.from(GAME)}])
    await dialog.getByRole('button', {name: 'Import'}).click()
    await page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.whiteName === 'Rival')
    await go(5)
    assert.strictEqual(await at('aa'), 0)
    await click('ee', {button: 'right'})
    await page.locator('.web-menu.popup li', {hasText: 'Move This Stone (Move 4)'}).click()
    await click('aa')
    await see('A9 is taken: move 2') // a stone that was captured
    await click('cc')
    await see('C7 is taken: move 5') // in the variation
    await click('ed')
    await bar.waitFor({state: 'hidden'})
    assert.strictEqual(await moves(), 'ba aa ab ed gg gc cg')
    assert.strictEqual(await number(), 5)
    await go(4)
    await click('hh', {button: 'right'})
    await page.locator('.web-menu.popup li', {hasText: 'Add Missed Exchange after Move 4'}).click()
    await click('hh')
    await click('hg')
    assert.strictEqual(await moves(), 'ba aa ab ed hh hg gg gc cg')
    await page.waitForTimeout(1000)
    assert.match((await stored('Me')).replace(/SBK[VS]\[[^\]]*\]/g, ''), /;B\[ab\]C\[takes\];W\[ed\];B\[hh\];W\[hg\]\(;B\[gg\];W\[gc\];B\[cg\]\)\(;B\[cc\]\)\)$/)
  })

  await check('a game that has become impossible is pointed out', async () => {
    const chooser = page.waitForEvent('filechooser')
    await menu('Import SGF')
    await (await chooser).setFiles([{name: 'b.sgf', mimeType: 'x', buffer: Buffer.from('(;SZ[9]PB[X]PW[Third];B[ba];W[ee];B[gg];W[aa])')}])
    await dialog.getByRole('button', {name: 'Import'}).click()
    await page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.whiteName === 'Third')
    await go(3)
    await click('gg', {button: 'right'})
    await page.locator('.web-menu.popup li', {hasText: 'Move This Stone (Move 3)'}).click()
    await click('ab') // White’s A9 comes afterwards
    await dialog.getByText('move 4 can’t be played').waitFor()
    await dialog.getByRole('button', {name: 'OK'}).click()
    await page.keyboard.press('Control+z')
    await page.waitForFunction(() => window.__sabaki.inferredState.board.get([6, 6]) === 1)
    assert.strictEqual(await moves(), 'ba ee gg aa')
  })

  await check('Ctrl+Z takes back moves, not KataGo’s numbers', async () => {
    const numbers = () => state(() => [...window.__sabaki.inferredState.gameTree.listNodes()].filter((node) => node.data.SBKV).length)
    await page.waitForFunction(() => window.__sabaki.state.analyzingEngineSyncerId, null, {timeout: 20000})
    await go(3)
    await click('gg', {button: 'right'})
    await page.locator('.web-menu.popup li', {hasText: 'Move This Stone (Move 3)'}).click()
    await click('gf')
    const steps = await state(() => window.__sabaki.history.length)
    await page.waitForFunction(() => { // several changes by KataGo
      const {gameTree} = window.__sabaki.inferredState
      window.seen = (window.seen || new Set()).add(gameTree)
      return window.seen.size > 3
    }, null, {timeout: 20000})
    assert.ok((await numbers()) > 0)
    assert.strictEqual(await state(() => window.__sabaki.history.length), steps)
    await page.keyboard.press('Control+z')
    await page.waitForFunction(() => window.__sabaki.inferredState.board.get([6, 6]) === 1)
    assert.strictEqual(await moves(), 'ba ee gg aa')
    await page.waitForTimeout(1200)
    await page.keyboard.press('Control+y')
    await page.waitForFunction(() => window.__sabaki.inferredState.board.get([6, 5]) === 1)
  })

  assert.deepStrictEqual(errors, [])
  console.log('ok   no errors on the page')
  process.exit(0)
}

main().catch(async (err) => {
  if (process.env.SHOT) await shown.screenshot({path: `${process.env.SHOT}-fail.png`})
  console.error('FAIL', err)
  process.exit(1)
})
