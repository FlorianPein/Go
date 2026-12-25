// The library's screen and menu, and the note in the menu bar about the open game.
const {h, render, Component} = require('preact')
const library = require('./library')
const recorder = require('./recorder')
const reviewPanel = require('./reviewpanel')
const drillEditor = require('./drilleditor')
const drillScreen = require('./drillscreen')
const practice = require('./practice')
const phone = require('./phone')
const sync = require('./sync')
const games = require('./games')
const ui = require('./ui')

const FILES = [{extensions: ['sgf', 'gib', 'ngf', 'ugf']}]
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const say = (message) => ui.messageBox({message})
const sure = async (message, yes) => (await ui.messageBox({message, buttons: [yes, 'Cancel'], cancelId: 1})) === 0

// Runs an action and shows what went wrong, if anything.
const guard = (f) => async (...args) => {
  try {
    return await f(...args)
  } catch (err) {
    console.error(err)
    await say(`That didn't work.\n\n${err && err.message}`)
  }
}

const screen = ui.el('section', {id: 'web-library', hidden: true, tabIndex: -1})
let view = null

const show = () => {
  if (!screen.isConnected) {
    document.documentElement.append(screen)
    render(h(Library, {ref: (x) => (view = x)}), screen)
  }
  screen.hidden = false
  screen.focus()
  library.save().then(() => view.refresh())
}
const hide = () => {
  screen.hidden = true
}

const importFiles = guard(async (files, folder) => {
  if (files.length === 0) return
  const values = await ui.form(`Import ${count(files.length, 'file')}`, [
    [{name: 'folder', label: 'Folder', value: folder, suggest: (await library.list()).folders, hint: 'A/B is folder B in folder A'}],
    [{name: 'tags', label: 'Tags', suggest: (await library.list()).tags, list: true, hint: 'with commas between them'}],
  ], 'Import')
  if (!values) return
  const {added, double, unreadable} = await library.importFiles(files, {folder: values.folder, tags: library.parseTags(values.tags)})
  if (files.length === 1 && added.length === 1) {
    if (await library.open(added[0].id)) hide()
    return
  }
  show()
  await say([
    `${count(added.length, 'game')} imported.`,
    double && `${count(double, 'game')} left out: already in the library.`,
    unreadable.length && `Could not be read: ${unreadable.join(', ')}`,
  ].filter(Boolean).join('\n'))
})
const pickAndImport = async (folder = '') => importFiles(await ui.pickFiles(FILES), folder)

const addOpen = guard(async () => {
  if (drillEditor.active()) return say('Save or cancel the drill first.')
  if (library.current()) return say('This game is in the library already. Changes are saved by themselves.')
  const {folders, tags} = await library.list()
  const values = await ui.form('Add this game to the library', [
    [{name: 'folder', label: 'Folder', suggest: folders, hint: 'A/B is folder B in folder A'}],
    [{name: 'tags', label: 'Tags', suggest: tags, list: true, hint: 'with commas between them'}],
  ], 'Add')
  if (values) await library.addOpen({folder: values.folder, tags: library.parseTags(values.tags)})
})

const backup = guard(async () =>
  ui.download(`go-library-${new Date().toISOString().slice(0, 10)}.json`, await library.backup(), 'application/json'))
const restore = guard(async () => {
  const file = await ui.pickFile([{extensions: ['json']}])
  if (!file) return
  const {games, drills} = await library.restore(await file.text())
  await say(`${count(games, 'game')} and ${count(drills, 'drill')} restored.`)
})

// ---- Sync

