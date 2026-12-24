// Stands in for Node's `fs`: files in memory.
//   /settings/…   kept in the browser's storage (Sabaki's settings.json)
//   /save/…       writing one downloads it
//   the rest      games opened from the computer, translations
const {Buffer} = require('buffer')
const files = new Map()
const KEPT = '/settings/'
const storageKey = (path) => 'go-study:' + path

const missing = (path) =>
  Object.assign(new Error(`ENOENT: no such file, ${path}`), {code: 'ENOENT'})

function read(path) {
  if (files.has(path)) return files.get(path)
  if (`${path}`.startsWith(KEPT)) {
    try {
      const text = localStorage.getItem(storageKey(path))
      if (text != null) return text
    } catch (err) {} // storage blocked
  }
  throw missing(path)
}

function download(path, text) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], {type: 'application/x-go-sgf'}))
  link.download = path.split('/').pop()
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

module.exports = {
  files,
  readFileSync(path, options) {
    const data = read(path)
    const encoding = typeof options === 'string' ? options : options && options.encoding
    const buffer = Buffer.from(data)
    return encoding ? buffer.toString(encoding) : buffer
  },
  writeFileSync(path, data) {
    files.set(path, data)
    if (path.startsWith(KEPT)) {
      try {
        localStorage.setItem(storageKey(path), data)
      } catch (err) {}
    } else if (path.startsWith('/save/')) {
      download(path, data)
    }
  },
  existsSync(path) {
    try {
      read(path)
      return true
    } catch (err) {
      return false
    }
  },
  mkdirSync() {},
  readdirSync: () => [],
  statSync(path) {
    throw missing(path)
  },
  lstatSync(path) {
    throw missing(path)
  },
  accessSync() {},
  copyFileSync() {},
  constants: {W_OK: 2},
}
