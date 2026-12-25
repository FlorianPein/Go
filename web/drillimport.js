// Prepared drills from SGF files, and drills as SGF. One game tree is one drill.
// Collections say in different ways what is right, so in this order:
//   1. TE, IT, BM on your moves, as in our own drills
//   2. words in comments ("RIGHT", "Correct", "Wrong", 正解, 失敗), at the move or further on
//   3. otherwise the first variation is the solution
// Our own properties, all optional, at the root: DRST how many nodes after the root the
// start is, DRPL the side you play, DRTG tag, DRRO 1 to turn it, DRNO explanation, DRID id.
// The text is the comment at the start.
const {stringify} = require('@sabaki/sgf')
const drills = require('./drills')
const {hash} = require('./merge')

const OWN = ['DRST', 'DRPL', 'DRTG', 'DRRO', 'DRNO', 'DRID']
const WRONG = /\bWRONG\b|^\W*(this is )?(wrong|incorrect|failure|failed|mistake|not correct)\b|不正解|失敗|失败|错误|錯誤/i
const RIGHT = /\bRIGHT\b|^\W*((this is |also |still )*(right|correct)|solution|success)\b|正解|正确|正確|成功/i
const says = (node) => {
  const text = (node.data.C || []).join('\n')
  // Lower-case "right" and "wrong" inside a sentence say nothing: "the right side".
  const loud = /\b(RIGHT|WRONG)\b/.exec(text)
  if (loud) return loud[1] === 'RIGHT' ? 'right' : 'wrong'
  const start = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const found = (pattern) => start.some((line) => (/^\W*(right|wrong)\b/i.test(line) ? /^\W*(right|wrong)\s*([.!:,–-]|$)/i.test(line) && pattern.test(line) : pattern.test(line) && !/\b(RIGHT|WRONG)\b/i.test(line)))
  return found(WRONG) ? 'wrong' : found(RIGHT) ? 'right' : null
}
const isSetup = ({data}) => ['AB', 'AW', 'AE'].some((name) => data[name])
const first = (node, name) => (node.data[name] || [])[0]
const without = (data, names) => Object.fromEntries(Object.entries(data).filter(([name]) => !names.includes(name)))

class Unfit extends Error {}
const unfit = (why) => {
  throw new Unfit(why)
}

// A copy in which nodes that are neither a move nor stones are gone; their comments go
// to the node before.
const tidyTree = (node, parent = null) => {
  const copy = {id: node.id, parentId: parent && parent.id, data: {...node.data}, children: []}
  const add = (child) => {
    if (drills.color(child) || isSetup(child)) return copy.children.push(tidyTree(child, copy))
    if (child.data.C) copy.data.C = [[...(copy.data.C || []), ...child.data.C].join('\n')]
    if (child.data.PL && !copy.data.PL) copy.data.PL = child.data.PL
    child.children.forEach(add)
  }
  node.children.forEach(add)
  return copy
}

// The nodes from the root to the start.
function wayToStart(root) {
  const given = first(root, 'DRST')
  const marked = (node) => ['TE', 'IT', 'BM', 'HO'].some((name) => node.data[name])
  const line = [root]
  const follow = (stop) => {
    for (let node = root; node.children.length && !stop(node, line.length - 1); node = node.children[0]) line.push(node.children[0])
    return line
  }
  if (given != null) {
    if (!/^\d+$/.test(given)) unfit('the start is not a number')
    follow((_, at) => at >= +given)
    return line.length === +given + 1 ? line : unfit('the start is missing')
  }
  const all = [root]
  for (let node = root; node.children.length; node = node.children[0]) all.push(node.children[0])
  const lastSetup = all.map(isSetup).lastIndexOf(true)
  // Stones put on the board are a problem; those of a handicap are a game.
  if (lastSetup > 0 || (lastSetup === 0 && !(+first(root, 'HA') > 0))) return all.slice(0, lastSetup + 1)
  follow((node) => node.children.length > 1 || node.children.some(marked))
  return line[line.length - 1].children.length ? line : unfit('no problem, but a game')
}

const NAMES = {
  'no moves': 'without a solution', 'no problem, but a game': 'a whole game without a marked problem',
}
exports.reason = (text) => NAMES[text] || text

