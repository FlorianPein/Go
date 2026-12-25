// Making a drill: a panel beside the board. The board shows the drill's own copy of
// the moves meanwhile, so nothing entered here gets into the game; the game comes
// back afterwards. What a drill consists of is in drills.js.
const {h, render, Component, Fragment} = require('preact')
const {sgf: sgfFormat} = require('../sabaki/src/modules/fileformats/index.js')
const drills = require('./drills')
const games = require('./games')
const library = require('./library')
const practice = require('./practice')
const recorder = require('./recorder')
const review = require('./reviewpanel')
const scores = require('./scores')
const ui = require('./ui')

const sabaki = () => window.__sabaki
const tree = () => sabaki().inferredState.gameTree
const here = () => tree().get(sabaki().state.treePosition)
const panel = ui.el('aside', {id: 'web-drill', hidden: true})
const NAMES = {B: 'Black', W: 'White'}
const MARKS = [['solution', 'Solution'], ['also', 'Also correct'], ['wrong', 'Wrong']]
const NEW_TAG = '\n' // the entry of the tag list that asks for another one
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// The drill being made: {
//   record: the drill as it was saved, or null; game: where it comes from
//   line: the nodes of the source that the start can move along, at: where it is
//   main: ids of the source's main line
//   seen: ids of the opponent's replies that have been marked, see drills.tidy
//   path: ids of the nodes on the board from the root to the start
//   side, sideChosen, text, tag, newTag, note, rotate, rotateChosen: what is entered
//   tags: to choose from; before: what the board showed; first: the content at the beginning
//   problem: what keeps it from being saved; done: called at the end}
let edit = null
let view = null
const draw = () => view && view.setState({})
exports.active = () => !!edit

const startId = () => edit.path[edit.path.length - 1]
const toMove = () => (sabaki().getPlayer(startId()) > 0 ? 'B' : 'W')
const size = () => scores.size(tree().root)
const nodesTo = (id) => [...tree().listNodesVertically(id, -1, {})].reverse()

// Changes the drill's tree; f gets a draft and can return the node to go to.
function change(f, goTo) {
  let next = goTo || sabaki().state.treePosition
  const changed = tree().mutate((draft) => {
    next = f(draft) || next
  })
  sabaki().setCurrentTreePosition(changed, next)
}
const apply = (changes) =>
  changes.length && change((draft) => {
    for (const [id, name, value] of changes) value ? draft.updateProperty(id, name, value) : draft.removeProperty(id, name)
  })
const goTo = (id) => sabaki().setCurrentTreePosition(tree(), id)

const tag = () => drills.cleanTag(edit.tag === NEW_TAG ? edit.newTag : edit.tag)
const content = () => ({
  sgf: drills.toSgf(edit.path.map((id) => tree().get(id))), start: edit.path.length - 1,
  side: edit.side, text: edit.text.trim(), tag: tag(), note: edit.note.trim(), rotate: edit.rotate,
})
exports.unsaved = () => !!edit && JSON.stringify(content()) !== edit.first

// ---- Beginning and ending

async function begin(options) {
  if (edit) return ui.messageBox({message: 'Save or cancel the drill you are making first.'})
  if (recorder.active()) return ui.messageBox({message: 'Finish the recording first.'})
  const app = sabaki()
  const tags = drills.tags(await drills.list())
  await library.save()
  if (app.state.engineGameOngoing != null) await app.stopEngineGame()
  app.closeDrawer()
  app.setMode('play')
  review.suspend()
  const {gameTrees, gameIndex, gameCurrents, treePosition, blackEngineSyncerId, whiteEngineSyncerId} = app.state
  const before = {
    state: {gameTrees, gameIndex, gameCurrents, blackEngineSyncerId, whiteEngineSyncerId},
    treePosition, history: app.history, historyPointer: app.historyPointer,
  }
  const [copy] = sgfFormat.parse(options.sgf)
  edit = {
    record: null, game: null, sideChosen: false, text: '', tag: '', newTag: '', note: '', rotate: false, rotateChosen: false,
    ...options, tags, before, problem: null, path: drills.path(copy.root, options.at).map((node) => node.id),
  }
  // In a drill saved before, a reply without the mark was unticked.
  edit.seen = new Set(options.record ? [...copy.listNodes()].filter((node) => drills.color(node) !== options.side).map((node) => node.id) : [])
  app.setState({gameTrees: [copy], gameIndex: 0, gameCurrents: [{}], blackEngineSyncerId: null, whiteEngineSyncerId: null, analysis: null, analysisTreePosition: null})
  app.setCurrentTreePosition(copy, startId(), {clearCache: true})
  app.clearHistory() // so that Undo doesn't bring back the game
  if (!edit.side) edit.side = toMove()
  check()
  edit.first = JSON.stringify(content())
  if (!panel.isConnected) {
    document.documentElement.append(panel)
    render(h(Panel, {ref: (x) => (view = x)}), panel)
  }
  panel.hidden = false
  panel.scrollTop = 0
  window.dispatchEvent(new Event('resize'))
  draw()
}

