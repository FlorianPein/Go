// Drills, their list, the library and the dialogs on a phone. Run `npm run build` first.
const assert = require('assert')
const {chromium, devices} = require('playwright')
const {parseVertex} = require('@sabaki/sgf')
const server = require('../tools/serve')
const turning = import('../sabaki/src/modules/gobantransformer.js')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}
const LONG = 'White has just played the hane on the second line and hopes that nothing happens here. Is the corner alive, or does it need another move? '
const drill = (id, created, values) => ({
  id, start: 0, side: 'B', text: '', tag: '', note: '', rotate: false, game: null, created, changed: created, ...values,
})
const CORNER = '(;SZ[19]AB[pb][qc][rd][re]AW[ob][oc][pd][qe][qf][rf](;B[rb]TE[1]C[The vital point. Everything else leaves only one eye, however hard Black tries afterwards.];W[sc]HO[1];B[sd]TE[1])(;B[qb]BM[1]C[Too small];W[rb];B[ra];W[sb]))'
const DRILLS = [
  drill('corner', 1, {text: 'Black to live', tag: 'tsumego', rotate: true, uploaded: true, sgf: CORNER, note: 'Remember the shape. ' + LONG.repeat(3)}),
  drill('long', 2, {text: LONG.repeat(2), tag: 'middle game', game: {id: null, title: 'Somebody with a long name – Another one', move: 57}, side: 'W',
    sgf: '(;SZ[19]AB[dd][pp][jj][dp]AW[pd][nq][cn];W[qn]TE[1])'}),
  drill('small', 3, {sgf: '(;SZ[9]AB[ee]AW[cc];B[gc]TE[1])'}),
]
const GAMES = [
  ['a', {black: 'Somebody with quite a long name', white: 'Another person', blackRank: '3k', whiteRank: '2k', date: '2026-12-20', result: 'B+R', folder: 'Club/2026', tags: ['serious', 'even game']}],
  ['b', {black: 'Me', white: 'You', blackRank: '', whiteRank: '', date: '2026-12-24', result: '', folder: '', tags: [], recording: true}],
].map(([id, values], i) => ({id, sgf: `(;SZ[19]PB[${values.black}]PW[${values.white}];B[pd];W[dp])`, event: '', size: '19', moves: 2, created: i, changed: i, ...values}))