const link = (text, href) => ui.el('a', {href, target: '_blank', rel: 'noopener', textContent: text})
const connect = async (values = {}) => {
  const steps = ui.el('ol', {},
    ui.el('li', {}, 'Once: ', link('make a private repository', 'https://github.com/new?name=go-games&visibility=private'), ' for your games, for example go-games.'),
    ui.el('li', {}, 'On each computer: ', link('make a token', 'https://github.com/settings/personal-access-tokens/new?name=Go+study&description=Go+study+app&contents=write'),
      '. Under “Repository access” choose “Only select repositories” and that repository; under “Permissions”, Contents must be “Read and write”.'),
    ui.el('li', {}, 'Paste the token here. It stays in this browser.'))
  const filled = await ui.form('Sync between computers', [
    [{name: 'repo', label: 'Private repository', value: values.repo || '', hint: 'your-name/go-games'}],
    [{name: 'token', label: 'Token', type: 'password', value: values.token || '', hint: 'github_pat_…'}],
    [{name: 'device', label: `Name of this ${ui.phone ? 'phone' : 'computer'}`, value: values.device || (ui.phone ? 'phone' : ''), hint: 'for example laptop'}],
  ], 'Connect', [ui.el('p', {textContent: 'Keeps games, reviews, drills and their days the same on all your computers, through a private repository on GitHub.'}), steps])
  if (!filled) return
  ui.flash('Connecting…')
  const problem = await sync.connect(filled)
  if (!problem) return ui.flash('Connected and synced')
  ui.flash('')
  await say(problem)
  return connect(filled)
}
const lastSync = ({last}) => (last ? `Last synced ${new Date(last).toLocaleString()}.` : 'Not synced yet.')
const showSync = guard(async () => {
  const state = sync.state()
  if (!state) return connect()
  const answer = await ui.messageBox({
    message: [`This ${ui.phone ? 'phone' : 'computer'} (${state.device}) syncs with ${state.repo}.`, lastSync(state), state.error].filter(Boolean).join('\n\n'),
    buttons: ['Sync now', 'Disconnect', 'Close'], cancelId: 2,
  })
  if (answer === 0) await sync.now()
  if (answer === 1 && (await sure(`Stop syncing on this ${ui.phone ? 'phone' : 'computer'}?\n\nEverything stays here and on GitHub.`, 'Disconnect'))) sync.disconnect()
})
const syncStatus = () => {
  const state = sync.state()
  if (!state) return ui.setSide('')
  ui.setSide(state.running ? 'Syncing…' : state.error ? '⚠ Not synced' : 'Synced', state.error || lastSync(state), !!state.error && !state.running, showSync)
}

// ---- The screen

const COLUMNS = [
  ['date', 'Date'], ['black', 'Black'], ['white', 'White'], ['result', 'Result'],
  ['moves', 'Moves'], ['reviewed', 'Reviewed'], ['folder', 'Folder'], ['tags', 'Tags'],
]
const ALL = null // every folder

class Library extends Component {
  constructor() {
    super()
    this.state = {
      games: [], folders: [], tags: [], loaded: false,
      folder: ALL, tag: [], search: '', sort: 'date', down: true, chosen: new Set(), drag: false, open: false,
    }
    library.events.on('change', () => !screen.hidden && this.refresh())
  }

  refresh = guard(async () => {
    const list = await library.list()
    this.setState(({folder, tag, chosen}) => ({
      ...list, loaded: true,
      folder: folder === ALL || folder === '' || list.folders.includes(folder) ? folder : ALL,
      tag: tag.filter((x) => list.tags.includes(x)),
      chosen: new Set(list.games.map((x) => x.id).filter((id) => chosen.has(id))),
    }))
  })

  shown() {
    const {games: all, folder, tag, search, sort, down} = this.state
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    const value = (game) => (sort === 'tags' ? game.tags.join() : sort === 'reviewed' ? game.reviewed || 0 : game[sort])
    return all
      .filter((game) => folder === ALL || game.folder === folder || (folder && game.folder.startsWith(folder + '/')))
      .filter((game) => tag.every((x) => game.tags.includes(x)))
      .filter((game) => {
        const text = [game.black, game.white, game.blackRank, game.whiteRank, game.date, game.event, game.result, game.folder, ...game.tags].join(' ').toLowerCase()
        return words.every((word) => text.includes(word))
      })
      .sort((a, b) => {
        const [x, y] = [value(a), value(b)]
        const order = typeof x === 'number' ? x - y : x.localeCompare(y, undefined, {numeric: true})
        return (down ? -order : order) || b.created - a.created
      })
  }

