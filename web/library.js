// The game library: keeps games in the browser and saves the open one by itself.
const {sgf: sgfFormat, parseFile} = require('../sabaki/src/modules/fileformats/index.js')
const store = require('./store')
const games = require('./games')
const drills = require('./drills')
const fs = require('./fs')
const ui = require('./ui')
const EventEmitter = require('events')

const events = new EventEmitter()
exports.events = events // 'change': the library changed; 'open': another game is on the board

const sabaki = () => window.__sabaki

// ---- The open game

let current = null // the library game on the board, or null
let rootId = null // the root of its tree: anything else on the board isn't it
let next = null // the library game that is being put on the board
let saved = '' // the board's content when it was last saved, without analysis
let timer = null

const openRoot = () => {
  const tree = sabaki().state.gameTrees.find((tree) => tree.root.id === rootId)
  return tree && tree.root
}
exports.current = () => current

// Whether the board has something that would be lost.
exports.unsaved = () => {
  if (current) {
    const root = openRoot()
    return !!root && games.plain(root) !== saved
  }
  return sabaki().state.gameTrees.map((tree) => games.plain(tree.root)).join() !== saved
}

let writing = Promise.resolve()
function save() {
  clearTimeout(timer)
  timer = null
  const root = current && openRoot()
  if (!root) return writing
  const sgf = games.stringify(root)
  if (sgf === current.sgf) return writing
  const plain = games.plain(root)
  const byHand = plain !== saved
  saved = plain
  Object.assign(current, {sgf, ...games.info(root)})
  if (byHand) current.changed = Date.now()
  const game = {...current}
  writing = writing
    .then(() => store.put([game]))
    .then(() => byHand && events.emit('change'))
    .catch((err) => ui.messageBox({message: `The game could not be saved in the library.\n\n${err && err.message}`}))
  return writing
}
exports.save = save

const markSaved = () => (saved = sabaki().state.gameTrees.map((tree) => games.plain(tree.root)).join())

exports.start = () => {
  const app = sabaki()
  app.on('change', ({change}) => {
    // KataGo changes the tree twice a second, so save at intervals, not after a pause.
    if (current && change.gameTrees && timer == null) timer = setTimeout(save, 700)
  })
  app.events.on('fileLoad', () => {
    clearTimeout(timer)
    timer = null
    current = next
    next = null
    rootId = app.state.gameTrees[0].root.id
    markSaved()
    events.emit('open', current)
  })
  // Sabaki asks before it replaces the board. For library games there is no
  // need to, nor if only KataGo's analysis is new.
  const ask = app.askForSave.bind(app)
  app.askForSave = async () => {
    if (current) return save().then(() => true)
    return exports.unsaved() ? ask() : true
  }
  const saveFile = app.saveFile.bind(app)
  app.saveFile = async (...args) => {
    const done = await saveFile(...args)
    if (done && !current) markSaved()
    return done
  }
  document.addEventListener('visibilitychange', () => document.hidden && save())
  markSaved()
  rootId = app.state.gameTrees[0].root.id
}

// asked: whether the board may be replaced has been answered already
exports.open = async (id, {asked = false} = {}) => {
  if (!asked && !(await sabaki().askForSave())) return false
  const game = await store.game(id)
  if (!game) return false
  next = game
  // Not loadContent: it would say "unreadable" and leave `next` behind.
  await sabaki().loadGameTrees(sgfFormat.parse(game.sgf), {suppressAskForSave: true})
  return true
}

// ---- Changing the library

