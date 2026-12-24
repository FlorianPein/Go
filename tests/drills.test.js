// Makes, edits and deletes drills in Chromium. Run `npm run build` first.
const assert = require('assert')
const {chromium} = require('playwright')
const server = require('../tools/serve')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}
const GAME = '(;GM[1]FF[4]SZ[19]KM[6.5]PB[Me]PW[Rival]DT[2026-12-20];B[pd];W[dp];B[pq]C[secret];W[dd](;B[fq];W[cn];B[jp])(;B[fc];W[cf];B[db]))'

let shown = null // the page, for a picture of a failure
async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch()
  const page = await (await browser.newContext({viewport: {width: 1500, height: 850}, deviceScaleFactor: process.env.SHOT ? 2 : 1})).newPage()
  shown = page
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
  page.on('dialog', (dialog) => dialog.accept())

  const state = (f, arg) => page.evaluate(f, arg)
  const play = (x, y) => page.locator(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"]`).click()
  const panel = page.locator('#web-drill')
  const list = page.locator('#web-drills')
  const dialog = page.locator('.web-dialog')
  const button = (name, exact = true) => panel.getByRole('button', {name, exact})
  const radio = (name) => panel.getByRole('radio', {name})
  const see = (text) => panel.getByText(text).first().waitFor()
  const menu = async (title, entry) => {
    await page.locator('#web-menubar > .menu', {hasText: new RegExp(`^${title}`)}).click({position: {x: 10, y: 10}})
    await page.locator('#web-menubar .open li', {hasText: entry}).first().click()
  }
  const ready = () => page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('.status'))
  const stored = (name) => state(async (name) => {
    const db = await new Promise((resolve) => (indexedDB.open('go-study').onsuccess = (evt) => resolve(evt.target.result)))
    const all = await new Promise((resolve) => (db.transaction(name).objectStore(name).getAll().onsuccess = (evt) => resolve(evt.target.result)))
    db.close()
    return all
  }, name)
  const plain = (sgf) => sgf.replace(/SBK[VS]\[[^\]]*\]/g, '')
  const board = () => state(() => ({
    white: window.__sabaki.inferredState.gameInfo.whiteName, nodes: [...window.__sabaki.inferredState.gameTree.listNodes()].length,
    stones: window.__sabaki.inferredState.board.signMap.flat().filter(Boolean).length,
  }))
  const go = (moves) => state((n) => window.__sabaki.goToMoveNumber(n), moves)
  const shot = async (name) => process.env.SHOT && (await page.waitForTimeout(500), await page.screenshot({path: `${process.env.SHOT}-${name}.png`}))

  await page.goto(`http://localhost:${server.address().port}/`)
  await ready()

  await check('the menu of the tree has "Create Drill" below "Annotate"', async () => {
    const chooser = page.waitForEvent('filechooser')
    await menu('Library', 'Import SGF')
    await (await chooser).setFiles([{name: 'game.sgf', mimeType: 'x', buffer: Buffer.from(GAME)}])
    await dialog.getByRole('button', {name: 'Import'}).click()
    await page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.whiteName === 'Rival')
    await go(5)
    // A real right click on the node in the picture of the tree
    await page.waitForTimeout(900) // the tree scrolls there
    const node = await page.locator('#graph .node.current').boundingBox()
    await page.mouse.click(node.x + node.width / 2, node.y + node.height / 2, {button: 'right'})
    const entries = await page.locator('.web-menu.popup > li:not(.separator) > .label').allTextContents()
    assert.deepStrictEqual(entries.slice(-2), ['Annotate', 'Create Drill from This Position…'])
    await page.locator('.web-menu.popup > li', {hasText: 'Create Drill'}).click()
    await see('Starts after move 5')
    assert.strictEqual((await board()).nodes, 6)
    assert.strictEqual(await panel.locator('select').first().inputValue(), 'W')
  })

  await check('the start moves back and forth, and the side with it', async () => {
    await button('Start one move earlier').click()
    await see('Starts after move 4')
    assert.strictEqual(await panel.locator('select').first().inputValue(), 'B')
    await button('Start one move later').click()
    await see('Starts after move 5')
    await button('Start one move earlier').click()
    await see('Starts after move 4')
  })

  await check('a drill without a solution is not saved', async () => {
    await button('Save drill').click()
    await see('The solution is missing')
    assert.strictEqual((await stored('drills')).length, 0)
  })

  await check('the solution takes moves from the board and from the game', async () => {
    assert.ok(await button('F17 + 2').isVisible(), 'the variation is offered')
    await button('F17 + 2').click()
    await see('Your move F17')
    assert.strictEqual(await radio('Solution').getAttribute('aria-checked'), 'true')
    await button('To the start').click()
    await button('F3').click() // the move of the game
    await see('Your move F3')
    assert.strictEqual(await radio('Also correct').getAttribute('aria-checked'), 'true')
    await radio('Wrong').click()
    await page.waitForFunction(() => document.querySelector('#web-drill .wrong').getAttribute('aria-checked') === 'true')
    await panel.getByLabel('Why it is wrong').click()
    await page.keyboard.type('Too slow, d') // letters are no shortcuts here
    await play(2, 13) // White's reply
    await see('Part of the refutation')
    await button('To the start').click()
    await play(2, 2) // another good move
    await see('Your move C17')
    await radio('Solution').click()
    await page.waitForFunction(() => document.querySelector('#web-drill .solution').getAttribute('aria-checked') === 'true')
    await button('To the start').click()
    await page.waitForFunction(() => document.querySelectorAll('#web-drill li').length === 3)
    assert.deepStrictEqual(await panel.locator('li .phase').allTextContents(), ['Also correct', 'Wrong', 'Solution'])
  })

  await check('a reply that must be known needs an answer', async () => {
    await panel.locator('li button').nth(2).click()
    await play(3, 2)
    await see('The opponent’s move D17')
    assert.ok(await panel.getByLabel('I must know').isChecked(), 'ticked from the start')
    await button('Save drill').click()
    await see('You must know the answer to D17')
    await play(2, 3)
    await see('Your move C16')
  })

  await check('texts and tags are entered, and it is saved', async () => {
    await panel.getByLabel('Text').fill('How do you attack\nthe corner?')
    await panel.getByLabel('Tag', {exact: true}).selectOption('tsumego')
    assert.ok(await panel.getByLabel('Turn and mirror').isChecked())
    await panel.getByLabel('Tag', {exact: true}).selectOption('opening')
    assert.ok(!(await panel.getByLabel('Turn and mirror').isChecked()))
    await panel.getByLabel('Explanation').fill('The 3-3 invasion.')
    await button('To the start').click()
    await shot('editor')
    await button('Save drill').click()
    await page.getByText('Drill saved').waitFor()
    assert.ok(!(await panel.isVisible()))
    const [drill, ...rest] = await stored('drills')
    assert.strictEqual(rest.length, 0)
    assert.strictEqual(drill.start, 4)
    assert.strictEqual(drill.side, 'B')
    assert.strictEqual(drill.tag, 'opening')
    assert.strictEqual(drill.text, 'How do you attack\nthe corner?')
    assert.strictEqual(drill.note, 'The 3-3 invasion.')
    assert.strictEqual(drill.rotate, false)
    assert.strictEqual(drill.game.title, 'Me – Rival')
    assert.strictEqual(drill.game.move, 4)
    assert.ok(!drill.sgf.includes('secret') && !drill.sgf.includes('SBK'), drill.sgf)
    assert.match(drill.sgf, /;B\[fq\]BM\[1\]C\[Too slow, d\];W\[cn\]\)/)
    assert.match(drill.sgf, /;B\[cc\]TE\[1\];W\[dc\]HO\[1\];B\[cd\]TE\[1\]\)/)
    assert.match(drill.sgf, /;B\[fc\]IT\[1\];W\[cf\]HO\[1\];B\[db\]TE\[1\]\)/)
  })

  await check('the game is back as it was, with its position and Undo', async () => {
    assert.deepStrictEqual(await board(), {white: 'Rival', nodes: 11, stones: 5})
    await page.waitForTimeout(1000)
    const [game] = await stored('games')
    assert.ok(!/TE\[|HO\[|BM\[/.test(game.sgf) && game.sgf.includes('secret'), plain(game.sgf))
    assert.match(await page.locator('.status').last().textContent(), /Me – Rival/)
  })

  await check('the list shows it, and it can be edited', async () => {
    await menu('Drills', 'All Drills')
    await list.locator('tbody tr').waitFor()
    assert.strictEqual(await list.locator('svg circle:not(.last)').count(), 4)
    await shot('list')
    await list.locator('tbody tr').click()
    await see('Edit drill')
    await see('Starts after move 4')
    assert.strictEqual(await panel.locator('li').count(), 3)
    await panel.getByLabel('Tag', {exact: true}).selectOption('new tag…')
    await panel.getByLabel('New tag').fill('#my  corner')
    await button('Save drill').click()
    await list.locator('tbody .tag', {hasText: 'my corner'}).waitFor()
    const all = await stored('drills')
    assert.strictEqual(all.length, 1)
    assert.strictEqual(all[0].tag, 'my corner')
    assert.match(all[0].sgf, /;B\[cc\]TE\[1\];W\[dc\]HO\[1\];B\[cd\]TE\[1\]\)/)
    await page.keyboard.press('Escape')
  })

  await check('leaving an unfinished drill asks first', async () => {
    await menu('Drills', 'Create Drill from This Position')
    await see('New drill')
    await page.waitForTimeout(700) // Sabaki undoes what happens within half a second as one step
    await play(9, 9)
    await see('Your move K10')
    await menu('File', 'New')
    await dialog.getByRole('button', {name: 'Go on with it'}).click()
    await see('Your move K10')
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(300)
    await see('New drill')
    assert.strictEqual((await board()).nodes, 6, 'Undo stays within the drill')
    await play(9, 9)
    await button('Start one move earlier').click()
    await dialog.getByRole('button', {name: 'Move the start'}).click()
    await see('Starts after move 4')
    await panel.getByLabel('Text').fill('x')
    await button('Cancel').first().click()
    await dialog.getByRole('button', {name: 'Discard'}).click()
    await panel.waitFor({state: 'hidden'})
    assert.deepStrictEqual(await board(), {white: 'Rival', nodes: 11, stones: 5})
    assert.strictEqual((await stored('drills')).length, 1)
  })

  await check('the opponent can play first', async () => {
    await menu('Drills', 'Create Drill from This Position')
    await see('Starts after move 5')
    await panel.locator('select').first().selectOption('B')
    await see('The opponent plays first here')
    await play(2, 13)
    await see('The opponent’s move C6')
    await button('Save drill').click()
    await see('You must know the answer to C6')
    await panel.getByLabel('I must know').uncheck()
    await button('Save drill').click()
    await see('The solution is missing')
    await go(6)
    await play(9, 15)
    await see('Your move K4')
    await button('Save drill').click()
    await panel.waitFor({state: 'hidden'})
    assert.strictEqual((await stored('drills')).length, 2)
  })

  await check('a reply that was unticked stays so, and both sides can play tenuki', async () => {
    await menu('Drills', 'All Drills')
    await list.locator('tbody tr').nth(1).waitFor() // the new one is in the list
    await list.locator('tbody tr').first().click()
    await see('Edit drill')
    await panel.locator('li button').first().click()
    await see('The opponent’s move C6')
    assert.ok(!(await panel.getByLabel('I must know').isChecked()))
    await button('To the start').click()
    await button('Tenuki').click()
    await see('The opponent’s move tenuki')
    assert.ok(await panel.getByLabel('I must know').isChecked())
    await button('Tenuki').click()
    await see('Your move tenuki')
    assert.strictEqual(await state(() => window.__sabaki.state.mode), 'play', 'two passes don’t end anything')
    await button('Save drill').click()
    await list.locator('tbody tr').first().waitFor()
    assert.ok((await stored('drills')).some(({sgf}) => /;W\[\]HO\[1\];B\[\]TE\[1\]|;B\[\]TE\[1\]/.test(sgf)))
    await page.keyboard.press('Escape')
  })

  await check('a right click on the board offers a drill too', async () => {
    const right = (x, y) => page.locator(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"]`).click({button: 'right'})
    const entries = () => page.locator('.web-menu.popup > li:not(.separator) > .label').allTextContents()
    await right(10, 10)
    assert.ok((await entries()).includes('Create Drill from This Position…'))
    await right(5, 16) // the move just played: with Sabaki's own entries
    const own = await entries()
    assert.ok(own.length > 3 && own[own.length - 1] === 'Create Drill from This Position…', own.join())
    await right(15, 3) // the first move
    assert.deepStrictEqual((await entries()).slice(-2), ['Create Drill from This Position…', 'Create Drill from Move 1…'])
    await page.locator('.web-menu.popup > li', {hasText: 'from Move 1'}).click()
    await see('Starts after move 1')
    await button('Cancel').first().click()
    await panel.waitFor({state: 'hidden'})
  })

  await check('drills are in the backup, and come back after deleting', async () => {
    await menu('Library', 'Open Library')
    const download = page.waitForEvent('download')
    await page.locator('#web-library').getByRole('button', {name: 'Backup'}).click()
    const path = await (await download).path()
    await page.keyboard.press('Escape')
    await menu('Drills', 'All Drills')
    await list.getByLabel('Select all').click()
    await list.getByRole('button', {name: 'Delete'}).click()
    await dialog.getByRole('button', {name: 'Delete'}).click()
    await list.getByText('No drills yet').waitFor()
    await page.keyboard.press('Escape')
    await menu('Library', 'Open Library')
    const chooser = page.waitForEvent('filechooser')
    await page.locator('#web-library').getByRole('button', {name: 'Restore'}).click()
    await (await chooser).setFiles(path)
    await dialog.getByText('2 drills restored').waitFor()
    await dialog.getByRole('button', {name: 'OK'}).click()
    assert.strictEqual((await stored('drills')).length, 2)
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
