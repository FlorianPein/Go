// Recording a game by hand: enter who plays, then only click the moves.
// KataGo is off meanwhile, and every move is saved in the library at once.
// Also here: correcting a game, while it is recorded or later, and Shift+click.
const {sgf: sgfFormat} = require('../sabaki/src/modules/fileformats/index.js')
const library = require('./library')
const games = require('./games')
const ui = require('./ui')
const live = require('./live')
const corrections = require('./corrections')
const history = require('./history')
const scores = require('./scores')

const sabaki = () => window.__sabaki
const bar = ui.el('div', {id: 'web-recording', hidden: true})

const active = () => !!(library.current() && library.current().recording)
exports.active = active

const today = () => {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((x) => `${x}`.padStart(2, '0')).join('-')
}

exports.start = async (folder = '') => {
  const {folders, tags} = await library.list()
  const last = JSON.parse(localStorage.getItem('go-study:last-recording') || '{}')
  const values = await ui.form('Record a game', [
    [{name: 'black', label: 'Black'}, {name: 'blackRank', label: 'Rank', short: true}],
    [{name: 'white', label: 'White'}, {name: 'whiteRank', label: 'Rank', short: true}],
    [{name: 'date', label: 'Date', type: 'date', value: today()}, {name: 'event', label: 'Event or place'}],
    [
      {name: 'size', label: 'Board', options: [['19', '19 × 19'], ['13', '13 × 13'], ['9', '9 × 9']], value: last.size || '19'},
      {name: 'handicap', label: 'Handicap', options: [['0', 'none'], ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`${n}`, `${n} stones`])]},
    ],
    [
      {name: 'komi', label: 'Komi', type: 'number', step: 0.5, value: last.komi || '6.5'},
      {name: 'rules', label: 'Rules', options: ['Japanese', 'Chinese', 'AGA', 'New Zealand'].map((x) => [x, x]), value: last.rules || 'Japanese'},
    ],
    [{name: 'folder', label: 'Folder', value: folder, suggest: folders, hint: 'A/B is folder B in folder A'}],
    [{name: 'tags', label: 'Tags', suggest: tags, list: true, hint: 'with commas between them'}],
  ], 'Start recording')
  if (!values) return
  if (!(await sabaki().askForSave())) return
  const {size, komi, rules} = values
  localStorage.setItem('go-study:last-recording', JSON.stringify({size, komi, rules}))
  const game = await library.add(games.create({...values, komi: +komi || 0}), {
    folder: values.folder, tags: library.parseTags(values.tags), recording: true,
  })
  await library.open(game.id, {asked: true})
}

async function finish() {
  const {result = ''} = library.current()
  const values = await ui.form('Finish recording', [
    [{name: 'winner', label: 'Result', value: result, options: [
      ['', 'unknown'], ['B+', 'Black won by points'], ['B+R', 'Black won by resignation'], ['B+T', 'Black won on time'],
      ['W+', 'White won by points'], ['W+R', 'White won by resignation'], ['W+T', 'White won on time'], ['0', 'draw'],
    ]}],
    [{name: 'points', label: 'Points', type: 'number', step: 0.5, min: 0, showIf: ({winner}) => /\+$/.test(winner)}],
  ], 'Finish')
  if (!values || !active()) return
  const points = /\+$/.test(values.winner) ? Math.abs(+values.points) || '' : ''
  const {gameTree, treePosition} = {...sabaki().inferredState, treePosition: sabaki().state.treePosition}
  sabaki().setCurrentTreePosition(
    gameTree.mutate((draft) => {
      if (values.winner) draft.updateProperty(draft.root.id, 'RE', [values.winner + points])
      else draft.removeProperty(draft.root.id, 'RE')
    }), treePosition)
  await library.update([library.current().id], () => ({recording: false}))
  show()
  live.resume('recording')
}

async function undo() {
  const app = sabaki()
  const {gameTree} = app.inferredState
  const {treePosition} = app.state
  if (treePosition === gameTree.root.id) return
  const after = longest(gameTree.get(treePosition))
  if (after > 0) {
    const answer = await ui.messageBox({
      message: `Delete move ${corrections.number(gameTree, treePosition)} and everything after it?\n\n${after} more ${after === 1 ? 'move follows' : 'moves follow'} in the game.`,
      buttons: ['Delete', 'Cancel'], cancelId: 1,
    })
    if (answer !== 0) return
  }
  await app.removeNode(treePosition, {suppressConfirmation: true})
}
const longest = (node) => {
  let most = 0
  const left = [[node, 0]]
  while (left.length) {
    const [{children}, depth] = left.pop()
    most = Math.max(most, depth)
    for (const child of children) left.push([child, depth + 1])
  }
  return most
}

