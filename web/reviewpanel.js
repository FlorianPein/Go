// The review's screen: a panel beside the board with the report and the biggest
// mistakes, dots on the stones, and going through the mistakes one by one.
const {h, render, Component, Fragment} = require('preact')
const {transformVertex} = require('../sabaki/src/modules/gobantransformer.js')
const katago = require('./katago')
const library = require('./library')
const recorder = require('./recorder')
const reviews = require('./review')
const live = require('./live')
const scores = require('./scores')
const ui = require('./ui')

const sabaki = () => window.__sabaki
const panel = ui.el('aside', {id: 'web-review', hidden: true})
const dots = ui.el('style')
const NAMES = {B: 'Black', W: 'White'}
const points = (x) => (x < 9.95 ? x.toFixed(1) : `${Math.round(x)}`)
const tree = () => sabaki().inferredState.gameTree
const nodes = () => scores.moveNodes(tree().root)

let review = null
let showDots = localStorage.getItem('go-study:dots') !== 'off'
// The mistake being worked on: {turn, node: where the board is, done, tries, checking, note}
let task = null
let view = null
let suspended = null // while a drill is made: {open: whether to come back, missed}

const draw = () => view && view.setState({})

// ---- On the board

// Which stone was played with which move, up to the position shown.
function drawDots() {
  const app = sabaki()
  const {treePosition, boardTransformation} = app.state
  const {board} = app.inferredState
  let css = ''
  if (review && showDots && !panel.hidden) {
    const line = nodes()
    // Off the main line, dots stay on the moves before the variation.
    const path = new Set([...tree().listNodesVertically(treePosition, -1, {})].map((node) => node.id))
    const last = new Map()
    line.forEach((node, i) => path.has(node.id) && last.set(scores.vertex(node, [board.width, board.height]).join(), i + 1))
    for (const [key, turn] of last) {
      const vertex = key.split(',').map(Number)
      const lost = turn <= review.moves.length && review.moves[turn - 1] === scores.moves(tree().root)[turn - 1] ? scores.lost(review, turn) : null
      const sign = review.moves[turn - 1] && review.moves[turn - 1][0] === 'B' ? 1 : -1
      if (lost == null || vertex[0] < 0 || board.get(vertex) !== sign) continue
      const [x, y] = transformVertex(vertex, boardTransformation, board.width, board.height)
      css += `#goban .shudan-vertex[data-x="${x}"][data-y="${y}"] .shudan-stone::after{background:${scores.classOf(lost).color}}\n`
    }
    if (css) css += '#goban .shudan-stone::after{content:"";position:absolute;left:50%;top:50%;width:26%;height:26%;margin:-13% 0 0 -13%;border-radius:50%;z-index:3;pointer-events:none}\n'
  }
  if (dots.textContent !== css) dots.textContent = css
}

// Shows what KataGo found in a position, the way Sabaki shows live analysis.
function showAnalysis() {
  const app = sabaki()
  if (panel.hidden || !review || app.state.analyzingEngineSyncerId) return
  const {treePosition} = app.state
  const hide = task && !task.done
  const turn = treePosition === tree().root.id ? 0 : nodes().findIndex((node) => node.id === treePosition) + 1
  const known = turn > 0 || treePosition === tree().root.id
  const position = !hide && known && turn <= review.moves.length && review.positions[turn]
  const sign = app.getPlayer(treePosition)
  const analysis = position
    ? {
        sign,
        winrate: sign > 0 ? position.winrate : 100 - position.winrate,
        scoreLead: sign * position.lead,
        variations: position.best.filter(({move}) => move[0] >= 0).map(({move, lead, winrate, visits, line}) => ({
          vertex: move, visits,
          winrate: Math.max(0.1, sign > 0 ? winrate : 100 - winrate),
          scoreLead: sign * lead,
          moves: line.slice(0, (line.findIndex(([x]) => x < 0) + 1 || line.length + 1) - 1),
        })),
      }
    : null
  if (analysis && analysis.variations.length === 0) return
  app.setState({analysis, analysisTreePosition: analysis ? treePosition : null})
}

