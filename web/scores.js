// What a review is made of, without anything of the screen: turning a game into
// a question for KataGo, its answers into points lost, and those into a report.
const {parseCompressedVertices, parseVertex, stringifyVertex} = require('@sabaki/sgf')
const LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'

const toGtp = ([x, y], height) => (x < 0 || y < 0 ? 'pass' : LETTERS[x] + (height - y))
const fromGtp = (text, height) =>
  /^pass$/i.test(text) ? [-1, -1] : [LETTERS.indexOf(text[0].toUpperCase()), height - +text.slice(1)]
exports.toGtp = toGtp

const size = (root) => {
  const parts = `${(root.data.SZ || ['19'])[0]}`.split(':').map(Number)
  return [parts[0], parts[parts.length - 1]]
}
exports.size = size

// The nodes of the main line that are moves, up to a change of the position by hand.
const moveNodes = (root) => {
  const nodes = []
  for (let node = root.children[0]; node; node = node.children[0]) {
    if (node.data.AB || node.data.AW || node.data.AE) break
    if (node.data.B || node.data.W) nodes.push(node)
  }
  return nodes
}
exports.moveNodes = moveNodes
exports.color = (node) => (node.data.B ? 'B' : 'W')
exports.vertex = (node, [width, height] = [19, 19]) => {
  const [x, y] = parseVertex((node.data.B || node.data.W)[0])
  return x >= width || y >= height ? [-1, -1] : [x, y] // "tt" is a pass too
}
exports.moves = (root) => moveNodes(root).map((node) => exports.color(node) + (node.data.B || node.data.W)[0])

const komi = (root, fallback) => {
  const text = (root.data.KM || [''])[0]
  let value = parseFloat(text)
  if (text === '' || isNaN(value)) return fallback
  // Fox writes 6.5 as 650 and 7.5, counted the Chinese way, as 375.
  if (value === 375) value = 7.5
  else if (Math.abs(value) >= 100) value /= 100
  return Math.round(value * 2) / 2
}
const RULES = [[/jap|jp/i, 'japanese'], [/kor/i, 'korean'], [/chin|cn/i, 'chinese'], [/aga/i, 'aga'], [/zealand|nz/i, 'new-zealand'], [/ing|goe/i, 'chinese']]

// The game as KataGo's analysis engine wants it.
exports.question = (root) => {
  const [width, height] = size(root)
  const stones = ['B', 'W'].flatMap((color) =>
    (root.data['A' + color] || []).flatMap(parseCompressedVertices).map((vertex) => [color, toGtp(vertex, height)]))
  const nodes = moveNodes(root)
  const written = (root.data.RU || [''])[0]
  const rules = (RULES.find(([pattern]) => pattern.test(written)) || [])[1] ||
    (komi(root, 6.5) === 7.5 ? 'chinese' : 'japanese')
  const first = nodes.length ? exports.color(nodes[0]) : (root.data.PL || [''])[0][0] || (+(root.data.HA || [0])[0] >= 2 ? 'W' : 'B')
  return {
    boardXSize: width, boardYSize: height, rules,
    komi: komi(root, stones.length ? 0.5 : rules === 'chinese' ? 7.5 : 6.5),
    initialStones: stones, initialPlayer: first,
    moves: nodes.map((node) => [exports.color(node), toGtp(exports.vertex(node, [width, height]), height)]),
  }
}

const round = (x) => Math.round(x * 100) / 100

// KataGo's answer for one position, made small. Leads and win rates are Black's.
// Moves are vertices.
exports.position = ({rootInfo, moveInfos}, height) => ({
  lead: round(rootInfo.scoreLead),
  winrate: round(rootInfo.winrate * 100),
  visits: rootInfo.visits,
  best: [...moveInfos].sort((a, b) => a.order - b.order).slice(0, 8).map((info) => ({
    move: fromGtp(info.move, height), lead: round(info.scoreLead), winrate: round(info.winrate * 100),
    visits: info.visits, line: info.pv.map((move) => fromGtp(move, height)),
  })),
})

// Points the player of move number `turn` (from 1) lost with it.
exports.lost = (review, turn) => {
  const [before, after] = [review.positions[turn - 1], review.positions[turn]]
  if (!before || !after) return null
  return Math.max(0, round((before.lead - after.lead) * (review.moves[turn - 1][0] === 'B' ? 1 : -1)))
}
// Points a move in a position loses, if KataGo has looked at it well enough.
exports.lostBy = (position, vertex, color) => {
  const found = position.best.find(({move, visits}) => move[0] === vertex[0] && move[1] === vertex[1] && visits >= 10)
  return found ? Math.max(0, round((position.lead - found.lead) * (color === 'B' ? 1 : -1))) : null
}

// The limits are KaTrain's.
exports.CLASSES = [
  {from: 12, name: '12 or more', color: '#b04fd6'},
  {from: 6, name: '6 to 12', color: '#e5383b'},
  {from: 3, name: '3 to 6', color: '#f3722c'},
  {from: 1.5, name: '1.5 to 3', color: '#f5d547'},
  {from: 0.5, name: '0.5 to 1.5', color: '#a7c957'},
  {from: 0, name: 'under 0.5', color: '#2f9e44'},
]
exports.classOf = (lost) => exports.CLASSES.find(({from}) => lost >= from)

// 1–50, 51–144 and the rest on a 19×19 board, in proportion on others.
const phases = ([width, height]) => {
  const area = width * height
  return [['Opening', 0, Math.round(0.14 * area)], ['Middle game', Math.round(0.14 * area), Math.round(0.4 * area)], ['Endgame', Math.round(0.4 * area), Infinity]]
}
exports.phase = (turn, size) => phases(size).find(([, , to]) => turn <= to)[0]

const turns = (review, color) =>
  review.moves.map((move, i) => (color === 'both' || move[0] === color ? i + 1 : 0)).filter(Boolean)

exports.report = (review, size) => {
  const side = (color) => {
    const all = turns(review, color).map((turn) => [turn, exports.lost(review, turn)]).filter(([, lost]) => lost != null)
    const mean = (list) => (list.length ? list.reduce((n, [, lost]) => n + lost, 0) / list.length : null)
    return {
      phases: phases(size).map(([, from, to]) => mean(all.filter(([turn]) => turn > from && turn <= to))),
      all: mean(all),
      classes: exports.CLASSES.map((group) => all.filter(([, lost]) => exports.classOf(lost) === group).length),
    }
  }
  return {phases: phases(size).map(([name]) => name), B: side('B'), W: side('W')}
}

// The moves that lost most, biggest first.
exports.mistakes = (review, color, count = 10, from = 1.5) =>
  turns(review, color)
    .map((turn) => ({turn, lost: exports.lost(review, turn)}))
    .filter(({lost}) => lost >= from)
    .sort((a, b) => b.lost - a.lost || a.turn - b.turn)
    .slice(0, count)

exports.sgfVertex = (vertex) => (vertex[0] < 0 ? '' : stringifyVertex(vertex))
