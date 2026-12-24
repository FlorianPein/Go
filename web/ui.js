// The parts of the screen a desktop program gets from the system: menu bar,
// context menus, message boxes, file dialogs.
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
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
        choose(item.id)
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

exports.showMenuBar = (template, choose) => {
  const open = [...bar.children].findIndex((x) => x.classList.contains('open'))
  keys = []
  const collect = (items) => {
    for (const item of items.filter(shown)) {
      if (item.submenu) collect(item.submenu)
      else if (item.accelerator && item.enabled !== false) keys.push([item.accelerator, item.id, choose])
    }
  }
  collect(template)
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
  if (open >= 0 && bar.children[open]) bar.children[open].classList.add('open')
  // Beside the body, not in it: Sabaki owns everything in the body.
  if (!bar.isConnected) document.documentElement.insertBefore(bar, document.body)
}
exports.setMenuBarVisible = (on) => document.documentElement.classList.toggle('web-no-menubar', !on)

exports.popupMenu = (template, x = 0, y = 0, choose) => {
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

// ---- Dialogs

function dialog(content, buttons, cancelId) {
  return new Promise((resolve) => {
    const box = el('dialog', {className: 'web-dialog'}, ...content)
    const close = (value) => {
      box.close()
      box.remove()
      resolve(value)
    }
    const row = el('div', {className: 'buttons'})
    buttons.forEach((text, i) => {
      const button = el('button', {type: 'button', textContent: text, autofocus: i === 0})
      button.addEventListener('click', () => close(i))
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
      if (evt.key === 'Enter' && evt.target.tagName === 'INPUT') close(0)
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

exports.pickFile = (filters = []) =>
  new Promise((resolve) => {
    const accept = filters.flatMap((x) => x.extensions).filter((x) => x !== '*').map((x) => '.' + x)
    const input = el('input', {type: 'file', accept: [...new Set(accept)].join(',')})
    input.addEventListener('change', () => resolve(input.files[0]))
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })
