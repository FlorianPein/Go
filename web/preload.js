// The browser version of sabaki/src/preload.js: everything Sabaki's screen asks
// the desktop for goes through window.sabaki.
const fs = require('./fs')
const setting = require('../sabaki/src/setting.js')
const {messages, app} = require('./electron')
const ui = require('./ui')
const games = require('./games')
const filename = (root) => (root.data.PB || root.data.PW ? games.filename(games.info(root)) : 'game.sgf')

const ENGINES = [
  {name: 'KataGo', path: 'katago', args: '-model g170e-b10c128.bin.gz', commands: ''},
  {name: 'KataGo (fast, weaker)', path: 'katago', args: '-model g170-b6c96.bin.gz', commands: ''},
]
if (setting.get('engines.list').length === 0) {
  setting
    .set('engines.list', ENGINES)
    .set('board.analysis_type', 'scoreLead')
    .set('view.show_leftsidebar', true)
    .set('view.show_graph', true)
    .set('view.show_comments', true)
    .set('view.show_coordinates', true)
    .set('app.startup_check_updates', false)
}

// Everything beside the board is elsewhere on a phone.
if (ui.phone) for (const name of ['leftsidebar', 'graph', 'comments']) setting.set(`view.show_${name}`, false)

const changed = new Set()
const nothing = async () => {}

window.sabaki = {
  setting: {
    get: setting.get,
    set: async (key, value) => {
      setting.set(key, value)
      changed.forEach((f) => f({key, value}))
      return window.sabaki.setting
    },
    getThemes: () => ({}),
    loadThemes: async () => ({}),
    themesDirectory: '',
    stylesPath: 'web.css',
    userDataDirectory: '',
    onDidChange: (f) => (changed.add(f), () => changed.delete(f)),
  },
  window: {
    setFullScreen: async (on) => {
      if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen()
      else if (!on && document.fullscreenElement) await document.exitFullscreen()
    },
    isFullScreen: async () => document.fullscreenElement != null,
    isMaximized: async () => true, // so that Sabaki doesn't remember a window size
    isMinimized: async () => false,
    setMenuBarVisibility: async (on) => ui.setMenuBarVisible(on),
    setAutoHideMenuBar: async (hide) => ui.setMenuBarVisible(!hide),
    getContentSize: async () => [window.innerWidth, window.innerHeight],
    setContentSize: nothing,
    setProgressBar: nothing,
    close: nothing,
    getId: async () => 1,
    on: (name, f) => {
      const listener = () => f()
      window.addEventListener(name, listener)
      return () => window.removeEventListener(name, listener)
    },
    removeListener() {},
  },
  webContents: {
    setZoomFactor: async (factor) => (document.body.style.zoom = factor),
    getZoomFactor: async () => +document.body.style.zoom || 1,
    setAudioMuted: nothing,
    undo: async () => document.execCommand('undo'),
    redo: async () => document.execCommand('redo'),
    toggleDevTools: nothing,
    getOSProcessId: async () => 1,
  },
  dialog: {
    showMessageBox: async (options) => ({response: await ui.messageBox(options)}),
    showOpenDialog: async ({filters}) => {
      const file = await ui.pickFile(filters)
      if (!file) return {canceled: true, filePaths: []}
      return {canceled: false, filePaths: [await window.sabaki.keepFile(file)]}
    },
    showSaveDialog: async () => {
      const name = await ui.askName('Save the game as', filename(window.__sabaki.inferredState.gameTree.root))
      if (!name) return {canceled: true}
      return {canceled: false, filePath: '/save/' + name.replace(/[\\/]/g, '-')}
    },
  },
  menu: {
    popup: (template, x, y) =>
      ui.popupMenu(template, x, y, (id) => messages.emit('menu-click', {}, id)),
  },
  app: {
    getName: async () => app.name,
    getVersion: async () => app.getVersion(),
    quit: nothing,
    cancelQuit: nothing,
  },
  shell: {showItemInFolder: nothing},
  clipboard: {
    readText: () => navigator.clipboard.readText(),
    writeText: (text) => navigator.clipboard.writeText(text),
  },
  // Puts a file the user picked where Sabaki can read it. Saving it again
  // downloads it under the same name.
  keepFile: async (file) => {
    const path = '/save/' + file.name
    fs.files.set(path, new Uint8Array(await file.arrayBuffer()))
    return path
  },
  getPathForFile: (file) => '/save/' + file.name,
}

// Sabaki asks for a dropped file's path at once, but reading it takes a moment:
// read it first, then let the drop through.
window.addEventListener(
  'drop',
  async (evt) => {
    const file = evt.dataTransfer && evt.dataTransfer.files[0]
    if (!file) return
    evt.preventDefault()
    evt.stopPropagation()
    messages.emit('load-file', {}, await window.sabaki.keepFile(file))
  },
  true,
)

// Leaving the page: ask only if there are moves that haven't been saved. Sabaki's
// own version of this closes the window itself, which a page can't.
window.addEventListener(
  'beforeunload',
  (evt) => {
    evt.stopImmediatePropagation()
    const library = require('./library')
    if (library.unsaved() || require('./drilleditor').unsaved()) {
      library.save()
      evt.preventDefault()
    }
  },
  true,
)
