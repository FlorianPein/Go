// Keeps the library, the reviews and the drills of several computers together,
// through a private GitHub repository. What wins is decided in merge.js. There:
//   library.json   folders and, for each game, its folder, tags and so on
//   games/…sgf     the games, in their folders
//   reviews/…json  KataGo's reviews
//   drills.json, progress.json
// The token stays in this browser; it isn't in the backup either.
const EventEmitter = require('events')
const {sgf: sgfFormat} = require('../sabaki/src/modules/fileformats/index.js')
const drills = require('./drills')
const games = require('./games')
const github = require('./github')
const library = require('./library')
const merge = require('./merge')
const store = require('./store')

const KEY = 'go-study:sync'
const FORMAT = 'go-study sync'
const SOON = 15000 // ms after a change
const EVERY = 300000 // ms, to notice changes from elsewhere
const README = `# Go games

Written by the Go study app (https://florianpein.github.io/Go/), which keeps your computers in step through it.
The games are SGF files. Please change them in the app: changes made here are not noticed.
`

const events = new EventEmitter()
exports.events = events // 'state'
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || null
  } catch (err) {
    return null
  }
}
let config = null // {token, repo, device, last: ms of the last sync} or null
let error = ''
let running = null
let again = false
let timer = null
let applying = false
exports.state = () => config && {repo: config.repo, device: config.device, last: config.last, error, running: !!running}
const keep = () => (config ? localStorage.setItem(KEY, JSON.stringify(config)) : localStorage.removeItem(KEY))

// ---- This computer

const byId = (list) => new Map(list.map((x) => [x.id, x]))
const name = (game) => games.filename(game).replace(/\.sgf$/, '')
const keys = new Map() // sgf → key, so that only changed games are looked at
const keyOf = (sgf) => {
  if (!keys.has(sgf)) {
    if (keys.size > 5000) keys.clear()
    keys.set(sgf, merge.sgfKey(sgf))
  }
  return keys.get(sgf)
}
const here = async () => ({
  folders: await store.folders(),
  games: byId((await store.games()).map((game) => ({
    id: game.id, name: name(game), key: keyOf(game.sgf), folder: game.folder, tags: game.tags, recording: !!game.recording,
    reviewed: game.reviewed || 0, created: game.created, changed: game.changed, sgf: game.sgf,
  }))),
  drills: byId(await store.drills()),
  progress: byId(await store.progress()),
})

// ---- The repository

