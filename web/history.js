// Undo. KataGo writes its numbers into the game twice a second, and Sabaki makes every
// change a step of its own or adds it to the one before, so Ctrl+Z took back numbers
// instead of moves. Here a change of numbers only updates the present step.
const NOTED = ['SBKV', 'SBKS']
const sabaki = () => window.__sabaki

const sameData = (a, b) => {
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...names].every((name) => NOTED.includes(name) || a[name] === b[name] || JSON.stringify(a[name]) === JSON.stringify(b[name]))
}
// Unchanged parts of a tree are the same objects, so this looks at little.
const onlyNumbers = (before, after) => {
  const left = [[before, after]]
  while (left.length) {
    const [a, b] = left.pop()
    if (a === b) continue
    if (a.id !== b.id || a.children.length !== b.children.length || !sameData(a.data, b.data)) return false
    a.children.forEach((child, i) => left.push([child, b.children[i]]))
  }
  return true
}

// The next change becomes a step of its own, however soon it comes.
exports.separate = () => {
  const {history, historyPointer} = sabaki()
  if (history[historyPointer]) history[historyPointer].timestamp = 0
}

exports.setup = () => {
  const app = sabaki()
  const record = app.recordHistory.bind(app)
  app.recordHistory = (...args) => {
    const present = app.history[app.historyPointer]
    const {gameTrees} = app.state
    if (present && present.gameTrees.length === gameTrees.length && gameTrees.every((tree, i) => onlyNumbers(present.gameTrees[i].root, tree.root))) {
      present.gameTrees = gameTrees
      return
    }
    record(...args)
  }
}