// One drill from a game tree, or an Unfit error. `others`: what unmarked variations of
// your moves are, 'wrong' or 'also'. Answers with {drill, guessed: whether that mattered}.
function convert(source, {title, others}) {
  const root = tidyTree(source)
  const way = wayToStart(root)
  const start = way[way.length - 1]
  if (!start.children.some(drills.color)) unfit('no moves')
  const side = /^[BW]$/.test(first(root, 'DRPL')) ? first(root, 'DRPL') : drills.color(start.children.find(drills.color))
  let guessed = false

  // What the moves below say about a move of yours
  const judge = (node) => {
    if (node.data.BM) return 'wrong'
    if (node.data.TE || node.data.IT) return 'right'
    const own = says(node)
    if (own) return own
    let wrong = false
    const left = [...node.children]
    while (left.length) {
      const next = left.pop()
      const word = says(next)
      if (word === 'right' || (drills.color(next) === side && (next.data.TE || next.data.IT))) return 'right'
      if (word === 'wrong' || (drills.color(next) === side && next.data.BM)) wrong = true
      left.push(...next.children)
    }
    return wrong ? 'wrong' : null
  }
  // Whether a move of yours is right against every reply, not just against one.
  const holds = (node) => {
    if (node.data.BM) return false
    if (node.data.TE || node.data.IT) return true
    const own = says(node)
    if (own) return own === 'right'
    return node.children.length > 0 && node.children.every((reply) =>
      says(reply) === 'right' || reply.children.some((child) => drills.color(child) === side && holds(child)))
  }
  // In our own files a reply without HO was unticked.
  const known = first(root, 'DRID') ? (node) => !!node.data.HO : (node) => node.children.some((x) => x.data.TE)
  const set = (node, name) => {
    for (const x of ['TE', 'IT', 'BM', 'DO', 'HO']) delete node.data[x]
    if (name) node.data[name] = ['1']
  }
  const clean = (node) => {
    if (!node.data.C) return
    // The words that only programs read
    const text = node.data.C.join('\n').replace(/\b(RIGHT|WRONG|CHOICE|NOTTHIS|FORCE)\b/g, '').trim()
    if (text) node.data.C = [text]
    else delete node.data.C
  }
  const mark = (node, refutation) => {
    const mine = refutation ? [] : node.children.filter((child) => drills.color(child) === side)
    const verdicts = new Map(mine.map((child) => [child, judge(child)]))
    if (mine.some(holds)) for (const child of mine) if (verdicts.get(child) === 'right' && !holds(child)) verdicts.set(child, 'wrong')
    const said = mine.some((child) => verdicts.get(child) === 'right') // then the rest is wrong
    let solved = said
    const meant = mine.find((child) => child.data.TE)
    for (const child of mine) {
      let verdict = verdicts.get(child)
      if (!verdict) {
        if (!solved) verdict = 'right'
        else {
          verdict = others === 'also' && !said ? 'right' : 'wrong'
          if (!said) guessed = true
        }
        solved = true
      }
      verdicts.set(child, verdict)
    }
    const right = mine.filter((child) => verdicts.get(child) === 'right')
    const solution = right.includes(meant) ? meant : right[0]
    for (const child of node.children) {
      const wrong = verdicts.get(child) === 'wrong'
      mark(child, refutation || wrong) // before the marks change that it is judged by
      if (mine.includes(child)) set(child, child === solution ? 'TE' : wrong ? 'BM' : 'IT')
      else set(child, !refutation && known(child) ? 'HO' : null)
      clean(child)
    }
  }
  // Variations in which the other side begins are another problem.
  if (!first(root, 'DRPL')) start.children = start.children.filter((child) => drills.color(child) === side || !drills.color(child))
  const text = way.flatMap((node) => node.data.C || []).join('\n').trim()
  const values = {tag: first(root, 'DRTG'), rotate: first(root, 'DRRO'), note: first(root, 'DRNO') || '', id: first(root, 'DRID')}
  root.data = without(root.data, OWN)
  mark(start, false)
  const size = require('./scores').size(root)
  const problem = drills.problem(start, side, size)
  if (problem) unfit(/by hand/.test(problem.text) ? 'stones placed within the solution' : 'the solution is not clear')
  const sgf = drills.toSgf(way)
  const moves = way.filter(drills.color).length
  return {
    guessed,
    drill: {
      id: values.id || `sgf-${hash(stringify([source], {linebreak: ''}))}`, sgf, start: way.length - 1, side, text,
      tag: values.tag == null ? null : drills.cleanTag(values.tag), note: values.note,
      rotate: values.rotate == null ? null : values.rotate === '1', game: {id: null, title, move: moves}, uploaded: true,
    },
  }
}

// files: [{name, roots}]. Answers with {drills, left: Map reason → how many, guessed: how many}.
// A tag or rotate of null is still to be chosen.
exports.convert = (files, others = 'wrong') => {
  const result = {drills: [], left: new Map(), guessed: 0}
  const ids = new Set()
  for (const {name, roots} of files) {
    const base = name.replace(/\.[^.]*$/, '')
    roots.forEach((root, i) => {
      const own = first(root, 'GN')
      const title = roots.length > 1 ? `${base} · ${own || i + 1}` : own && own !== base ? `${base} · ${own}` : base
      try {
        const {drill, guessed} = convert(root, {title, others})
        if (ids.has(drill.id)) return
        ids.add(drill.id)
        result.drills.push(drill)
        if (guessed) result.guessed++
      } catch (err) {
        const why = err instanceof Unfit ? exports.reason(err.message) : 'damaged'
        result.left.set(why, (result.left.get(why) || 0) + 1)
      }
    })
  }
  return result
}

// Drills as one SGF file, which can be uploaded again.
exports.toSgf = (list, parse) =>
  stringify(list.map((drill) => {
    const [{root}] = parse(drill.sgf)
    const own = {DRID: drill.id, DRST: `${drill.start}`, DRPL: drill.side, DRTG: drill.tag, DRRO: drill.rotate ? '1' : '0', DRNO: drill.note, C: drill.text, GN: drill.game && drill.game.title}
    const data = without(root.data, Object.keys(own))
    for (const [name, value] of Object.entries(own)) if (value || name === 'DRTG') data[name] = [value]
    return {...root, data: {...data, CA: ['UTF-8']}}
  }))
