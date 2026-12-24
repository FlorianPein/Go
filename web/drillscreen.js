// The list of all drills.
const {h, render, Component} = require('preact')
const {sgf: sgfFormat} = require('../sabaki/src/modules/fileformats/index.js')
const drills = require('./drills')
const editor = require('./drilleditor')
const practice = require('./practice')
const schedule = require('./schedule')
const ui = require('./ui')

const NAMES = {B: 'Black', W: 'White'}
const ALL = null
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const guard = (f) => async (...args) => {
  try {
    return await f(...args)
  } catch (err) {
    console.error(err)
    await ui.messageBox({message: `That didn't work.\n\n${err && err.message}`})
  }
}

const screen = ui.el('section', {id: 'web-drills', hidden: true, tabIndex: -1})
let view = null
const show = () => {
  if (!screen.isConnected) {
    document.documentElement.append(screen)
    render(h(Drills, {ref: (x) => (view = x)}), screen)
  }
  screen.hidden = false
  screen.focus()
  view.refresh()
}
const hide = () => {
  screen.hidden = true
}
exports.show = show

// A small picture of the starting position.
const pictures = new Map() // drill id -> [changed, picture]
function picture(drill) {
  const known = pictures.get(drill.id)
  if (known && known[0] === drill.changed) return known[1]
  const {board, last} = drills.position(drills.path(sgfFormat.parse(drill.sgf)[0].root, drill.start))
  const {width, height} = board
  const lines = [...Array(width)].map((_, x) => `M${x} 0V${height - 1}`).concat([...Array(height)].map((_, y) => `M0 ${y}H${width - 1}`)).join('')
  const stones = board.signMap.flatMap((row, y) => row.map((sign, x) => sign && h('circle', {cx: x, cy: y, r: 0.48, class: sign > 0 ? 'black' : 'white'})))
  const result = h('svg', {viewBox: `-1 -1 ${width + 1} ${height + 1}`, 'aria-hidden': 'true'},
    h('path', {d: lines}), stones, last && h('circle', {cx: last[0], cy: last[1], r: 0.2, class: 'last'}))
  pictures.set(drill.id, [drill.changed, result])
  return result
}

class Drills extends Component {
  constructor() {
    super()
    this.state = {list: [], progress: new Map(), loaded: false, tag: ALL, search: '', chosen: new Set()}
    drills.events.on('change', () => !screen.hidden && this.refresh())
  }

  refresh = guard(async () => {
    const list = (await drills.list()).sort((a, b) => b.created - a.created)
    const progress = await drills.progress()
    this.setState(({chosen, tag}) => ({
      list, progress, loaded: true, tag: list.some((drill) => drill.tag === tag) ? tag : ALL,
      chosen: new Set(list.map((x) => x.id).filter((id) => chosen.has(id))),
    }))
  })

  open = guard(async (drill) => {
    if (editor.active()) return ui.messageBox({message: 'Save or cancel the drill you are making first.'})
    hide()
    await editor.edit(drill, show)
  })

  try = guard(async (drill) => {
    hide()
    await practice.tryOut(drill, {done: show})
  })

  practise = guard(async () => {
    hide()
    await practice.start(this.state.tag, show)
  })

  setTag = guard(async () => {
    const {chosen, list} = this.state
    const picked = list.filter((drill) => chosen.has(drill.id))
    const same = picked.every((drill) => drill.tag === picked[0].tag) ? picked[0].tag : ''
    const values = await ui.form(`Tag of ${count(picked.length, 'drill')}`, [
      [{name: 'tag', label: 'Tag', value: same, suggest: drills.tags(list), hint: 'empty for no tag'}],
    ], 'Save')
    if (values) await drills.save(picked.map((drill) => ({...drill, tag: drills.cleanTag(values.tag), changed: Date.now()})))
  })

  remove = guard(async () => {
    const ids = [...this.state.chosen]
    const answer = await ui.messageBox({message: `Delete ${count(ids.length, 'drill')}?\n\nThis can’t be undone.`, buttons: ['Delete', 'Cancel'], cancelId: 1})
    if (answer === 0) await drills.remove(ids)
  })

