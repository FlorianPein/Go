// Starts sw.js and, on the first visit, reloads the page so that it comes
// through it. Gives up after three tries, or if the browser doesn't allow it:
// then everything but KataGo works. window.isolating: a reload is on its way.
if (!window.crossOriginIsolated && navigator.serviceWorker) {
  const tries = +sessionStorage.getItem('isolate') || 0
  const reload = () => location.reload()
  const registered = navigator.serviceWorker.register('sw.js')
  if (tries < 3) {
    window.isolating = true
    sessionStorage.setItem('isolate', tries + 1)
    registered.catch(() => {
      sessionStorage.setItem('isolate', 3)
      reload()
    })
    navigator.serviceWorker.ready.then(() => {
      if (navigator.serviceWorker.controller) reload()
      else navigator.serviceWorker.addEventListener('controllerchange', reload)
    })
  } else registered.catch(() => {})
} else {
  sessionStorage.removeItem('isolate')
}