function end() {
  const app = sabaki()
  const {before, done} = edit
  edit = null
  panel.hidden = true
  app.setState({...before.state, analysis: null, analysisTreePosition: null})
  app.setCurrentTreePosition(before.state.gameTrees[before.state.gameIndex], before.treePosition, {clearCache: true})
  Object.assign(app, {history: before.history, historyPointer: before.historyPointer})
  window.dispatchEvent(new Event('resize'))
  review.resume()
  draw()
  if (done) done()
}

// Answers whether the drill is gone.
async function cancel() {
  if (exports.unsaved()) {
    const answer = await ui.messageBox({message: 'Discard this drill?\n\nWhat you entered will be lost.', buttons: ['Discard', 'Go on with it'], cancelId: 1})
    if (answer !== 0) return false
  }
  if (edit) end()
  return true
}

exports.cancel = () => cancel()

// Whether something is missing; then the board shows where.
function incomplete() {
  edit.problem = drills.problem(tree().get(startId()), edit.side, size())
  if (edit.problem) goTo(edit.problem.id)
  draw()
  return !!edit.problem
}
const tryIt = () => incomplete() || practice.tryOut({id: null, ...content()}, {draft: true})

async function save() {
  if (incomplete()) return
  const now = Date.now()
  const {record, game} = edit
  // The move number is that of the start, which may have been moved.
  const from = game && {...game, move: moves()}
  await drills.save([{id: record ? record.id : crypto.randomUUID(), created: record ? record.created : now, ...content(), game: from, changed: now}])
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {})
  end()
  ui.flash('Drill saved')
}

// A new drill from a position of the game on the board.
exports.create = (treePosition) => {
  const app = sabaki()
  const source = tree()
  const line = [...source.listNodesVertically(treePosition, -1, {})].reverse()
  const at = line.length - 1
  for (let node = line[at].children[0]; node; node = node.children[0]) line.push(node)
  const main = new Set()
  for (let node = source.root; node; node = node.children[0]) main.add(node.id)
  const game = library.current()
  const {PB, PW} = source.root.data
  return begin({
    sgf: drills.toSgf(line.slice(0, at + 1).map((node, i) => (i === at ? {...node, children: []} : node))),
    line, at, main,
    game: game ? {id: game.id, title: games.title(game)} : PB || PW ? {id: null, title: games.title({black: PB && PB[0], white: PW && PW[0]})} : null,
  })
}

exports.edit = (record, done) => {
  const [{root}] = sgfFormat.parse(record.sgf)
  const path = drills.path(root, record.start)
  // The start can move back and forth, but there is no game to take moves from.
  const line = path.map((node, i) => ({...node, children: i < record.start ? [path[i + 1]] : []}))
  const {side, text, tag, note, rotate, game} = record
  return begin({
    record, sgf: record.sgf, line, at: record.start, main: new Set(line.map((node) => node.id)),
    side, sideChosen: true, text, tag, note, rotate, rotateChosen: true, game, done,
  })
}

// ---- While it is made

// Keeps the marks right after every change on the board.
function check() {
  const app = sabaki()
  // Sabaki's own commands can remove the start.
  edit.path = edit.path.filter((id) => tree().get(id))
  apply(drills.tidy(tree().get(startId()), edit.side, edit.seen))
  if (edit.problem && app.state.treePosition !== edit.problem.id) edit.problem = null
}

const moves = () => nodesTo(startId()).filter(drills.color).length

