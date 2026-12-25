// Uploads prepared drills in Chromium and begins them. Run `npm run build` first.
const assert = require('assert')
const fs = require('fs')
const {chromium} = require('playwright')
const server = require('../tools/serve')

const check = async (name, f) => {
  const start = Date.now()
  await f()
  console.log(`ok   ${name} (${((Date.now() - start) / 1000).toFixed(1)} s)`)
}
// 250 problems, each with a right and an unmarked move; one position and one game
const letter = (n) => 'abcdefghi'[n]
const FILE = [...Array(250)].map((_, i) => {
  const place = letter(3 + (i % 6)) + letter(Math.floor(i / 6) % 9)
  return `(;SZ[19]AB[aa][ab]AW[${place}]AB[n${letter(Math.floor(i / 54))}]C[Problem ${i + 1}](;B[ba];W[ca];B[bb]C[A and B are miai]LB[cc:A][dd:B])(;B[ss]))`
}).join('\n') + '(;SZ[9]AB[cc])(;SZ[9];B[cc];W[gg])'

let shown = null
async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch()
  const page = await (await browser.newContext({viewport: {width: 1300, height: 800}})).newPage()
  shown = page
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack || err.message))
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
  page.on('dialog', (dialog) => dialog.accept())
  const list = page.locator('#web-drills')
  const screen = page.locator('#web-practice')
  const dialog = page.locator('.web-dialog')
  const menu = async (entry) => {
    await page.locator('#web-menubar > .menu', {hasText: /^Drills/}).click({position: {x: 10, y: 10}})
    await page.locator('#web-menubar .open li', {hasText: entry}).first().click()
  }
  const stored = (name) => page.evaluate(async (name) => {
    const db = await new Promise((resolve) => (indexedDB.open('go-study').onsuccess = (evt) => resolve(evt.target.result)))
    const all = await new Promise((resolve) => (db.transaction(name).objectStore(name).getAll().onsuccess = (evt) => resolve(evt.target.result)))
    db.close()
    return all
  }, name)
  const pick = async (f, files) => {
    const chooser = page.waitForEvent('filechooser')
    await f()
    await (await chooser).setFiles(files)
  }
  const sgf = (name, text) => ({name, mimeType: 'x', buffer: Buffer.from(text)})
  await page.goto(`http://localhost:${server.address().port}/`)
  await page.waitForFunction(() => window.__sabaki && window.crossOriginIsolated && document.querySelector('.status'))

  await check('a collection is uploaded, with what is left out', async () => {
    await pick(() => menu('Upload Drills'), [sgf('Life.sgf', FILE)])
    await dialog.getByText('250 new drills found').waitFor()
    await dialog.getByText('Left out: 1 × without a solution').waitFor()
    await dialog.getByText('Left out: 1 × a whole game').waitFor()
    await dialog.getByText('(250 drills)').waitFor()
    await dialog.locator('[name=tag]').fill('corners')
    await dialog.locator('[name=perDay]').fill('2')
    if (process.env.SHOT) await page.screenshot({path: `${process.env.SHOT}-form.png`})
    await dialog.getByRole('button', {name: 'Add 250 drills'}).click()
    await list.getByRole('button', {name: 'Practise 2', exact: true}).waitFor()
    assert.strictEqual(await list.locator('tbody tr').count(), 100)
    await list.getByRole('button', {name: 'Show 100 more of 150'}).click()
    assert.strictEqual(await list.locator('tbody tr').count(), 200)
    const all = await stored('drills')
    assert.strictEqual(all.length, 250)
    assert.ok(all.every((x) => x.tag === 'corners' && x.rotate && x.uploaded && /;B\[ba\]TE.*;B\[ss\]BM/.test(x.sgf)))
    if (process.env.SHOT) await page.screenshot({path: `${process.env.SHOT}-list.png`})
  })

  await check('the same file adds nothing again', async () => {
    await pick(() => list.getByRole('button', {name: 'Upload…'}).click(), [sgf('Life.sgf', FILE)])
    await dialog.getByText('250 are there already').waitFor()
    await dialog.getByRole('button', {name: 'OK'}).click()
    assert.strictEqual((await stored('drills')).length, 250)
  })

  const solve = async (n) => {
    await screen.getByText(`Problem ${n}`, {exact: true}).waitFor()
    await screen.getByRole('button', {name: 'Show the solution'}).click()
    await page.keyboard.press('2')
  }
  await check('only some begin each day, in order, and more when asked for', async () => {
    await list.getByRole('button', {name: 'Practise 2', exact: true}).click()
    await screen.getByText('2 new').waitFor()
    await solve(1)
    await solve(2)
    // Both come back within the session
    for (let i = 0; i < 2; i++) {
      await screen.getByText(/^Problem [12]$/).waitFor()
      const turned = await screen.locator('.table').getAttribute('data-turned')
      const {transformVertex} = await import('../sabaki/src/modules/gobantransformer.js')
      const play = async (x, y) => {
        const [a, b] = transformVertex([x, y], turned, 19, 19)
        await screen.locator(`.shudan-vertex[data-x="${a}"][data-y="${b}"]`).click()
      }
      await play(1, 0)
      await screen.getByText('Right.').waitFor()
      await play(1, 1)
      await screen.getByText('Solved.').waitFor()
      assert.deepStrictEqual((await screen.locator('.shudan-marker_label .shudan-marker').evaluateAll((list) => list.map((x) => x.textContent || x.dataset.label || x.parentElement.dataset.label || x.title))).sort(), ['A', 'B'])
      if (process.env.SHOT) await page.screenshot({path: `${process.env.SHOT}-label.png`})
      await page.keyboard.press('3')
    }
    await screen.getByText('Done for today').waitFor()
    await screen.getByText('248 new prepared drills wait').waitFor()
    await screen.getByRole('button', {name: '10 more today'}).click()
    await screen.getByText('10 new').waitFor()
    await screen.getByText('Problem 3', {exact: true}).waitFor()
    await screen.getByLabel('New a day').selectOption('5')
    await screen.getByText('3 new').waitFor()
    await page.keyboard.press('Escape')
    assert.ok((await stored('progress')).every((x) => x.uploaded && x.first))
  })

  await check('drills are saved as a file and come back the same', async () => {
    await list.getByLabel('Search').fill('Problem 250')
    await list.locator('tbody tr').getByRole('checkbox').check()
    const download = page.waitForEvent('download')
    await list.getByRole('button', {name: 'Save as SGF'}).click()
    const text = fs.readFileSync(await (await download).path(), 'utf8')
    const before = (await stored('drills')).find((x) => x.text === 'Problem 250')
    await list.getByRole('button', {name: 'Delete'}).click()
    await dialog.getByRole('button', {name: 'Delete'}).click()
    await list.getByText('No drills here match').waitFor()
    await pick(() => list.getByRole('button', {name: 'Upload…'}).click(), [sgf('drills.sgf', text)])
    await dialog.locator('[name=tag]').fill('other')
    await dialog.getByRole('button', {name: 'Add 1 drill'}).click()
    await list.locator('tbody tr').waitFor()
    const after = (await stored('drills')).find((x) => x.text === 'Problem 250')
    for (const name of ['id', 'start', 'side', 'tag', 'rotate', 'note']) assert.strictEqual(after[name], before[name], name)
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
