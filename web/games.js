// What the library needs to know about a game record. Works on the node trees of
// @sabaki/sgf, which are also those of Sabaki's game trees.
const sgf = require('@sabaki/sgf')
const Board = require('@sabaki/go-board')

// What Sabaki notes itself: the program, and KataGo's win rate and score.
const NOTED = ['AP', 'CA', 'SBKV', 'SBKS']

const first = (root, name) => (root.data[name] && root.data[name][0]) || ''

exports.stringify = (root) =>
  sgf.stringify([{...root, data: {...root.data, CA: ['UTF-8'], AP: ['Go study']}}], {linebreak: ''})

// The game without those notes: two are equal if a person changed nothing.
exports.plain = (root) => {
  const strip = (node) => ({
    data: Object.fromEntries(Object.entries(node.data).filter(([name]) => !NOTED.includes(name))),
    children: node.children.map(strip),
  })
  return sgf.stringify([strip(root)], {linebreak: ''})
}

function mainLine(root) {
  const moves = []
  for (let node = root; node; node = node.children[0]) {
    for (const color of ['B', 'W']) if (node.data[color]) moves.push(color + node.data[color][0])
  }
  return moves
}

exports.info = (root) => ({
  black: first(root, 'PB') || first(root, 'BT'),
  white: first(root, 'PW') || first(root, 'WT'),
  blackRank: first(root, 'BR'),
  whiteRank: first(root, 'WR'),
  date: first(root, 'DT'),
  result: first(root, 'RE'),
  event: first(root, 'EV') || first(root, 'GN'),
  size: first(root, 'SZ') || '19',
  moves: mainLine(root).length,
})

// Equal for the same game, even with other comments: to notice double imports.
exports.fingerprint = (root) =>
  JSON.stringify([
    first(root, 'SZ') || '19', ...['PB', 'PW', 'DT'].map((name) => first(root, name)),
    [...(root.data.AB || [])].sort(), [...(root.data.AW || [])].sort(), mainLine(root),
  ])

exports.create = ({black, white, blackRank, whiteRank, date, event, rules, komi, size, handicap}) => {
  const data = {GM: ['1'], FF: ['4'], SZ: [`${size}`], KM: [`${komi}`]}
  const set = (name, value) => value && (data[name] = [`${value}`.trim()])
  set('PB', black)
  set('BR', blackRank)
  set('PW', white)
  set('WR', whiteRank)
  set('DT', date)
  set('EV', event)
  set('RU', rules)
  if (handicap >= 2) {
    data.HA = [`${handicap}`]
    data.AB = Board.fromDimensions(+size).getHandicapPlacement(+handicap).map(sgf.stringifyVertex)
  }
  return {data, children: []}
}

exports.title = ({black, white}) => (black || white ? `${black || '?'} – ${white || '?'}` : 'Game without names')

exports.filename = (game) =>
  [game.date, `${game.black || 'Black'} - ${game.white || 'White'}`].filter(Boolean).join(' ')
    .replace(/[\\/:*?"<>|]/g, '-') + '.sgf'
