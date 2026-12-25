// Copies the pictures, sounds and styles the page needs next to it, in docs/.
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const docs = path.join(root, 'docs')

for (const dir of ['style', 'img', 'data', 'node_modules']) {
  fs.rmSync(path.join(docs, dir), {recursive: true, force: true})
}
for (const dir of ['style', 'img', 'data']) {
  fs.cpSync(path.join(root, 'sabaki', dir), path.join(docs, dir), {recursive: true})
}
for (const file of [
  '@primer/octicons/build/svg',
  '@primer/octicons/LICENSE',
  '@sabaki/shudan/css',
  '@sabaki/shudan/LICENSE',
  '@sabaki/deadstones/wasm',
  '@sabaki/deadstones/LICENSE',
  'pikaday/css',
  'pikaday/LICENSE',
]) {
  const from = path.join(root, 'node_modules', file)
  if (!fs.existsSync(from)) {
    console.warn('missing:', file)
    continue
  }
  fs.cpSync(from, path.join(docs, 'node_modules', file), {
    recursive: true,
    // Sabaki only uses the small icons.
    filter: (src) => !/-(12|24|48|96)\.svg$/.test(src),
  })
}
fs.copyFileSync(path.join(root, 'sabaki/LICENSE.md'), path.join(docs, 'LICENSE-sabaki.md'))

// The list of files that sw.js keeps for use without a connection: all but KataGo
// and the icons that nothing shows.
const read = (dir) =>
  fs.readdirSync(dir, {withFileTypes: true}).flatMap((x) => {
    const file = path.join(dir, x.name)
    return x.isDirectory() ? (x.name === 'node_modules' ? [] : read(file)) : [file]
  })
const code = ['sabaki/src', 'sabaki/style', 'web'].flatMap((dir) => read(path.join(root, dir)))
  .map((file) => fs.readFileSync(file, 'utf8')).join('\n')
const kept = [...read(docs), ...fs.readdirSync(path.join(docs, 'node_modules'), {recursive: true, withFileTypes: true})
  .filter((x) => x.isFile()).map((x) => path.join(x.parentPath || x.path, x.name))]
  .map((file) => path.relative(docs, file).split(path.sep).join('/'))
  .filter((file) => !/^engine\/|^\.|LICENSE|^(sw\.js|files\.json|trial\.html)$/.test(file))
  .filter((file) => !file.includes('octicons/') || code.includes(path.basename(file, '.svg')))
  .map((file) => (file === 'index.html' ? './' : file))
  .sort()
fs.writeFileSync(path.join(docs, 'files.json'), JSON.stringify(kept, null, 1) + '\n')