const newId = () => crypto.randomUUID()
const clean = (name) => name.split('/').map((x) => x.trim()).filter(Boolean).join('/')
const parents = (folder) => folder.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'))
const cleanTags = (tags) => [...new Set(tags.map((tag) => tag.trim().replace(/^#/, '')).filter(Boolean))].sort((a, b) => a.localeCompare(b))
exports.parseTags = (text) => cleanTags(text.split(','))

exports.list = async () => {
  const list = await store.games()
  const folders = new Set((await store.folders()).flatMap(parents))
  for (const game of list) if (game.folder) parents(game.folder).forEach((x) => folders.add(x))
  return {
    games: list,
    folders: [...folders].sort((a, b) => a.localeCompare(b)),
    tags: [...new Set(list.flatMap((game) => game.tags))].sort((a, b) => a.localeCompare(b)),
  }
}

const record = (root, {folder = '', tags = [], recording = false}) => ({
  id: newId(), sgf: games.stringify(root), folder: clean(folder), tags: cleanTags(tags),
  recording, created: Date.now(), changed: Date.now(), ...games.info(root),
})

const askToKeep = () => navigator.storage && navigator.storage.persist && navigator.storage.persist().catch(() => {})

exports.add = async (root, options = {}) => {
  const game = record(root, options)
  await store.put([game])
  askToKeep()
  events.emit('change')
  return game
}

// Puts the game that is on the board into the library.
exports.addOpen = async (options) => {
  if (current) return current
  const {root} = sabaki().inferredState.gameTree
  current = await exports.add(root, options)
  rootId = root.id
  saved = games.plain(root)
  events.emit('open', current)
  return current
}

exports.importFiles = async (files, options) => {
  const known = new Set((await store.games()).map((game) => games.fingerprint(sgfFormat.parse(game.sgf)[0].root)))
  const added = []
  const unreadable = []
  let double = 0
  for (const file of files) {
    const path = '/import/' + file.name
    try {
      fs.files.set(path, new Uint8Array(await file.arrayBuffer()))
      // Any text can be read as an empty game: that isn't one.
      const trees = parseFile(path).filter(({root}) => Object.keys(root.data).length || root.children.length)
      if (trees.length === 0) throw new Error('no game in it')
      for (const {root} of trees) {
        const print = games.fingerprint(root)
        if (known.has(print)) double++
        else added.push(record(root, options))
        known.add(print)
      }
    } catch (err) {
      unreadable.push(file.name)
    } finally {
      fs.files.delete(path)
    }
  }
  await store.put(added)
  if (added.length) askToKeep()
  events.emit('change')
  return {added, double, unreadable}
}

// Changes games' folder, tags or recording mark; f gets a game and returns the new values.
exports.update = async (ids, f) => {
  await save()
  const all = (await store.games()).filter((game) => ids.includes(game.id))
  const changed = all.map((game) => {
    const values = f(game)
    if (values.folder != null) values.folder = clean(values.folder)
    if (values.tags) values.tags = cleanTags(values.tags)
    if (current && current.id === game.id) Object.assign(current, values)
    return {...game, ...values}
  })
  await store.put(changed)
  events.emit('change')
}

exports.remove = async (ids) => {
  await save()
  if (current && ids.includes(current.id)) {
    current = null // it stays on the board, as a game that isn't in the library
    saved = ''
    events.emit('open', null)
  }
  await store.remove(ids)
  events.emit('change')
}

exports.addFolder = async (name) => {
  const folder = clean(name)
  if (folder) await store.put([], [...new Set([...(await store.folders()), folder])])
  events.emit('change')
  return folder
}

// Renames a folder with everything in it. To '' or a parent: its games move there.
exports.moveFolder = async (from, to) => {
  await save()
  to = clean(to)
  const move = (folder) => {
    if (folder !== from && !folder.startsWith(from + '/')) return folder
    return clean(to + folder.slice(from.length))
  }
  const folders = (await store.folders()).map(move).filter(Boolean)
  const all = await store.games()
  if (current) current.folder = move(current.folder)
  await store.put(all.filter((game) => move(game.folder) !== game.folder).map((game) => ({...game, folder: move(game.folder)})),
    [...new Set(to ? [...folders, to] : folders)])
  events.emit('change')
}

// After a sync: shows the open game as it is in the library now. `reviewed`: ids of the
// games with a new review.
exports.refresh = async (reviewed = []) => {
  if (!current) return
  const game = await store.game(current.id)
  if (!game) {
    current = null // it stays on the board, as after deleting it
    saved = ''
    return events.emit('open', null)
  }
  const plain = (sgf) => games.plain(sgfFormat.parse(sgf)[0].root)
  if (game.sgf === current.sgf || plain(game.sgf) === plain(current.sgf)) {
    const {sgf, ...values} = game
    Object.assign(current, values)
    if (reviewed.includes(game.id)) events.emit('open', current)
    return
  }
  const app = sabaki()
  const depth = [...app.inferredState.gameTree.listNodesVertically(app.state.treePosition, -1, {})].length - 1
  next = game
  await app.loadGameTrees(sgfFormat.parse(game.sgf), {suppressAskForSave: true})
  if (!game.recording) app.goToMoveNumber(depth)
}

// ---- Backup: the whole library and the drills as one file

exports.backup = async () => {
  await save()
  return JSON.stringify({format: 'go-study library', version: 1, folders: await store.folders(), games: await store.games(), reviews: await store.reviews(), drills: await store.drills(), progress: await store.progress()})
}

exports.restore = async (text) => {
  const data = JSON.parse(text)
  if (data.format !== 'go-study library' || data.version !== 1) throw new Error('This is not a backup of the library.')
  await save()
  const known = new Map((await store.games()).map((game) => [game.id, game]))
  // Adds what is missing and keeps the later version of the rest.
  const wanted = data.games.filter((game) => {
    if (typeof game.id !== 'string' || !Array.isArray(game.tags)) throw new Error('The backup is damaged.')
    sgfFormat.parse(game.sgf)
    return !(current && current.id === game.id) && !(known.has(game.id) && known.get(game.id).changed >= game.changed)
  })
  await store.put(wanted, [...new Set([...(await store.folders()), ...data.folders])])
  const ids = new Set(wanted.map((game) => game.id))
  await store.putReviews((data.reviews || []).filter((review) => ids.has(review.id)))
  const mine = new Map((await store.drills()).map((drill) => [drill.id, drill]))
  const newDrills = (data.drills || []).filter((drill) => {
    if (typeof drill.id !== 'string' || typeof drill.tag !== 'string') throw new Error('The backup is damaged.')
    sgfFormat.parse(drill.sgf)
    return !(mine.has(drill.id) && mine.get(drill.id).changed >= drill.changed)
  })
  await drills.save(newDrills)
  const present = new Set((await store.drills()).map((drill) => drill.id))
  const done = await drills.progress()
  await drills.saveProgress((data.progress || []).filter(({id, at}) => present.has(id) && !(done.has(id) && done.get(id).at >= at)))
  events.emit('change')
  return {games: wanted.length, drills: newDrills.length}
}
