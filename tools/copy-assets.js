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