let shown = null
async function main() {
  const {transformVertex} = await turning
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch()
  const {deviceScaleFactor, ...pixel} = devices['Pixel 7']
  const page = await (await browser.newContext({...pixel, deviceScaleFactor: process.env.SHOT ? 2 : 1})).newPage()
  shown = page
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))

  const practice = page.locator('#web-practice')
  const list = page.locator('#web-drills')
  const library = page.locator('#web-library')
  const see = (text) => practice.getByText(text).first().waitFor()
  const button = (name, exact = true) => practice.getByRole('button', {name, exact})
  const play = async (move, size = 19) => {
    const turned = await practice.locator('.table').getAttribute('data-turned')
    const [x, y] = transformVertex(parseVertex(move), turned, size, size)
    await practice.locator(`.shudan-vertex[data-x="${x}"][data-y="${y}"]`).tap()
  }
  // The home screen, wherever one is (its own test is phone.test.js)
  const menu = async (entry) => {
    await page.locator('#web-home b', {hasText: entry}).waitFor({state: 'attached'})
    await page.evaluate((entry) => [...document.querySelectorAll('#web-home button')].find((x) => x.querySelector('b').textContent === entry).click(), entry)
  }
  const put = (name, items) => page.evaluate(async ([name, items]) => {
    const db = await new Promise((resolve) => (indexedDB.open('go-study').onsuccess = (evt) => resolve(evt.target.result)))
    const change = db.transaction(name, 'readwrite')
    for (const x of items) change.objectStore(name).put(x)
    await new Promise((resolve) => (change.oncomplete = resolve))
    db.close()
  }, [name, items])
  const shot = async (name) => process.env.SHOT && (await page.waitForTimeout(400), await page.screenshot({path: `${process.env.SHOT}-${name}.png`}))
  // Every button is in view and large enough, and nothing is wider than the screen.
  const reachable = async (screen, selector = 'button, select') => {
    const problems = await screen.evaluate((screen, selector) => {
      const found = []
      for (const node of screen.querySelectorAll('*')) if (!node.closest('.table') && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible' && getComputedStyle(node).textOverflow !== 'ellipsis' && !/INPUT|SELECT/.test(node.tagName)) found.push(`wide: ${node.className || node.tagName}`)
      for (const node of screen.querySelectorAll(selector)) {
        const {left, right, top, bottom, width, height} = node.getBoundingClientRect()
        if (!width) continue
        if (height < 43.5 || width < 40) found.push(`small: ${node.textContent} ${width}×${height}`)
        if (left < 0 || top < 0 || right > innerWidth + 0.5 || bottom > innerHeight + 0.5) found.push(`outside: ${node.textContent}`)
      }
      return found
    }, selector)
    assert.deepStrictEqual(problems, [])
  }
  const open = () => page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('.status'))

  await page.goto(`http://localhost:${server.address().port}/`)
  await open()
  assert(await page.evaluate(() => document.documentElement.classList.contains('web-phone')))

  await check('empty screens have hints without right clicks', async () => {
    await menu('Practise drills')
    await see('No drills yet')
    assert(!/right-click/i.test(await practice.textContent()))
    await button('Close').first().tap()
    await menu('All drills')
    await list.getByText('No drills yet').waitFor()
    assert(!/right-click/i.test(await list.textContent()))
    await list.getByRole('button', {name: 'Back'}).tap()
    await put('drills', DRILLS)
    await put('games', GAMES)
  })

  await check('the board is cropped to the drill, however it is turned', async () => {
    await menu('Practise drills')
    await see(LONG.slice(0, 40)) // your own first
    await shot('long')
    await reachable(practice)
    await button('Close').tap()
    await menu('All drills')
    const turns = new Set()
    const row = list.locator('tbody tr', {hasText: 'Black to live'})
    for (let i = 0; i < 12; i++) {
      await row.getByRole('button', {name: 'Try'}).tap()
      await see('Your move.')
      turns.add(await practice.locator('.table').getAttribute('data-turned'))
      await practice.locator('.shudan-goban').waitFor()
      await page.waitForTimeout(100)
      const {stones, vertex, width} = await practice.evaluate((x) => ({
        stones: x.querySelectorAll('.shudan-vertex.shudan-sign_1, .shudan-vertex.shudan-sign_-1').length,
        vertex: x.querySelector('.shudan-vertex').getBoundingClientRect().width,
        width: x.querySelector('.shudan-goban').getBoundingClientRect().width,
      }))
      assert.strictEqual(stones, 10)
      assert(vertex >= 36, `points of ${vertex}px`)
      assert(width > 370 && width <= 412, `board of ${width}px`)
      if (i === 0) await shot('corner')
      await button('Close').first().tap()
    }
    assert(turns.size > 3)
  })

  await check('a drill is solved with everything in reach', async () => {
    await list.getByRole('button', {name: 'All drills'}).tap()
    await shot('tags')
    await list.locator('.folder', {hasText: 'tsumego'}).tap()
    await list.getByRole('button', {name: 'Practise 1 · tsumego'}).tap()
    await see('Your move.')
    await reachable(practice)
    await play('ra')
    await see('This move is not in the solution')
    await reachable(practice, '.foot button')
    await shot('unknown')
    await button('Try again').tap()
    await play('rb')
    await see('The vital point')
    await see('Right.')
    await play('sd')
    await see('Solved.')
    await shot('solved')
    assert.strictEqual(await practice.locator('.grade').count(), 5)
    assert(!/^\d/.test(await practice.locator('.grade span').first().textContent()))
    await reachable(practice, '.foot button')
    await button('More').tap()
    await practice.getByText('New a day').waitFor()
    await button('Edit this drill').waitFor()
    await shot('more')
    await button('More').tap()
    await practice.locator('.grade').nth(2).tap()
    await see('Done for today')
    await shot('finished')
    await button('Close').last().tap()
  })

  await check('a failed drill on a small phone, and one held sideways', async () => {
    await page.setViewportSize({width: 360, height: 640})
    await list.locator('tbody tr', {hasText: 'Black to live'}).getByRole('button', {name: 'Try'}).tap()
    await see('Your move.')
    await reachable(practice)
    await play('qb')
    await see('Wrong.')
    await page.waitForTimeout(3300)
    await reachable(practice)
    await shot('wrong')
    await button('Show the solution').tap()
    await reachable(practice, '.foot button')
    await shot('failed')
    await button('Close').first().tap()
    await list.locator('.fold').tap()
    await list.locator('.folder', {hasText: 'All drills'}).tap()
    await list.getByRole('button', {name: /^Practise/}).tap()
    await see(LONG.slice(0, 40))
    await reachable(practice)
    await shot('long-small')
    await button('Show the solution').tap()
    assert.strictEqual(await practice.locator('.grade').count(), 2)
    await reachable(practice, '.foot button')
    await page.setViewportSize({width: 839, height: 360})
    await page.waitForTimeout(300)
    await reachable(practice, '.foot button')
    await shot('sideways')
    await page.setViewportSize({width: 360, height: 640})
    await button('Close').first().tap()
  })

  await check('the list of drills', async () => {
    await shot('drills')
    await reachable(list, '.web-top button, .fold, tr:first-child td.try button')
    await list.getByRole('checkbox', {name: 'Select Black to live'}).tap()
    await list.getByText('1 selected').waitFor()
    await list.getByRole('button', {name: 'Select all'}).tap()
    await list.getByText('3 selected').waitFor()
    await shot('selection')
    await reachable(list, '.selection button')
    await list.getByRole('button', {name: 'Tag…'}).tap()
    await reachable(page.locator('dialog[open]'))
    await page.locator('dialog[open]').getByRole('button', {name: 'Cancel'}).tap()
    await list.getByRole('button', {name: 'Back'}).tap()
  })

  await check('the library', async () => {
    await menu('Game library')
    await library.getByText('Somebody with quite').waitFor()
    await shot('library')
    await reachable(library, '.web-top button, .fold')
    await library.locator('.fold').tap()
    await shot('folders')
    await reachable(library, '.web-side select')
    await library.locator('.web-side .folder', {hasText: 'Club'}).first().tap()
    assert.strictEqual(await library.locator('tbody tr').count(), 1)
    await library.locator('tbody tr').tap()
    await library.waitFor({state: 'hidden'})
    assert.strictEqual(await page.evaluate(() => window.__sabaki.inferredState.gameTree.root.data.PW[0]), 'Another person')
  })

  await check('long dialogs scroll, their buttons stay', async () => {
    await menu('Record a game')
    const dialog = page.locator('dialog[open]')
    await dialog.getByRole('button', {name: 'Start recording'}).waitFor()
    await shot('dialog')
    await reachable(dialog, 'button')
    assert(await dialog.evaluate((x) => x.getBoundingClientRect().height <= innerHeight && x.scrollWidth <= x.clientWidth))
    await dialog.getByRole('button', {name: 'Cancel'}).tap()
    await menu('Sync')
    await shot('sync')
    await reachable(dialog, 'button')
    await dialog.getByRole('button', {name: 'Cancel'}).tap()
  })

  assert.deepStrictEqual(errors, [])
  console.log('ok   no errors on the page')
}

main().then(() => process.exit(0), async (err) => {
  console.error(err)
  if (shown) await shown.screenshot({path: process.env.SHOT ? `${process.env.SHOT}-failed.png` : 'test-results/phone-screens.png'}).catch(() => {})
  process.exit(1)
})
