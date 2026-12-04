const colors = { yellow: '奶油黄', blue: '浅空蓝', purple: '晚霞紫' }
const sizes = { small: '小', medium: '中', large: '大' }
const mathSelector = '[data-note-math], .vditor-ir__node[data-type="math-block"]'
const blocksSelector = mathSelector + ', p, h2, h3, h4, h5, h6, li, blockquote, pre, figcaption'
const svgNS = 'http://www.w3.org/2000/svg'
const gap = 14

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function blockText(block) {
  const copy = block.cloneNode(true)
  copy.querySelectorAll('.vditor-ir__marker, .header-anchor, .line-numbers-wrapper').forEach(node => node.remove())
  return copy.textContent.replace(/[\u200b\u2060]/g, '').replace(/\s+/g, ' ').trim()
}

function mathKey(text) {
  return text?.replace(/\s+/g, '')
}

function blockMath(block) {
  return block.dataset.noteMath || mathKey(block.querySelector('code[data-type="math-block"]')?.textContent)
}

export function mountNotes({ stage, body, notes = [], onChange }) {
  const editable = Boolean(onChange)
  const layer = element('section', 'note-layer')
  layer.setAttribute('aria-label', '文章便利贴')
  const fold = element('button', 'note-fold', '收起便利贴')
  fold.type = 'button'
  fold.hidden = true
  fold.setAttribute('aria-expanded', 'true')
  fold.onclick = () => {
    const folded = layer.toggleAttribute('data-folded')
    fold.textContent = folded ? '展开便利贴' : '收起便利贴'
    fold.setAttribute('aria-expanded', String(!folded))
    scheduleLayout()
  }
  layer.append(fold)
  const svg = document.createElementNS(svgNS, 'svg')
  svg.classList.add('note-wires')
  stage.append(svg)
  svg.setAttribute('aria-hidden', 'true')
  const layerId = crypto.randomUUID()
  const marker = document.createElementNS(svgNS, 'marker')
  marker.id = 'note-tip-' + layerId
  for (const [key, value] of Object.entries({ viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' })) {
    marker.setAttribute(key, value)
  }
  const tip = document.createElementNS(svgNS, 'path')
  tip.setAttribute('d', 'M 1 1 L 9 5 L 1 9')
  tip.setAttribute('fill', 'none')
  tip.setAttribute('stroke', 'currentColor')
  marker.append(tip)
  const defs = document.createElementNS(svgNS, 'defs')
  defs.append(marker)
  svg.append(defs)
  stage.classList.add('note-stage')
  stage.append(layer)

  const cards = new Map()
  const events = new AbortController()
  let drag
  let frame
  let menu
  let highlighted
  let blocks = []
  let blocksDirty = true
  let contentBounds

  function clearHighlight() {
    highlighted?.classList.remove('note-target')
    highlighted = undefined
  }

  function locateTarget(target) {
    if (!target) return
    const matches = blocks.filter(block => target.math ? block.math === target.math : block.text === target.text)
    if (!matches.length && !target.math && /[\\=^_]/.test(target.before ?? '') && !/\p{Script=Han}/u.test(target.text ?? '')) {
      return blocks.find(block => block.math === mathKey(target.before))?.element
    }
    if (matches.length === 1) return matches[0].element
    return matches.find(match => {
      const before = blocks[match.index - 1]?.text
      const after = blocks[match.index + 1]?.text
      return (target.before && before === target.before) || (target.after && after === target.after)
    })?.element ?? matches.find(match => match.index === target.index)?.element
  }

  function blockAnchor(block) {
    return {
      text: block.text,
      math: block.math,
      index: block.index,
      before: blocks[block.index - 1]?.text,
      after: blocks[block.index + 1]?.text
    }
  }

  function anchorPosition(note, target) {
    const top = contentBounds.top + note.y
    const anchor = target
      ? blocks.find(block => block.element === target)
      : blocks.reduce((closest, block) => {
        if (!block.text && !block.math) return closest
        const distance = Math.abs(block.element.getBoundingClientRect().top - top)
        return distance < closest.distance ? { block, distance } : closest
      }, { distance: Infinity }).block
    if (anchor) {
      note.position = { anchor: blockAnchor(anchor), offset: top - anchor.element.getBoundingClientRect().top }
    } else {
      delete note.position
    }
  }

  function limits() {
    let left = 8
    let right = document.documentElement.clientWidth - 8
    for (const sidebar of document.querySelectorAll('.draft-panel:not([hidden]), .VPSidebar, .aside:has(.VPDocAsideOutline.has-outline)')) {
      const rect = sidebar.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      if (rect.right <= contentBounds.left) left = Math.max(left, rect.right + 8)
      if (rect.left >= contentBounds.right) right = Math.min(right, rect.left - 8)
    }
    return { left, right }
  }

  function updateLayout() {
    const content = body()
    if (!content || !stage.getClientRects().length) return
    const origin = stage.getBoundingClientRect()
    contentBounds = content.getBoundingClientRect()
    if (blocksDirty) {
      blocks = (cards.size ? [...content.querySelectorAll(blocksSelector)] : [])
        .filter(block => !block.classList.contains('vditor-reset') && block.getClientRects().length &&
          (!block.closest(mathSelector) || block.matches(mathSelector)))
        .map((element, index) => ({
          element, index,
          text: blockText(element).slice(0, 160),
          math: element.matches(mathSelector) ? blockMath(element) : undefined
        }))
      blocksDirty = false
    }
    const { left, right } = limits()
    let height = 0
    let hasStackedNotes = false
    const hasGutters = matchMedia('(min-width: 1010px)').matches
    for (const { note, card, wire, pin, jump, end } of cards.values()) {
      const width = Math.min(stage.clientWidth, parseFloat(getComputedStyle(card).getPropertyValue('--note-width')))
      const fitsLeft = hasGutters && contentBounds.left - gap - width >= left
      const fitsRight = hasGutters && contentBounds.right + gap + width <= right
      const side = note.side === 'left' ? (fitsLeft ? 'left' : 'right') : (fitsRight ? 'right' : 'left')
      const floating = side === 'left' ? fitsLeft : fitsRight
      card.classList.toggle('note-floating', floating)
      hasStackedNotes ||= !floating
      const target = locateTarget(note.target)
      const anchor = locateTarget(note.position?.anchor)
      jump.hidden = floating || !target
      jump.onclick = target ? () => target.scrollIntoView({ block: 'center', behavior: 'smooth' }) : null
      if (floating) {
        const x = side === 'left'
          ? Math.max(left, contentBounds.left - gap - width - (note.offset || 0))
          : Math.min(right - width, contentBounds.right + gap + (note.offset || 0))
        const top = anchor ? anchor.getBoundingClientRect().top + note.position.offset
          : !editable && target && !note.position ? target.getBoundingClientRect().top : contentBounds.top + (note.y || 0)
        const y = Math.max(0, top - origin.top)
        card.style.left = x - origin.left + 'px'
        card.style.top = y + 'px'
        height = Math.max(height, y + card.offsetHeight)
      }
      const connecting = drag?.id === note.id && drag.kind === 'link'
      const pinBounds = pin.getBoundingClientRect()
      const targetBounds = target?.getBoundingClientRect()
      const toX = connecting ? drag.x : targetBounds && (side === 'left' ? targetBounds.left : targetBounds.right)
      const toY = connecting ? drag.y : targetBounds && (targetBounds.top + targetBounds.height / 2)
      const draw = Boolean(connecting || (floating && target && (!editable || !drag || drag.id !== note.id)))
      wire.style.display = draw ? '' : 'none'
      end.style.display = draw && editable && !connecting ? '' : 'none'
      if (draw) {
        const fromX = pinBounds.left + pinBounds.width / 2 - origin.left
        const fromY = pinBounds.top + pinBounds.height / 2 - origin.top
        const x = toX - origin.left
        const y = toY - origin.top
        const bend = Math.max(18, Math.abs(x - fromX) * 0.4)
        const direction = x >= fromX ? 1 : -1
        wire.setAttribute('d', 'M ' + fromX + ' ' + fromY + ' C ' + (fromX + bend * direction) + ' ' + fromY + ', ' +
          (x - bend * direction) + ' ' + y + ', ' + x + ' ' + y)
        end.setAttribute('cx', x)
        end.setAttribute('cy', y)
      }
    }
    fold.hidden = !hasStackedNotes
    stage.style.setProperty('--notes-height', height + 'px')
  }

  function prepare() {
    if (!editable || !cards.size || !body()?.getClientRects().length) return
    updateLayout()
    let changed = false
    for (const { note } of cards.values()) {
      if (note.position) continue
      const target = locateTarget(note.target)
      if (target) note.target = blockAnchor(blocks.find(block => block.element === target))
      anchorPosition(note, target)
      changed ||= Boolean(note.position)
    }
    if (changed) onChange(notes)
  }

  function scheduleLayout() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      updateLayout()
    })
  }

  function closeMenu() {
    menu?.remove()
    menu = undefined
  }

  function contextMenu(event, note) {
    event.preventDefault()
    closeMenu()
    menu = element('div', 'note-menu')
    const remove = element('button', '', '删除便利贴')
    remove.type = 'button'
    remove.onclick = () => {
      closeMenu()
      setNotes(notes.filter(item => item.id !== note.id))
      onChange(notes)
    }
    menu.append(remove)
    document.body.append(menu)
    menu.style.left = Math.max(0, Math.min(event.clientX, innerWidth - menu.offsetWidth)) + 'px'
    menu.style.top = Math.max(0, Math.min(event.clientY, innerHeight - menu.offsetHeight)) + 'px'
    remove.focus()
  }

  function startDrag(event, note, kind, card) {
    if (event.button !== 0) return
    event.preventDefault()
    const rect = card.getBoundingClientRect()
    drag = { id: note.id, kind, x: event.clientX, y: event.clientY, dx: event.clientX - rect.left, dy: event.clientY - rect.top }
    event.currentTarget.setPointerCapture(event.pointerId)
    scheduleLayout()
  }

  function targetAt(x, y) {
    const node = document.elementFromPoint(x, y)
    const target = node?.closest(mathSelector) || node?.closest(blocksSelector)
    return blocks.find(block => (block.text || block.math) && block.element === target)
  }

  function selectOption(label, options, value, change) {
    const select = element('select')
    select.setAttribute('aria-label', label)
    for (const [key, text] of Object.entries(options)) select.add(new Option(text, key, false, key === value))
    select.onchange = () => change(select.value)
    return select
  }

  function addCard(note) {
    const card = element('article', 'note-card')
    card.dataset.noteId = note.id
    card.dataset.color = note.color in colors ? note.color : 'yellow'
    card.dataset.size = note.size in sizes ? note.size : 'medium'
    const head = element('div', 'note-head')
    const pin = element(editable ? 'button' : 'span', 'note-pin')
    if (editable) {
      pin.type = 'button'
      pin.setAttribute('aria-label', '拖动连接正文')
      pin.title = '拖动连接正文'
      pin.onpointerdown = event => startDrag(event, note, 'link', card)
      const controls = element('div', 'note-options')
      controls.append(selectOption('便利贴颜色', colors, card.dataset.color, color => {
        card.dataset.color = note.color = color
        onChange(notes)
      }), selectOption('便利贴尺寸', sizes, card.dataset.size, size => {
        card.dataset.size = note.size = size
        scheduleLayout()
        onChange(notes)
      }))
      head.onpointerdown = event => {
        if (!event.target.closest('button, select')) startDrag(event, note, 'move', card)
      }
      head.append(controls)
      card.oncontextmenu = event => contextMenu(event, note)
    }
    head.append(pin)
    const text = element(editable ? 'textarea' : 'p', 'note-text')
    if (editable) {
      text.value = note.text
      text.placeholder = '写点什么…'
      text.setAttribute('aria-label', '便利贴内容')
      text.oninput = () => {
        note.text = text.value
        onChange(notes)
      }
    } else {
      text.textContent = note.text
    }
    const jump = element('button', 'note-jump', '↗ 指向的段落')
    jump.type = 'button'
    jump.hidden = true
    card.append(head, text, jump)
    layer.append(card)

    const wire = document.createElementNS(svgNS, 'path')
    wire.classList.add('note-wire')
    wire.setAttribute('marker-end', 'url(#' + marker.id + ')')
    const end = document.createElementNS(svgNS, 'circle')
    end.classList.add('note-end')
    end.setAttribute('r', '5')
    if (editable) end.onpointerdown = event => startDrag(event, note, 'link', card)
    svg.append(wire, end)
    cards.set(note.id, { note, card, text, wire, pin, jump, end })
  }

  function setNotes(next) {
    notes = Array.isArray(next) ? next : []
    for (const [id, view] of cards) {
      if (notes.find(note => note.id === id) === view.note) continue
      view.card.remove()
      view.wire.remove()
      view.end.remove()
      cards.delete(id)
    }
    for (const note of notes) if (!cards.has(note.id)) addCard(note)
    svg.style.display = notes.length ? '' : 'none'
    layer.hidden = notes.length === 0
    blocksDirty = true
    scheduleLayout()
  }

  function add() {
    const content = body()?.getBoundingClientRect()
    const y = Math.max(0, 130 - (content?.top ?? 130)) + (notes.length % 4) * 24
    const note = { id: crypto.randomUUID(), text: '', side: 'right', offset: 0, y, color: 'yellow', size: 'medium' }
    if (layer.hasAttribute('data-folded')) fold.click()
    setNotes([...notes, note])
    onChange(notes)
    updateLayout()
    cards.get(note.id).text.focus()
  }

  if (editable) {
    document.addEventListener('pointermove', event => {
      if (!drag) return
      const { note, card } = cards.get(drag.id)
      if (drag.kind === 'move') {
        const x = event.clientX - drag.dx
        const midpoint = (contentBounds.left + contentBounds.right) / 2
        note.side = event.clientX < midpoint ? 'left' : 'right'
        note.offset = Math.max(0, note.side === 'left'
          ? contentBounds.left - gap - card.offsetWidth - x
          : x - contentBounds.right - gap)
        note.y = Math.max(0, event.clientY - drag.dy - body().getBoundingClientRect().top)
        anchorPosition(note, locateTarget(note.target))
        onChange(notes)
      } else {
        drag.x = event.clientX
        drag.y = event.clientY
        clearHighlight()
        highlighted = targetAt(drag.x, drag.y)?.element
        highlighted?.classList.add('note-target')
      }
      scheduleLayout()
    }, { signal: events.signal })
    document.addEventListener('pointerup', () => {
      if (!drag) return
      if (drag.kind === 'link') {
        const hit = targetAt(drag.x, drag.y)
        if (hit) {
          const { note, card } = cards.get(drag.id)
          if (card.classList.contains('note-floating')) {
            note.y = Math.max(0, card.getBoundingClientRect().top - contentBounds.top)
          }
          note.target = blockAnchor(hit)
          anchorPosition(note, hit.element)
          onChange(notes)
        }
      }
      drag = undefined
      clearHighlight()
      scheduleLayout()
    }, { signal: events.signal })
    document.addEventListener('pointercancel', () => {
      drag = undefined
      clearHighlight()
      scheduleLayout()
    }, { signal: events.signal })
    document.addEventListener('pointerdown', event => {
      if (!menu?.contains(event.target)) closeMenu()
    }, { signal: events.signal })
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeMenu()
    }, { signal: events.signal })
  }

  const resize = new ResizeObserver(scheduleLayout)
  resize.observe(stage)
  const contentChanges = new MutationObserver(() => {
    blocksDirty = true
    scheduleLayout()
  })
  const content = body()
  if (content) {
    resize.observe(content)
    contentChanges.observe(content, { childList: true, characterData: true, subtree: true })
  }
  document.fonts?.ready.then(() => { if (!events.signal.aborted) scheduleLayout() })
  window.addEventListener('resize', scheduleLayout, { signal: events.signal })
  stage.addEventListener('load', scheduleLayout, { capture: true, signal: events.signal })
  setNotes(notes)

  return { add, setNotes, prepare, layout() {
    blocksDirty = true
    scheduleLayout()
  }, destroy() {
    events.abort()
    resize.disconnect()
    contentChanges.disconnect()
    cancelAnimationFrame(frame)
    clearHighlight()
    closeMenu()
    layer.remove()
    svg.remove()
    stage.classList.remove('note-stage')
    stage.style.removeProperty('--notes-height')
  } }
}
