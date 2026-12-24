// The arithmetic of a review, without a browser.
const assert = require('assert')
const sgf = require('@sabaki/sgf')
const scores = require('../web/scores')
const root = (text) => sgf.parse(text)[0]

// Questions to KataGo
let q = scores.question(root('(;SZ[19]KM[375]RU[Chinese];B[pd];W[dp];B[];W[tt])'))
assert.deepStrictEqual(q.moves, [['B', 'Q16'], ['W', 'D4'], ['B', 'pass'], ['W', 'pass']])
assert.strictEqual(q.komi, 7.5)
assert.strictEqual(q.rules, 'chinese')
q = scores.question(root('(;SZ[9]HA[2]KM[0.5]AB[gc][cg];W[ee](;B[cc])(;B[gg]))'))
assert.deepStrictEqual([q.boardXSize, q.initialPlayer, q.initialStones, q.rules], [9, 'W', [['B', 'G7'], ['B', 'C3']], 'japanese'])
assert.deepStrictEqual(q.moves, [['W', 'E5'], ['B', 'C7']], 'only the main line')
assert.strictEqual(scores.question(root('(;SZ[19]KM[650];B[aa])')).komi, 6.5)
assert.strictEqual(scores.question(root('(;SZ[19];B[aa])')).komi, 6.5)
assert.deepStrictEqual(scores.question(root('(;SZ[19:13];B[aa])')).moves, [['B', 'A13']])
assert.strictEqual(scores.toGtp([8, 0], 19), 'J19', 'there is no column I')

// Points lost: leads are Black's, so White loses when the lead goes up
const review = {
  moves: ['Bpd', 'Wdp', 'Baa', 'Wdd'],
  positions: [0.5, 0.2, 0.6, -14.4, -14.9].map((lead) => ({lead, best: []})),
}
assert.deepStrictEqual([1, 2, 3, 4].map((turn) => scores.lost(review, turn)), [0.3, 0.4, 15, 0], 'gains count as 0')
assert.deepStrictEqual(scores.mistakes(review, 'both'), [{turn: 3, lost: 15}])
assert.deepStrictEqual(scores.mistakes(review, 'W'), [])
const report = scores.report(review, [19, 19])
assert.strictEqual(report.B.all, 7.65)
assert.deepStrictEqual(report.B.classes, [1, 0, 0, 0, 0, 1])
assert.deepStrictEqual(report.W.phases, [0.2, null, null])
assert.deepStrictEqual([50, 51, 51, 144, 145].map((turn) => scores.phase(turn, [19, 19])),
  ['Opening', 'Opening', 'Opening', 'Middle game', 'Endgame'])

const position = {lead: -3, best: [{move: [3, 3], lead: -3.2, visits: 90}, {move: [4, 4], lead: -9, visits: 2}]}
assert.strictEqual(scores.lostBy(position, [3, 3], 'B'), 0.2)
assert.strictEqual(scores.lostBy(position, [3, 3], 'W'), 0)
assert.strictEqual(scores.lostBy(position, [4, 4], 'B'), null, 'too few visits to say')
console.log('ok   questions, points lost and report')
