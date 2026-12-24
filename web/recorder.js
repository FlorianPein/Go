// Recording a game by hand: enter who plays, then only click the moves.
// KataGo is off meanwhile, and every move is saved in the library at once.
const {sgf: sgfFormat} = require('../sabaki/src/modules/fileformats/index.js')
const library = require('./library')
const games = require('./games')
const ui = require('./ui')

const sabaki = () => window.__sabaki
const bar = ui.el('div', {id: 'web-recording', hidden: true})
let analysing = null // the engine that was analysing before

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
  await library.open(game.id)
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
  if (analysing) sabaki().startAnalysis(analysing)
  analysing = null
}

async function undo() {
  const app = sabaki()
  const {gameTree} = app.inferredState
  if (app.state.treePosition === gameTree.root.id) return
  await app.removeNode(app.state.treePosition, {suppressConfirmation: true})
}

const button = (text, click, title = '') => {
  const node = ui.el('button', {type: 'button', textContent: text, title})
  node.addEventListener('click', () => {
    node.blur() // so that keys go to the board
    click()
  })
  return node
}
const text = ui.el('span', {className: 'text'})
bar.append(
  ui.el('span', {className: 'dot'}), text,
  button('Undo move', undo, 'Takes back the move shown on the board'),
  button('Pass', () => sabaki().makeMove([-1, -1])),
  button('Finish…', finish))

function show() {
  const was = bar.hidden
  bar.hidden = !active()
  if (!bar.isConnected) document.documentElement.insertBefore(bar, document.body)
  // The board now has another height: Sabaki measures it anew when told so.
  if (was !== bar.hidden) window.dispatchEvent(new Event('resize'))
  if (bar.hidden) return
  const {gameTree} = sabaki().inferredState
  const {treePosition} = sabaki().state
  const number = [...gameTree.listNodesVertically(treePosition, -1, {})]
    .filter(({data}) => data.B || data.W).length
  const player = sabaki().getPlayer(treePosition) > 0 ? 'Black' : 'White'
  text.textContent = `Recording ${games.title(library.current())} · move ${number} · ${player} to play`
}

exports.setup = () => {
  library.events.on('open', () => {
    const app = sabaki()
    if (active()) {
      if (app.state.analyzingEngineSyncerId) {
        analysing = app.state.analyzingEngineSyncerId
        app.stopAnalysis()
      }
      app.setState({blackEngineSyncerId: null, whiteEngineSyncerId: null})
      app.goToEnd() // where recording goes on
    } else if (analysing) {
      const id = analysing
      analysing = null
      if (!app.state.analyzingEngineSyncerId) app.startAnalysis(id)
    }
    show()
  })
  library.events.on('change', show)
  sabaki().on('change', ({change}) => {
    if ('treePosition' in change || 'gameTrees' in change) show()
  })
}
// Called instead of starting analysis when KataGo is ready during a recording.
exports.analyseLater = (id) => (analysing = id)
