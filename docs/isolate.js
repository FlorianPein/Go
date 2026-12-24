// Starts sw.js and, on the very first visit, reloads the page once so that it
// comes through it. Sets window.isolating while that reload is on its way.
if (!window.crossOriginIsolated && navigator.serviceWorker) {
  const tried = sessionStorage.getItem('isolate')
  navigator.serviceWorker.register('sw.js').catch(() => {})
  if (!tried) {
    window.isolating = true
    sessionStorage.setItem('isolate', '1')
    navigator.serviceWorker.ready.then(() => {
      const reload = () => location.reload()
      if (navigator.serviceWorker.controller) reload()
      else navigator.serviceWorker.addEventListener('controllerchange', reload)
    })
  }
} else {
  sessionStorage.removeItem('isolate')
}
