// Doing drills: a screen with its own board, so that neither the game nor KataGo's
// hints are in the way. The order and the days are in schedule.js, the moves in drills.js.
const {h, render, Component, Fragment} = require('preact')
const {BoundedGoban} = require('@sabaki/shudan')
const {stringifyVertex, parseVertex, parseCompressedVertices} = require('@sabaki/sgf')
const {sgf: sgfFormat} = require('../sabaki/src/modules/fileformats/index.js')
const turning = require('../sabaki/src/modules/gobantransformer.js')
const sound = require('../sabaki/src/modules/sound.js')
const drills = require('./drills')
const katago = require('./katago')
const live = require('./live')
const schedule = require('./schedule')
const scores = require('./scores')
const ui = require('./ui')

const NAMES = {B: 'Black', W: 'White'}
const MARKS = {solution: ['Solution', 'good'], also: ['Also correct', 'interesting'], wrong: ['Wrong', 'bad']}
const TURNS = ['', 'r', 'rr', 'rrr', 'f', 'rf', 'rrf', 'rrrf']
const LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'
const SIGNS = {TR: 'triangle', SQ: 'square', CR: 'circle', MA: 'cross'}
const PAUSE = 600 // ms before the opponent answers
const VISITS = 300
const SMALLEST = 9 // lines shown on a phone at least
const ALL = null
const EVERY = '\n' // ALL in the list of tags

// On a phone only the part of the board that matters is shown: every stone, move and
// sign of the drill and two lines around them. Not taller than wide, for the panel below.
function cropped(path) {
  const {board: {signMap, width, height}} = drills.position(path)
  const places = signMap.flatMap((row, y) => row.flatMap((sign, x) => (sign ? [[x, y]] : [])))
  const walk = ({data, children}) => {
    for (const name of ['B', 'W']) if (data[name]) places.push(parseVertex(data[name][0]))
    for (const name of [...Object.keys(SIGNS), 'AB', 'AW']) places.push(...(data[name] || []).flatMap(parseCompressedVertices))
    for (const text of data.LB || []) places.push(parseVertex(text.split(':')[0]))
    children.forEach(walk)
  }
  walk(last(path))
  const on = places.filter(([x, y]) => x >= 0 && y >= 0 && x < width && y < height)
  if (!on.length) return null
  return [[0, width], [1, height]].map(([axis, size]) => {
    const from = Math.min(...on.map((v) => v[axis])) - 2
    const to = Math.max(...on.map((v) => v[axis])) + 2
    return grow(from <= 2 ? 0 : from, to >= size - 3 ? size - 1 : to, SMALLEST, size)
  })
}
// Makes a range at least `wanted` long, away from the edge it touches.
function grow(from, to, wanted, size) {
  wanted = Math.min(wanted, size)
  while (to - from + 1 < wanted) {
    if (to < size - 1) to++
    if (from > 0 && to - from + 1 < wanted) from--
  }
  return [from, to]
}

const setting = (name) => window.sabaki.setting.get(name)
const other = (side) => (side === 'B' ? 'W' : 'B')
const last = (list) => list[list.length - 1]
const guard = (f) => async (...args) => {
  try {
    return await f(...args)
  } catch (err) {
    console.error(err)
    await ui.messageBox({message: `That didn't work.\n\n${err && err.message}`})
  }
}

const screen = ui.el('section', {id: 'web-practice', hidden: true, tabIndex: -1})
let view = null
let whenClosed = null

function open(done) {
  if (!screen.isConnected) {
    document.documentElement.append(screen)
    render(h(Practice, {ref: (x) => (view = x)}), screen)
  }
  whenClosed = done || null
  screen.hidden = false
  screen.focus()
  live.pause('practice')
}
const hide = () => {
  screen.hidden = true
  view.stop()
  live.resume('practice')
}
const close = () => {
  hide()
  const done = whenClosed
  whenClosed = null
  if (done) done()
}

// All drills that are due, or those of one tag.
exports.start = guard(async (tag = ALL, done) => {
  open(done)
  await view.begin(tag)
})
// One drill, without any effect on its day. `draft`: it is still being made.
exports.tryOut = guard(async (drill, {draft = false, done} = {}) => {
  open(done)
  view.show(drill, {trying: true, draft})
})

