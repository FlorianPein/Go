// The app on a phone: a home screen, and below the board what the menu bar and the
// sidebars show on a computer. Drills, the library and the panels are the same ones;
// phone.css and phone-screens.css arrange them. Touching the board is in touch.js.
const {h, render, Component, Fragment} = require('preact')
const corrections = require('./corrections')
const drillEditor = require('./drilleditor')
const drillScreen = require('./drillscreen')
const drills = require('./drills')
const games = require('./games')
const library = require('./library')
const live = require('./live')
const practice = require('./practice')
const recorder = require('./recorder')
const reviewPanel = require('./reviewpanel')
const reviews = require('./review')
const schedule = require('./schedule')
const scores = require('./scores')
const sync = require('./sync')
const touch = require('./touch')
const ui = require('./ui')

const sabaki = () => window.__sabaki
const NAMES = {B: 'Black', W: 'White'}
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

const home = ui.el('section', {id: 'web-home', hidden: true})
const top = ui.el('div', {id: 'web-top'})
const below = ui.el('section', {id: 'web-below'})
const steps = ui.el('nav', {id: 'web-steps'})
let actions = {} // from home.js: what the menus do
let homeView = null
let belowView = null

const show = () => {
  home.hidden = false
  live.pause('home')
  homeView.refresh()
}
const hide = () => {
  if (home.hidden) return
  home.hidden = true
  live.resume('home')
  window.dispatchEvent(new Event('resize')) // Sabaki measures the board
}

// ---- KataGo: off until it is wanted, since it empties the battery

let engine = '' // '', 'starting', 'on'
let failed = ''
function engineOn() {
  const app = sabaki()
  failed = ''
  if (!window.crossOriginIsolated) {
    failed = 'KataGo needs this page to be loaded once more.'
    return draw()
  }
  const [present] = app.state.attachedEngineSyncers
  if (present && !present.error) {
    engine = 'on'
    live.ready(present.id)
    return draw()
  }
  if (present) app.detachEngines([present.id])
  engine = 'starting'
  const [first] = window.sabaki.setting.get('engines.list')
  app.attachEngines([first])
  const syncer = app.state.attachedEngineSyncers.slice(-1)[0]
  // Until it has answered what it can do; the network takes a moment.
  const waiting = setInterval(() => {
    const gone = !app.state.attachedEngineSyncers.includes(syncer) || syncer.error
    if (!gone && syncer.commands.length === 0) return
    clearInterval(waiting)
    if (gone) {
      failed = 'KataGo could not be started. The first time it needs a connection, to load 13 MB.'
      engine = ''
    } else if (engine === 'starting') {
      engine = 'on'
      live.ready(syncer.id)
    }
    draw()
  }, 200)
  draw()
}
function engineOff() {
  engine = ''
  live.off()
  sabaki().setState({analysis: null, analysisTreePosition: null})
  draw()
}

// Shows a sequence. KataGo rests meanwhile: each of its answers would take it away.
let resting = false
function showLine(moves) {
  const {analysis, analysisTreePosition} = sabaki().state
  if (moves) {
    resting = true
    live.pause('sequence')
    sabaki().setState({analysis, analysisTreePosition, playVariation: {sign: analysis.sign, moves, sibling: false}})
  } else sabaki().setState({playVariation: null})
}
function rested() {
  if (!resting || sabaki().state.playVariation) return
  resting = false
  live.resume('sequence')
}

// ---- Below the board

const button = (text, onClick, props = {}) => h('button', {type: 'button', ...props, onClick}, text)

class Below extends Component {
  engine() {
    if (recorder.active()) return h('p', {class: 'quiet'}, 'KataGo is off while a game is recorded.')
    const {analysis, analysisTreePosition, treePosition, playVariation} = sabaki().state
    const size = scores.size(sabaki().inferredState.gameTree.root)
    const known = engine === 'on' && analysis && analysisTreePosition === treePosition
    const best = known ? [...analysis.variations].sort((a, b) => b.visits - a.visits).slice(0, 4) : []
    const lead = best.length ? best[0].scoreLead * analysis.sign : 0
    return h(Fragment, {},
      h('div', {class: 'line'},
        button(engine ? 'KataGo is on' : 'Ask KataGo', engine ? engineOff : engineOn, {class: engine ? 'on' : '', 'aria-pressed': !!engine}),
        h('span', {class: 'lead', 'aria-live': 'polite'}, engine === 'starting' ? 'Starting…' : best.length ? Math.abs(lead) < 0.05 ? 'Even' : `${lead > 0 ? 'Black' : 'White'} leads by ${Math.abs(lead).toFixed(1)}` : engine ? 'Thinking…' : '')),
      failed && h('p', {class: 'bad'}, failed),
      best.length > 0 && h('ul', {}, best.map((x) => {
        const on = playVariation && `${playVariation.moves[0]}` === `${x.vertex}`
        return h('li', {key: x.vertex.join()}, button([
          h('b', {}, scores.toGtp(x.vertex, size[1])),
          h('span', {}, x === best[0] ? 'best' : `−${Math.max(0, best[0].scoreLead - x.scoreLead).toFixed(1)}`),
          h('small', {}, on ? 'hide the sequence' : 'show the sequence'),
        ], () => showLine(on ? null : x.moves), {class: on ? 'current' : ''}))
      })))
  }

