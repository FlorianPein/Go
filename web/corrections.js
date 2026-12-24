// Corrections in the middle of a game: a move that was noted in the wrong place, an
// exchange that was forgotten. The rest of the game stays as it is, so a place is only
// free if nothing is ever played there.
//
// Everything after a correction gets new node ids: Sabaki keeps positions by id.
const Board = require('@sabaki/go-board')
const {stringifyVertex, parseCompressedVertices} = require('@sabaki/sgf')
const scores = require('./scores')

const isMove = ({data}) => !!(data.B || data.W)
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
const wayTo = (tree, id) => [...tree.listNodesVertically(id, -1, {})].reverse()
const without = (data) => Object.fromEntries(Object.entries(data).filter(([name]) => !['SBKV', 'SBKS'].includes(name))) // KataGo's numbers

exports.number = (tree, id) => wayTo(tree, id).filter(isMove).length

// The node that played at a place: the last one up to a position, else the next one
// after it. `currents` says which variation comes next.
exports.find = (tree, id, vertex, currents = {}, later = true) => {
  const size = scores.size(tree.root)
  const there = (node) => isMove(node) && same(scores.vertex(node, size), vertex)
  const before = wayTo(tree, id).reverse().find(there)
  if (before || !later) return before || null
  for (const node of tree.listNodesVertically(id, 1, currents)) if (node.id !== id && there(node)) return node
  return null
}

// What is ever at a place in the games that go through a node: {number} of the move,
// {number: 0} for a stone placed at the beginning, or null. `except`: id of a node.
exports.taken = (tree, id, vertex, except = null) => {
  const size = scores.size(tree.root)
  const look = (node, before) => {
    const number = before + (isMove(node) ? 1 : 0)
    if (node.id === except) return [number, null]
    if (isMove(node) && same(scores.vertex(node, size), vertex)) return [number, {number}]
    const placed = ['AB', 'AW'].flatMap((name) => node.data[name] || []).flatMap(parseCompressedVertices)
    return [number, placed.some((x) => same(x, vertex)) ? {number: 0} : null]
  }
  let number = 0
  let found = null
  for (const node of wayTo(tree, id)) {
    [number, found] = look(node, number)
    if (found) return found
  }
  const after = tree.get(id).children.map((node) => [node, number])
  while (after.length) {
    const [node, before] = after.pop()
    const [here, there] = look(node, before)
    if (there) return there
    for (const child of node.children) after.push([child, here])
  }
  return null
}

// Copies nodes with everything after them below another one; notes old id → new id.
const copy = (draft, parentId, nodes, ids) => {
  const left = [...nodes].reverse().map((node) => [parentId, node])
  while (left.length) {
    const [parent, node] = left.pop()
    const id = draft.appendNode(parent, without(node.data), {disableMerging: true})
    ids.set(node.id, id)
    left.push(...[...node.children].reverse().map((child) => [id, child]))
  }
}

// Both answer with {tree, ids}: the changed game, and the new id of every node that got one.
exports.move = (tree, id, vertex) => {
  const node = tree.get(id)
  const ids = new Map()
  const name = node.data.B ? 'B' : 'W'
  const siblings = tree.get(node.parentId).children
  const changed = tree.mutate((draft) => {
    copy(draft, node.parentId, [{...node, data: {...node.data, [name]: [stringifyVertex(vertex)]}}], ids)
    draft.removeNode(id)
    // Where it was among the variations
    for (let i = siblings.length - 1; i > siblings.findIndex((x) => x.id === id); i--) draft.shiftNode(ids.get(id), 'left')
  })
  return {tree: changed, ids}
}

// Puts two moves after a node; `added` has their ids.
exports.insert = (tree, id, color, [first, second]) => {
  const {children} = tree.get(id)
  const ids = new Map()
  const added = []
  const changed = tree.mutate((draft) => {
    added.push(draft.appendNode(id, {[color]: [stringifyVertex(first)]}, {disableMerging: true}))
    added.push(draft.appendNode(added[0], {[color === 'B' ? 'W' : 'B']: [stringifyVertex(second)]}, {disableMerging: true}))
    copy(draft, added[1], children, ids)
    for (const child of children) draft.removeNode(child.id)
  })
  return {tree: changed, ids, added}
}

// The numbers of the moves in the main line through a node that can't be played:
// no liberties, or a stone is already there.
exports.impossible = (tree, id) => {
  const size = scores.size(tree.root)
  const line = wayTo(tree, id)
  for (let node = tree.get(id).children[0]; node; node = node.children[0]) line.push(node)
  let board = Board.fromDimensions(...size)
  let number = 0
  const found = []
  for (const node of line) {
    if (isMove(node)) {
      number++
      const sign = node.data.B ? 1 : -1
      const vertex = scores.vertex(node, size)
      const {overwrite, suicide} = board.analyzeMove(sign, vertex)
      if (overwrite || suicide) found.push(number)
      board = board.makeMove(sign, vertex)
    }
    for (const [name, sign] of [['AB', 1], ['AW', -1], ['AE', 0]]) {
      if (!node.data[name]) continue
      board = board.clone()
      for (const vertex of node.data[name].flatMap(parseCompressedVertices)) board.set(vertex, sign)
    }
  }
  return found
}