class Practice extends Component {
  constructor() {
    super()
    // drill: the one shown, or null; root, start: its moves; path: the nodes on the board
    // phase: 'wait' for the opponent, 'play', 'wrong', 'unknown' (not in the solution), 'done'
    // failed: a wrong move was played or the solution shown; asked: keys of the replies played
    // back: the path before a move that didn't fit; judged: what KataGo says about it
    this.state = {loaded: false, list: [], progress: new Map(), tag: ALL, answered: 0, more: 0, drill: null, size: [0, 0], options: false}
    this.recent = []
    this.timer = null
    this.showing = 0 // counts up, so that late answers of KataGo are left out
  }

  componentDidMount() {
    this.observer = new ResizeObserver(([{contentRect: {width, height}}]) => this.setState({size: [Math.floor(width), Math.floor(height)]}))
    this.observer.observe(this.table)
  }

  set = (values) => new Promise((resolve) => this.setState(values, resolve))
  later(f, ms = PAUSE) {
    clearTimeout(this.timer)
    this.timer = setTimeout(f, ms)
  }
  stop() {
    clearTimeout(this.timer)
    this.showing++
  }

  // ---- The session

  async load() {
    const list = (await drills.list()).sort((a, b) => a.created - b.created)
    await this.set({list, progress: await drills.progress(), loaded: true})
  }

  begin = async (tag) => {
    this.stop()
    this.recent = []
    await this.set({tag, answered: 0, more: 0, drill: null, trying: false, draft: false, loaded: false})
    await this.load()
    this.next()
  }

  perDay = () => drills.perDay() + this.state.more

  chosen({list, tag} = this.state) {
    return list.filter((drill) => tag === ALL || drill.tag === tag)
  }

  next() {
    this.stop()
    const drill = schedule.next(this.chosen(), this.state.progress, Date.now(), this.recent, this.perDay())
    if (drill) this.show(drill)
    else this.setState({drill: null})
  }

  // Puts a drill on the board, at its start.
  show(drill, {trying = false, draft = false, failed = false} = {}) {
    this.stop()
    const [{root}] = sgfFormat.parse(drill.sgf)
    const path = drills.path(root, drill.start)
    this.setState({
      drill, trying, draft, root, start: drill.start, path, failed, asked: [], back: null, judged: null, judging: false, phase: 'wait',
      range: ui.phone ? cropped(path) : null,
      turned: drill.rotate ? TURNS[Math.floor(Math.random() * TURNS.length)] : '',
    }, () => this.goOn(path, null))
  }

  grade = guard(async (grade) => {
    const {drill, phase, trying, failed, asked, progress, answered} = this.state
    if (phase !== 'done' || trying || (failed && grade > 2) || this.saving) return
    this.saving = true
    try {
      const before = progress.get(drill.id)
      const replies = {...(before && before.replies)}
      // After a mistake the same replies come again.
      if (!failed) for (const key of asked) replies[key] = (replies[key] || 0) + 1
      const after = {...schedule.answer(before, grade, Date.now()), id: drill.id, replies, ...(drill.uploaded ? {uploaded: true} : {})}
      await drills.saveProgress([after])
      this.recent = [...this.recent, drill.id].slice(-schedule.MIN_GAP)
      await this.set({progress: new Map(progress).set(drill.id, after), answered: answered + 1})
      if (!screen.hidden) this.next()
    } finally {
      this.saving = false
    }
  })

  // ---- The moves

  play(path, sounds = true) {
    if (sounds && setting('sound.enable')) {
      const {board} = drills.position(path.slice(0, -1))
      const vertex = scores.vertex(last(path), scores.size(path[0]))
      if (!board.has(vertex)) sound.playPass()
      else {
        sound.playPachi()
        if (board.analyzeMove(drills.color(last(path)) === 'B' ? 1 : -1, vertex).capturing) sound.playCapture()
      }
    }
    return path
  }

  // After a move of the drill: the opponent answers, it is your turn, or it is done.
  goOn(path, side) {
    const {drill, start} = this.state
    const turn = drills.turn(last(path), drill.side, side)
    if (!turn) return this.setState({path, phase: 'done'})
    if (turn.side === drill.side) return this.setState({path, phase: 'play'})
    this.setState({path, phase: 'wait'})
    this.later(() => {
      const known = this.state.progress.get(drill.id)
      const reply = drills.reply(path, start, turn.moves, known && known.replies)
      this.setState(({asked}) => ({asked: [...asked, drills.replyKey(path, start, reply)]}))
      this.goOn(this.play([...path, reply]), turn.side)
    })
  }

