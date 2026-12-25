// Bringing two computers together, without network or storage. Three states are
// compared: this computer, the repository, and what both had after the last sync.
//   {folders: [name], games: Map, drills: Map, progress: Map}, all by id
//   a game: {id, key, name, folder, tags, recording, reviewed, created, changed}
//     key      stands for the moves and comments, without KataGo's live numbers
const FIELDS = ['folder', 'tags', 'recording', 'reviewed']
exports.FIELDS = FIELDS

// A short number for a text, to notice changes (cyrb53).
exports.hash = (text) => {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0')
}
// The same text for the same content, whatever the order of the names.
const stable = (x) =>
  Array.isArray(x) ? `[${x.map(stable)}]`
    : x && typeof x === 'object' ? `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(x[k])}`)}}`
      : JSON.stringify(x === undefined ? null : x)
exports.sgfKey = (sgf) => exports.hash(sgf.replace(/SBK[VS]\[[^\]]*\]/g, ''))
exports.recordKey = (record) => exports.hash(stable(record))

// Who has the news: 'same', 'local', 'remote' or 'both'. undefined: not there.
// A change counts more than a deletion, so nothing gets lost.
const news = (base, local, remote) =>
  local === remote ? 'same' : local === base ? 'remote' : remote === base ? 'local'
    : local === undefined ? 'remote' : remote === undefined ? 'local' : 'both'
exports.news = news

const field = (game, name) => stable(game[name] || (name === 'tags' ? [] : name === 'folder' ? '' : 0))
const sameGame = (a, b) => (a && b ? a.key === b.key && FIELDS.every((name) => field(a, name) === field(b, name)) : a === b)
exports.sameGame = sameGame

// What is remembered of a state until the next sync.
exports.remember = ({folders, games, drills, progress}) => ({
  folders: [...folders],
  games: Object.fromEntries([...games].map(([id, game]) => [id, Object.fromEntries(['key', ...FIELDS].map((name) => [name, game[name]]))])),
  drills: Object.fromEntries([...drills].map(([id, x]) => [id, exports.recordKey(x)])),
  progress: Object.fromEntries([...progress].map(([id, x]) => [id, exports.recordKey(x)])),
})
exports.NOTHING = {folders: [], games: {}, drills: {}, progress: {}}

const ids = (...maps) => new Set(maps.flatMap((map) => [...map.keys()]))

function mergeGames(base, local, remote) {
  const games = new Map()
  for (const id of ids(local, remote)) {
    const [b, l, r] = [base[id], local.get(id), remote.get(id)]
    if (!l || !r) {
      // One side deleted it, or the other has made it.
      const there = l || r
      if (!b || !sameGame({...there, ...b}, there)) games.set(id, {...there, from: l ? 'local' : 'remote'})
      continue
    }
    let who = news(b && b.key, l.key, r.key)
    const later = l.changed > r.changed ? 'local' : 'remote'
    if (who === 'both') {
      // Changed on both: the later one stays, the other becomes a game of its own.
      who = later
      const other = who === 'local' ? r : l
      const copy = `${id}-${other.key}`
      if (!local.has(copy) && !remote.has(copy)) {
        games.set(copy, {...other, id: copy, tags: [...new Set([...other.tags, 'conflict'])], recording: false, reviewed: 0, from: who === 'local' ? 'remote' : 'local', of: id})
      }
    }
    const game = {...(who === 'remote' ? r : l), from: who}
    for (const name of FIELDS) {
      const side = news(b && field(b, name), field(l, name), field(r, name))
      if (side === 'both' && name === 'reviewed') game.reviewed = Math.max(l.reviewed, r.reviewed)
      else game[name] = ((side === 'both' ? later : side) === 'remote' ? r : l)[name]
    }
    games.set(id, game)
  }
  return games
}

function mergeRecords(base, local, remote, time) {
  const result = new Map()
  for (const id of ids(local, remote)) {
    const [l, r] = [local.get(id), remote.get(id)]
    const side = news(base[id], l && exports.recordKey(l), r && exports.recordKey(r))
    const chosen = side === 'both' ? (l[time] > r[time] ? l : r) : side === 'remote' ? r : l
    if (chosen) result.set(id, chosen)
  }
  return result
}

exports.merge = (base, local, remote) => {
  const drills = mergeRecords(base.drills, local.drills, remote.drills, 'changed')
  const progress = mergeRecords(base.progress, local.progress, remote.progress, 'at')
  for (const id of [...progress.keys()]) if (!drills.has(id)) progress.delete(id)
  const [b, l, r] = [base, local, remote].map(({folders}) => new Set(folders))
  const has = (set, name) => (set.has(name) ? 1 : undefined)
  const folders = [...new Set([...l, ...r])].filter((name) => {
    const side = news(has(b, name), has(l, name), has(r, name))
    return side === 'remote' ? r.has(name) : l.has(name)
  }).sort()
  return {folders, games: mergeGames(base.games, local.games, remote.games), drills, progress}
}

// Whether a computer has nothing new since the last sync.
exports.unchanged = (base, state) => stable(exports.remember(state)) === stable(base)
