// Does drills in Chromium. Run `npm run build` first.
const assert = require('assert')
const {chromium} = require('playwright')
const server = require('../tools/serve')
const {parseVertex} = require('@sabaki/sgf')
const turning = import('../sabaki/src/modules/gobantransformer.js')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}
const drill = (id, created, values) => ({
  id, start: 0, side: 'B', text: '', tag: '', note: '', rotate: false, game: null, created, changed: created, ...values,
})
const DRILLS = [
  // Two replies that must be known, a wrong move with its punishment
  drill('corner', 1, {
    text: 'Attack the corner', tag: 'opening', note: 'Corners first.',
    sgf: '(;SZ[9]KM[6.5];B[ee];W[cc](;B[dc]TE[1]C[Hane](;W[db]HO[1];B[eb]TE[1])(;W[dd]HO[1];B[ed]TE[1]))(;B[gg]BM[1]C[Too far];W[dd]C[Now it is strong];B[de]))', start: 2,
  }),
  // Turned; the opponent plays first, and both can play elsewhere
  drill('life', 2, {text: 'Live', tag: 'tsumego', rotate: true, sgf: '(;SZ[9]AB[ba][bb][ab]AW[ca][cb][cc][bc][ac](;W[]HO[1];B[]TE[1]C[Already alive]))'}),
]

