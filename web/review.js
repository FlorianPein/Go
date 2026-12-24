// Reviewing a whole game: every position quickly, then the biggest mistakes again
// and longer. A review is kept in the library next to its game:
//   {id, at, depth, me: 'B' | 'W' | 'both', moves, positions, drills: [turn]}
const EventEmitter = require('events')
const katago = require('./katago')
const library = require('./library')
const live = require('./live')
const scores = require('./scores')
const store = require('./store')

exports.DEPTHS = {
  quick: {name: 'Quick', first: 50, second: 250, mistakes: 8},
  normal: {name: 'Normal', first: 100, second: 500, mistakes: 12},
  long: {name: 'Thorough', first: 300, second: 1500, mistakes: 15},
}

const events = new EventEmitter()
exports.events = events // 'progress', 'done' (review), 'end' (whichever way)
let job = null
exports.job = () => job // {id, title, done, total, started}

// The point where a review and the game went apart, if someone changed the game.
exports.fits = (review, root) => JSON.stringify(review.moves) === JSON.stringify(scores.moves(root))

exports.run = async ({id, title, root, depth, me}) => {
  if (job) throw new Error('Another game is being reviewed.')
  const {first, second, mistakes} = exports.DEPTHS[depth]
  const game = scores.question(root)
  const height = game.boardYSize
  const count = game.moves.length
  if (count === 0) throw new Error('There are no moves to review.')
  job = {id, title, done: 0, total: (count + 1) * first + Math.min(count, mistakes) * 2 * second, started: Date.now()}
  live.pause('review running')
  events.emit('progress')
  try {
    const review = {id, at: Date.now(), depth, me, moves: scores.moves(root), positions: [], drills: []}
    const look = (turns, visits) =>
      katago.analyse(game, turns, visits, (answer) => {
        review.positions[answer.turnNumber] = scores.position(answer, height)
        job.done += visits
        events.emit('progress')
      })
    await look([...Array(count + 1).keys()], first)
    const again = new Set(scores.mistakes(review, me, mistakes, 1).flatMap(({turn}) => [turn - 1, turn]))
    job.total = job.done + again.size * second
    if (again.size) await look([...again], second)
    // Marks for drills stay if the game is the same.
    const before = await store.review(id)
    if (before && exports.fits(before, root)) review.drills = before.drills
    if (!(await store.game(id))) throw new Error('The game is no longer in the library.')
    await store.putReviews([review])
    await library.update([id], () => ({reviewed: review.at}))
    events.emit('done', review)
    return review
  } finally {
    job = null
    live.resume('review running')
    events.emit('end')
  }
}
exports.cancel = () => job && katago.stop()

exports.load = (id) => store.review(id)
exports.save = (review) => store.putReviews([review])

// How many points a move loses that isn't among KataGo's own.
exports.check = async (review, root, turn, vertex) => {
  const game = scores.question(root)
  const color = review.moves[turn - 1][0]
  const moves = [...game.moves.slice(0, turn - 1), [color, scores.toGtp(vertex, game.boardYSize)]]
  const {second} = exports.DEPTHS[review.depth]
  const answer = await katago.analyse({...game, moves}, [turn], second)
  const lead = scores.position(answer, game.boardYSize).lead
  return Math.max(0, (review.positions[turn - 1].lead - lead) * (color === 'B' ? 1 : -1))
}
