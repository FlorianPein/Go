// Runs KataGo (katago.mjs) in a background worker.
// The first message starts it: {command: 'gtp' | 'analysis', model, threads, parallel}.
// With `parallel`, analysis looks at as many positions at once as there are threads.
// After that, a string is a line of input. It answers with {line}, a line of
// output, {log}, a line of its log, and {exit}, its exit code.

// Multiplies and adds with "relaxed SIMD": faster, but not in every browser.
const relaxed = WebAssembly.validate(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1,
  123, 3, 2, 1, 0, 10, 19, 1, 17, 0, 65, 0, 253, 15, 65, 0, 253, 15, 65, 0, 253, 15, 253, 133, 2, 11))

const fail = (err) => {
  postMessage({log: 'KataGo: ' + (err && err.message || err)})
  postMessage({exit: 1})
}

async function get(url) {
  const response = await fetch(new URL(url, import.meta.url))
  if (!response.ok) throw new Error(`could not load ${url} (${response.status})`)
  return response
}

async function network(file) {
  const bytes = new Uint8Array(await (await get(file)).arrayBuffer())
  // Some servers unpack .gz files themselves.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(unpacked).arrayBuffer())
}

const config = (command, threads, parallel) => Object.entries({
  logToStderr: true,
  numSearchThreads: parallel ? 1 : threads,
  nnMaxBatchSize: threads,
  nnMutexPoolSizePowerOfTwo: 10,
  nodeTableShardsPowerOfTwo: 11,
  nnCacheSizePowerOfTwo: 14,
  ...(command === 'gtp'
    ? {
        rules: 'japanese',
        ponderingEnabled: false,
        logSearchInfo: false,
        logAllGTPCommunication: false,
        maxVisits: 500, // for a move it plays; analysis goes on until you move on
        maxTime: 10,
      }
    : {numAnalysisThreads: parallel ? threads : 1, numEigenThreadsPerModel: threads, reportAnalysisWinratesAs: 'BLACK'}),
}).map(([key, value]) => `${key} = ${value}\n`).join('')

async function start({command, model, threads, parallel}) {
  const [{default: KataGo}, wasm, weights] = await Promise.all([
    import('./katago.mjs'),
    get(relaxed ? 'katago-relaxed.wasm' : 'katago.wasm')
      .then((response) => response.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    network(model),
  ])
  return KataGo({
    arguments: [command, '-config', '/engine.cfg', '-model', '/model.bin'],
    instantiateWasm: (imports, ready) => {
      WebAssembly.instantiate(wasm, imports).then((instance) => ready(instance, wasm)).catch(fail)
    },
    preRun: [(module) => {
      module.FS.writeFile('/engine.cfg', config(command, threads, parallel))
      module.FS.writeFile('/model.bin', weights, {canOwn: true})
    }],
    print: output,
    printErr: (log) => postMessage({log}),
    onAbort: fail,
    onExit: (exit) => postMessage({exit}),
  })
}

// Sabaki lets KataGo analyse a position until you move on, and KataGo sets
// itself no limit. Its memory is limited to 2 GB, so stop it after this many
// visits. Any command ends an analysis; the answer to ours is kept from Sabaki.
const ENOUGH = 100000
const STOP = '987654321'
let stopping = false
let hidden = 0

function output(line) {
  if (hidden > 0) return hidden--
  if (line.startsWith(`=${STOP}`)) {
    stopping = false
    hidden = 1 // the empty line that ends the answer
    return
  }
  postMessage({line})
  if (!stopping && line.startsWith('info ')) {
    let visits = 0
    for (const [, n] of line.matchAll(/info move \S+ visits (\d+)/g)) visits += +n
    if (visits >= ENOUGH) {
      stopping = true
      input(`${STOP} protocol_version`)
    }
  }
}

const input = (line) =>
  katago.then((module) => module.ccall('katago_input', null, ['string'], [line])).catch(() => {})

let katago = null
onmessage = ({data}) => {
  if (typeof data !== 'string') {
    katago = start(data)
    katago.catch(fail)
  } else {
    input(data)
  }
}