let shown = null
async function main() {
  const {transformVertex} = await turning
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch()
  const page = await (await browser.newContext({viewport: {width: 1400, height: 850}, deviceScaleFactor: process.env.SHOT ? 2 : 1})).newPage()
  shown = page
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
  page.on('dialog', (dialog) => dialog.accept())

  const screen = page.locator('#web-practice')
  const list = page.locator('#web-drills')
  const button = (name, exact = true) => screen.getByRole('button', {name, exact})
  const see = (text) => screen.getByText(text).first().waitFor()
  const stones = () => screen.locator('.shudan-vertex.shudan-sign_1, .shudan-vertex.shudan-sign_-1').count()
  const play = async (move, size = 9) => {
    const turned = await screen.locator('.table').getAttribute('data-turned')
    const [x, y] = transformVertex(parseVertex(move), turned, size, size)
    await screen.locator(`.shudan-vertex[data-x="${x}"][data-y="${y}"]`).click()
  }
  const menu = async (title, entry) => {
    await page.locator('#web-menubar > .menu', {hasText: new RegExp(`^${title}`)}).click({position: {x: 10, y: 10}})
    await page.locator('#web-menubar .open li', {hasText: entry}).first().click()
  }
  const ready = () => page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('.status'))
  // Runs f, given as text, on a store
  const storage = (name, mode, f, arg) => page.evaluate(async ([name, mode, f, arg]) => {
    const db = await new Promise((resolve) => (indexedDB.open('go-study').onsuccess = (evt) => resolve(evt.target.result)))
    const request = new Function('store', 'arg', `return (${f})(store, arg)`)(db.transaction(name, mode).objectStore(name), arg)
    const result = await new Promise((resolve) => (request.onsuccess = () => resolve(request.result)))
    db.close()
    return result
  }, [name, mode, `${f}`, arg])
  const stored = async (name, id) => (await storage(name, 'readonly', (store) => store.getAll())).find((x) => x.id === id)
  const grades = () => screen.locator('.grade').count()
  const shot = async (name) => process.env.SHOT && (await page.waitForTimeout(500), await page.screenshot({path: `${process.env.SHOT}-${name}.png`}))

  await page.goto(`http://localhost:${server.address().port}/`)
  await ready()

  await check('without drills there is a hint', async () => {
    await menu('Drills', 'Practise Drills')
    await see('No drills yet')
    await page.keyboard.press('Escape')
    await screen.waitFor({state: 'hidden'})
  })

  await check('the list says what is due, by tag', async () => {
    await menu('Drills', 'All Drills')
    for (const x of DRILLS) await storage('drills', 'readwrite', (store, x) => store.put(x), x)
    await page.keyboard.press('Escape')
    await menu('Drills', 'All Drills')
    await list.getByRole('button', {name: 'Practise 2', exact: true}).waitFor()
    assert.deepStrictEqual(await list.locator('td.next').allTextContents(), ['new', 'new'])
    await list.locator('.folder', {hasText: 'opening'}).click()
    await list.getByRole('button', {name: 'Practise 1 · opening'}).click()
    await see('Attack the corner')
    await see('1 new')
    assert.strictEqual(await stones(), 2)
    assert.strictEqual(await page.evaluate(() => window.__sabaki.state.analyzingEngineSyncerId), null, 'KataGo gives no hints')
  })

  await check('a move that isn’t in the solution doesn’t count as wrong', async () => {
    await shot('question')
    await play('aa')
    await see('A9 is not in the solution')
    assert.strictEqual(await stones(), 3)
    page.setDefaultTimeout(90000)
    await button('Ask KataGo').click()
    await see(/KataGo: loses about \d+\.\d points/)
    page.setDefaultTimeout(5000)
    await shot('unknown')
    await page.keyboard.press('Enter')
    await see('Your move.')
    assert.strictEqual(await stones(), 2)
  })

  await check('the right moves lead to five answers', async () => {
    await play('dc')
    await see('You: D7')
    await see('White answers')
    await screen.getByText('Right.').waitFor()
    assert.strictEqual(await stones(), 4)
    await play('cc') // there is a stone: nothing happens
    await play('eb')
    await see('Solved.')
    await see('Corners first.')
    assert.deepStrictEqual(await screen.locator('.grade small').allTextContents(), ['1 min', '10 min', '1 d', '3 d', '7 d'])
    await shot('solved')
    await page.keyboard.press('3')
    await see('Done for today')
    await see('comes back tomorrow')
    await see('1 with other tags is still due')
    const progress = await stored('progress', 'corner')
    assert.strictEqual(progress.step, 1)
    assert.deepStrictEqual(progress.replies, {'dc db': 1})
  })

  await check('the next time, the opponent plays another reply', async () => {
    await button('Close').last().click()
    await list.locator('td.next', {hasText: 'tomorrow'}).waitFor()
    const progress = await stored('progress', 'corner')
    await storage('progress', 'readwrite', (store, x) => store.put(x), {...progress, due: '2020-01-01'})
    await page.keyboard.press('Escape')
    await menu('Drills', 'Practise Drills')
    await see('1 due · 1 new')
    await see('Attack the corner')
    await play('dc')
    await see('Right.')
    await play('eb') // was right against the other reply
    await see('is not in the solution')
    await page.keyboard.press('Enter')
  })

  await check('a wrong move shows its punishment and leaves two answers', async () => {
    await button('Close').first().click()
    await menu('Drills', 'Practise Drills')
    await see('Attack the corner')
    await play('gg')
    await see('Wrong.')
    await see('Too far')
    await see('Now it is strong')
    await page.waitForFunction(() => document.querySelectorAll('#web-practice .shudan-vertex.shudan-sign_1, #web-practice .shudan-vertex.shudan-sign_-1').length === 5)
    await see('Too far')
    await shot('wrong')
    await button('Try again').click()
    assert.strictEqual(await stones(), 2)
    await play('dc')
    await see('Right.')
    await play('ed')
    await see('The end of the solution')
    assert.strictEqual(await grades(), 2)
    await page.keyboard.press('4')
    await page.waitForTimeout(200)
    assert.strictEqual((await stored('progress', 'corner')).reps, 1, '4 is not offered')
    await page.keyboard.press('1')
    await see('Live') // the other drill first
    const progress = await stored('progress', 'corner')
    assert.deepStrictEqual([progress.reps, progress.lapses, progress.last, progress.replies], [2, 1, 1, {'dc db': 1}])
  })

  await check('a turned position, with tenuki on both sides', async () => {
    await see('White: tenuki')
    await see('Your move.')
    await play('ii')
    await see('J1 is not in the solution') // the name is that of the drill as it was made
    await button('Try again').click()
    await button('Tenuki').click()
    await see('Already alive')
    assert.strictEqual(await grades(), 5)
    await page.keyboard.press('5')
    await see('Attack the corner') // nothing else is left
    await see('1 again')
  })

  await check('the solution can be shown and looked through', async () => {
    await button('Show the solution').click()
    assert.strictEqual(await grades(), 2)
    assert.deepStrictEqual(await screen.locator('li .phase').allTextContents(), ['Solution', 'Wrong'])
    await shot('solution')
    await screen.locator('li button').first().click()
    await see('Hane')
    await play('dd') // on the board too
    assert.strictEqual(await stones(), 4)
    await button('To the start').click()
    assert.strictEqual(await stones(), 2)
  })

  await check('a missing move is added to the drill', async () => {
    await button('Close').first().click()
    await menu('Drills', 'Practise Drills')
    await see('Attack the corner')
    await play('cd')
    await see('is not in the solution')
    await button('Correct').click()
    await see('Solved.')
    assert.match((await stored('drills', 'corner')).sgf, /;B\[cd\]IT\[1\]/)
    await button('One move back', false).click()
    assert.deepStrictEqual(await screen.locator('li .phase').allTextContents(), ['Solution', 'Wrong', 'Also correct'])
    await page.keyboard.press('3')
    await see('Done for today')
    await page.keyboard.press('Escape')
  })

  await check('trying a drill leaves its day alone', async () => {
    const before = await stored('progress', 'life')
    await menu('Drills', 'All Drills')
    await list.locator('.folder', {hasText: 'All drills'}).click()
    await shot('list')
    await list.locator('tr', {hasText: 'Live'}).getByRole('button', {name: 'Try'}).click()
    await see('Just trying')
    await see('Your move.')
    await button('Tenuki').click()
    await see('Solved.')
    assert.strictEqual(await grades(), 0)
    await page.keyboard.press('3')
    await page.keyboard.press('Escape')
    await screen.waitFor({state: 'hidden'})
    assert.ok(await list.isVisible(), 'back to the list')
    assert.deepStrictEqual(await stored('progress', 'life'), before)
  })

  await check('a drill is changed from here, and tried while it is made', async () => {
    await list.locator('tr', {hasText: 'Live'}).getByRole('button', {name: 'Try'}).click()
    await button('Edit').click()
    const panel = page.locator('#web-drill')
    await panel.getByText('Edit drill').waitFor()
    await panel.getByLabel('Text').fill('Live or play elsewhere')
    await panel.getByRole('button', {name: 'Try it'}).click()
    await see('Live or play elsewhere')
    await see('Your move.')
    await play('ii')
    await see('is not in the solution')
    assert.strictEqual(await button('Correct').count(), 0)
    await button('Back to editing').click()
    await panel.getByRole('button', {name: 'Save drill'}).click()
    await see('Live or play elsewhere')
    await see('Just trying')
    await page.keyboard.press('Escape')
    await list.locator('tr', {hasText: 'Live or play elsewhere'}).waitFor()
    await page.keyboard.press('Escape')
  })

  await check('the days are in the backup', async () => {
    await menu('Library', 'Open Library')
    const library = page.locator('#web-library')
    const download = page.waitForEvent('download')
    await library.getByRole('button', {name: 'Backup'}).click()
    const path = await (await download).path()
    const before = await stored('progress', 'corner')
    await storage('drills', 'readwrite', (store) => store.clear())
    await storage('progress', 'readwrite', (store) => store.clear())
    const chooser = page.waitForEvent('filechooser')
    await library.getByRole('button', {name: 'Restore'}).click()
    await (await chooser).setFiles(path)
    await page.locator('.web-dialog').getByText('2 drills restored').waitFor()
    await page.locator('.web-dialog').getByRole('button', {name: 'OK'}).click()
    assert.deepStrictEqual(await stored('progress', 'corner'), before)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => window.__sabaki.state.analyzingEngineSyncerId) // KataGo is back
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