  // Your move: vertex, or [-1, -1] for tenuki.
  move(vertex) {
    const {drill, path, phase} = this.state
    if (phase !== 'play' && phase !== 'done') return
    const {board} = drills.position(path)
    if (phase === 'done') {
      const found = last(path).children.find((node) => `${scores.vertex(node, scores.size(path[0]))}` === `${vertex}`)
      if (found) this.setState({path: this.play([...path, found])})
      return
    }
    if (board.has(vertex)) {
      const {overwrite, suicide, ko} = board.analyzeMove(drill.side === 'B' ? 1 : -1, vertex)
      if (overwrite || suicide || ko) return
    }
    const {moves} = drills.turn(last(path), drill.side, path.length - 1 > drill.start ? drills.color(last(path)) : null)
    const {node, known} = drills.moveAt(moves, drill.side, board.has(vertex) ? stringifyVertex(vertex) : '')
    const now = this.play([...path, node])
    this.showing++
    if (!known) this.setState({path: now, back: path, phase: 'unknown', judged: null, judging: false})
    else if (drills.mark(node) === 'wrong') this.wrong(now, path)
    else this.goOn(now, drill.side)
  }

  // A mistake, and how it is punished.
  wrong(path, back) {
    this.setState({path, back, phase: 'wrong', failed: true})
    const punish = () => {
      const [next] = last(this.state.path).children
      if (!next) return
      this.setState({path: this.play([...this.state.path, next])})
      this.later(punish, PAUSE * 1.5)
    }
    this.later(punish, PAUSE * 1.5)
  }

  again = () => {
    this.stop()
    this.setState({path: this.state.back, back: null, phase: 'play'})
  }

  reveal = () => {
    this.stop()
    this.setState(({path, back}) => ({path: back || path, back: null, phase: 'done', failed: true}))
  }

  ask = guard(async () => {
    const {drill, path, back} = this.state
    const number = ++this.showing
    this.setState({judging: true})
    try {
      const {board} = drills.position(back)
      const game = scores.question(path[0])
      const height = game.boardYSize
      const stones = board.signMap.flatMap((row, y) => row.flatMap((sign, x) => (sign ? [[sign > 0 ? 'B' : 'W', scores.toGtp([x, y], height)]] : [])))
      const leads = []
      await katago.analyse(
        {...game, initialStones: stones, initialPlayer: drill.side, moves: [[drill.side, scores.toGtp(scores.vertex(last(path), [game.boardXSize, height]), height)]]},
        [0, 1], VISITS, (answer) => (leads[answer.turnNumber] = scores.position(answer, height).lead))
      if (number === this.showing) this.setState({judged: Math.max(0, (leads[0] - leads[1]) * (drill.side === 'B' ? 1 : -1))})
    } finally {
      if (number === this.showing) this.setState({judging: false})
    }
  })

  // Puts the move on the board into the solution, for good.
  add = guard(async (mark) => {
    const {drill, root, start, path, back, list, trying} = this.state
    const node = last(path)
    const parent = last(back)
    // The first right answer at a place without one is the solution.
    const first = !parent.children.some((x) => drills.color(x) === drill.side && drills.mark(x) !== 'wrong')
    node.data[mark === 'wrong' ? 'BM' : first ? 'TE' : 'IT'] = ['1']
    parent.children.push(node)
    const changed = {...drill, sgf: drills.toSgf(drills.path(root, start)), changed: Date.now()}
    await drills.save([changed])
    this.showing++
    await this.set({drill: changed, list: list.map((x) => (x.id === drill.id ? changed : x)), trying})
    if (mark === 'wrong') this.wrong(path, back)
    else this.goOn(path, drill.side)
  })

  edit = guard(async () => {
    const editor = require('./drilleditor')
    const {drill, trying, failed} = this.state
    const done = whenClosed
    const back = guard(async () => {
      open(done)
      await this.load()
      const now = this.state.list.find((x) => x.id === drill.id)
      if (now) this.show(now, {trying, failed})
      else this.next()
    })
    if (editor.active()) return ui.messageBox({message: 'Save or cancel the drill you are making first.'})
    hide()
    this.setState({options: false})
    await editor.edit(drill, back)
    if (!editor.active()) await back()
  })

