// What a sync decides, without a browser.
const assert = require('assert')
const merge = require('../web/merge')

const map = (list) => new Map(list.map((x) => [x.id, x]))
const game = (id, values = {}) => ({id, key: 'k', name: id, folder: '', tags: [], recording: false, reviewed: 0, created: 1, changed: 1, ...values})
const state = ({games = [], drills = [], progress = [], folders = []}) => ({games: map(games), drills: map(drills), progress: map(progress), folders})
const start = state({
  games: [game('a'), game('b'), game('c')], folders: ['Club', 'Old'],
  drills: [{id: 'd', sgf: 'x', changed: 1}, {id: 'e', sgf: 'y', changed: 1}], progress: [{id: 'd', at: 1}, {id: 'e', at: 1}],
})
const base = JSON.parse(JSON.stringify(merge.remember(start)))
const together = (local, remote, from = base) => merge.merge(from, state({...plain(start), ...local}), state({...plain(start), ...remote}))
const plain = (x) => ({games: [...x.games.values()], drills: [...x.drills.values()], progress: [...x.progress.values()], folders: x.folders})
const names = (m) => [...m.keys()].sort().join()

assert.ok(merge.unchanged(base, start))
assert.ok(!merge.unchanged(base, state({...plain(start), folders: []})))
assert.strictEqual(merge.recordKey({a: 1, b: undefined, c: [2]}), merge.recordKey({c: [2], a: 1}))
assert.strictEqual(merge.sgfKey('(;B[aa]SBKV[50.1]SBKS[-1])'), merge.sgfKey('(;B[aa])'), 'KataGo’s numbers are no change')

// Nothing remembered: both sides are joined
let m = together({games: [game('a')]}, {games: [game('b')]}, merge.NOTHING)
assert.strictEqual(names(m.games), 'a,b')
// Deleted on either side, new on either side
m = together({games: [game('a'), game('b'), game('x')]}, {games: [game('b'), game('c'), game('y')]})
assert.strictEqual(names(m.games), 'b,x,y')
// Deleted here, changed there: the change stays
m = together({games: [game('a'), game('b')]}, {games: [game('a'), game('b'), game('c', {key: 'k2'})]})
assert.strictEqual(names(m.games), 'a,b,c')
// Moves changed here, folder there: both
m = together({games: [game('a', {key: 'k2', changed: 5})]}, {games: [game('a', {folder: 'Club', tags: ['t']})]}).games.get('a')
assert.deepStrictEqual([m.key, m.from, m.folder, m.tags], ['k2', 'local', 'Club', ['t']])
// Moves changed on both: the later one stays, the other is kept beside it
for (const [l, r, winner] of [[5, 6, 'kr'], [6, 5, 'kl']]) {
  m = together({games: [game('a', {key: 'kl', changed: l})]}, {games: [game('a', {key: 'kr', changed: r})]}).games
  assert.strictEqual(m.size, 2)
  assert.strictEqual(m.get('a').key, winner)
  const loser = winner === 'kr' ? 'kl' : 'kr'
  assert.deepStrictEqual([m.get(`a-${loser}`).key, m.get(`a-${loser}`).tags], [loser, ['conflict']])
}
// The same change on both is none
assert.strictEqual(together({games: [game('a', {key: 'n'})]}, {games: [game('a', {key: 'n'})]}).games.size, 1)
// Drills and their days
m = together({drills: [{id: 'd', sgf: 'x', changed: 1}], progress: [{id: 'd', at: 5}]}, {progress: [{id: 'd', at: 4}, {id: 'e', at: 9}]})
assert.strictEqual(names(m.drills), 'd')
assert.deepStrictEqual([...m.progress.values()], [{id: 'd', at: 5}], 'the later day, and none for a deleted drill')
// Folders
assert.deepStrictEqual(together({folders: ['Club', 'New']}, {folders: ['Club', 'Old', 'There']}).folders, ['Club', 'New', 'There'])
console.log('ok   merge')