const goTo = (id) => sabaki().setCurrentTreePosition(tree(), id)
const before = (turn) => (turn === 1 ? tree().root.id : nodes()[turn - 2].id)

let restore = null // what Sabaki showed before a task
function endTask() {
  task = null
  if (restore) sabaki().setState({...restore, playVariation: null})
  restore = null
}

function work(turn) {
  if (!review || !reviews.fits(review, tree().root)) return
  endTask()
  const {showNextMoves, showSiblings} = sabaki().state
  restore = {showNextMoves, showSiblings}
  task = {turn, node: before(turn), done: false, tries: [], checking: false, note: ''}
  // The stone that was played, and lines added earlier, would give it away.
  sabaki().setState({showNextMoves: false, showSiblings: false, mode: 'play', playVariation: null})
  goTo(task.node)
  update()
}

function answer() {
  task.done = true
  sabaki().setState({...restore, analysisValueType: 'relative'})
  update()
}

// A click on the board while a better move is asked for.
async function attempt(vertex) {
  const mine = task
  const {turn} = mine
  const color = review.moves[turn - 1][0]
  if (mine.checking || sabaki().inferredState.board.get(vertex) !== 0) return
  const name = scores.toGtp(vertex, sabaki().inferredState.board.height)
  if (mine.tries.some((x) => x.name === name)) return
  const played = scores.vertex(nodes()[turn - 1])
  const same = played[0] === vertex[0] && played[1] === vertex[1]
  let lost = same ? scores.lost(review, turn) : scores.lostBy(review.positions[turn - 1], vertex, color)
  mine.note = ''
  if (lost == null) {
    mine.checking = name
    draw()
    try {
      lost = await reviews.check(review, tree().root, turn, vertex)
    } catch (err) {
      mine.note = /illegal/i.test(err.message) ? `${name} isn’t allowed here.` : err.stopped ? '' : `Couldn’t check ${name}: ${err.message}`
    }
    mine.checking = false
    if (task !== mine) return
  }
  if (lost != null) mine.tries.push({name, lost, same})
  if (lost != null && lost <= 1 && !same) answer()
  else draw()
}

function replay(first, line) {
  const color = review.moves[task.turn - 1][0]
  const moves = first ? [first, ...line] : line
  const end = moves.findIndex(([x]) => x < 0)
  goTo(task.node)
  sabaki().setState({playVariation: {sign: color === 'B' ? 1 : -1, moves: end < 0 ? moves : moves.slice(0, end), sibling: false}})
}

// Puts KataGo's best sequence into the game as a variation.
function addLine() {
  const {turn} = task
  const [best] = review.positions[turn - 1].best
  const color = review.moves[turn - 1][0]
  const parent = task.node
  sabaki().setCurrentTreePosition(
    tree().mutate((draft) => {
      let id = parent
      best.line.forEach((vertex, i) => {
        const next = i % 2 === 0 ? color : color === 'B' ? 'W' : 'B'
        const data = {[next]: [scores.sgfVertex(vertex)]}
        const comment = `KataGo's move. The move in the game lost ${points(scores.lost(review, turn))} points.`
        id = draft.appendNode(id, i === 0 ? {...data, C: [comment]} : data)
      })
    }), parent)
  task.added = true
  draw()
}

async function toggleDrill(turn) {
  review.drills = review.drills.includes(turn) ? review.drills.filter((x) => x !== turn) : [...review.drills, turn].sort((a, b) => a - b)
  draw()
  await reviews.save(review)
}

// KataGo's scores go into the game, for Sabaki's graph.
function writeScores() {
  const app = sabaki()
  const line = [tree().root, ...nodes()]
  const missing = review.positions.map((x, i) => [line[i], x])
    .filter(([node, x]) => node && x && (node.data.SBKS || [])[0] !== `${x.lead}`)
  if (missing.length === 0) return
  app.setCurrentTreePosition(
    tree().mutate((draft) => {
      for (const [node, {lead, winrate}] of missing) {
        draft.updateProperty(node.id, 'SBKV', [`${winrate}`])
        draft.updateProperty(node.id, 'SBKS', [`${lead}`])
      }
    }), app.state.treePosition)
}