  render() {
    const {gameTree} = sabaki().inferredState
    const {treePosition} = sabaki().state
    const node = gameTree.get(treePosition)
    if (!node) return null
    const parent = gameTree.get(node.parentId)
    const siblings = parent ? parent.children : []
    const at = siblings.findIndex((x) => x.id === node.id)
    const size = scores.size(gameTree.root)
    const color = drills.color(node)
    const place = color && scores.toGtp(scores.vertex(node, size), size[1])
    const [comment] = node.data.C || []
    const next = sabaki().getPlayer(treePosition) > 0 ? 'B' : 'W'
    return h(Fragment, {},
      h('div', {class: 'line'}, h('p', {}, h('b', {}, color ? `Move ${corrections.number(gameTree, treePosition)}: ${NAMES[color]} ${place}` : 'Start'), ` · ${NAMES[next]} to play`)),
      siblings.length > 1 && h('div', {class: 'line'}, button(`Variation ${at + 1} of ${siblings.length} ▸`,
        () => sabaki().setCurrentTreePosition(gameTree, siblings[(at + 1) % siblings.length].id))),
      comment && h('p', {class: 'comment'}, comment),
      this.engine())
  }
}

let queued = false
function draw() {
  if (queued) return
  queued = true
  requestAnimationFrame(() => {
    queued = false
    if (belowView) belowView.setState({})
  })
}

// ---- The buttons under it all

// A button that goes on while it is held
function stepButton(text, label, f, holds = false) {
  const node = ui.el('button', {type: 'button', textContent: text})
  node.setAttribute('aria-label', label)
  let timer = null
  const stop = () => clearTimeout(timer)
  if (holds) {
    const again = () => {
      f()
      timer = setTimeout(again, 110)
    }
    node.addEventListener('pointerdown', () => {
      stop()
      timer = setTimeout(again, 450)
    })
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(type, stop)
    node.addEventListener('contextmenu', (evt) => evt.preventDefault())
  }
  node.addEventListener('click', f)
  return node
}
const go = (f) => () => {
  if (sabaki().state.playVariation) sabaki().setState({playVariation: null})
  f(sabaki())
}

function more() {
  const recording = recorder.active()
  const making = drillEditor.active()
  const inLibrary = !!library.current()
  const {canUndo, canRedo} = {canUndo: sabaki().historyPointer > 0, canRedo: sabaki().historyPointer < sabaki().history.length - 1}
  ui.popupMenu([
    !recording && !making && {label: 'Create a drill from this position', action: drillEditor.createHere},
    !recording && !making && {label: 'Review this game', action: () => reviewPanel.start(actions.addOpen)},
    !recording && !making && inLibrary && library.current().reviewed && {label: 'Show or hide the review', action: reviewPanel.toggle},
    !inLibrary && !making && {label: 'Add to the library', action: actions.addOpen},
    {type: 'separator'},
    !recording && !making && {label: 'Move a stone', action: () => recorder.correct('move')},
    !recording && !making && {label: 'Add a missed exchange', action: () => recorder.correct('exchange')},
    !recording && !making && {label: 'Pass', action: () => sabaki().makeMove([-1, -1])},
    {label: 'Undo the last change', enabled: canUndo, action: () => sabaki().undo()},
    {label: 'Redo', enabled: canRedo, action: () => sabaki().redo()},
    {type: 'separator'},
    !making && {label: 'Save as SGF', action: save},
    !recording && !making && {label: 'Empty board', action: () => sabaki().newFile({playSound: false})},
  ].filter(Boolean), 0, innerHeight)
}
const save = () => {
  const {root} = sabaki().inferredState.gameTree
  ui.download(games.filename(games.info(root)), games.stringify(root), 'application/x-go-sgf')
}

// ---- The home screen

class Home extends Component {
  constructor() {
    super()
    this.state = {loaded: false, games: [], due: null, drills: 0}
  }

  async refresh() {
    const [{games: list}, all, progress] = await Promise.all([library.list(), drills.list(), drills.progress()])
    this.setState({loaded: true, games: list, drills: all.length, due: schedule.counts(all, progress, Date.now(), drills.perDay())})
  }