async function moveStart(step) {
  const start = tree().get(startId())
  if (start.children.length > 0) {
    const answer = await ui.messageBox({message: 'Move the start?\n\nThe solution you entered belongs to this position and will be removed.', buttons: ['Move the start', 'Cancel'], cancelId: 1})
    if (answer !== 0 || !edit) return
  }
  const next = step > 0 && edit.line[edit.at + 1]
  if (step > 0) {
    change((draft) => {
      for (const child of start.children) draft.removeNode(child.id)
      const id = draft.appendNode(start.id, drills.onTheWay(next.data))
      edit.path.push(id)
      return id
    })
  } else {
    const parent = edit.path[edit.path.length - 2]
    change((draft) => void draft.removeNode(start.id), parent)
    edit.path.pop()
  }
  edit.at += step
  sabaki().clearHistory() // Undo would bring back the old start
  if (!edit.sideChosen) edit.side = toMove()
  check()
  draw()
}

// The place in the source that a node of the solution corresponds to, or null.
function sourceOf(id) {
  let place = edit.line[edit.at]
  const after = nodesTo(id).slice(edit.path.length)
  for (const {data} of after) {
    place = place && place.children.find((child) => ['B', 'W'].every((name) => (child.data[name] || [])[0] === (data[name] || [])[0]))
  }
  return place || null
}

const lengthOf = (node) => 1 + Math.max(0, ...node.children.map(lengthOf))

// Moves of the game that aren't in the solution yet. The game goes on for long, so
// its moves are taken one by one, but a variation as a whole.
function offers(node) {
  const place = sourceOf(node.id)
  if (!place) return []
  return place.children
    .filter((child) => drills.color(child) && !node.children.some((x) => ['B', 'W'].every((name) => (x.data[name] || [])[0] === (child.data[name] || [])[0])))
    .map((child) => ({child, whole: !edit.main.has(child.id)}))
}

// Playing elsewhere is a pass. Not Sabaki's own: two of those end the game.
function tenuki() {
  const color = sabaki().getPlayer(here().id) > 0 ? 'B' : 'W'
  change((draft) => draft.appendNode(here().id, {[color]: ['']}))
}

function take({child, whole}) {
  change((draft) => {
    const add = (parent, node) => {
      const id = draft.appendNode(parent, drills.inSolution(node.data))
      if (whole) node.children.forEach((x) => add(id, x))
      return id
    }
    return add(here().id, child)
  })
}

const guard = (f) => async (...args) => {
  try {
    await f(...args)
  } catch (err) {
    console.error(err)
    await ui.messageBox({message: `That didn't work.\n\n${err && err.message}`})
  }
}

class Panel extends Component {
  button(text, onClick, props = {}) {
    // Keys belong to the board, so a clicked button doesn't keep the focus.
    return h('button', {type: 'button', ...props, onClick: (evt) => (evt.currentTarget.blur(), guard(onClick)())}, text)
  }

  set(values) {
    Object.assign(edit, values)
    draw()
  }

  // The move on the board: what it means in the solution.
  move(node, parent, refutation) {
    const mine = drills.color(node) === edit.side
    const mark = drills.mark(node)
    const others = parent.children.some((x) => x.id !== node.id && drills.color(x) === edit.side && drills.mark(x) !== 'wrong')
    return h('div', {class: 'task'},
      h('div', {class: 'line'},
        h('h2', {}, `${mine ? 'Your move' : 'The opponent’s move'} ${drills.name(node, size())}`),
        this.button('Remove', () => sabaki().removeNode(node.id, {suppressConfirmation: true}))),
      refutation
        ? h('p', {class: 'quiet'}, 'Part of the refutation of a wrong move. It is shown after the mistake.')
        : mine
          ? h('div', {class: 'choices', role: 'radiogroup', 'aria-label': 'This move is'}, MARKS.map(([value, text]) =>
              this.button(text, () => apply(drills.setMark(parent, node, edit.side, value)), {
                key: value, role: 'radio', 'aria-checked': mark === value, class: value,
                disabled: value === 'also' && mark === 'solution' && !others,
                title: value === 'also' && mark === 'solution' && !others ? 'Add another solution first' : '',
              })))
          : h('label', {}, h('input', {
              type: 'checkbox', checked: !!node.data.HO,
              onChange: (evt) => {
                evt.target.blur()
                apply([[node.id, 'HO', evt.target.checked ? ['1'] : null]])
              },
            }), 'I must know the answer to this'),
      h('label', {class: 'field'}, mark === 'wrong' ? 'Why it is wrong (optional)' : 'Note on this move (optional)',
        h('textarea', {
          rows: 2, value: (node.data.C || [''])[0],
          onInput: (evt) => apply([[node.id, 'C', evt.target.value ? [evt.target.value] : null]]),
        })),
      mine && mark === 'wrong' && node.children.length === 0 && h('p', {class: 'quiet'}, 'You can play how the opponent punishes it.'))
  }

