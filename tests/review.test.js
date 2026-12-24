// Reviews a game in Chromium and goes through its mistakes. Run `npm run build` first.
const assert = require('assert')
const {chromium} = require('playwright')
const server = require('../tools/serve')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}
// An ordinary opening, except for Black's 9th move at A1 and White's 14th at T19.
const GAME = '(;GM[1]FF[4]SZ[19]KM[6.5]PB[Me]PW[Rival]DT[2026-12-20];B[pd];W[dp];B[pq];W[dd];B[qk];W[nc];B[lc];W[qc];B[as];W[pc];B[od];W[nd];B[ne];W[sa];B[oc];W[ob])'

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch()
  const page = await (await browser.newContext({viewport: {width: 1400, height: 800}})).newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
  page.on('dialog', (dialog) => dialog.accept())

  const state = (f, arg) => page.evaluate(f, arg)
  const play = (x, y) => page.locator(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"]`).click()
  const panel = page.locator('#web-review')
  const dialog = page.locator('.web-dialog')
  const button = (name) => panel.getByRole('button', {name})
  const menu = async (title, entry) => {
    await page.locator('#web-menubar > .menu', {hasText: new RegExp(`^${title}`)}).click({position: {x: 10, y: 10}})
    await page.locator('#web-menubar .open li', {hasText: entry}).first().click()
  }
  const ready = () => page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('.status'))
  const stones = () => state(() => window.__sabaki.inferredState.board.signMap.flat().filter(Boolean).length)
  const children = () => state(() => {
    const {gameTree} = window.__sabaki.inferredState
    return gameTree.get(window.__sabaki.state.treePosition).children.length
  })
  const dot = (x, y) => state(([x, y]) =>
    getComputedStyle(document.querySelector(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"] .shudan-stone`), '::after').backgroundColor, [x, y])

  await page.goto(`http://localhost:${server.address().port}/`)
  await ready()

  await check('a whole game is reviewed, with progress', async () => {
    const chooser = page.waitForEvent('filechooser')
    await menu('Library', 'Import SGF')
    await (await chooser).setFiles([{name: 'game.sgf', mimeType: 'x', buffer: Buffer.from(GAME)}])
    await dialog.getByRole('button', {name: 'Import'}).click()
    await page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.whiteName === 'Rival')
    await menu('Review', 'Review This Game')
    await dialog.locator('[name=me]').selectOption('B')
    await dialog.locator('[name=depth]').selectOption('quick')
    await dialog.getByRole('button', {name: 'Start'}).click()
    await panel.locator('progress').waitFor()
    await panel.getByText('Whole game').waitFor({timeout: 60000})
    assert.strictEqual(await state(() => window.__sabaki.state.analyzingEngineSyncerId), null, 'live analysis is off')
  })

  await check('the blunder is the biggest mistake, and stones have colours', async () => {
    const first = panel.locator('li').first()
    assert.match(await first.textContent(), /^Move 9Opening−\d+/)
    await panel.locator('select').selectOption('W')
    assert.match(await first.textContent(), /^Move 14Opening/)
    await panel.locator('select').selectOption('B')
    await state(() => window.__sabaki.goToEnd())
    await page.waitForTimeout(200)
    assert.strictEqual(await dot(0, 18), 'rgb(176, 79, 214)') // 12 points or more
    assert.strictEqual(await dot(15, 3), 'rgb(47, 158, 68)') // under half a point
  })

  await check('a better move is asked for before the answer is shown', async () => {
    await panel.locator('li button').first().click()
    await panel.getByText('Find a better move').waitFor()
    assert.strictEqual(await stones(), 8)
    assert.strictEqual(await state(() => window.__sabaki.state.analysis), null)
    await play(18, 18) // as bad as the move in the game
    await panel.getByText(/T1 loses \d+/).waitFor({timeout: 20000})
    assert.strictEqual(await stones(), 8, 'a try is not added to the game')
    assert.strictEqual(await children(), 1)
    // KataGo's own best move, taken from the stored review
    const [x, y] = await state(async () => {
      const db = await new Promise((resolve) => (indexedDB.open('go-study').onsuccess = (evt) => resolve(evt.target.result)))
      const [review] = await new Promise((resolve) => (db.transaction('reviews').objectStore('reviews').getAll().onsuccess = (evt) => resolve(evt.target.result)))
      db.close()
      return review.positions[8].best[0].move
    })
    await play(x, y)
    await panel.getByText('KataGo’s move is').waitFor()
    assert.ok(await state(() => window.__sabaki.state.analysis.variations.length > 0), 'its moves are on the board now')
  })
  if (process.env.SHOT) await page.waitForTimeout(400).then(() => page.screenshot({path: process.env.SHOT}))

  await check('sequences are replayed, added to the game, and mistakes kept for drills', async () => {
    await button('After the game move').click()
    await page.waitForFunction(() => document.querySelector('#goban .shudan-vertex[data-x="0"][data-y="18"]').classList.contains('shudan-sign_1'))
    await button('Add sequence to the game').click()
    assert.strictEqual(await children(), 2)
    await button('Keep for drills').click()
    await panel.locator('li').first().locator('[title="Kept for drills"]').waitFor()
    await page.waitForTimeout(1000)
  })

  await check('making a drill puts the review aside, and it comes back', async () => {
    const before = await state(() => [...window.__sabaki.inferredState.gameTree.listNodes()].length)
    await menu('Drills', 'Create Drill from This Position')
    await page.locator('#web-drill').getByText('Starts after move 8').waitFor()
    assert.ok(!(await panel.isVisible()))
    await page.locator('#web-drill').getByRole('button', {name: /\+ \d+$/}).click() // KataGo's sequence, added above
    await page.locator('#web-drill').getByText('Your move').waitFor()
    await page.locator('#web-drill').getByRole('button', {name: 'Save drill'}).click()
    await panel.getByText('Whole game').waitFor()
    assert.strictEqual(await state(() => [...window.__sabaki.inferredState.gameTree.listNodes()].length), before)
    assert.strictEqual(await stones(), 8)
    assert.strictEqual(await state(() => window.__sabaki.state.analyzingEngineSyncerId), null, 'live analysis is off again')
  })

  await check('the review is there after a reload, and live analysis comes back when it is closed', async () => {
    await page.reload()
    await ready()
    await menu('Library', 'Open Library')
    assert.strictEqual(await page.locator('#web-library td.reviewed').textContent(), '✓')
    await page.locator('#web-library tbody tr').click()
    await panel.getByText('Whole game').waitFor()
    await panel.locator('li').first().locator('[title="Kept for drills"]').waitFor()
    await page.waitForTimeout(2500)
    assert.strictEqual(await state(() => window.__sabaki.state.analyzingEngineSyncerId), null)
    await panel.getByLabel('Close the review').click()
    await page.waitForFunction(() => window.__sabaki.state.analyzingEngineSyncerId)
    assert.strictEqual(await state(() => document.querySelectorAll('style')[document.querySelectorAll('style').length - 1].textContent.includes('::after')), false)
  })

  await check('a review can be cancelled, and a changed game says so', async () => {
    await menu('Review', 'Show or Hide')
    await button('Review again').click()
    await dialog.getByRole('button', {name: 'Start'}).click()
    await button('Cancel').click()
    await button('Review again').waitFor()
    await state(() => window.__sabaki.goToEnd())
    await play(9, 9)
    await panel.getByText('were changed after the review').waitFor()
  })

  assert.deepStrictEqual(errors, [])
  console.log('ok   no errors on the page')
  process.exit(0)
}

main().catch((err) => {
  console.error('FAIL', err)
  process.exit(1)
})
