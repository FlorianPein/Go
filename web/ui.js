// The parts of the screen a desktop program gets from the system: menu bar,
// context menus, message boxes, file dialogs.
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
exports.el = el
// Whether this is a phone, see docs/index.html
exports.phone = document.documentElement.classList.contains('web-phone')
// The same words for a finger
exports.touched = (text) => (exports.phone ? text.replace(/\bclick\b/g, 'touch').replace(/\bClick\b/g, 'Touch') : text)
const label = (text = '') => text.replace(/&(?=\S)/g, '')

// ---- Menus

const mac = /Mac|iPhone|iPad/.test(navigator.platform)
const shortcut = (text) =>
  text.replace('CmdOrCtrl', mac ? '⌘' : 'Ctrl').replace('Plus', '+')

// Entries that only make sense in a desktop program.
const shown = (item) =>
  item && item.visible !== false && !item.role && !['newWindow', 'quit', 'checkForUpdates'].includes(item.clickMain)

function menuList(items, choose) {
  const list = el('ul', {className: 'web-menu'})
  let separator = false
  for (const item of items.filter(shown)) {
    if (item.type === 'separator') {
      separator = list.childElementCount > 0
      continue
    }
    if (separator) list.append(el('li', {className: 'separator'}))
    separator = false
    const entry = el('li', {tabIndex: -1},
      el('span', {className: 'check', textContent: item.checked ? '✓' : ''}),
      el('span', {className: 'label', textContent: label(item.label)}),
      el('span', {className: 'keys', textContent: item.submenu ? '▸' : item.accelerator ? shortcut(item.accelerator) : ''}))
    if (item.enabled === false) entry.classList.add('disabled')
    if (item.submenu) entry.append(menuList(item.submenu, choose))
    else {
      entry.addEventListener('click', (evt) => {
        evt.stopPropagation()
        if (item.enabled === false) return
        closeMenus()
        // Our own entries bring their action; Sabaki's have an id.
        if (item.action) item.action()
        else choose(item.id)
      })
    }
    list.append(entry)
  }
  return list
}

const bar = el('nav', {id: 'web-menubar'})
let popup = null
let keys = [] // [accelerator, id]

function closeMenus() {
  if (popup) popup.remove()
  popup = null
  for (const open of bar.querySelectorAll('.open')) open.classList.remove('open')
}

let own = [] // our own menus, before Sabaki's
const status = el('span', {className: 'status'})
let shownBefore = null
exports.setOwnMenus = (menus) => {
  own = menus
  if (shownBefore) exports.showMenuBar(...shownBefore)
}
exports.setStatus = (text, title = '') => Object.assign(status, {textContent: text, title})

// A button at the right of the menu bar, for the sync; no text hides it.
const side = el('button', {type: 'button', className: 'side', hidden: true})
exports.setSide = (text, title = '', bad = false, action = null) => {
  Object.assign(side, {textContent: text, title, hidden: !text, onclick: () => (side.blur(), action())})
  side.classList.toggle('bad', bad)
}

// Says something in the menu bar for a few seconds.
const flash = el('span', {className: 'flash', hidden: true})
flash.setAttribute('role', 'status')
let flashing = null
exports.flash = (text) => {
  Object.assign(flash, {textContent: text, hidden: false})
  clearTimeout(flashing)
  flashing = setTimeout(() => (flash.hidden = true), 5000)
}

// A phone has no menu bar and puts these elsewhere, see phone.js.
exports.parts = {flash, status, side}