const safe = (text) => text.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '-').trim().replace(/^\.+/, '').replace(/[. ]+$/, '').slice(0, 100) || '-'
const gamePath = ({id, name, folder}) => ['games', ...folder.split('/').filter(Boolean).map(safe), `${safe(name)} ${safe(id.slice(-8))}.sgf`].join('/')
const reviewPath = (id) => `reviews/${safe(id)}.json`
const lines = (list) => (list.length ? `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]` : '[]')
const sorted = (map) => [...map.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
const write = {
  'library.json': ({folders, games}) => `{"format": "${FORMAT}", "version": 1,\n"folders": ${JSON.stringify(folders)},\n"games": ${lines(sorted(games).map(
    ({id, name, key, folder, tags, recording, reviewed, created, changed}) => ({id, name, key, folder, tags, recording, reviewed, created, changed})))}}\n`,
  'drills.json': ({drills}) => lines(sorted(drills)) + '\n',
  'progress.json': ({progress}) => lines(sorted(progress)) + '\n',
}

async function there(repo, commit) {
  const place = await repo.files(commit)
  const names = Object.keys(write)
  const texts = Object.fromEntries(await Promise.all(names.map(async (file) => [file, place.files.has(file) ? await repo.read(place.files.get(file)) : null])))
  const read = (file, nothing) => {
    if (texts[file] == null) return nothing
    try {
      return JSON.parse(texts[file])
    } catch (err) {
      throw new Error(`${file} in the repository is damaged. Restore an earlier version of it on GitHub.`)
    }
  }
  const main = read('library.json', {format: FORMAT, version: 1, folders: [], games: []})
  if (main.format !== FORMAT) throw new Error('library.json in the repository is from something else. Use another repository.')
  if (main.version !== 1) throw new Error('The repository was written by a newer version of this app. Reload the page.')
  const list = [read('drills.json', []), read('progress.json', [])]
  if (![main.games, main.folders, ...list].every(Array.isArray) || ![main.games, ...list].flat().every((x) => x && typeof x.id === 'string')) {
    throw new Error('The files in the repository are damaged. Restore an earlier version on GitHub.')
  }
  return {
    ...place, texts, folders: main.folders,
    games: byId(main.games.filter((game) => place.files.has(gamePath(game)))), // others were deleted there by hand
    drills: byId(list[0]), progress: byId(list[1]),
  }
}

// Does f for every item, a few at a time.
async function each(list, f) {
  const left = [...list]
  await Promise.all([...Array(6)].map(async () => {
    while (left.length) await f(left.shift())
  }))
}

// ---- One sync

async function once() {
  const repo = github.connect(config)
  await library.save()
  const stored = await store.synced()
  const base = stored && stored.repo === config.repo ? stored.state : merge.NOTHING
  const local = await here()
  const commit = await repo.latest(README)
  if (stored && stored.repo === config.repo && stored.commit === commit && merge.unchanged(base, local)) return
  const remote = await there(repo, commit)
  const merged = merge.merge(base, local, remote)

  // What this computer needs
  const sgfs = new Map()
  const reviews = []
  await each(merged.games.values(), async (game) => {
    const mine = local.games.get(game.id)
    const source = remote.games.get(game.of || game.id)
    if (game.from === 'remote' && (!mine || mine.key !== game.key)) {
      const sgf = await repo.read(remote.files.get(gamePath(source)))
      const [tree] = sgfFormat.parse(sgf)
      sgfs.set(game.id, {sgf, ...games.info(tree.root)})
    }
    const review = remote.files.get(reviewPath(game.id))
    if (game.reviewed && review && (!mine || mine.reviewed !== game.reviewed)) reviews.push(JSON.parse(await repo.read(review)))
  })

  // What the repository needs
  const changes = []
  const wanted = new Set()
  for (const game of merged.games.values()) {
    const path = gamePath(game)
    const old = remote.games.get(game.of && game.from === 'remote' ? game.of : game.id)
    wanted.add(path)
    if (!old || old.key !== game.key) changes.push({path, content: local.games.get(game.of || game.id).sgf})
    else if (gamePath(old) !== path) changes.push({path, sha: remote.files.get(gamePath(old))})
    if (!game.reviewed) continue
    wanted.add(reviewPath(game.id))
    const before = remote.games.get(game.id)
    if (before && before.reviewed === game.reviewed && remote.files.has(reviewPath(game.id))) continue
    const review = await store.review(game.id)
    if (review && review.at === game.reviewed) changes.push({path: reviewPath(game.id), content: JSON.stringify(review)})
  }
  for (const game of remote.games.values()) {
    for (const path of [gamePath(game), reviewPath(game.id)]) if (!wanted.has(path) && remote.files.has(path)) changes.push({path, sha: null})
  }
  for (const [path, text] of Object.entries(write)) {
    const content = text(merged)
    if (content !== remote.texts[path]) changes.push({path, content})
  }
  const now = changes.length ? await repo.write(remote, changes, `Sync from ${config.device}`) : commit

  await take({base, local, merged, sgfs, reviews, commit: now})
}

// Puts the result into this browser. What was changed here in the meantime stays, and
// is compared again next time.
async function take({base, local, merged, sgfs, reviews, commit}) {
  await library.save()
  const present = await here()
  const state = merge.remember(merged)
  let all = true // whether everything was taken; if not, the next sync looks again
  const stay = (kind, id) => {
    all = false
    if (id in base[kind]) state[kind][id] = base[kind][id]
    else delete state[kind][id]
  }
  const open = library.current()
  const hands = open && require('./drilleditor').active() ? open.id : null // the board shows something else
  const work = {games: [], removeGames: [], reviews: [], drills: [], removeDrills: [], progress: [], removeProgress: [], folders: null}

  const records = byId(await store.games())
  for (const id of new Set([...local.games.keys(), ...merged.games.keys()])) {
    const [before, after] = [local.games.get(id), merged.games.get(id)]
    if (merge.sameGame(before, after)) continue
    if (!merge.sameGame(before, present.games.get(id)) || id === hands) {
      stay('games', id)
      continue
    }
    if (!after) {
      work.removeGames.push(id)
      continue
    }
    const content = sgfs.get(id) || (after.of ? records.get(after.of) : {})
    const {folder, tags, recording, reviewed, created, changed} = after
    work.games.push({...records.get(id), ...content, id, folder, tags, recording, reviewed, created, changed})
    work.reviews.push(...reviews.filter((review) => review.id === id))
  }
  for (const [kind, put, remove] of [['drills', 'drills', 'removeDrills'], ['progress', 'progress', 'removeProgress']]) {
    const key = (x) => x && merge.recordKey(x)
    for (const id of new Set([...local[kind].keys(), ...merged[kind].keys()])) {
      const [before, after] = [local[kind].get(id), merged[kind].get(id)]
      if (key(before) === key(after)) continue
      if (key(before) !== key(present[kind].get(id))) stay(kind, id)
      else if (after) work[put].push(after)
      else work[remove].push(id)
    }
  }
  if (`${local.folders}` === `${present.folders}`) work.folders = merged.folders
  else {
    state.folders = base.folders
    all = false
  }
  await store.applySync(work, {repo: config.repo, commit: all ? commit : null, state})

  applying = true
  try {
    if (work.games.length || work.removeGames.length) await library.refresh(work.reviews.map((review) => review.id))
    if (work.games.length || work.removeGames.length || work.folders) library.events.emit('change')
    if (['drills', 'removeDrills', 'progress', 'removeProgress'].some((name) => work[name].length)) drills.events.emit('change')
  } finally {
    applying = false
  }
}

const explain = (err) => {
  if (err.limited) return 'GitHub wants a pause. The app tries again later.'
  if (err.status === 401) return 'GitHub didn’t accept the token. It may have expired: make a new one and connect again.'
  if (err.status === 403 || err.status === 404) return `The token can’t write to ${config.repo}. Check the name, and that the token has access to this repository with “Contents: Read and write”.`
  if (err.status) return `GitHub answered with an error (${err.status}). ${err.message}`
  if (err instanceof TypeError && /fetch|network|load failed/i.test(err.message)) return 'GitHub can’t be reached. The app tries again later.'
  return err.message
}

const inTurn = (f) => (navigator.locks ? navigator.locks.request('go-study-sync', f) : f()) // one tab at a time

async function attempt() {
  for (let tries = 1; ; tries++) {
    try {
      return await inTurn(once)
    } catch (err) {
      if (!err.overtaken || tries === 5) throw err
      await new Promise((resolve) => setTimeout(resolve, 500 + Math.random() * 1500 * tries)) // another computer was faster
    }
  }
}

exports.now = async () => {
  clearTimeout(timer)
  timer = null
  if (!config) return
  if (running) {
    again = true
    return running
  }
  const mine = config
  running = (async () => {
    try {
      await attempt()
      if (config !== mine) return
      error = ''
      config.last = Date.now()
      keep()
    } catch (err) {
      console.warn('Sync:', err)
      if (config === mine) error = explain(err)
    }
  })()
  events.emit('state')
  await running
  running = null
  events.emit('state')
  if (again) {
    again = false
    soon()
  }
}
const soon = () => {
  if (config && !applying && !timer) timer = setTimeout(exports.now, SOON)
}

// ---- Turning it on and off

// Answers with what is wrong, or ''.
exports.connect = async ({token, repo, device}) => {
  repo = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '')
  if (!token.trim() || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return 'Fill in the token and the repository, as owner/name.'
  if (running) await running
  config = {token: token.trim(), repo, device: device.trim() || 'a computer', last: 0}
  error = ''
  try {
    const {private: hidden, full_name: name} = await github.connect(config).about()
    if (!hidden) error = `${repo} is public: everyone could read your games and your opponents’ names. Use a private repository.`
    else config.repo = name || repo
  } catch (err) {
    error = explain(err)
  }
  if (!error) await exports.now()
  const problem = error
  if (problem) {
    config = null // it never worked: forget the token
    error = ''
  }
  keep()
  events.emit('state')
  return problem
}
exports.disconnect = () => {
  clearTimeout(timer)
  timer = null
  config = null
  error = ''
  keep()
  events.emit('state')
}

exports.setup = () => {
  config = load()
  library.events.on('change', soon)
  drills.events.on('change', soon)
  document.addEventListener('visibilitychange', () => {
    if (!config) return
    if (document.hidden ? timer : Date.now() - config.last > 60000) exports.now()
  })
  window.addEventListener('online', () => error && exports.now())
  setInterval(() => !document.hidden && exports.now(), EVERY)
  exports.now()
  events.emit('state')
}
