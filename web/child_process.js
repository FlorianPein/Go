// Stands in for Node's `child_process`: "starting" the program `katago` starts
// KataGo in a background worker of the page (docs/engine/worker.js).
//   katago -model <file in docs/engine> [-threads <n>]
const EventEmitter = require('events')

const threads = () => Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2))

function spawn(command, args = []) {
  const child = new EventEmitter()
  const stream = () => Object.assign(new EventEmitter(), {destroy() {}})
  Object.assign(child, {pid: 1, stdin: stream(), stdout: stream(), stderr: stream()})

  const option = (name, otherwise) => {
    const i = args.indexOf(name)
    return i < 0 ? otherwise : args[i + 1]
  }
  let ended = false
  let worker = null
  const end = (event, ...values) => {
    if (ended) return
    ended = true
    if (worker) worker.terminate()
    child.emit(event, ...values)
    child.stdout.emit('close')
  }
  child.kill = () => setTimeout(() => end('exit', null, 'SIGTERM'), 0)
  child.stdin.write = (text) => {
    for (const line of text.split('\n')) if (line !== '') worker.postMessage(line)
  }

  setTimeout(() => {
    if (!/(^|\/)katago$/i.test(command)) {
      return end('error', new Error('In the browser only the built-in "katago" can be started.'))
    }
    if (!window.crossOriginIsolated) {
      return end('error', new Error('KataGo needs shared memory. Reload the page once.'))
    }
    worker = new Worker(new URL('engine/worker.js', document.baseURI), {type: 'module'})
    worker.onmessage = ({data}) => {
      if (data.line != null) child.stdout.emit('data', data.line + '\n')
      else if (data.log != null) child.stderr.emit('data', data.log + '\n')
      else if (data.exit != null) end('exit', data.exit, null)
    }
    worker.onerror = (evt) => {
      child.stderr.emit('data', (evt.message || 'The KataGo worker failed') + '\n')
      end('exit', 1, null)
    }
    worker.postMessage({
      command: 'gtp',
      model: option('-model', 'g170e-b10c128.bin.gz'),
      threads: +option('-threads', threads()),
    })
    child.emit('spawn')
  }, 0)

  return child
}

module.exports = {spawn, exec: spawn}
