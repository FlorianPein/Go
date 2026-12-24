// KataGo needs memory shared between threads. Browsers allow that only on pages
// sent with two special headers, which GitHub Pages can't send. This service
// worker stands between the page and the network and adds them.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (evt) => evt.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (evt) => {
  const {request} = evt
  if (new URL(request.url).origin !== location.origin) return
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return
  evt.respondWith(
    fetch(request).then((response) => {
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
    }),
  )
})