// ---- Corrections

// What is being corrected, or null: {
//   kind: 'move', node: id of the move to put elsewhere, null until it is clicked
//   kind: 'exchange', first: {after: id of the node, vertex}, null until it is clicked
//   root: id of the game's root, message: why the last click was no good}
let task = null
exports.correcting = () => !!task
const tree = () => sabaki().inferredState.gameTree
const here = () => sabaki().state.treePosition
const size = () => scores.size(tree().root)
const name = (vertex) => scores.toGtp(vertex, size()[1])
const NAMES = {B: 'Black', W: 'White'}
const next = () => (sabaki().getPlayer(here()) > 0 ? 'B' : 'W')
const other = (color) => (color === 'B' ? 'W' : 'B')

function begin(kind, values = {}) {
  task = {kind, node: null, first: null, message: '', ...values, root: tree().root.id}
  show()
}
exports.correct = (kind) => begin(kind)
function stop() {
  if (!task) return
  task = null
  show()
}

// Shows the corrected game at the node `id`.
function finishTask(changed, id, text) {
  const before = new Set(corrections.impossible(tree(), here()))
  task = null
  history.separate()
  sabaki().setCurrentTreePosition(changed, id)
  show()
  const odd = corrections.impossible(changed, id).filter((number) => !before.has(number))
  ui.flash(text)
  if (odd.length) {
    ui.messageBox({message: `${text}.\n\nBut now move ${odd[0]} can’t be played: its place is still occupied, or it has no liberties. Perhaps something else is wrong too. ${ui.phone ? 'Undo in the menu ⋮' : 'Ctrl+Z'} takes the correction back.`})
  }
}

const refuse = (vertex, {number}) => {
  task.message = number ? `${name(vertex)} is taken: move ${number} is played there.` : `${name(vertex)} is taken by a stone from the beginning.`
  show()
}

function clickTask(vertex) {
  task.message = ''
  if (task.kind === 'move' && !task.node) {
    const found = corrections.find(tree(), here(), vertex, {}, false)
    if (found && sabaki().inferredState.board.get(vertex)) task.node = found.id
    else task.message = sabaki().inferredState.board.get(vertex) ? 'This stone is from the beginning, not a move.' : 'There is no stone here.'
    return show()
  }
  if (task.kind === 'move') {
    const node = tree().get(task.node)
    const from = scores.vertex(node, size())
    if (`${from}` === `${vertex}`) return show()
    const taken = corrections.taken(tree(), task.node, vertex, task.node)
    if (taken) return refuse(vertex, taken)
    const number = corrections.number(tree(), task.node)
    const {tree: changed, ids} = corrections.move(tree(), task.node, vertex)
    return finishTask(changed, ids.get(here()) || here(), `Move ${number} is now at ${name(vertex)} instead of ${name(from)}`)
  }
  const after = task.first ? task.first.after : here()
  const taken = corrections.taken(tree(), after, vertex)
  if (taken) return refuse(vertex, taken)
  if (!task.first) {
    task.first = {after, vertex}
    return show()
  }
  const {first} = task
  if (`${first.vertex}` === `${vertex}`) {
    task.message = `${name(vertex)} is the first stone.`
    return show()
  }
  const number = corrections.number(tree(), after)
  const {tree: changed, added} = corrections.insert(tree(), after, next(), [first.vertex, vertex])
  finishTask(changed, added[1], `${name(first.vertex)} and ${name(vertex)} added as moves ${number + 1} and ${number + 2}`)
}

function taskText() {
  const {kind, node, first, message} = task
  const number = corrections.number(tree(), here())
  const what = kind === 'move'
    ? node ? `Move ${corrections.number(tree(), node)} (${name(scores.vertex(tree().get(node), size()))}): click where it belongs.` : 'Click the stone that is in the wrong place.'
    : first ? `${NAMES[next()]} ${name(first.vertex)}. Now click ${NAMES[other(next())]}’s answer.`
      : `Add an exchange ${number ? `after move ${number}` : 'at the beginning'}: click ${NAMES[next()]}’s move. To add it elsewhere, go there first.`
  return ui.touched(message ? `${message} ${what}` : what)
}