  // Enter does the obvious thing; 1 to 5 are the answers.
  key(key) {
    const {phase, drill, trying} = this.state
    if (/^[1-5]$/.test(key)) this.grade(+key)
    else if (key === 'Enter' && drill) {
      if (phase === 'wrong' || phase === 'unknown') this.again()
      else if (phase === 'done' && trying) close()
    } else return false
    return true
  }

  // ---- The screen

  button(text, onClick, props = {}) {
    // The keys stay with the screen, not with the button.
    return h('button', {type: 'button', ...props, onClick: () => (screen.focus(), onClick())}, text)
  }

  // The cropped part as it is turned, for the board; {} for all of it.
  part() {
    const {path, turned, range} = this.state
    if (!range) return {}
    const [width, height] = scores.size(path[0])
    const [a, b] = [0, 1].map((i) => turning.transformVertex([range[0][i], range[1][i]], turned, width, height))
    const [x, y] = [0, 1].map((i) => [Math.min(a[i], b[i]), Math.max(a[i], b[i])])
    return {rangeX: grow(...x, y[1] - y[0] + 1, turning.transformSize(width, height, turned).width), rangeY: y}
  }

  board() {
    const {drill, path, phase, turned, size: [maxWidth, maxHeight]} = this.state
    if (!drill || !maxWidth) return null
    const {board, last: point} = drills.position(path)
    const {width, height} = board
    const empty = () => board.signMap.map((row) => row.map(() => null))
    const markers = empty()
    const ghosts = empty()
    if (point) markers[point[1]][point[0]] = {type: 'point'}
    // Letters and signs that the notes speak of
    const {data} = last(path)
    const put = ([x, y], marker) => board.has([x, y]) && (markers[y][x] = marker)
    for (const [name, type] of Object.entries(SIGNS)) for (const vertex of (data[name] || []).flatMap(parseCompressedVertices)) put(vertex, {type})
    for (const text of data.LB || []) put(parseVertex(text.split(':')[0]), {type: 'label', label: text.slice(text.indexOf(':') + 1)})
    if (phase === 'done') {
      for (const node of last(path).children) {
        const [x, y] = scores.vertex(node, [width, height])
        const mark = drills.mark(node)
        if (board.has([x, y])) ghosts[y][x] = {sign: drills.color(node) === 'B' ? 1 : -1, type: mark && MARKS[mark][1]}
      }
    }
    const show = (map) => turning.transformMap(map, turned)
    const turnedSize = turning.transformSize(width, height, turned)
    return h(BoundedGoban, {
      maxWidth, maxHeight, ...this.part(),
      signMap: show(board.signMap), markerMap: show(markers), ghostStoneMap: show(ghosts),
      showCoordinates: !ui.phone && setting('view.show_coordinates'),
      ...turning.transformCoords((x) => LETTERS[x], (y) => height - y, turned, width, height),
      fuzzyStonePlacement: setting('view.fuzzy_stone_placement'),
      animateStonePlacement: setting('view.animated_stone_placement'),
      onVertexClick: (evt, vertex) => this.move(turning.transformVertex(vertex, turning.invert(turned), turnedSize.width, turnedSize.height)),
    })
  }

  // The last moves in words, with their notes. A tenuki can't be seen on the board.
  // After a mistake: that move and everything since.
  told() {
    const {drill, path, start, phase, back} = this.state
    const size = scores.size(path[0])
    return (phase === 'wrong' ? path.slice(back.length) : path.slice(start + 1).slice(-2))
      .map((node) => ({
        who: drills.color(node) === drill.side ? 'You' : NAMES[other(drill.side)], node,
        note: (node.data.C || [''])[0], name: drills.name(node, size),
      }))
      .filter(({note, name}) => note || name === 'tenuki')
      .map(({who, note, name}) => h('p', {class: 'note'}, h('b', {}, ui.phone && name !== 'tenuki' ? who : `${who}: ${name}`), note && `\n${note}`))
  }