function update() {
  drawDots()
  showAnalysis()
  draw()
}

// ---- The panel

function show(on = true) {
  if (on && suspended) return
  if (!panel.isConnected) {
    document.documentElement.append(panel)
    document.head.append(dots)
    render(h(Panel, {ref: (x) => (view = x)}), panel)
  }
  if (panel.hidden === !on) return
  panel.hidden = !on
  if (on) {
    live.pause('review')
    sabaki().setState({analysisValueType: 'relative'})
  } else {
    endTask()
    if (!reviews.job()) katago.stop()
    sabaki().setState({analysis: null, analysisTreePosition: null, analysisValueType: window.sabaki.setting.get('board.analysis_value_type')})
    live.resume('review')
  }
  window.dispatchEvent(new Event('resize'))
  update()
}

const guard = (f) => async (...args) => {
  try {
    await f(...args)
  } catch (err) {
    if (err.stopped) return
    console.error(err)
    await ui.messageBox({message: `That didn't work.\n\n${err && err.message}`})
  }
}

// Remembers what you are called, to know which side is yours.
const myNames = () => JSON.parse(localStorage.getItem('go-study:my-names') || '[]')
const start = guard(async (add) => {
  if (suspended) return ui.messageBox({message: 'Save or cancel the drill first.'})
  if (reviews.job()) return show()
  if (recorder.active()) return ui.messageBox({message: 'Finish the recording first.'})
  if (scores.moveNodes(tree().root).length === 0) return ui.messageBox({message: 'There are no moves to review.'})
  if (!library.current()) await add()
  const game = library.current()
  if (!game) return
  const names = myNames()
  const [black, white] = [game.black, game.white].map((name) => !!name && names.includes(name.toLowerCase()))
  const {DEPTHS} = reviews
  const values = await ui.form('Review this game', [
    [{name: 'me', label: 'You played', value: black === white ? 'both' : black ? 'B' : 'W', options: [
      ['B', `Black${game.black ? `: ${game.black}` : ''}`], ['W', `White${game.white ? `: ${game.white}` : ''}`], ['both', 'neither, or show both sides'],
    ]}],
    [{name: 'depth', label: 'How long', value: localStorage.getItem('go-study:depth') || 'normal',
      options: Object.entries(DEPTHS).map(([key, {name, first, second}]) => [key, `${name}: ${first} positions per move, ${second} at mistakes`])}],
  ], 'Start')
  if (!values) return
  localStorage.setItem('go-study:depth', values.depth)
  const name = {B: game.black, W: game.white}[values.me]
  if (name && !names.includes(name.toLowerCase())) localStorage.setItem('go-study:my-names', JSON.stringify([...names, name.toLowerCase()]))
  if (library.current() !== game) return
  show()
  await reviews.run({id: game.id, title: `${game.black || 'Black'} – ${game.white || 'White'}`, root: tree().root, ...values})
})

class Panel extends Component {
  button(text, onClick, props = {}) {
    // Keys belong to the board, so a clicked button doesn't keep the focus.
    return h('button', {type: 'button', ...props, onClick: (evt) => (evt.currentTarget.blur(), onClick())}, text)
  }

  progress(job) {
    const part = Math.min(1, job.done / job.total)
    const seconds = (Date.now() - job.started) / 1000
    const left = part > 0.03 ? (seconds / part) * (1 - part) : null
    return h('div', {class: 'progress'},
      h('p', {}, `Reviewing ${job.title}`),
      h('progress', {max: 1, value: part, 'aria-label': 'Progress'}),
      h('p', {class: 'quiet'}, left == null ? 'Starting…' : left < 60 ? `About ${Math.max(5, Math.ceil(left / 5) * 5)} seconds left` : `About ${Math.round(left / 60)} min left`),
      h('p', {class: 'quiet'}, 'You can go on using the board meanwhile.'),
      this.button('Cancel', reviews.cancel))
  }