  solution() {
    const node = here()
    const way = nodesTo(node.id)
    const place = way.findIndex(({id}) => id === startId())
    if (place < 0) {
      return h(Fragment, {},
        h('p', {class: 'quiet'}, 'The board shows a position before the start. Moves played here are not part of the drill.'),
        this.button('Go to the start', () => goTo(startId()), {class: 'main'}))
    }
    const atStart = node.id === startId()
    const refutation = way.slice(place + 1, -1).some((x) => drills.color(x) === edit.side && drills.mark(x) === 'wrong')
    const next = sabaki().getPlayer(node.id) > 0 ? 'B' : 'W'
    const mine = next === edit.side
    const found = offers(node)
    return h(Fragment, {},
      !atStart && this.move(node, way[way.length - 2], refutation),
      edit.problem && h('p', {class: 'bad', role: 'alert'}, edit.problem.text),
      h('p', {class: 'quiet'}, mine
        ? atStart && node.children.length === 0 ? 'Play the solution on the board: your moves and the opponent’s replies.' : 'Your turn. Every move you play here is added.'
        : atStart ? 'The opponent plays first here: play their move, then your answer.' : 'The opponent’s turn. Several replies are possible.'),
      node.children.length > 0 && h('ul', {}, node.children.map((child) => h('li', {key: child.id},
        this.button([
          h('span', {class: 'move'}, drills.color(child) ? drills.name(child, size()) : '?'),
          h('span', {class: `phase ${drills.mark(child) || ''}`}, (MARKS.find(([value]) => value === drills.mark(child)) || [])[1] || (child.data.HO ? 'must know' : '')),
          h('span', {class: 'quiet'}, count(lengthOf(child), 'move')),
        ], () => goTo(child.id))))),
      h('div', {class: 'buttons'}, this.button('Tenuki', tenuki, {
        title: mine ? 'You play elsewhere' : 'The opponent plays elsewhere',
      })),
      found.length > 0 && h('div', {class: 'buttons'}, h('span', {class: 'quiet'}, 'From the game:'),
        found.map((offer) => this.button(drills.name(offer.child, size()) + (offer.whole && lengthOf(offer.child) > 1 ? ` + ${lengthOf(offer.child) - 1}` : ''),
          () => take(offer), {key: offer.child.id, title: offer.whole ? 'Adds this variation' : 'Adds the next move of the game'}))),
      !atStart && h('div', {class: 'buttons'},
        this.button('◂ One move back', () => goTo(node.parentId)),
        this.button('To the start', () => goTo(startId()))))
  }