  render(_, {loaded, games: list, due, drills: number}) {
    const tile = (title, text, onClick, props = {}) => h('button', {type: 'button', ...props, onClick},
      h('b', {}, title), h('span', {}, loaded ? text : ' '))
    const state = sync.state()
    const todo = due && [[due.due, 'due'], [due.again, 'again'], [due.fresh, 'new']].filter(([n]) => n).map(([n, name]) => `${n} ${name}`).join(' · ')
    const recording = list.filter((game) => game.recording).sort((a, b) => b.changed - a.changed)
    return h('div', {class: 'inside'},
      h('h1', {}, 'Go study'),
      recording.slice(0, 3).map((game) => tile('Continue recording', `${games.title(game)} · ${count(game.moves, 'move')}`, () => library.open(game.id), {key: game.id, class: 'recording'})),
      tile('Practise drills', number ? todo || 'Nothing is due today' : 'No drills yet', () => practice.start(), {class: 'main'}),
      tile('Record a game', 'Enter a game move by move', () => recorder.start(), {class: 'main'}),
      tile('Game library', count(list.length, 'game'), actions.showLibrary),
      tile('Board', library.current() ? games.title(library.current()) : 'Try moves, ask KataGo, create drills', hide),
      tile('All drills', count(number, 'drill'), drillScreen.show),
      tile('Sync', !state ? 'Connect this phone with your computers' : state.running ? 'Syncing…' : state.error || (state.last ? `Last synced ${new Date(state.last).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})}` : 'Not synced yet'),
        actions.showSync, {class: state && state.error && !state.running ? 'bad' : ''}))
  }
}

// ---- The back button closes what is in front, then goes home, and only then leaves

const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}))
const visible = (selector) => !!document.querySelector(`${selector}:not([hidden])`)

// Closes the front one; answers false on the home screen.
function back() {
  const dialog = [...document.querySelectorAll('dialog[open]')].pop()
  if (dialog) dialog.dispatchEvent(new Event('cancel', {cancelable: true}))
  else if (visible('.web-menu.popup') || visible('#web-practice') || visible('#web-drills') || visible('#web-library')) escape()
  else if (drillEditor.active()) drillEditor.cancel()
  else if (!home.hidden) return false
  else if (recorder.correcting()) escape()
  else if (visible('#web-review') && !reviews.job()) reviewPanel.toggle()
  else show()
  return true
}
function guardBack() {
  const arm = () => !(history.state && history.state.inside) && history.pushState({inside: true}, '')
  // Browsers only count entries made after the page was touched.
  document.addEventListener('click', arm, true)
  window.addEventListener('popstate', () => {
    if (back()) arm()
    else ui.flash('Once more to leave')
  })
}

// ---- The screen stays on while a game is recorded or reviewed

let lock = null
async function stayAwake() {
  const wanted = !document.hidden && (recorder.active() || !!reviews.job())
  if (!navigator.wakeLock || wanted === !!lock) return
  if (!wanted) {
    const old = lock
    lock = null
    return old.release && old.release().catch(() => {})
  }
  lock = {}
  try {
    lock = await navigator.wakeLock.request('screen')
    lock.addEventListener('release', () => (lock = null))
  } catch (err) {
    lock = null // the battery is low
  }
}

exports.setup = (given) => {
  actions = given
  const app = sabaki()
  const {flash, status, side} = ui.parts
  const iconButton = (text, label, click) => {
    const node = ui.el('button', {type: 'button', textContent: text})
    node.setAttribute('aria-label', label)
    node.addEventListener('click', click)
    return node
  }
  top.append(iconButton('‹', 'Home', show), status, side, iconButton('⋮', 'More', more))
  steps.append(
    stepButton('⏮\uFE0E', 'To the start', go((app) => app.goToBeginning())),
    stepButton('◀\uFE0E', 'One move back', go((app) => app.goStep(-1)), true),
    stepButton('▶\uFE0E', 'One move on', go((app) => app.goStep(1)), true),
    stepButton('⏭\uFE0E', 'To the end', go((app) => app.goToEnd())))
  document.documentElement.append(top, below, steps, home, flash,
    ui.el('div', {id: 'web-shade'})) // behind the menu, so that a touch there only closes it
  render(h(Below, {ref: (x) => (belowView = x)}), below)
  render(h(Home, {ref: (x) => (homeView = x)}), home)
  touch.setup()
  guardBack()

  app.on('change', ({change}) => {
    if ('playVariation' in change) rested()
    if (['treePosition', 'gameTrees', 'analysis', 'playVariation'].some((name) => name in change)) draw()
  })
  const changed = () => {
    draw()
    stayAwake()
    if (!home.hidden) homeView.refresh()
  }
  library.events.on('change', changed)
  library.events.on('open', (game) => {
    if (game) hide() // not for the empty board at the start
    changed()
  })
  drills.events.on('change', changed)
  sync.events.on('state', changed)
  for (const name of ['progress', 'end']) reviews.events.on(name, stayAwake)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) live.pause('hidden')
    else live.resume('hidden')
    changed()
  })
  show()
}