  open = guard(async (id) => {
    if (await library.open(id)) hide()
  })

  newFolder = guard(async () => {
    const {folder} = this.state
    const values = await ui.form(folder ? `New folder in ${folder}` : 'New folder', [[{name: 'name', label: 'Name'}]], 'Create')
    if (values && values.name) this.setState({folder: await library.addFolder((folder ? folder + '/' : '') + values.name)})
  })
  renameFolder = guard(async () => {
    const {folder} = this.state
    const values = await ui.form('Rename or move folder', [[{name: 'name', label: 'Name', value: folder, hint: 'A/B is folder B in folder A'}]], 'Rename')
    const to = values && values.name.split('/').map((x) => x.trim()).filter(Boolean).join('/')
    if (!to || to === folder) return
    if (to.startsWith(folder + '/')) return say('A folder can’t be moved into itself.')
    await library.moveFolder(folder, to)
    this.setState({folder: to})
  })
  deleteFolder = guard(async () => {
    const {folder} = this.state
    const parent = folder.split('/').slice(0, -1).join('/')
    if (!(await sure(`Delete the folder “${folder}”?\n\nIts games are kept and move ${parent ? `to “${parent}”` : 'out of it'}.`, 'Delete folder'))) return
    await library.moveFolder(folder, parent)
    this.setState({folder: parent || ALL})
  })

  move = guard(async () => {
    const ids = [...this.state.chosen]
    const values = await ui.form(`Move ${count(ids.length, 'game')}`, [
      [{name: 'folder', label: 'To folder', suggest: this.state.folders, hint: 'empty for no folder'}],
    ], 'Move')
    if (values) await library.update(ids, () => ({folder: values.folder}))
  })
  tagGames = guard(async () => {
    const {chosen, games: all, tags} = this.state
    const picked = all.filter((game) => chosen.has(game.id))
    const common = tags.filter((tag) => picked.every((game) => game.tags.includes(tag)))
    const values = await ui.form(`Tags of ${count(picked.length, 'game')}`, [
      [{name: 'tags', label: picked.length > 1 ? 'Tags they all have' : 'Tags', value: common.join(', '), suggest: tags, list: true, hint: 'with commas between them'}],
    ], 'Save')
    if (!values) return
    const wanted = library.parseTags(values.tags)
    // Tags only some of them have stay as they are.
    await library.update([...chosen], (game) => ({tags: [...game.tags.filter((x) => !common.includes(x)), ...wanted]}))
  })
  remove = guard(async () => {
    const ids = [...this.state.chosen]
    if (await sure(`Delete ${count(ids.length, 'game')} from the library?\n\nThis can’t be undone.`, 'Delete')) await library.remove(ids)
  })

  drop = (evt) => {
    evt.preventDefault()
    this.setState({drag: false})
    const id = evt.dataTransfer.getData('text/x-go-games')
    if (!id) importFiles([...evt.dataTransfer.files], this.state.folder || '')
  }

  folderRow(folder, text, depth, n) {
    const drop = (evt) => {
      const ids = evt.dataTransfer.getData('text/x-go-games')
      if (!ids) return
      evt.preventDefault()
      evt.stopPropagation()
      guard(library.update)(JSON.parse(ids), () => ({folder: folder || ''}))
    }
    return h('button', {
      type: 'button', key: `f:${folder}`, class: 'folder' + (this.state.folder === folder ? ' current' : ''),
      style: {paddingLeft: 12 + depth * 16},
      onClick: () => this.setState({folder, chosen: new Set(), open: false}),
      ...(folder === ALL ? {} : {onDragOver: (evt) => evt.preventDefault(), onDrop: drop}),
    }, h('span', {}, text), h('small', {}, n))
  }