  report() {
    const report = scores.report(review, scores.size(tree().root))
    const value = (x) => (x == null ? '–' : x.toFixed(1))
    return h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Points lost per move'), h('th', {}, 'Black'), h('th', {}, 'White'))),
      h('tbody', {},
        report.phases.map((name, i) => h('tr', {key: name}, h('td', {}, name), h('td', {}, value(report.B.phases[i])), h('td', {}, value(report.W.phases[i])))),
        h('tr', {class: 'total'}, h('td', {}, 'Whole game'), h('td', {}, value(report.B.all)), h('td', {}, value(report.W.all)))),
      h('thead', {}, h('tr', {}, h('th', {}, 'Moves that lost …'), h('th'), h('th'))),
      h('tbody', {}, scores.CLASSES.map(({name, color}, i) =>
        h('tr', {key: name}, h('td', {}, h('i', {style: {background: color}}), name), h('td', {}, report.B.classes[i]), h('td', {}, report.W.classes[i])))))
  }

  mistakes() {
    const list = scores.mistakes(review, review.me)
    const size = scores.size(tree().root)
    return h(Fragment, {},
      h('div', {class: 'line'},
        h('h2', {}, 'Biggest mistakes'),
        h('select', {
          'aria-label': 'Whose mistakes', value: review.me,
          onChange: (evt) => {
            review.me = evt.target.value
            evt.target.blur()
            endTask()
            update()
            reviews.save(review)
          },
        }, [['B', 'Black'], ['W', 'White'], ['both', 'both']].map(([value, text]) => h('option', {value, key: value, selected: value === review.me}, text)))),
      list.length === 0
        ? h('p', {class: 'quiet'}, 'No move lost 1.5 points or more.')
        : h('ol', {}, list.map(({turn, lost}) =>
            h('li', {key: turn}, this.button([
              h('i', {style: {background: scores.classOf(lost).color}}),
              h('span', {class: 'move'}, `Move ${turn}`),
              h('span', {class: 'phase'}, scores.phase(turn, size)),
              review.drills.includes(turn) && h('span', {title: 'Kept for drills'}, '★'),
              h('b', {}, `−${points(lost)}`),
            ], () => work(turn), {class: task && task.turn === turn ? 'current' : ''})))))
  }

  task() {
    const {turn, done, tries, checking, note} = task
    const list = scores.mistakes(review, review.me)
    const at = list.findIndex((x) => x.turn === turn)
    const color = review.moves[turn - 1][0]
    const height = scores.size(tree().root)[1]
    const played = scores.toGtp(scores.vertex(nodes()[turn - 1], scores.size(tree().root)), height)
    const lost = scores.lost(review, turn)
    const position = review.positions[turn - 1]
    const best = position.best[0]
    const reply = review.positions[turn].best[0]
    const good = tries.find((x) => x.lost <= 1 && !x.same)
    const next = list[at + 1]
    return h('div', {class: 'task'},
      h('div', {class: 'line'}, h('h2', {}, `Move ${turn}`), h('span', {class: 'quiet'}, `${NAMES[color]} to play`),
        this.button('×', () => (endTask(), update()), {'aria-label': 'Close this mistake', class: 'plain'})),
      !done && h('p', {}, `${played} was played and lost ${points(lost)} points. Find a better move: click it on the board.`),
      tries.map((x) => h('p', {key: x.name, class: x.lost <= 1 ? 'good' : 'bad'},
        x.same ? `${x.name} is the move from the game.`
          : x.lost <= 1 ? `${x.name}: ${x.lost < 0.3 ? 'very good' : `good, it loses only ${points(x.lost)}`}.`
          : `${x.name} loses ${points(x.lost)}${x.lost < lost / 2 ? ', better than in the game' : ''}.`)),
      checking && h('p', {class: 'quiet'}, `KataGo looks at ${checking}…`),
      note && h('p', {class: 'bad'}, note),
      done && h('p', {}, `KataGo’s move is `, h('b', {}, scores.toGtp(best.move, height)),
        `. ${played} in the game lost ${points(lost)} points.`, good ? '' : ' The numbers on the board are points lost against the best move.'),
      h('div', {class: 'buttons'},
        !done && this.button('Show the answer', answer),
        done && this.button('Best sequence', () => replay(null, best.line)),
        done && reply && this.button('After the game move', () => replay(scores.vertex(nodes()[turn - 1]), reply.line)),
        done && this.button(task.added ? 'Added to the game' : 'Add sequence to the game', addLine, {disabled: task.added}),
        done && this.button(review.drills.includes(turn) ? '★ Kept for drills' : '☆ Keep for drills', () => toggleDrill(turn), {'aria-pressed': review.drills.includes(turn)}),
        next ? this.button('Next mistake', () => work(next.turn), {class: done ? 'main' : ''})
          : done && this.button('Done', () => (endTask(), update()), {class: 'main'})))
  }

  render() {
    const job = reviews.job()
    const here = library.current()
    const fits = review && reviews.fits(review, tree().root)
    return h(Fragment, {},
      h('div', {class: 'line head'}, h('h1', {}, 'Review'), this.button('×', () => show(false), {'aria-label': 'Close the review', class: 'plain'})),
      job && this.progress(job),
      review && !fits && h('p', {class: 'bad'}, 'The moves of this game were changed after the review. Review it again to go through the mistakes.'),
      review && fits && task && this.task(),
      review && fits && this.mistakes(),
      review && this.report(),
      review && h('label', {}, h('input', {
        type: 'checkbox', checked: showDots,
        onChange: (evt) => {
          showDots = evt.target.checked
          evt.target.blur()
          localStorage.setItem('go-study:dots', showDots ? 'on' : 'off')
          update()
        },
      }), 'Colours on the stones'),
      !job && this.button(review ? 'Review again…' : 'Review this game…', () => start(this.props.add), {class: review ? '' : 'main'}),
      !review && !job && h('p', {class: 'quiet'}, here ? 'This game has not been reviewed yet.' : ''))
  }
}