  render(_, {list, progress, loaded, tag, search, chosen}) {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    const shown = list.filter((drill) => tag === ALL || drill.tag === tag).filter((drill) => {
      const text = [drill.text, drill.tag, drill.note, drill.game && drill.game.title].join(' ').toLowerCase()
      return words.every((word) => text.includes(word))
    })
    const choose = (ids, on) => {
      const set = new Set(chosen)
      ids.forEach((id) => (on ? set.add(id) : set.delete(id)))
      this.setState({chosen: set})
    }
    const button = (text, onClick, props = {}) => h('button', {type: 'button', onClick, ...props}, text)
    const now = Date.now()
    const left = (value) => schedule.counts(value === ALL ? list : list.filter((drill) => drill.tag === value), progress, now).all
    const row = (value, text, n) => button([h('span', {}, text), h('small', {}, left(value) ? `${left(value)} due · ${n}` : n)], () => this.setState({tag: value, chosen: new Set()}),
      {key: `t:${value}`, class: 'folder' + (tag === value ? ' current' : '')})
    const having = (value) => list.filter((drill) => drill.tag === value).length

    return h('div', {class: 'frame'},
      h('div', {class: 'web-top'},
        h('h1', {}, 'Drills'),
        h('input', {
          type: 'search', placeholder: 'Search texts, tags, games', value: search, 'aria-label': 'Search',
          onInput: (evt) => this.setState({search: evt.target.value}),
        }),
        list.length > 0 && button(left(tag) ? `Practise ${left(tag)}${tag ? ` · ${tag}` : ''}` : 'Nothing due', this.practise, {class: left(tag) ? 'main' : '', disabled: !left(tag)}),
        button('Back to the board', hide)),
      h('div', {class: 'columns'},
        h('div', {class: 'web-side'},
          row(ALL, 'All drills', list.length),
          drills.tags(list).filter(having).map((value) => row(value, value, having(value))),
          list.some((drill) => drill.tag) && having('') > 0 && row('', 'No tag', having(''))),
        h('div', {class: 'web-games'},
          chosen.size > 0 && h('div', {class: 'selection'},
            h('span', {}, `${chosen.size} selected`),
            button('Tag…', this.setTag), button('Delete', this.remove),
            button('Clear selection', () => this.setState({chosen: new Set()}))),
          shown.length > 0
            ? h('table', {},
                h('thead', {}, h('tr', {},
                  h('th', {class: 'check'}, h('input', {
                    type: 'checkbox', checked: shown.every((drill) => chosen.has(drill.id)), 'aria-label': 'Select all',
                    onChange: (evt) => choose(shown.map((x) => x.id), evt.target.checked),
                  })),
                  ['Position', 'Text', 'Tag', 'From', 'Made', 'Next', ''].map((name) => h('th', {key: name, class: 'name'}, name)))),
                h('tbody', {}, shown.map((drill) =>
                  h('tr', {
                    key: drill.id, tabIndex: 0, class: chosen.has(drill.id) ? 'chosen' : '',
                    onClick: () => this.open(drill),
                    onKeyDown: (evt) => evt.key === 'Enter' && evt.target === evt.currentTarget && this.open(drill),
                  },
                    h('td', {class: 'check', onClick: (evt) => evt.stopPropagation()}, h('input', {
                      type: 'checkbox', checked: chosen.has(drill.id), 'aria-label': `Select ${drill.text || 'this drill'}`,
                      onChange: (evt) => choose([drill.id], evt.target.checked),
                    })),
                    h('td', {class: 'picture'}, picture(drill)),
                    h('td', {class: 'text'}, drill.text || `${NAMES[drill.side]} to play`, h('br'), h('small', {}, `You play ${NAMES[drill.side]}`)),
                    h('td', {class: 'tags'}, drill.tag && h('span', {class: 'tag'}, drill.tag)),
                    h('td', {class: 'game'}, drill.game ? [drill.game.title, h('br'), h('small', {}, `after move ${drill.game.move}`)] : ''),
                    h('td', {class: 'date'}, new Date(drill.created).toLocaleDateString()),
                    h('td', {class: 'next'}, schedule.when(progress.get(drill.id), now)),
                    h('td', {class: 'try', onClick: (evt) => evt.stopPropagation()}, button('Try', () => this.try(drill), {title: 'Doesn’t change when it comes back'}))))))
            : loaded && h('p', {class: 'empty'}, list.length === 0
                ? 'No drills yet. Open a game, right-click a move on the board or in the tree and choose “Create Drill from This Position…”.'
                : 'No drills here match.'))))
  }
}

exports.setup = () => ui.closeOnEscape(screen, hide)
