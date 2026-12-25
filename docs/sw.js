// KataGo needs memory shared between threads. Browsers allow that only on pages
// sent with two special headers, which GitHub Pages can't send. This service
// worker stands between the page and the network and adds them.
// It also keeps a copy of every file, so that the app works without a connection.
// The network always comes first; the copy is for when it fails or is very slow.
// KataGo's own files (13 MB) are kept once they were used, or when the page asks:
//   controller.postMessage('keep-engine', [port])   the port gets {ok, error}
const PREFIX = 'go-study-files-' // other apps on this address have caches too
const CACHE = PREFIX + '1'
const PATIENCE = 3000 // ms for the network to answer, if there is a copy
const ENGINE = ['worker.js', 'katago.mjs', 'katago.wasm', 'katago-relaxed.wasm', 'g170e-b10c128.bin.gz'].map((x) => 'engine/' + x)

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (evt) => {
  evt.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name)
    await self.clients.claim()
  })())
  fill() // not waited for: the first page can open meanwhile
})

const good = (response) => response.status === 200 && response.type === 'basic' && !response.redirected

// Fetches the files that there is no copy of yet.
async function keep(files) {
  const cache = await caches.open(CACHE)
  const left = [...files]
  let problem = null // one missing file doesn't keep the others away
  await Promise.all([...Array(6)].map(async () => {
    while (left.length) {
      const file = left.shift()
      if (await cache.match(file)) continue
      try {
        const response = await fetch(file)
        if (!good(response)) throw new Error(`could not load ${file} (${response.status})`)
        await cache.put(file, response)
      } catch (err) {
        problem = err
      }
    }
  }))
  if (problem) throw problem
}

// Everything but KataGo; tools/copy-assets.js writes the list.
let filling = null
const fill = () =>
  (filling = filling || fetch('files.json')
    .then((response) => response.json())
    .then(keep)
    .catch(() => {}) // the next visit tries again
    .then(() => (filling = null)))

self.addEventListener('message', (evt) => {
  if (evt.data !== 'keep-engine') return
  const answer = (x) => evt.ports[0] && evt.ports[0].postMessage(x)
  evt.waitUntil(keep(ENGINE).then(() => answer({ok: true}), (err) => answer({ok: false, error: err.message})))
})

function withHeaders(response) {
  if (response.status === 0 || response.type === 'opaqueredirect') return response
  const headers = new Headers(response.headers)
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
  const empty = [204, 205, 304].includes(response.status)
  return new Response(empty ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

// A failing fetch counts as no answer; so does a server that is down (5xx).
async function answer(request, network) {
  const slow = new Promise((resolve) => setTimeout(resolve, PATIENCE))
  const first = await Promise.race([network.catch(() => null), slow])
  if (first && first.status < 500) return withHeaders(first)
  const copy = await caches.open(CACHE)
    .then((cache) => cache.match(request.url, {ignoreSearch: request.mode === 'navigate'}))
    .catch(() => null)
  return withHeaders(copy || (await network))
}

self.addEventListener('fetch', (evt) => {
  const {request} = evt
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return
  const network = fetch(request)
  // Cloned at once, before the page reads the answer.
  const kept = network.then((response) => {
    if (!good(response)) return
    const copy = response.clone()
    return caches.open(CACHE).then((cache) => cache.put(request.url, copy))
  })
  evt.waitUntil(kept.catch(() => {})) // no connection, or no room
  evt.respondWith(answer(request, network))
  if (request.mode === 'navigate') evt.waitUntil(network.then(fill, () => {}))
})