  render(_, {games: all, folders, tags, loaded, folder, tag, search, sort, down, chosen, drag, open}) {
    const list = this.shown()
    const inside = (name) => all.filter((game) => game.folder === name || game.folder.startsWith(name + '/')).length
    const allChosen = list.length > 0 && list.every((game) => chosen.has(game.id))
    const choose = (ids, on) => {
      const set = new Set(chosen)
      ids.forEach((id) => (on ? set.add(id) : set.delete(id)))
      this.setState({chosen: set})
    }
    const button = (text, onClick, props = {}) => h('button', {type: 'button', onClick, ...props}, text)
    const current = library.current()

    return h('div', {
      class: 'frame' + (drag ? ' drag' : ''),
      onDragOver: (evt) => {
        evt.preventDefault()
        if (!drag && evt.dataTransfer.types.includes('Files')) this.setState({drag: true})
      },
      onDragLeave: (evt) => evt.target === evt.currentTarget && this.setState({drag: false}),
      onDrop: this.drop,
    },
      h('div', {class: 'web-top'},
        h('h1', {}, 'Game library'),
        button('Record a game', () => (hide(), guard(recorder.start)(folder || '')), {class: 'main'}),
        button('Import SGF…', () => pickAndImport(folder || ''), {class: 'main'}),
        h('input', {
          type: 'search', placeholder: 'Search players, dates, events, tags', value: search, 'aria-label': 'Search',
          onInput: (evt) => this.setState({search: evt.target.value}),
        }),
        ui.phone ? button('‹', hide, {class: 'back', 'aria-label': 'Back'}) : button('Back to the board', hide)),
      h('div', {class: 'columns'},
        // On a phone folders, tags and the rest are folded away.
        ui.phone && h('button', {type: 'button', class: 'fold', 'aria-expanded': open, onClick: () => this.setState({open: !open})},
          [folder === ALL ? 'All games' : folder || 'No folder', ...tag].join(' · '), h('small', {}, ` ${list.length}`)),
        (!ui.phone || open) && h('div', {class: 'web-side'},
          this.folderRow(ALL, 'All games', 0, all.length),
          folders.map((name) => this.folderRow(name, name.split('/').pop(), name.split('/').length - 1, inside(name))),
          folders.length > 0 && this.folderRow('', 'No folder', 0, all.filter((game) => !game.folder).length),
          h('div', {class: 'actions'},
            button('New folder', this.newFolder),
            folder && button('Rename', this.renameFolder),
            folder && button('Delete', this.deleteFolder)),
          tags.length > 0 && h('h2', {}, 'Tags'),
          h('div', {class: 'tags'}, tags.map((name) =>
            h('button', {
              type: 'button', key: name, class: 'tag' + (tag.includes(name) ? ' current' : ''), 'aria-pressed': tag.includes(name),
              onClick: () => this.setState({tag: tag.includes(name) ? tag.filter((x) => x !== name) : [...tag, name], chosen: new Set()}),
            }, name))),
          ui.phone && h('label', {class: 'sort'}, 'Sort by ', h('select', {
            value: sort, onChange: (evt) => this.setState({sort: evt.target.value, down: ['date', 'moves', 'reviewed'].includes(evt.target.value), open: false}),
          }, COLUMNS.map(([key, text]) => h('option', {key, value: key, selected: key === sort}, text)))),
          h('div', {class: 'actions backup'},
            button('Sync…', showSync, {title: 'Keeps several computers in step'}),
            button('Backup', backup, {title: 'Saves the whole library and the drills as one file'}),
            button('Restore…', restore, {title: 'Adds the games of a backup'}))),
        h('div', {class: 'web-games'},
          chosen.size > 0 && h('div', {class: 'selection'},
            h('span', {}, `${chosen.size} selected`),
            button('Move to folder…', this.move), button('Tags…', this.tagGames), button('Delete', this.remove),
            ui.phone && button('Select all', () => choose(list.map((x) => x.id), true)),
            button('Clear selection', () => this.setState({chosen: new Set()}))),
          list.length > 0
            ? h('table', {},
                h('thead', {}, h('tr', {},
                  h('th', {class: 'check'}, h('input', {
                    type: 'checkbox', checked: allChosen, 'aria-label': 'Select all',
                    onChange: (evt) => choose(list.map((x) => x.id), evt.target.checked),
                  })),
                  COLUMNS.map(([key, text]) => h('th', {key, class: key},
                    button(text + (sort === key ? (down ? ' ↓' : ' ↑') : ''), () =>
                      this.setState(sort === key ? {down: !down} : {sort: key, down: ['date', 'moves', 'reviewed'].includes(key)})))))),
                h('tbody', {}, list.map((game) =>
                  h('tr', {
                    key: game.id, tabIndex: 0, draggable: true,
                    class: (chosen.has(game.id) ? 'chosen ' : '') + (current && current.id === game.id ? 'open' : ''),
                    onClick: () => this.open(game.id),
                    onKeyDown: (evt) => evt.key === 'Enter' && evt.target === evt.currentTarget && this.open(game.id),
                    onDragStart: (evt) =>
                      evt.dataTransfer.setData('text/x-go-games', JSON.stringify(chosen.has(game.id) ? [...chosen] : [game.id])),
                  },
                    h('td', {class: 'check', onClick: (evt) => evt.stopPropagation()}, h('input', {
                      type: 'checkbox', checked: chosen.has(game.id), 'aria-label': `Select ${games.title(game)}`,
                      onChange: (evt) => choose([game.id], evt.target.checked),
                    })),
                    h('td', {class: 'date'}, game.date),
                    h('td', {class: 'black'}, game.black || '?', ' ', h('small', {}, game.blackRank)),
                    h('td', {class: 'white'}, game.white || '?', ' ', h('small', {}, game.whiteRank)),
                    h('td', {class: 'result'}, game.recording ? h('em', {}, 'recording') : game.result),
                    h('td', {class: 'moves'}, game.moves),
                    h('td', {class: 'reviewed'}, game.reviewed ? '✓' : ''),
                    h('td', {class: 'folder'}, game.folder),
                    h('td', {class: 'tags'}, game.tags.map((name) => h('span', {key: name, class: 'tag'}, name)))))))
            : loaded && h('p', {class: 'empty'}, all.length === 0
                ? `No games yet. Record one move by move, or import SGF files${ui.phone ? '' : ': with the button or by dropping them here'}.`
                : 'No games here match.'))))
  }
}

