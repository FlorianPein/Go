// A finger on the board. The points are only about 3 mm apart on a phone, so while
// the finger is down, lines and a magnifier show the point; it can be moved, and the
// move counts when the finger is lifted. Outside the board, nothing happens.
// The board gets an ordinary mouse click, so everything else works as with a mouse.
const {el} = require('./ui')

const SMALL = 36 // px between the lines, below which there is a magnifier
const WAIT = 90 // ms until it appears, so that it doesn't flicker at every tap
const RADIUS = 66
const ZOOM = 2.4

const lines = [el('div', {className: 'web-aim'}), el('div', {className: 'web-aim'})]
const lens = el('div', {id: 'web-lens', hidden: true})
let aim = null // {board, vertices, box, side: px, columns, rows, id: of the finger, place: [column, row] or null, timer}

const boxOf = (node) => {
  const {left, top, width, height} = node.getBoundingClientRect()
  return {left, top, width, height}
}

function begin(board, touch) {
  const grid = board.querySelector('.shudan-vertices')
  const vertices = grid ? [...grid.querySelectorAll('.shudan-vertex')] : []
  if (!vertices.length) return
  const box = boxOf(grid)
  const side = boxOf(vertices[0]).width
  const columns = Math.round(box.width / side)
  aim = {board, vertices, box, side, columns, rows: Math.round(vertices.length / columns), id: touch.identifier, place: null, timer: null}
  if (side < SMALL) aim.timer = setTimeout(magnify, WAIT)
  follow(touch)
}

function follow({clientX, clientY}) {
  const {box, side, columns, rows} = aim
  const at = (value, count) => {
    const i = Math.floor(value / side)
    // A little beside the board still means its edge.
    return value < -side || value >= (count + 1) * side ? null : Math.max(0, Math.min(count - 1, i))
  }
  const [x, y] = [at(clientX - box.left, columns), at(clientY - box.top, rows)]
  const place = x == null || y == null ? null : [x, y]
  if (`${place}` === `${aim.place}` && lines[0].isConnected) return
  aim.place = place
  document.documentElement.append(...lines)
  for (const line of lines) line.hidden = !place
  if (place) {
    const [left, top] = [box.left + (x + 0.5) * side, box.top + (y + 0.5) * side]
    Object.assign(lines[0].style, {left: `${left - 1}px`, top: `${box.top}px`, width: '2px', height: `${box.height}px`})
    Object.assign(lines[1].style, {left: `${box.left}px`, top: `${top - 1}px`, width: `${box.width}px`, height: '2px'})
  }
  look()
}

function magnify() {
  const picture = aim.board.cloneNode(true)
  picture.removeAttribute('id')
  Object.assign(picture.style, {position: 'absolute', margin: 0, left: 0, top: 0, width: `${aim.board.offsetWidth}px`, transformOrigin: '0 0'})
  picture.style.boxSizing = 'border-box'
  lens.replaceChildren(picture, el('i'))
  lens.style.setProperty('--ring', `${aim.side * ZOOM}px`)
  document.documentElement.append(lens)
  look()
}

// Puts the magnifier above the finger, or beside it at the top of the screen.
function look() {
  lens.hidden = !aim.place || !lens.firstChild
  if (lens.hidden) return
  const {place: [x, y], box, side, board} = aim
  const [left, top] = [box.left + (x + 0.5) * side, box.top + (y + 0.5) * side]
  const whole = boxOf(board)
  lens.firstChild.style.transform =
    `translate(${RADIUS - (left - whole.left) * ZOOM}px, ${RADIUS - (top - whole.top) * ZOOM}px) scale(${ZOOM})`
  const above = top - RADIUS * 2 - 46
  const beside = left > innerWidth / 2 ? left - RADIUS * 2 - 50 : left + 50
  const put = above >= 0 ? [left - RADIUS, above] : [beside, Math.max(4, above)]
  lens.style.left = `${Math.max(4, Math.min(innerWidth - RADIUS * 2 - 4, put[0]))}px`
  lens.style.top = `${put[1]}px`
}

function stop() {
  if (!aim) return
  clearTimeout(aim.timer)
  aim = null
  lens.hidden = true
  lens.replaceChildren()
  for (const line of lines) line.remove()
}

const mine = (evt) => [...evt.changedTouches].find((touch) => touch.identifier === aim.id)
const options = {capture: true, passive: false}

exports.setup = () => {
  document.addEventListener('touchstart', (evt) => {
    const board = evt.target.closest && evt.target.closest('.shudan-goban')
    if (aim) return stop() // a second finger: not a move
    if (!board || evt.touches.length > 1) return
    evt.preventDefault() // no scrolling, and no mouse click of the browser's own
    begin(board, evt.changedTouches[0])
  }, options)
  document.addEventListener('touchmove', (evt) => {
    const touch = aim && mine(evt)
    if (!touch) return
    evt.preventDefault()
    follow(touch)
  }, options)
  document.addEventListener('touchend', (evt) => {
    if (!aim || !mine(evt)) return
    evt.preventDefault()
    const {place, columns, vertices} = aim
    stop()
    const vertex = place && vertices[place[1] * columns + place[0]]
    if (!vertex || !vertex.isConnected) return
    const {left, top, width, height} = boxOf(vertex)
    const at = {bubbles: true, cancelable: true, view: window, button: 0, clientX: left + width / 2, clientY: top + height / 2}
    for (const type of ['mousedown', 'mouseup', 'click']) vertex.dispatchEvent(new MouseEvent(type, at))
  }, options)
  document.addEventListener('touchcancel', stop, options)
}