exports.showMenuBar = (sabakis, choose) => {
  if (exports.phone) return
  shownBefore = [sabakis, choose]
  const template = [...own, ...sabakis]
  const open = [...bar.children].findIndex((x) => x.classList.contains('open'))
  keys = []
  const collect = (items) => {
    for (const item of items.filter(shown)) {
      if (item.submenu) collect(item.submenu)
      else if (item.accelerator && item.enabled !== false) keys.push([item.accelerator, item.id, choose])
    }
  }
  collect(sabakis)
  bar.replaceChildren(...template.filter(shown).map((menu) => {
    const button = el('div', {className: 'menu', tabIndex: -1}, label(menu.label), menuList(menu.submenu, choose))
    button.addEventListener('click', () => {
      const wasOpen = button.classList.contains('open')
      closeMenus()
      if (!wasOpen) button.classList.add('open')
    })
    button.addEventListener('mouseenter', () => {
      if (!bar.querySelector('.open') || button.classList.contains('open')) return
      closeMenus()
      button.classList.add('open')
    })
    return button
  }))
  bar.append(flash, status, side)
  if (open >= 0 && bar.children[open]) bar.children[open].classList.add('open')
  // Beside the body, not in it: Sabaki owns everything in the body.
  if (!bar.isConnected) document.documentElement.insertBefore(bar, document.body)
}
exports.setMenuBarVisible = (on) => {
  document.documentElement.classList.toggle('web-no-menubar', !on)
  window.dispatchEvent(new Event('resize'))
}

// Runs f, which may open a popup menu, and adds entries to it. If it opens none,
// they get a menu of their own.
let added = null
exports.withEntries = (entries, f, {x, y}) => {
  added = [...entries, ...(added || [])] // it can be called within itself
  const result = f()
  if (added && added.length) exports.popupMenu([], x, y)
  added = null
  return result
}

exports.popupMenu = (template, x = 0, y = 0, choose) => {
  if (added) template = [...template, ...(template.length ? [{type: 'separator'}] : []), ...added]
  added = null
  closeMenus()
  popup = menuList(template, choose)
  popup.classList.add('popup')
  document.documentElement.append(popup)
  const {width, height} = popup.getBoundingClientRect()
  const top = document.body.getBoundingClientRect().top
  popup.style.left = Math.max(0, Math.min(x, innerWidth - width)) + 'px'
  popup.style.top = Math.max(0, Math.min(y + top, innerHeight - height)) + 'px'
}

window.addEventListener('mousedown', (evt) => {
  if (!evt.target.closest || !evt.target.closest('.web-menu, #web-menubar')) closeMenus()
}, true)

window.addEventListener('keydown', (evt) => {
  if (evt.key === 'Escape') closeMenus()
  // The library and dialogs are in front of the board.
  if (document.querySelector('dialog[open], #web-library:not([hidden]), #web-drills:not([hidden]), #web-practice:not([hidden])')) return
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)
  for (const [accelerator, id, choose] of keys) {
    const parts = accelerator.split('+')
    const key = parts.pop()
    const wanted = {Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown', Plus: '+'}[key] || key
    const ctrl = parts.includes('CmdOrCtrl')
    if (evt.key.toLowerCase() !== wanted.toLowerCase()) continue
    if (ctrl !== (evt.ctrlKey || evt.metaKey) || parts.includes('Alt') !== evt.altKey) continue
    if (wanted !== '+' && parts.includes('Shift') !== evt.shiftKey) continue
    if (typing && !(ctrl && /^[a-z]$/i.test(key) && !/^[zxcva]$/i.test(key)) && !/^F\d/.test(key)) return
    // Sabaki itself listens for these.
    if (['ArrowUp', 'ArrowDown'].includes(wanted) && parts.length === 0) return
    if (ctrl && key === 'Z') return
    evt.preventDefault()
    choose(id)
    return
  }
}, true)

// A screen in front of the board: Escape closes it, wherever the focus is, and its
// keys don't reach the board.
exports.closeOnEscape = (screen, close) => {
  screen.addEventListener('keydown', (evt) => evt.stopPropagation())
  window.addEventListener('keydown', (evt) => {
    if (evt.key !== 'Escape' || screen.hidden || document.querySelector('dialog[open]')) return
    evt.stopPropagation()
    close()
  }, true)
}

// ---- Dialogs