  question() {
    const {drill, phase, path, start, failed, trying, draft, judged, judging, progress} = this.state
    const size = scores.size(path[0])
    const text = drill.text || `${NAMES[drill.side]} to play`
    const at = path.length - 1
    const children = last(path).children.filter(drills.color)
    const known = progress.get(drill.id)
    if (ui.phone) return this.smallQuestion({text, children, known, at, size})
    return h(Fragment, {},
      h('div', {class: 'line'},
        h('span', {class: 'quiet'}, `You play ${NAMES[drill.side]}`),
        drill.tag && h('span', {class: 'tag'}, drill.tag)),
      h('h2', {class: 'text'}, text),
      h('div', {class: 'task', 'aria-live': 'polite'},
        phase === 'wait' && h('p', {class: 'quiet'}, `${NAMES[other(drill.side)]} answers…`),
        phase === 'play' && h('p', {}, path.slice(start + 1).some((node) => drills.color(node) === drill.side) && h('span', {class: 'good'}, 'Right. '), 'Your move.'),
        phase === 'wrong' && h('p', {class: 'bad'}, 'Wrong.'),
        phase === 'unknown' && h('p', {}, h('b', {}, `${drills.name(last(path), size)} is not in the solution.`), ' It doesn’t count as wrong.'),
        phase === 'done' && h('p', {class: failed ? '' : 'good'}, !failed ? 'Solved.' : children.length ? 'The solution:' : 'The end of the solution.'),
        this.told(),
        this.judgement(),
        (phase === 'wrong' || phase === 'unknown') && h('div', {class: 'buttons'}, this.button('Try again', this.again, {class: 'main'}),
          phase === 'unknown' && judged == null && !judging && this.button('Ask KataGo', this.ask)),
        phase === 'unknown' && !draft && h('div', {class: 'buttons'}, h('span', {class: 'quiet'}, 'Add it to the drill:'),
          this.button('Correct', () => this.add('also')), this.button('Wrong', () => this.add('wrong'))),
        phase === 'done' && children.length > 0 && h('ul', {}, children.map((node) => {
          const mark = drills.mark(node)
          return h('li', {key: node.id}, this.button([
            h('span', {class: 'move'}, drills.name(node, size)),
            h('span', {class: `phase ${mark || ''}`}, mark ? MARKS[mark][0] : NAMES[drills.color(node)]),
          ], () => this.setState({path: this.play([...path, node])})))
        })),
        phase === 'done' && at > start && h('div', {class: 'buttons'},
          this.button('◂ One move back', () => this.setState({path: path.slice(0, -1)})),
          this.button('To the start', () => this.setState({path: path.slice(0, start + 1)})))),
      phase === 'done' && drill.note && h('p', {class: 'note'}, drill.note),
      phase !== 'done' && h('div', {class: 'buttons'},
        this.button('Tenuki', () => this.move([-1, -1]), {disabled: phase !== 'play', title: 'You play elsewhere'}),
        this.button('Show the solution', this.reveal, {title: trying ? '' : 'Counts as not known'})),
      phase === 'done' && !trying && h('div', {class: 'grades'}, schedule.GRADES.slice(0, failed ? 2 : 5).map((name, i) =>
        this.button([h('span', {}, `${i + 1}  ${name}`), h('small', {}, schedule.preview(known, i + 1))], () => this.grade(i + 1), {key: i, class: `grade g${i + 1}`}))),
      phase === 'done' && trying && h('div', {class: 'buttons'}, this.button('Once more', () => this.show(drill, {trying, draft})), this.button('Close', close, {class: 'main'})),
      trying && h('p', {class: 'quiet'}, 'Just trying: this doesn’t change when the drill comes back.'))
  }

  judgement() {
    const {phase, judged, judging} = this.state
    if (phase !== 'unknown') return null
    if (judging) return h('p', {class: 'quiet'}, 'KataGo is looking at it…')
    return judged != null && h('p', {}, judged < 0.5 ? 'KataGo: about as good as its own best move.' : `KataGo: loses about ${judged.toFixed(1)} points against its own best move.`)
  }