  render() {
    if (!edit) return null
    const {side, text, tag, newTag, note, rotate, rotateChosen, tags, record, game, line, at} = edit
    const number = moves()
    const words = h(Fragment, {},
      h('label', {class: 'field'}, 'I play',
        h('select', {
          value: side,
          onChange: (evt) => {
            evt.target.blur()
            this.set({side: evt.target.value, sideChosen: true})
            check()
          },
        }, ['B', 'W'].map((x) => h('option', {key: x, value: x, selected: x === side}, NAMES[x] + (x === toMove() ? '' : ' (the opponent plays first)'))))),
      h('label', {class: 'field'}, 'Text', h('textarea', {
        rows: 2, value: text, placeholder: `${NAMES[side]} to play`, onInput: (evt) => this.set({text: evt.target.value}),
      })),
      h('label', {class: 'field'}, 'Tag', h('select', {
        'aria-label': 'Tag',
        value: tag,
        onChange: (evt) => {
          const {value} = evt.target
          evt.target.blur()
          this.set({tag: value, ...(rotateChosen ? {} : {rotate: value === 'tsumego'})})
        },
      }, [['', 'no tag'], ...tags.map((x) => [x, x]), [NEW_TAG, 'new tag…']].map(([value, name]) => h('option', {key: value, value, selected: value === tag}, name)))),
      tag === NEW_TAG && h('label', {class: 'field'}, 'New tag', h('input', {type: 'text', value: newTag, onInput: (evt) => this.set({newTag: evt.target.value})})))
    return h(Fragment, {},
      h('div', {class: 'line head'}, h('h1', {}, record ? 'Edit drill' : 'New drill'),
        this.button('×', cancel, {'aria-label': 'Cancel', class: 'plain'})),
      game && h('p', {class: 'quiet'}, game.title),
      h('div', {class: 'line start'},
        h('span', {}, number ? `Starts after move ${number}` : 'Starts before the first move'),
        this.button('◂', () => moveStart(-1), {'aria-label': 'Start one move earlier', title: 'Start one move earlier', disabled: at === 0}),
        this.button('▸', () => moveStart(1), {'aria-label': 'Start one move later', title: 'Start one move later', disabled: at >= line.length - 1})),
      // On a phone little fits below the board, so what belongs to it comes first.
      !ui.phone && words,
      h('h2', {class: 'part'}, 'Solution'),
      this.solution(),
      ui.phone && h('h2', {class: 'part'}, 'The question'),
      ui.phone && words,
      h('h2', {class: 'part'}, 'Afterwards'),
      h('label', {class: 'field'}, 'Explanation, shown at the end (optional)', h('textarea', {
        rows: 3, value: note, onInput: (evt) => this.set({note: evt.target.value}),
      })),
      h('label', {}, h('input', {
        type: 'checkbox', checked: rotate,
        onChange: (evt) => {
          evt.target.blur()
          this.set({rotate: evt.target.checked, rotateChosen: true})
        },
      }), 'Turn and mirror the position'),
      h('div', {class: 'buttons final'}, this.button('Save drill', save, {class: 'main'}), this.button('Try it', tryIt), this.button('Cancel', cancel)))
  }
}

const LABEL = 'Create Drill from This Position…'

// For a right click on the board: the position shown and, on an older stone, the
// position when it had just been played.
function entries(vertex) {
  if (typeof vertex === 'string') return []
  const shown = sabaki().state.treePosition
  const create = (id) => () => guard(exports.create)(id)
  const list = [{label: LABEL, action: create(shown)}]
  if (sabaki().inferredState.board.get(vertex)) {
    const way = nodesTo(shown).filter(drills.color)
    const at = way.map((node) => scores.vertex(node, size()).join()).lastIndexOf(vertex.join())
    if (at >= 0 && way[at].id !== shown) list.push({label: `Create Drill from Move ${at + 1}…`, action: create(way[at].id)})
  }
  return list
}

exports.setup = () => {
  const app = sabaki()
  const menu = app.getNodeMenuTemplate.bind(app)
  app.getNodeMenuTemplate = (treePosition) =>
    edit ? menu(treePosition) : [...menu(treePosition), {label: LABEL, click: () => guard(exports.create)(treePosition)}]
  // On the board, below whatever Sabaki shows there
  const click = app.clickVertex.bind(app)
  app.clickVertex = (vertex, evt = {}) => {
    if (edit || evt.button !== 2 || app.state.mode !== 'play') return click(vertex, evt)
    return ui.withEntries(entries(vertex), () => click(vertex, evt), evt)
  }
  // Before another game comes onto the board.
  const ask = app.askForSave
  app.askForSave = async (...args) => (edit && !(await cancel()) ? false : ask(...args))

  let queued = false
  app.on('change', ({change}) => {
    if (!edit || queued || !('treePosition' in change || 'gameTrees' in change)) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (!edit) return
      check()
      draw()
    })
  })
  // Keys typed into the panel aren't meant for the board.
  panel.addEventListener('keydown', (evt) => /^(INPUT|TEXTAREA|SELECT)$/.test(evt.target.tagName) && evt.stopPropagation())
}
exports.createHere = () => guard(exports.create)(sabaki().state.treePosition)
