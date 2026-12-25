// Starts Sabaki in the browser, with KataGo attached and analysing.
if (!window.isolating) {
  // @sabaki/gtp asks for child_process this way.
  window.require = (name) => {
    if (name === 'child_process') return require('./child_process')
    throw new Error(`No module ${name} in the browser`)
  }
  require('./preload')
  require('../sabaki/src/components/App.js')
  const home = require('./home')

  window.__sabaki.events.on('ready', () => {
    const sabaki = window.__sabaki
    home.setup()
    const [engine] = window.sabaki.setting.get('engines.list')
    // A phone starts it when asked, see phone.js.
    if (!engine || !window.crossOriginIsolated || require('./ui').phone) return
    sabaki.attachEngines([engine])
    const [syncer] = sabaki.state.attachedEngineSyncers
    // Wait until KataGo has answered what it can do; the network takes a moment.
    const waiting = setInterval(() => {
      if (!sabaki.state.attachedEngineSyncers.includes(syncer) || syncer.error) {
        return clearInterval(waiting)
      }
      if (syncer.commands.length === 0) return
      clearInterval(waiting)
      require('./live').ready(syncer.id)
    }, 200)
  })
}