function dialog(content, buttons, cancelId, check = () => true) {
  return new Promise((resolve) => {
    const box = el('dialog', {className: 'web-dialog'}, ...content)
    const close = (value) => {
      box.close()
      box.remove()
      resolve(value)
    }
    const row = el('div', {className: 'buttons'})
    buttons.forEach((text, i) => {
      const button = el('button', {type: 'button', textContent: text, autofocus: i === 0 && !content.some((x) => x.querySelector && x.querySelector('input, select'))})
      button.addEventListener('click', () => (i === cancelId || check()) && close(i))
      row.append(button)
    })
    box.append(row)
    box.addEventListener('cancel', (evt) => {
      evt.preventDefault()
      close(cancelId)
    })
    // Keep keys typed here away from the board.
    box.addEventListener('keydown', (evt) => {
      evt.stopPropagation()
      if (evt.key === 'Enter' && evt.target.tagName === 'INPUT' && check()) close(0)
    })
    document.documentElement.append(box)
    box.showModal()
  })
}

exports.messageBox = ({message, buttons = ['OK'], cancelId = 0}) =>
  dialog([el('p', {textContent: message})], buttons.map(label), cancelId)

exports.askName = async (title, name) => {
  const input = el('input', {type: 'text', value: name, autofocus: true})
  const answer = await dialog([el('p', {textContent: title}), input], ['Save', 'Cancel'], 1)
  const text = input.value.trim()
  if (answer !== 0 || !text) return null
  return /\.\w+$/.test(text) ? text : text + '.sgf'
}

// Asks for several values. `rows` is a list of rows of fields:
//   {name, label, type, value, options: [[value, text]], suggest: [text], hint, short,
//    list: suggestions complete the part after the last comma, showIf: (values) => bool}
// Answers with {name: text}, or null if cancelled. `about`: elements shown above.
let forms = 0
exports.form = async (title, rows, submit, about = []) => {
  const fields = rows.flat()
  const inputs = {}
  const values = () => Object.fromEntries(fields.map(({name}) => [name, inputs[name].value.trim()]))
  const content = rows.map((row) =>
    el('div', {className: 'row'}, ...row.map((field) => {
      const {name, options, type = 'text', value = '', suggest = [], hint = '', short} = field
      const input = options
        ? el('select', {name}, ...options.map(([value, text]) => el('option', {value, textContent: text})))
        : el('input', {name, type, placeholder: hint, autocomplete: 'off'})
      for (const key of ['step', 'min']) if (field[key] != null) input[key] = field[key]
      input.value = options && !options.some(([x]) => x === value) ? options[0][0] : value
      inputs[name] = input
      const wrap = el('label', {className: short ? 'short' : ''}, field.label, input)
      if (suggest.length) {
        const list = el('datalist', {id: `web-suggest-${++forms}`})
        const fill = () => {
          const before = field.list ? input.value.slice(0, input.value.lastIndexOf(',') + 1) : ''
          list.replaceChildren(...suggest.map((text) => el('option', {value: before ? `${before} ${text}` : text})))
        }
        fill()
        input.addEventListener('input', fill)
        input.setAttribute('list', list.id)
        wrap.append(list)
      }
      return wrap
    })))
  const update = () => {
    for (const {name, showIf} of fields) if (showIf) inputs[name].parentElement.hidden = !showIf(values())
  }
  update()
  for (const {name} of fields) inputs[name].addEventListener('change', update)
  const check = () => fields.every(({name}) => inputs[name].reportValidity())
  const answer = await dialog([el('h2', {textContent: title}), ...about, ...content], [submit, 'Cancel'], 1, check)
  return answer === 0 ? values() : null
}

exports.pickFile = async (filters) => (await exports.pickFiles(filters, false))[0] || null
exports.pickFiles = (filters = [], multiple = true) =>
  new Promise((resolve) => {
    const accept = filters.flatMap((x) => x.extensions).filter((x) => x !== '*').map((x) => '.' + x)
    const input = el('input', {type: 'file', multiple, accept: [...new Set(accept)].join(',')})
    input.addEventListener('change', () => resolve([...input.files]))
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })

exports.download = (name, text, type) => {
  const link = el('a', {href: URL.createObjectURL(new Blob([text], {type})), download: name})
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