// Shift+click goes to the move at a place.
function jump(vertex) {
  const {gameCurrents, gameIndex} = sabaki().state
  const found = corrections.find(tree(), here(), vertex, gameCurrents[gameIndex])
  if (!found) return ui.flash(`No move at ${name(vertex)}`)
  sabaki().setCurrentTreePosition(tree(), found.id)
  ui.flash(`Move ${corrections.number(tree(), found.id)}`)
}

// For a right click on the board
function entries(vertex) {
  const number = corrections.number(tree(), here())
  const list = [{label: number ? `Add Missed Exchange after Move ${number}…` : 'Add Missed Exchange at the Beginning…', action: () => begin('exchange')}]
  const found = sabaki().inferredState.board.get(vertex) && corrections.find(tree(), here(), vertex, {}, false)
  if (found) list.unshift({label: `Move This Stone (Move ${corrections.number(tree(), found.id)})…`, action: () => begin('move', {node: found.id})})
  return list
}

// ---- The bar

const button = (text, click, title = '') => {
  const node = ui.el('button', {type: 'button', textContent: text, title})
  node.addEventListener('click', () => {
    node.blur() // so that keys go to the board
    click()
  })
  return node
}
const text = ui.el('span', {className: 'text'})
text.setAttribute('role', 'status')
const toEnd = button('To the end', () => sabaki().goToEnd(), 'Goes to the last move, where recording goes on')
const usual = [
  button('Move a stone', () => begin('move'), 'Puts a stone elsewhere that was recorded in the wrong place'),
  button('Add exchange', () => begin('exchange'), 'Adds two moves that were not recorded, after the position shown'),
  button('Undo move', undo, 'Takes back the move shown on the board'),
  button('Pass', () => sabaki().makeMove([-1, -1])),
  button('Finish…', finish)]
const cancel = button('Cancel', stop)
bar.append(ui.el('span', {className: 'dot'}), text, toEnd, ...usual, cancel)

let marked = false // whether stones are highlighted for a correction
function show() {
  if (!tree().get(here())) return // Ctrl+Z changes first the game, then the position
  const {height} = bar.getBoundingClientRect()
  const editor = require('./drilleditor')
  if (task && (tree().root.id !== task.root || sabaki().state.mode !== 'play' || editor.active() || (task.node && !tree().get(task.node)))) task = null
  if (task && task.first && task.first.after !== here()) task.first = null
  bar.hidden = !task && !active()
  if (!bar.isConnected) document.documentElement.insertBefore(bar, document.body)
  bar.classList.toggle('correcting', !!task)
  for (const node of usual) node.hidden = !!task
  cancel.hidden = !task
  const chosen = task && (task.first ? task.first.vertex : task.node ? scores.vertex(tree().get(task.node), size()) : null)
  if (chosen || marked) {
    marked = !!chosen
    const vertices = chosen ? [chosen] : []
    if (`${sabaki().state.highlightVertices}` !== `${vertices}`) sabaki().setState({highlightVertices: vertices})
  }
  if (!bar.hidden) {
    const {gameTree} = sabaki().inferredState
    const after = gameTree.get(here()).children.length > 0
    toEnd.hidden = !after || !active()
    text.textContent = task ? taskText()
      : `Recording ${games.title(library.current())} · move ${corrections.number(gameTree, here())} · ${NAMES[next()]} to play`
  }
  // The board now has another height: Sabaki measures it anew when told so.
  if (height !== bar.getBoundingClientRect().height) window.dispatchEvent(new Event('resize'))
}

exports.setup = () => {
  const app = sabaki()
  history.setup()
  library.events.on('open', () => {
    task = null
    if (active()) {
      live.pause('recording')
      app.setState({blackEngineSyncerId: null, whiteEngineSyncerId: null})
      app.goToEnd() // where recording goes on
    } else live.resume('recording')
    show()
  })
  library.events.on('change', show)
  app.on('change', ({change}) => {
    if ('treePosition' in change || 'gameTrees' in change || (task && 'mode' in change)) show()
  })
  const click = app.clickVertex.bind(app)
  app.clickVertex = (vertex, evt = {}) => {
    const {button = 0} = evt
    if (typeof vertex === 'string' || app.state.mode !== 'play') return click(vertex, evt)
    if (button === 0 && evt.shiftKey) return jump(vertex)
    if (task) return button === 0 ? clickTask(vertex) : undefined
    if (button !== 2 || require('./drilleditor').active()) return click(vertex, evt)
    return ui.withEntries(entries(vertex), () => click(vertex, evt), evt)
  }
  window.addEventListener('keydown', (evt) => {
    if (evt.key === 'Escape' && task && !document.querySelector('dialog[open]')) stop()
  })
}