// ---- Menu and status

exports.setup = () => {
  library.start()
  recorder.setup()
  reviewPanel.setup(addOpen)
  drillEditor.setup()
  drillScreen.setup()
  practice.setup() // after the list: Escape goes back there, and no further
  const status = () => {
    const game = library.current()
    ui.setStatus(game ? `${games.title(game)}${game.folder ? ` · ${game.folder}` : ''} · saved in the library` : 'Not in the library')
    document.title = game ? `${games.title(game)} · Go study` : 'Go study'
  }
  library.events.on('open', status)
  library.events.on('change', status)
  status()
  ui.closeOnEscape(screen, hide)
  sync.events.on('state', syncStatus)
  sync.setup()
  if (ui.phone) return phone.setup({showLibrary: show, showSync, addOpen})
  // Only now, so that nothing is chosen before everything is ready
  ui.setOwnMenus([{
    label: 'Library',
    submenu: [
      {label: 'Open Library', action: show},
      {type: 'separator'},
      {label: 'Record a Game…', action: () => guard(recorder.start)()},
      {label: 'Import SGF…', action: () => pickAndImport()},
      {label: 'Add This Game to the Library…', action: addOpen},
      {type: 'separator'},
      {label: 'Sync between Computers…', action: showSync},
    ],
  }, {
    label: 'Review',
    submenu: [
      {label: 'Review This Game…', action: () => reviewPanel.start(addOpen)},
      {label: 'Show or Hide the Review', action: reviewPanel.toggle},
    ],
  }, {
    label: 'Drills',
    submenu: [
      {label: 'Practise Drills', action: () => practice.start()},
      {label: 'All Drills', action: drillScreen.show},
      {label: 'Upload Drills…', action: drillScreen.upload},
      {label: 'Create Drill from This Position…', action: drillEditor.createHere},
    ],
  }])
}
