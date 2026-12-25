// The days of the drills and the choice of the opponent's reply, without a browser.
const assert = require('assert')
const sgf = require('@sabaki/sgf')
const schedule = require('../web/schedule')

const at = (day, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const answer = (progress, grade, now) => ({id: 'x', ...schedule.answer(progress, grade, now)})

// The ladder
let p = answer(null, 3, at(1))
assert.deepStrictEqual([p.step, p.due, p.learning, p.reps], [1, '2026-12-02', 0, 1])
p = answer(p, 4, at(2))
assert.deepStrictEqual([p.step, p.due], [3, '2026-12-09'])
p = answer(p, 5, at(12)) // late: counted from today
assert.deepStrictEqual([p.step, p.due], [5, '2027-01-11'])
assert.strictEqual(schedule.preview(p, 3), '14 d', 'from a month on, Know goes a step down')
assert.deepStrictEqual([1, 2, 3, 4, 5].map((grade) => schedule.preview(null, grade)), ['1 min', '10 min', '1 d', '3 d', '7 d'])

// Not known: again within the session, without climbing
p = answer(p, 1, at(12))
assert.deepStrictEqual([p.step, p.due, p.learning - at(12), p.lapses, p.miss], [1, '2026-12-12', 60000, 1, true])
for (let i = 0; i < 4; i++) p = answer(p, 1, at(12)) // never set aside
assert.strictEqual(schedule.next([{id: 'x'}], new Map([['x', p]]), at(12)).id, 'x')
assert.strictEqual(schedule.preview(p, 5), '1 d')
p = answer(p, 5, at(12))
assert.deepStrictEqual([p.step, p.due, p.miss], [1, '2026-12-13', true])
assert.strictEqual(answer(p, 3, at(13)).miss, false)

// After midnight is still the day before
assert.strictEqual(schedule.dayOf(at(2, 3, 59)), '2026-12-01')
assert.strictEqual(schedule.dayOf(at(2, 4)), '2026-12-02')
assert.strictEqual(schedule.when(answer(null, 3, at(1)), at(1)), 'tomorrow')
assert.strictEqual(schedule.when(answer(null, 5, at(1)), at(1)), 'in 7 days')

// The order: minutes up, due, new; those still waiting last
const list = ['a', 'b', 'c', 'd'].map((id) => ({id}))
const progress = new Map([['a', answer(null, 1, at(5))], ['b', answer(null, 3, at(2))], ['c', answer(null, 5, at(5))]])
const next = (now, recent) => (schedule.next(list, progress, now, recent) || {}).id
assert.strictEqual(next(at(5)), 'b')
assert.strictEqual(next(at(5, 12, 2)), 'a')
assert.strictEqual(next(at(5, 12, 2), ['a']), 'b', 'not straight away again')
assert.deepStrictEqual(schedule.counts(list, progress, at(5)), {again: 1, due: 1, fresh: 1, all: 3, later: 0})
progress.set('b', answer(progress.get('b'), 3, at(5)))
assert.strictEqual(next(at(5)), 'd')
progress.set('d', answer(null, 3, at(5)))
assert.strictEqual(next(at(5), ['a']), 'a', 'nothing else is left')
progress.set('a', answer(progress.get('a'), 3, at(5)))
assert.strictEqual(next(at(5)), undefined)
assert.strictEqual(schedule.when(schedule.soonest(list, progress), at(5)), 'tomorrow')

// Prepared drills: only some new ones a day, after your own
const many = [{id: 'p1', uploaded: true}, {id: 'p2', uploaded: true}, {id: 'p3', uploaded: true}, {id: 'mine'}]
const begun = new Map()
assert.deepStrictEqual(schedule.counts(many, begun, at(5), 2), {again: 0, due: 0, fresh: 3, all: 3, later: 1})
assert.strictEqual(schedule.next(many, begun, at(5), [], 2).id, 'mine')
for (const id of ['mine', 'p1', 'p2']) begun.set(id, {...schedule.answer(null, 5, at(5)), id, uploaded: id !== 'mine'})
assert.strictEqual(schedule.next(many, begun, at(5), [], 2), null)
assert.strictEqual(schedule.next(many, begun, at(6), [], 2).id, 'p3')
assert.strictEqual(schedule.next(many, begun, at(5), [], 3).id, 'p3', 'a few more today')
assert.strictEqual(schedule.answer(begun.get('p1'), 3, at(12)).first, '2026-12-05')

// drills.js stores things, so it needs a stand-in for the browser's storage only when used
const drills = require('../web/drills')
const [root] = sgf.parse('(;SZ[9](;B[aa]TE[1](;W[bb])(;W[cc]HO[1];B[dd]TE[1])(;W[]HO[1];B[]TE[1]))(;B[ee]BM[1]))')
let turn = drills.turn(root, 'B', null)
assert.strictEqual(turn.side, 'B')
assert.deepStrictEqual([drills.moveAt(turn.moves, 'B', 'ee').known, drills.moveAt(turn.moves, 'B', 'ff').known], [true, false])
const path = [root, root.children[0]]
turn = drills.turn(path[1], 'B', 'B')
assert.strictEqual(turn.side, 'W')
const asked = {}
const order = [...Array(6)].map(() => {
  const key = drills.replyKey(path, 0, drills.reply(path, 0, turn.moves, asked))
  asked[key] = (asked[key] || 0) + 1
  return key
})
assert.deepStrictEqual(order, ['aa cc', 'aa pass', 'aa bb', 'aa cc', 'aa pass', 'aa bb'], 'must know first, then another one each time')
assert.strictEqual(drills.turn(root.children[0].children[0], 'B', 'W'), null, 'the end')
// The opponent can play first
assert.strictEqual(drills.turn(root, 'W', null).side, 'B')

console.log('ok   schedule')
