// Drives the built app in Chromium the way a person would. Run `npm run build` first.
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const {chromium} = require('playwright')
const sgf = require('@sabaki/sgf')
const server = require('../tools/serve')

const GAME = `(;FF[4]GM[1]CA[UTF-8]SZ[19]KM[6.5]PB[Schwarz ä]PW[白]RE[B+3.5]
;B[pd]C[A comment with \\] in it];W[dp](;B[pq]TR[pd];W[dd]LB[dd:A])(;B[dd]C[The other way];W[pp]))`

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://localhost:${server.address().port}/`
  const browser = await chromium.launch()
  const context = await browser.newContext({viewport: {width: 1200, height: 760}, acceptDownloads: true})
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('response', (res) => res.status() >= 400 && errors.push(`${res.status()} ${res.url()}`))

  const state = (f, arg) => page.evaluate(f, arg)
  const board = () =>
    state(() => window.__sabaki.inferredState.board.signMap.flat().reduce((n, x) => (x ? {...n, [x]: (n[x] || 0) + 1} : n), {}))
  const play = (x, y) => page.locator(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"]`).click()
  const analysed = (visits) =>
    page.waitForFunction(
      (visits) => {
        const {analysis, analysisTreePosition, treePosition} = window.__sabaki.state
        return analysis && analysisTreePosition === treePosition &&
          analysis.variations.reduce((n, x) => n + x.visits, 0) >= visits
      },
      visits, {timeout: 60000})
  const menu = async (name, entry) => {
    await page.locator('#web-menubar > .menu', {hasText: new RegExp(`^${name}`)}).click({position: {x: 10, y: 10}})
    await page.locator('#web-menubar .open li', {hasText: entry}).first().click()
  }

  await check('the page opens and KataGo analyses by itself', async () => {
    await page.goto(url)
    await page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated, null, {timeout: 20000})
    await analysed(50)
  })

  await check('stones are played by clicking, and captured', async () => {
    // Black takes the white stone at A19's neighbour in the corner.
    for (const [x, y] of [[1, 0], [0, 0], [0, 1]]) await play(x, y)
    assert.deepStrictEqual(await board(), {1: 2})
  })

  await check('KataGo finds the only move, and the board is passed on correctly', async () => {
    // Black fills the left, White the right, one empty point in each. Black to
    // play: J1 captures everything, any other move loses everything.
    const points = (from, to, empty) => {
      let text = ''
      for (let x = from; x <= to; x++) {
        for (let y = 0; y < 9; y++) if (`${x},${y}` !== empty) text += `[${'abcdefghi'[x]}${'abcdefghi'[y]}]`
      }
      return text
    }
    await state((game) => window.__sabaki.loadContent(game, 'sgf', {suppressAskForSave: true}),
      `(;GM[1]SZ[9]KM[6.5]AB${points(0, 3, '0,0')}AW${points(4, 8, '8,8')}PL[B])`)
    await page.waitForFunction(() => window.__sabaki.inferredState.board.width === 9)
    await analysed(20)
    const best = await state(() => window.__sabaki.state.analysis.variations[0].vertex)
    assert.deepStrictEqual(best, [8, 8])
  })

  const file = path.join(os.tmpdir(), 'go-study-test.sgf')
  fs.writeFileSync(file, GAME)
  await check('an SGF is opened with the menu and saved unchanged', async () => {
    const chooser = page.waitForEvent('filechooser')
    await menu('File', 'Open')
    // The board was changed, so Sabaki asks first.
    await Promise.race([chooser, page.locator('.web-dialog button', {hasText: 'Don’t Save'}).click()]).catch(() => {})
    await (await chooser).setFiles(file)
    await page.waitForFunction(() => window.__sabaki.state.representedFilename === '/save/go-study-test.sgf')

    const download = page.waitForEvent('download')
    await menu('File', 'Save As')
    await page.locator('.web-dialog input').fill('saved')
    await page.locator('.web-dialog button', {hasText: 'Save'}).click()
    const saved = await download
    assert.strictEqual(saved.suggestedFilename(), 'saved.sgf')
    // The same game, apart from what Sabaki notes itself: program, win rate, score.
    const plain = (node) => ({
      data: Object.fromEntries(Object.entries(node.data).filter(([k]) => !['AP', 'SBKV', 'SBKS'].includes(k)).sort()),
      children: node.children.map(plain),
    })
    assert.deepStrictEqual(
      sgf.parse(fs.readFileSync(await saved.path(), 'utf8')).map(plain), sgf.parse(GAME).map(plain))
  })

  await check('an old Chinese file is read with the right characters', async () => {
    const text = '(;GM[1]FF[3]SZ[19]PB[中国棋手]PW[日本棋手]EV[围棋比赛第一局]C[黑先白后，这是一盘很好的棋];B[pd])'
    const name = await state(async (bytes) => {
      const path = await window.sabaki.keepFile(new File([new Uint8Array(bytes)], 'old.sgf'))
      await window.__sabaki.loadFile(path, {suppressAskForSave: true})
      return window.__sabaki.inferredState.gameInfo.blackName
    }, [...require('iconv-lite').encode(text, 'gb2312')])
    assert.strictEqual(name, '中国棋手')
  })

  await check('KataGo plays White: it answers a move', async () => {
    await state(() => window.__sabaki.newFile({suppressAskForSave: true}))
    await page.locator('.engine-peer-list li', {hasText: 'KataGo'}).first().click({button: 'right'})
    await page.locator('.web-menu.popup li', {hasText: 'White Player'}).click()
    await play(15, 3)
    await page.waitForFunction(
      () => window.__sabaki.inferredState.board.signMap.flat().filter((x) => x === -1).length === 1, null, {timeout: 20000})
    assert.deepStrictEqual(await board(), {1: 1, '-1': 1})
  })

  await check('settings are kept after a reload', async () => {
    await state(() => window.sabaki.setting.set('view.show_move_numbers', true))
    let asked = 0
    page.on('dialog', (dialog) => (asked++, dialog.accept()))
    await page.reload()
    assert.strictEqual(asked, 1, 'leaving with an unsaved move asks first')
    await page.waitForFunction(() => window.__sabaki)
    assert.strictEqual(await state(() => window.__sabaki.state.showMoveNumbers), true)
    await page.reload()
    assert.strictEqual(asked, 1, 'leaving an empty board does not ask')
    await page.waitForFunction(() => window.__sabaki)
  })

  assert.deepStrictEqual(errors, [])
  console.log('ok   no errors on the page')
  await browser.close()
  server.close()
  process.exit(0)
}

main().catch((err) => {
  console.error('FAIL', err)
  process.exit(1)
})