  // The same on a phone: what is needed next stays at the bottom, the rest scrolls.
  smallQuestion({text, children, known, at, size}) {
    const {drill, phase, path, start, failed, trying, draft, judged, judging} = this.state
    const mistaken = phase === 'wrong' || phase === 'unknown'
    return h(Fragment, {},
      h('div', {class: 'words', key: drill.id},
        h('h2', {class: 'text'}, text),
        drill.text && !drill.text.startsWith(`${NAMES[drill.side]} to `) && h('p', {class: 'quiet'}, `You play ${NAMES[drill.side]}`),
        h('div', {'aria-live': 'polite'},
          phase === 'wait' && h('p', {class: 'quiet'}, `${NAMES[other(drill.side)]} answers…`),
          phase === 'play' && h('p', {}, path.slice(start + 1).some((node) => drills.color(node) === drill.side) && h('span', {class: 'good'}, 'Right. '), 'Your move.'),
          phase === 'wrong' && h('p', {class: 'bad'}, 'Wrong.'),
          phase === 'unknown' && h('p', {}, h('b', {}, 'This move is not in the solution.'), ' It doesn’t count as wrong.'),
          phase === 'done' && h('p', {class: failed ? '' : 'good'}, !failed ? 'Solved.' : children.length ? 'The solution. Touch a move to play it:' : 'The end of the solution.'),
          this.told(),
          this.judgement()),
        phase === 'done' && children.length > 0 && h('div', {class: 'moves'}, children.map((node) => {
          const mark = drills.mark(node)
          return this.button([drills.name(node, size), ' ', h('span', {class: mark || ''}, mark ? MARKS[mark][0] : '')],
            () => this.setState({path: this.play([...path, node])}), {key: node.id})
        })),
        phase === 'done' && drill.note && h('p', {class: 'note'}, drill.note),
        phase === 'unknown' && !draft && h('div', {class: 'add'}, h('span', {class: 'quiet'}, 'Add it to the drill:'),
          this.button('Correct', () => this.add('also')), this.button('Wrong', () => this.add('wrong'))),
        trying && h('p', {class: 'quiet'}, 'Just trying: this doesn’t change when the drill comes back.')),
      h('div', {class: 'foot'},
        phase === 'done' && at > start && h('div', {class: 'pair'},
          this.button('◂ One move back', () => this.setState({path: path.slice(0, -1)})),
          this.button('To the start', () => this.setState({path: path.slice(0, start + 1)}))),
        phase !== 'done' && h('div', {class: 'pair'},
          mistaken ? this.button('Try again', this.again, {class: 'main'})
            : this.button('Tenuki', () => this.move([-1, -1]), {disabled: phase !== 'play'}),
          phase === 'unknown' && judged == null && !judging && this.button('Ask KataGo', this.ask),
          this.button(phase === 'unknown' ? 'Solution' : 'Show the solution', this.reveal, {'aria-label': 'Show the solution'})),
        phase === 'done' && !trying && h('div', {class: 'grades'}, schedule.GRADES.slice(0, failed ? 2 : 5).map((name, i) =>
          this.button([h('span', {}, name), h('small', {}, schedule.preview(known, i + 1))], () => this.grade(i + 1), {key: i, class: `grade g${i + 1}`}))),
        phase === 'done' && trying && h('div', {class: 'pair'}, this.button('Once more', () => this.show(drill, {trying, draft})), this.button('Close', close, {class: 'main'}))))
  }

  finished() {
    const {list, progress, answered, tag} = this.state
    const chosen = this.chosen()
    if (chosen.length === 0) return h('p', {}, list.length ? 'There are no drills with this tag.' : ui.phone ? 'No drills yet. Go to a position of a game and create a drill from it.' : 'No drills yet. Right-click a move on the board or in the tree and choose “Create Drill from This Position…”.')
    const next = schedule.soonest(chosen, progress)
    const {later} = schedule.counts(chosen, progress, Date.now(), this.perDay())
    const more = Math.min(10, later)
    const left = schedule.counts(list, progress, Date.now(), this.perDay()).all
    return h(Fragment, {},
      h('h2', {class: 'text'}, answered ? 'Done for today' : 'Nothing is due today'),
      answered > 0 && h('p', {}, `${answered} ${answered === 1 ? 'answer' : 'answers'} given.`),
      next && h('p', {}, `The next drill comes back ${schedule.when(next, Date.now())}.`),
      tag !== ALL && left > 0 && h('p', {}, `${left} with other tags ${left === 1 ? 'is' : 'are'} still due.`),
      later > 0 && h('p', {}, `${later} new prepared ${later === 1 ? 'drill waits' : 'drills wait'} for the next days.`),
      h('div', {class: 'buttons'}, this.button('Close', close, {class: 'main'}),
        more > 0 && this.button(`${more} more today`, () => this.set({more: this.state.more + this.missing() + more}).then(() => this.next()))))
  }

