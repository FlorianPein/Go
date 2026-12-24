// Stands in for Electron: its messages (ipcRenderer), menus and dialogs.
const EventEmitter = require('events')
const ui = require('./ui')

const messages = new EventEmitter()
messages.setMaxListeners(0)

const ipcRenderer = {
  on: (name, f) => messages.on(name, f),
  removeListener: (name, f) => messages.removeListener(name, f),
  send(name, props) {
    if (name === 'build-menu') {
      // Later, since Sabaki sends this while it is still drawing itself.
      setTimeout(() => {
        const template = require('../sabaki/src/menu').get(props)
        ui.showMenuBar(template, (id) => messages.emit(`menu-click-${id}`, {}))
      }, 0)
    }
  },
}

module.exports = {
  ipcRenderer,
  messages,
  app: {name: 'Sabaki', getVersion: () => '0.60.3', getPath: () => '/settings'},
  BrowserWindow: {getAllWindows: () => []},
  shell: {
    openExternal: (url) => window.open(url, '_blank', 'noopener'),
    showItemInFolder() {},
  },
}
