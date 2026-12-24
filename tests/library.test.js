// Drives the library and the recorder in Chromium. Run `npm run build` first.
const assert = require('assert')
const {chromium} = require('playwright')
const server = require('../tools/serve')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}
const file = (name, text) => ({name, mimeType: 'application/x-go-sgf', buffer: Buffer.from(text)})
const A = '(;GM[1]FF[4]SZ[19]KM[6.5]PB[Anna]BR[3k]PW[Ben]DT[2026-11-02]RE[B+2.5];B[pd]C[hello];W[dp](;B[pq])(;B[dd];W[pp]))'
const B = '(;GM[1]FF[4]SZ[9]KM[5.5]PB[Cleo]PW[Anna]DT[2026-12-01]RE[W+R];B[ee];W[cc];B[gg];W[gc])'
const C = '(;GM[1]FF[4]SZ[13]PB[Dora]PW[Emil]DT[2025-01-05];B[jd])'

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch()
  const page = await (await browser.newContext({viewport: {width: 1200, height: 760}})).newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  let asked = 0
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
  page.on('dialog', (dialog) => (asked++, dialog.accept()))

  const state = (f, arg) => page.evaluate(f, arg)
  const play = (x, y) => page.locator(`#goban .shudan-vertex[data-x="${x}"][data-y="${y}"]`).click()
  const lib = page.locator('#web-library')
  const dialog = page.locator('.web-dialog')
  const button = (name) => lib.getByRole('button', {name, exact: true})
  const menu = async (entry) => {
    await page.locator('#web-menubar > .menu', {hasText: /^Library/}).click({position: {x: 10, y: 10}})
    await page.locator('#web-menubar .open li', {hasText: entry}).first().click()
  }
  const fill = async (values, submit) => {
    for (const [name, value] of Object.entries(values)) {
      const field = dialog.locator(`[name="${name}"]`)
      if ((await field.evaluate((x) => x.tagName)) === 'SELECT') await field.selectOption(value)
      else await field.fill(value)
    }
    await dialog.getByRole('button', {name: submit, exact: true}).click()
  }
  const players = () => lib.locator('tbody tr td.black').allTextContents().then((x) => x.map((y) => y.trim()))
  const ready = () => page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('.status'))
  const expectPlayers = async (expected) => {
    for (let i = 0; i < 40; i++) {
      if (JSON.stringify(await players()) === JSON.stringify(expected)) return
      await page.waitForTimeout(100)
    }
    assert.deepStrictEqual(await players(), expected)
  }

  const expectFolder = (name) => page.waitForFunction(
    (name) => [...document.querySelectorAll('#web-library tbody td.folder')].every((x) => x.textContent === name), name)

  const url = `http://localhost:${server.address().port}/`
  await check('games stored by the first version of the library are still there', async () => {
    await page.goto(url + 'trial.html')
    await page.waitForFunction(() => window.crossOriginIsolated)
    await state((sgf) => new Promise((resolve, reject) => {
      const request = indexedDB.open('go-study', 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('games', {keyPath: 'id'})
        request.result.createObjectStore('values')
      }
      request.onsuccess = () => {
        const db = request.result
        const change = db.transaction(['games', 'values'], 'readwrite')
        change.objectStore('games').put({id: 'old', sgf, folder: 'Old', tags: ['first'], recording: false, created: 1, changed: 1,
          black: 'Ada', white: 'Bob', blackRank: '', whiteRank: '', date: '2026-12-24', result: '', event: '', size: '19', moves: 1})
        change.objectStore('values').put(['Old'], 'folders')
        change.oncomplete = () => (db.close(), resolve())
        change.onerror = reject
      }
    }), '(;GM[1]SZ[19]PB[Ada]PW[Bob]DT[2026-12-24];B[pd])')
    await page.goto(url)
    await ready()
    await menu('Open Library')
    await expectPlayers(['Ada'])
    await lib.locator('tbody tr').click()
    await page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.blackName === 'Ada')
    await menu('Open Library')
    await lib.getByLabel('Select all').check()
    await lib.locator('.selection').getByRole('button', {name: 'Delete'}).click()
    await dialog.getByRole('button', {name: 'Delete'}).click()
    await lib.locator('.empty').waitFor()
    await lib.locator('.web-side .folder', {hasText: /^Old/}).click()
    await lib.locator('.web-side').getByRole('button', {name: 'Delete', exact: true}).click()
    await dialog.getByRole('button', {name: 'Delete folder'}).click()
    await button('Back to the board').click()
    // The deleted game is still on the board, so leaving asks. Start afresh.
    await page.reload()
    await ready()
    assert.strictEqual(asked, 1)
    asked = 0
  })

  await check('several SGFs are imported into a folder with tags; doubles are left out', async () => {
    await menu('Open Library')
    const chooser = page.waitForEvent('filechooser')
    await button('Import SGF…').click()
    await (await chooser).setFiles([file('a.sgf', A), file('b and c.sgf', B + C), file('again.sgf', A), file('bad.sgf', 'nonsense')])
    await fill({folder: 'Club/2026', tags: 'club, serious'}, 'Import')
    const message = await dialog.locator('p').textContent()
    assert.match(message, /3 games imported/)
    assert.match(message, /1 game left out/)
    assert.match(message, /bad\.sgf/)
    await dialog.getByRole('button').click()
    await expectPlayers(['Cleo', 'Anna 3k', 'Dora']) // latest first
  })

  await check('search, tags and folders narrow the list', async () => {
    await lib.locator('input[type=search]').fill('anna 2026-11')
    await expectPlayers(['Anna 3k'])
    await lib.locator('input[type=search]').fill('')
    await lib.getByLabel('Select Dora – Emil').check()
    await button('Tags…').click()
    assert.strictEqual(await dialog.locator('[name=tags]').inputValue(), 'club, serious')
    await fill({tags: 'club, fun'}, 'Save')
    await button('Move to folder…').click()
    await fill({folder: 'Friends'}, 'Move')
    await lib.locator('.web-side .tag', {hasText: 'fun'}).click()
    await expectPlayers(['Dora'])
    await lib.locator('.web-side .tag', {hasText: 'fun'}).click()
    await lib.locator('.web-side .folder', {hasText: 'Club'}).click()
    await expectPlayers(['Cleo', 'Anna 3k'])
  })

  await check('renaming and deleting a folder keeps its games', async () => {
    await button('Rename').click()
    await fill({name: 'Go club'}, 'Rename')
    await expectFolder('Go club/2026')
    await expectPlayers(['Cleo', 'Anna 3k'])
    await lib.locator('.web-side .folder', {hasText: '2026'}).click()
    await lib.locator('.web-side').getByRole('button', {name: 'Delete', exact: true}).click()
    await dialog.getByRole('button', {name: 'Delete folder'}).click()
    await expectFolder('Go club')
    await expectPlayers(['Cleo', 'Anna 3k'])
  })

  await check('an opened game keeps variations, and changes are saved by themselves', async () => {
    await lib.locator('tbody tr', {hasText: 'Ben'}).click()
    await page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.whiteName === 'Ben')
    assert.strictEqual(await lib.isVisible(), false)
    assert.strictEqual(await state(() => window.__sabaki.inferredState.gameTree.root.children[0].children[0].children.length), 2)
    await play(9, 9) // a new variation at the first move
    await page.waitForTimeout(1200)
    await page.reload()
    await ready()
    assert.strictEqual(asked, 0, 'nothing is unsaved, so leaving does not ask')
    await menu('Open Library')
    await lib.locator('tbody tr', {hasText: 'Ben'}).click()
    await page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.whiteName === 'Ben')
    assert.strictEqual(await state(() => window.__sabaki.inferredState.gameTree.root.children.length), 2)
  })

  await check('opening another game leaves both games as they were', async () => {
    await play(3, 9)
    await menu('Open Library') // at once, before the timed save
    await lib.locator('tbody tr', {hasText: 'Cleo'}).click()
    await page.waitForFunction(() => window.__sabaki.inferredState.gameInfo.blackName === 'Cleo')
    await page.waitForTimeout(1000)
    await menu('Open Library')
    const moves = await lib.locator('tbody tr').evaluateAll((rows) =>
      Object.fromEntries(rows.map((row) => [row.querySelector('.black').textContent.trim(), row.querySelector('.moves').textContent])))
    assert.deepStrictEqual(moves, {Cleo: '4', 'Anna 3k': '3', Dora: '1'})
    await button('Back to the board').click()
  })

  const recorded = () => state(() => {
    const {root} = window.__sabaki.inferredState.gameTree
    const moves = []
    for (let node = root.children[0]; node; node = node.children[0]) moves.push(node.data.B ? 'B' + node.data.B[0] : 'W' + node.data.W[0])
    return moves
  })

  await check('a game is recorded by clicking, with KataGo off, and survives a reload', async () => {
    await page.waitForFunction(() => window.__sabaki.state.analyzingEngineSyncerId, null, {timeout: 20000})
    await menu('Record a Game')
    await fill({black: 'Me', blackRank: '3k', white: 'You', date: '2026-12-24', komi: '7.5', rules: 'Chinese', folder: 'Go club', tags: 'club, evening'}, 'Start recording')
    await page.locator('#web-recording').waitFor()
    assert.strictEqual(await state(() => window.__sabaki.state.analyzingEngineSyncerId), null)
    // The whole board is in view under the bar.
    await page.waitForFunction(() => {
      const [board, area] = ['#goban .shudan-goban', 'body'].map((x) => (document.querySelector(x) || document.querySelector('.shudan-goban')).getBoundingClientRect())
      return board.top >= area.top && board.bottom <= area.bottom && area.bottom <= innerHeight && document.body.scrollTop === 0
    })
    for (const [x, y] of [[15, 3], [3, 15], [16, 15], [9, 9]]) await play(x, y)
    await page.getByRole('button', {name: 'Undo move'}).click()
    await play(3, 3)
    await page.getByRole('button', {name: 'Pass'}).click()
    assert.match(await page.locator('#web-recording .text').textContent(), /Me – You · move 5 · White to play/)
    await page.waitForTimeout(1000)
    await page.reload()
    await ready()
    await menu('Open Library')
    await lib.locator('tbody tr', {hasText: 'recording'}).click()
    await page.locator('#web-recording').waitFor()
    await page.waitForTimeout(3000) // KataGo has started, and must stay off
    assert.strictEqual(await state(() => window.__sabaki.state.analyzingEngineSyncerId), null)
    await play(2, 5)
    assert.deepStrictEqual(await recorded(), ['Bpd', 'Wdp', 'Bqp', 'Wdd', 'B', 'Wcf'])
  })

  await check('the recording is finished with a result, and KataGo comes back', async () => {
    await page.getByRole('button', {name: 'Finish…'}).click()
    await fill({winner: 'W+', points: '3.5'}, 'Finish')
    await page.locator('#web-recording').waitFor({state: 'hidden'})
    await page.waitForFunction(() => window.__sabaki.state.analyzingEngineSyncerId)
    await menu('Open Library')
    await expectPlayers(['Me 3k', 'Cleo', 'Anna 3k', 'Dora'])
    assert.strictEqual(await lib.locator('tbody tr').first().locator('td.result').textContent(), 'W+3.5')
    await button('Back to the board').click()
  })

  await check('a handicap game starts with its stones and White to play', async () => {
    await menu('Record a Game')
    await fill({black: 'Kid', white: 'Me', size: '9', handicap: '3', komi: '0.5'}, 'Start recording')
    await page.waitForFunction(() => window.__sabaki.inferredState.board.width === 9)
    assert.strictEqual(await state(() => window.__sabaki.inferredState.board.signMap.flat().filter((x) => x === 1).length), 3)
    assert.match(await page.locator('#web-recording .text').textContent(), /White to play/)
  })

  await check('games are deleted, and come back from a backup', async () => {
    await menu('Open Library')
    const download = page.waitForEvent('download')
    await button('Backup').click()
    const path = await (await download).path()
    await lib.getByLabel('Select all').check()
    await lib.locator('.selection').getByRole('button', {name: 'Delete'}).click()
    await dialog.getByRole('button', {name: 'Delete'}).click()
    await lib.locator('.empty').waitFor()
    const chooser = page.waitForEvent('filechooser')
    await button('Restore…').click()
    await (await chooser).setFiles(path)
    assert.match(await dialog.locator('p').textContent(), /5 games and 0 drills restored/)
    await dialog.getByRole('button').click()
    assert.strictEqual((await players()).length, 5)
  })

  if (process.env.SHOT) await page.screenshot({path: process.env.SHOT})
  assert.deepStrictEqual(errors, [])
  console.log('ok   no errors on the page')
  process.exit(0)
}

main().catch((err) => {
  console.error('FAIL', err)
  process.exit(1)
})
