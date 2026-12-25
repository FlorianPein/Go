// KataGo's analysis engine, for many positions at once: apart from the one
// Sabaki uses for the position on the board. Starts when needed.
const ui = require('./ui')
exports.MODEL = 'g170e-b10c128.bin.gz'
// Half of a phone's processors are slow ones, and it gets hot.
exports.threads = () => Math.max(1, Math.min(ui.phone ? 4 : 8, (navigator.hardwareConcurrency || 4) - 2))

const IDLE = 120000 // ms until it is stopped again
let worker = null
let idle = null
let counter = 0
const waiting = new Map() // query id → {left, onResult, resolve, reject}

const stop = (error) => {
  clearTimeout(idle)
  if (worker) worker.terminate()
  worker = null
  for (const {reject} of waiting.values()) reject(error)
  waiting.clear()
}
exports.stop = () => stop(Object.assign(new Error('Stopped'), {stopped: true}))

const rest = () => {
  clearTimeout(idle)
  if (waiting.size === 0) idle = setTimeout(exports.stop, IDLE)
}

function start() {
  if (!window.crossOriginIsolated) throw new Error('KataGo needs shared memory. Reload the page once.')
  let log = ''
  worker = new Worker(new URL('engine/worker.js', document.baseURI), {type: 'module'})
  worker.onerror = (evt) => stop(new Error(evt.message || 'KataGo did not start.'))
  worker.onmessage = ({data}) => {
    if (data.log != null) log = data.log
    if (data.exit != null) stop(new Error(`KataGo stopped. ${log}`))
    if (!data.line || data.line[0] !== '{') return
    const answer = JSON.parse(data.line)
    const query = waiting.get(answer.id)
    if (!query) return
    if (answer.error) {
      waiting.delete(answer.id)
      query.reject(new Error(answer.error))
    } else if (!answer.isDuringSearch && answer.rootInfo) {
      query.onResult(answer)
      if (--query.left > 0) return
      waiting.delete(answer.id)
      query.resolve(answer)
    }
    rest()
  }
  worker.postMessage({command: 'analysis', model: exports.MODEL, threads: exports.threads(), parallel: true})
}

// Analyses the positions after `turns` moves; onResult gets each one's answer.
exports.analyse = (game, turns, visits, onResult = () => {}) => {
  if (!worker) start()
  clearTimeout(idle)
  const id = `${++counter}`
  return new Promise((resolve, reject) => {
    waiting.set(id, {left: turns.length, onResult, resolve, reject})
    worker.postMessage(JSON.stringify({id, ...game, analyzeTurns: turns, maxVisits: visits, analysisPVLen: 14}))
  })
}