  // How far the prepared drills begun today are over the limit already.
  missing() {
    const today = schedule.dayOf(Date.now())
    const begun = [...this.state.progress.values()].filter((p) => p.uploaded && p.first === today).length
    return Math.max(0, begun - this.perDay())
  }

  render(_, {drill, loaded, list, progress, tag, trying, draft, options}) {
    const now = Date.now()
    const {again, due, fresh} = schedule.counts(this.chosen(), progress, now, this.perDay())
    const left = [[due, 'due'], [again, 'again'], [fresh, 'new']].filter(([n]) => n).map(([n, name]) => `${n} ${name}`).join(' · ')
    const tags = drills.tags(list).filter((x) => list.some((y) => y.tag === x))
    const leftOf = (x) => schedule.counts(this.chosen({list, tag: x}), progress, now, this.perDay()).all
    const choose = !trying && h('select', {
      'aria-label': 'Tag', value: tag === ALL ? EVERY : tag,
      onChange: (evt) => {
        screen.focus()
        guard(this.begin)(evt.target.value === EVERY ? ALL : evt.target.value)
      },
    }, [[ALL, 'all drills'], ...tags.map((x) => [x, x]), ...(tags.length && list.some((x) => !x.tag) ? [['', 'no tag']] : [])].map(([value, name]) =>
      h('option', {key: value, value: value === ALL ? EVERY : value, selected: value === tag}, `${name} (${leftOf(value)})`)))
    const perDay = !trying && list.some((x) => x.uploaded) && h('label', {class: 'perday', title: 'How many new prepared drills begin each day'}, 'New a day',
      h('select', {
        value: `${drills.perDay()}`,
        onChange: (evt) => {
          screen.focus()
          drills.setPerDay(+evt.target.value)
          if (this.state.drill) this.setState({more: 0})
          else this.set({more: 0}).then(() => this.next())
        },
      }, [...new Set([0, 5, 10, 20, 30, 50, 100, drills.perDay()])].sort((x, y) => x - y).map((n) => h('option', {key: n, value: `${n}`, selected: n === drills.perDay()}, n))))
    const more = !draft && ((!trying && list.some((x) => x.uploaded)) || drill)
    const top = ui.phone
      ? h('div', {class: 'web-top'},
        this.button('‹', close, {class: 'back', 'aria-label': draft ? 'Back to editing' : 'Close'}),
        trying ? h('h1', {}, 'Try a drill') : choose,
        h('span', {class: 'left'}, !trying && loaded ? left : ''),
        more && this.button('⋯', () => this.setState({options: !options}), {class: 'back', 'aria-label': 'More', 'aria-expanded': !!options}),
        more && options && h('div', {class: 'options'}, perDay, drill && this.button('Edit this drill', this.edit)))
      : h('div', {class: 'web-top'},
        h('h1', {}, trying ? 'Try a drill' : 'Practise drills'),
        choose,
        h('span', {class: 'left'}, !trying && loaded ? left : ''),
        perDay,
        drill && !draft && this.button('Edit', this.edit),
        this.button(draft ? 'Back to editing' : 'Close', close))
    const {rangeX, rangeY} = drill ? this.part() : {}
    const tall = rangeX ? (rangeY[1] - rangeY[0] + 1.6) / (rangeX[1] - rangeX[0] + 1.6) : 1
    return h('div', {class: 'frame'}, top,
      h('div', {class: 'columns'},
        h('div', {class: 'table', ref: (x) => (this.table = x), 'data-turned': this.state.turned || '', ...(ui.phone ? {style: {'--tall': drill ? tall : 0}} : {})}, this.board()),
        h('aside', {id: 'web-question'}, drill ? this.question() : loaded && this.finished())))
  }
}

exports.setup = () => {
  ui.closeOnEscape(screen, close)
  // Wherever the focus is: a button that disappears leaves it on the board behind.
  window.addEventListener('keydown', (evt) => {
    if (screen.hidden || document.querySelector('dialog[open]')) return
    const {tagName} = evt.target
    if (!screen.contains(evt.target)) evt.stopPropagation()
    if (evt.ctrlKey || evt.metaKey || evt.altKey || evt.repeat || tagName === 'SELECT' || (tagName === 'BUTTON' && evt.key === 'Enter')) return
    if (view.key(evt.key)) evt.preventDefault()
  }, true)
}