let load = null

// While something else is on the board, the review stays away from it.
exports.suspend = () => {
  suspended = {open: !panel.hidden, missed: false}
  show(false)
}
exports.resume = () => {
  const {open, missed} = suspended
  suspended = null
  if (open || missed) load().catch(console.error)
}

exports.setup = (addToLibrary) => {
  Panel.defaultProps = {add: addToLibrary}
  const app = sabaki()
  const click = app.clickVertex.bind(app)
  app.clickVertex = (vertex, evt = {}) => {
    if (task && !task.done && !(evt.button > 0) && !evt.shiftKey && !recorder.correcting() && app.state.treePosition === task.node) return attempt(vertex)
    return click(vertex, evt)
  }

  load = async () => {
    if (suspended) return (suspended.missed = true)
    const game = library.current()
    endTask()
    review = null
    const found = game && game.reviewed ? await reviews.load(game.id) : null
    if (library.current() !== game) return
    review = found || null
    if (review && !recorder.active()) {
      writeScores()
      show()
    } else if (!panel.hidden && !(reviews.job() && game && reviews.job().id === game.id)) show(false)
    update()
  }
  library.events.on('open', () => load().catch(console.error))

  let queued = false
  app.on('change', ({change}) => {
    if (panel.hidden || queued || !('treePosition' in change || 'gameTrees' in change || 'boardTransformation' in change || 'analyzingEngineSyncerId' in change)) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (task && app.state.treePosition !== task.node) endTask()
      update()
    })
  })

  reviews.events.on('progress', () => !panel.hidden && draw())
  reviews.events.on('end', draw)
  reviews.events.on('done', (result) => {
    if (!library.current() || library.current().id !== result.id) return
    if (suspended) return (suspended.missed = true)
    endTask()
    review = result
    writeScores()
    show()
    update()
  })
}
exports.start = start
exports.toggle = () => show(panel.hidden)
