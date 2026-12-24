// Drills: what one is made of, and keeping them. Nothing of the screen here.
//
//   {id, sgf, start, side: 'B' | 'W', text, tag, note, rotate, game, created, changed}
//     sgf    the moves up to the starting position, one after the other, then the solution
//     start  how many nodes after the root the starting position is
//     tag    '' for none
//     note   the explanation shown afterwards
//     game   {id, title, move}: where it comes from, or null
//
// The solution is a tree with the marks other Go programs know too:
//   your moves:            TE the solution, IT also correct, BM wrong
//   the opponent's moves:  HO you must know the answer to it
//   C is the note on a move. Below a wrong move there are no marks: that is its refutation.
const EventEmitter = require('events')
const {parseVertex, parseCompressedVertices, stringify} = require('@sabaki/sgf')
const Board = require('@sabaki/go-board')
const store = require('./store')
const scores = require('./scores')

const events = new EventEmitter()
exports.events = events // 'change': the drills changed
exports.TAGS = ['tsumego', 'opening', 'middle game', 'endgame']

const PROPERTY = {solution: 'TE', also: 'IT', wrong: 'BM'}
const MARKS = ['TE', 'IT', 'BM', 'DO']
const NOTED = ['SBKV', 'SBKS'] // KataGo's numbers
const REMARKS = ['C', 'N', 'GC', 'GB', 'GW', 'DM', 'UC', 'HO', ...MARKS, ...NOTED]

const without = (data, names) => Object.fromEntries(Object.entries(data).filter(([name]) => !names.includes(name)))
exports.onTheWay = (data) => without(data, REMARKS) // a node up to the start
exports.inSolution = (data) => without(data, NOTED)

const color = (node) => (node.data.B ? 'B' : node.data.W ? 'W' : null)
exports.color = color
const mark = (node) => (node.data.BM ? 'wrong' : node.data.TE ? 'solution' : node.data.IT ? 'also' : null)
exports.mark = mark
// A pass means playing elsewhere: in a drill only one part of the board matters.
exports.name = (node, size) => scores.toGtp(scores.vertex(node, size), size[1]).replace('pass', 'tenuki')

// ---- The solution

// Changes [node id, property, value or null] that give every move the marks it
// should have: exactly one solution at each of your turns, none where they mean nothing.
// A reply of the opponent must be known unless you say otherwise: `seen` has the ids of
// those that got this mark before.
exports.tidy = (start, side, seen) => {
  const changes = []
  const only = (node, wanted) => {
    for (const name of [...MARKS, 'HO']) {
      if (name === wanted) node.data[name] || changes.push([node.id, name, ['1']])
      else if (node.data[name]) changes.push([node.id, name, null])
    }
  }
  const walk = (node, refutation) => {
    const mine = refutation ? [] : node.children.filter((child) => color(child) === side)
    const right = mine.filter((child) => mark(child) !== 'wrong')
    const solution = right.find((child) => mark(child) === 'solution') || right.find((child) => !mark(child)) || right[0]
    for (const child of node.children) {
      const own = mine.includes(child)
      const wrong = own && mark(child) === 'wrong'
      if (own) only(child, child === solution ? 'TE' : wrong ? 'BM' : 'IT')
      else {
        const reply = !refutation && !!color(child)
        only(child, reply && (child.data.HO || !seen.has(child.id)) ? 'HO' : null)
        reply ? seen.add(child.id) : seen.delete(child.id)
      }
      walk(child, refutation || wrong)
    }
  }
  walk(start, false)
  return changes
}

// Changes that mark one of your moves; the solution there becomes "also correct".
exports.setMark = (parent, node, side, value) => {
  const changes = MARKS.filter((name) => node.data[name]).map((name) => [node.id, name, null])
  changes.push([node.id, PROPERTY[value], ['1']])
  if (value === 'solution') {
    for (const other of parent.children) {
      if (other.id !== node.id && color(other) === side && mark(other) === 'solution') changes.push([other.id, 'TE', null], [other.id, 'IT', ['1']])
    }
  }
  return changes
}

// What is missing, as {id: the node to look at, text}, or null.
exports.problem = (start, side, size) => {
  let found = null
  let solutions = 0
  const walk = (node) => {
    const mine = node.children.filter((child) => color(child) === side)
    solutions += mine.filter((child) => mark(child) === 'solution').length
    if (!found && mine.length && mine.every((child) => mark(child) === 'wrong')) {
      found = {id: node.id, text: 'Every move here is marked as wrong. Play the right one too.'}
    }
    if (!found && node.data.HO && node !== start && mine.length === 0) {
      found = {id: node.id, text: `You must know the answer to ${exports.name(node, size)}, but it is missing. Play it, or untick “I must know the answer”.`}
    }
    for (const child of node.children) {
      if (!color(child)) found = found || {id: child.id, text: 'Stones were placed by hand here. After the start there can only be moves: remove this step.'}
      if (mark(child) !== 'wrong') walk(child)
    }
  }
  walk(start)
  return found || (solutions === 0 ? {id: start.id, text: 'The solution is missing. Play it on the board.'} : null)
}

// The drill as SGF: the way to the start, and what follows it.
exports.toSgf = (path) => {
  const copy = (node) => ({data: exports.inSolution(node.data), children: node.children.map(copy)})
  const start = path[path.length - 1]
  const root = path.slice(0, -1).reduceRight(
    (child, node) => ({data: exports.onTheWay(node.data), children: [child]}),
    {data: exports.onTheWay(start.data), children: start.children.map(copy)})
  return stringify([root], {linebreak: ''})
}

// The nodes from the root to the start.
exports.path = (root, start) => {
  const path = [root]
  while (path.length <= start) path.push(path[path.length - 1].children[0])
  return path
}

// The board after a list of nodes, with the last move.
exports.position = (path) => {
  let board = Board.fromDimensions(...scores.size(path[0]))
  let last = null
  for (const {data} of path) {
    for (const [name, sign] of [['B', 1], ['W', -1]]) {
      if (!data[name]) continue
      last = parseVertex(data[name][0])
      if (!board.has(last)) last = null
      else board = board.makeMove(sign, last)
    }
    const stones = [['AB', 1], ['AW', -1], ['AE', 0]].flatMap(([name, sign]) =>
      (data[name] || []).flatMap(parseCompressedVertices).map((vertex) => [vertex, sign]))
    if (stones.length) {
      board = board.clone()
      for (const [vertex, sign] of stones) board.set(vertex, sign)
    }
  }
  return {board, last}
}

// ---- Keeping them

exports.cleanTag = (tag) => tag.trim().replace(/^#/, '').replace(/\s+/g, ' ')
exports.list = store.drills
exports.tags = (list) => [...exports.TAGS, ...[...new Set(list.map((drill) => drill.tag))].filter((tag) => tag && !exports.TAGS.includes(tag)).sort((a, b) => a.localeCompare(b))]

exports.save = async (drills) => {
  await store.putDrills(drills)
  events.emit('change')
}
exports.remove = async (ids) => {
  await store.removeDrills(ids)
  events.emit('change')
}
