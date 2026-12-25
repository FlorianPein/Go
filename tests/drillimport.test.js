// Prepared drills: what is made of different kinds of SGF files, without a browser.
const assert = require('assert')
const sgf = require('@sabaki/sgf')
const {convert, toSgf} = require('../web/drillimport')

let id = 0
const roots = (text) => sgf.parse(text, {getId: () => ++id})
const one = (text, others) => {
  const {drills, left, guessed} = convert([{name: 'x.sgf', roots: roots(text)}], others)
  return drills[0] ? {...drills[0], guessed} : [...left.keys()][0]
}
const P = 'SZ[9]AB[aa][bb]AW[cc]'

// A single line
let d = one(`(;${P}C[Black to play];B[ab];W[ac];B[ad])`)
assert.deepStrictEqual([d.side, d.start, d.text, d.tag, d.rotate], ['B', 0, 'Black to play', null, null])
assert.match(d.sgf, /;B\[ab\]TE\[1\];W\[ac\]HO\[1\];B\[ad\]TE\[1\]\)$/)
// Without any marks: the first is right, the others as chosen
d = one(`(;${P}(;W[ab];B[ac])(;W[dd];B[ab]))`)
assert.strictEqual(d.side, 'W')
assert.match(d.sgf, /\(;W\[ab\]TE\[1\];B\[ac\]\)\(;W\[dd\]BM\[1\];B\[ab\]\)/)
assert.strictEqual(d.guessed, 1)
assert.match(one(`(;${P}(;W[ab];B[ac])(;W[dd]))`, 'also').sgf, /;W\[dd\]IT\[1\]/)
// goproblems: only the ends say RIGHT; everything else is wrong
d = one(`(;${P}(;B[ab];W[ac](;B[dd])(;B[ad]C[RIGHT Alive]))(;B[ee];W[ab])(;B[ff];W[ab];B[gg]C[RIGHT]))`)
assert.match(d.sgf, /\(;B\[ab\]TE\[1\];W\[ac\]HO\[1\]\(;B\[dd\]BM\[1\]\)\(;B\[ad\]C\[Alive\]TE\[1\]\)\)\(;B\[ee\]BM\[1\];W\[ab\]\)\(;B\[ff\]IT\[1\];W\[ab\]HO\[1\];B\[gg\]TE\[1\]\)/)
// Words in sentences
d = one(`(;${P}(;B[ab]C[Wrong. Too slow])(;B[ac]C[Correct! Lives on the right side]))`)
assert.match(d.sgf, /B\[ab\]C\[Wrong\. Too slow\]BM.*B\[ac\]C\[Correct! Lives on the right side\]TE/)
d = one(`(;${P}(;B[ab]C[不正解])(;B[ac]C[正解]))`)
assert.match(d.sgf, /B\[ab\]C\[不正解\]BM.*B\[ac\]C\[正解\]TE/)
d = one(`(;${P}(;B[ab]C[The wrong move would be C3])(;B[ac]C[Right side is bigger]))`)
assert.match(d.sgf, /B\[ab\]C\[[^\]]*\]TE.*B\[ac\]C\[[^\]]*\]BM/)
assert.match(one(`(;${P}(;B[ab])(;B[ac]C[Correct])(;B[ad]C[Also correct and still alive]))`, 'also').sgf, /B\[ab\]BM.*B\[ac\]C\[Correct\]TE.*alive\]IT/)
// A move that fails against one reply is wrong, if there is one that holds
d = one(`(;${P}(;B[ab](;W[ac];B[ad]C[correct])(;W[ad];B[ac]))(;B[dd](;W[ac];B[ad]C[correct])(;W[ad];B[ac]C[correct])))`)
assert.match(d.sgf, /B\[ab\]BM.*B\[dd\]TE/)
assert.match(one(`(;${P};B[ab](;W[ac];B[ad]C[correct])(;W[ad];B[ac]))`).sgf, /B\[ab\]TE/)
// The refuting move of the opponent can be a tesuji: that doesn't make yours right
assert.match(one(`(;${P}(;B[ab];W[ac]TE[1])(;B[ad]TE[1]))`).sgf, /B\[ad\]TE/)
assert.match(one(`(;${P}(;B[ab]BM[1];W[ac]TE[1])(;B[ad]))`).sgf, /B\[ab\]BM\[1\];W\[ac\]\)\(;B\[ad\]TE/)
// Stones in the second node, nodes without moves, both sides beginning
d = one('(;SZ[9];AB[aa]AW[cc]C[Live];C[Hint](;B[ab];C[note];W[ac];B[ad])(;W[ab]))')
assert.deepStrictEqual([d.start, d.side, d.text], [1, 'B', 'Live\nHint'])
assert.ok(!d.sgf.includes(';W[ab]') && d.sgf.includes('C[note]'))
// Moves from an empty board up to a mark or a choice
d = one('(;SZ[9];B[cc];W[gg];B[gc]TE[1])')
assert.deepStrictEqual([d.start, d.side, d.game.move], [2, 'B', 2])
assert.strictEqual(one('(;SZ[9];B[cc](;W[gg])(;W[cg]))').side, 'W')
// HA[0] is no handicap
assert.strictEqual(one(`(;HA[0]${P};B[ab]C[correct])`).start, 0)
assert.strictEqual(one(`(;HA[0]${P};B[ab];W[ac](;B[ad]C[correct])(;B[dd]))`).start, 0)
// Not usable
assert.strictEqual(one(`(;${P})`), 'without a solution')
assert.strictEqual(one('(;SZ[9];B[cc];W[gg];B[gc])'), 'a whole game without a marked problem')
assert.strictEqual(one('(;SZ[9]HA[2]AB[cc][gg];W[gc];B[cg])'), 'a whole game without a marked problem')
assert.strictEqual(one(`(;${P};B[ab]BM[1])`), 'the solution is not clear')
// Several in a file: names, order, the same one twice
let all = convert([{name: 'Life.sgf', roots: roots(`(;${P};B[ab])(;${P}GN[Two];B[ac])(;${P};B[ab])(;${P})`)}])
assert.deepStrictEqual(all.drills.map((x) => x.game.title), ['Life · 1', 'Life · Two'])
assert.deepStrictEqual([...all.left], [['without a solution', 1]])
assert.ok(all.drills.every((x) => x.uploaded && /^sgf-/.test(x.id)))
// Out and in again: the same drill
const drill = {id: 'own', sgf: '(;SZ[9];B[ee];W[cc](;B[dc]TE[1];W[db];B[eb]TE[1])(;B[gg]BM[1]C[far]))', start: 2, side: 'B', text: 'Text ] with \\', tag: 'opening', note: 'Note', rotate: false, game: {id: 'g', title: 'A – B', move: 2}}
const [back] = convert([{name: 'x.sgf', roots: roots(toSgf([drill], (text) => roots(text).map((root) => ({root}))))}]).drills
for (const name of ['id', 'start', 'side', 'text', 'tag', 'note', 'rotate']) assert.strictEqual(back[name], drill[name], name)
assert.match(back.sgf, /B\[dc\]TE\[1\];W\[db\];B\[eb\]TE\[1\]\)\(;B\[gg\]C\[far\]BM\[1\]\)/, 'a reply that needn’t be known stays so')
console.log('ok   prepared drills')
