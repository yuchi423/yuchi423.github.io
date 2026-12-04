import { setupFigures } from './figures.js'
import { articleTerms, defaultCategories, tagName, tagNames, termKey, termName } from './taxonomy.mjs'
import { mountNotes } from './notes.js'

const element = id => document.getElementById(id)
const frame = element('preview')
const title = element('title')
const categoryInput = element('category')
const tagInput = element('tag-input')
const tagList = element('tags')
let tags = []
const date = element('date')
const rich = element('rich-editor')
const markdown = element('markdown')
const file = element('file')
const status = element('status')
const previewButton = element('toggle-preview')
const sourceButton = element('source')

let post
let noteEditor
let dirty = false
let revision = 0
let draftTimers = []
let checkpoint
let savingDraft = Promise.resolve()
let switching = false
let restoringDraft = false
const diskDrafts = new Map()
const browserDrafts = new Map()
const discardedDrafts = new Set()
const backupPrefix = 'yuchi-blog:draft:'
const draftStatus = element('draft-status')
const draftList = element('draft-list')
const draftMenu = element('draft-menu')
let draftMenuId
const draftToggle = element('draft-toggle')
const wideScreen = matchMedia('(min-width: 1010px)')
const toolbar = document.querySelector('.toolbar')

function setDraftPanel(open) {
  const label = open ? '收起草稿箱' : '展开草稿箱'
  draftToggle.setAttribute('aria-expanded', String(open))
  draftToggle.setAttribute('aria-label', label)
  draftToggle.title = label
  element('draft-panel').hidden = !open
  noteEditor?.layout()
}

setDraftPanel(wideScreen.matches)
wideScreen.addEventListener('change', event => setDraftPanel(event.matches))
draftToggle.addEventListener('click', () => setDraftPanel(draftToggle.getAttribute('aria-expanded') === 'false'))

new ResizeObserver(() => {
  element('writing-view').style.setProperty('--toolbar-height', toolbar.offsetHeight + 'px')
}).observe(toolbar)
const savedTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
let richChanged = false
let sourceMode = false
let previewMode = false
let assetAction
let linkRange
let richRange
let frameObserver
let resizeObserver
const dark = matchMedia('(prefers-color-scheme: dark)').matches
const vendor = '/__editor/vendor/vditor'
const tabSpaces = '    '

const editor = new window.Vditor(rich, {
  cdn: vendor,
  mode: 'ir',
  tab: tabSpaces,
  toolbar: [],
  toolbarConfig: { hide: true },
  cache: { enable: false },
  counter: { enable: false },
  theme: dark ? 'dark' : 'classic',
  preview: {
    theme: { current: dark ? 'dark' : 'light', path: vendor + '/dist/css/content-theme' },
    hljs: { style: dark ? 'github-dark' : 'github' }
  },
  minHeight: 450,
  placeholder: '请输入正文',
  input: markRichChanged,
  after() {
    noteEditor = mountNotes({
      stage: element('compose'),
      body: () => rich,
      onChange(notes) {
        if (notes.length) post.fields.stickyNotes = notes
        else delete post.fields.stickyNotes
        markDirty()
      }
    })
    loadPost(blankPost())
    initializeDrafts()
  }
})

const figures = setupFigures(rich, () => post, markDirty)

function showStatus(message, error = false) {
  status.textContent = message
  status.classList.toggle('error', error)
}

async function api(action, data, signal) {
  const response = await fetch('/__editor/api/' + action, data === undefined ? {} : {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

function action(id, callback) {
  element(id).addEventListener('click', async () => {
    if (!post) return
    try {
      await callback()
    } catch (error) {
      showStatus(error.message, true)
    }
  })
}

function readBody() {
  if (sourceMode) return markdown.value
  return richChanged ? editor.getValue() : post.body
}

function readForm() {
  const category = termName(categoryInput.value) || defaultCategories[post.section]
  const section = post.path ? post.section : category === defaultCategories.tech ? 'tech' : 'essay'
  const fields = { ...post.fields }
  if (category === defaultCategories[section]) delete fields.category
  else fields.category = category
  if (tags.length) fields.tags = tags
  else delete fields.tags
  return { ...post, fields, title: title.value, section, date: date.value, body: readBody() }
}

function markDirty() {
  if (!post) return
  dirty = true
  revision++
  clearTimeout(draftTimers[0])
  draftTimers[0] = setTimeout(saveDraft, 1000)
  draftTimers[1] ??= setTimeout(saveDraft, 5000)
}

function clearDraftTimers() {
  draftTimers.forEach(clearTimeout)
  draftTimers = []
}

function setDraftStatus(message, error = false) {
  draftStatus.textContent = message
  draftStatus.classList.toggle('error', error)
}

function draftEntries() {
  const entries = new Map(diskDrafts)
  for (const backup of browserDrafts.values()) {
    if (backup.savedAt > (entries.get(backup.id)?.savedAt ?? 0)) {
      entries.set(backup.id, {
        ...backup,
        excerpt: backup.body.split('\n').find(line => line.trim())?.slice(0, 100),
        recovery: true
      })
    }
  }
  return [...entries.values()].sort((a, b) => b.savedAt - a.savedAt)
}

function renderDrafts() {
  const entries = draftEntries()
  const focused = document.activeElement?.dataset.draftId
  draftList.replaceChildren()
  element('draft-empty').hidden = entries.length > 0
  for (const draft of entries) {
    const item = document.createElement('li')
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.draftId = draft.id
    button.setAttribute('aria-current', String(post?.id === draft.id))
    const name = document.createElement('strong')
    name.textContent = draft.title.trim() || '未命名草稿'
    const excerpt = document.createElement('span')
    excerpt.className = 'draft-excerpt'
    excerpt.textContent = draft.excerpt || ''
    const time = document.createElement('span')
    time.textContent = (draft.recovery ? '可恢复 · ' : '') + savedTime.format(draft.savedAt)
    button.append(name, excerpt, time)
    item.append(button)
    draftList.append(item)
    if (focused === draft.id) button.focus()
  }
}

async function refreshDrafts() {
  const { posts, drafts, taxonomy } = await api('list')
  showTermSuggestions('category-suggestions', [...Object.values(defaultCategories), ...taxonomy.categories.map(term => term.name)])
  showTermSuggestions('tag-suggestions', taxonomy.tags.map(term => term.name))
  for (const draft of drafts) {
    if (!discardedDrafts.has(draft.id) && draft.savedAt >= (diskDrafts.get(draft.id)?.savedAt ?? 0)) diskDrafts.set(draft.id, draft)
  }
  renderDrafts()
  return posts
}

function backupDraft(force = false) {
  if (!post || discardedDrafts.has(post.id) || (!dirty && !force)) return
  if (checkpoint?.revision === revision && checkpoint.post.id === post.id) return checkpoint
  const snapshot = structuredClone(readForm())
  if (!force && !restoringDraft && !diskDrafts.has(post.id) && !browserDrafts.has(post.id) &&
      !snapshot.title.trim() && !snapshot.body.trim() && !snapshot.cover &&
      !snapshot.fields.stickyNotes?.length && !snapshot.fields.tags?.length && !snapshot.fields.category) return
  snapshot.savedAt = Math.max(Date.now(), (checkpoint?.post.savedAt ?? 0) + 1, (post.savedAt ?? 0) + 1)
  checkpoint = { post: snapshot, revision, restore: restoringDraft, backedUp: false }
  try {
    localStorage.setItem(backupPrefix + snapshot.id, JSON.stringify(snapshot))
    checkpoint.backedUp = true
    browserDrafts.set(snapshot.id, snapshot)
  } catch {
    // The local server can still save when browser storage is unavailable.
  }
  return checkpoint
}

function saveDraft(force = false) {
  clearDraftTimers()
  const pending = backupDraft(force)
  if (!pending) return Promise.resolve(true)
  if (pending.task) return pending.task
  const snapshot = pending.post
  const id = snapshot.id
  pending.task = savingDraft.then(async () => {
    try {
      await api('draft', { post: snapshot, restore: pending.restore }, AbortSignal.timeout(4000))
      const excerpt = snapshot.body.split('\n').find(line => line.trim())?.slice(0, 100)
      diskDrafts.set(id, { id, title: snapshot.title, excerpt, path: snapshot.path, savedAt: snapshot.savedAt })
      try {
        const key = backupPrefix + id
        if (JSON.parse(localStorage.getItem(key))?.savedAt === snapshot.savedAt) localStorage.removeItem(key)
      } catch {
        // A copy that cannot be removed has the same timestamp as the disk draft.
      }
      if (browserDrafts.get(id)?.savedAt === snapshot.savedAt) browserDrafts.delete(id)
      if (post?.id === id && revision === pending.revision) {
        dirty = false
        post.savedAt = snapshot.savedAt
        restoringDraft = false
        setDraftStatus('已保存到本地 · ' + savedTime.format(snapshot.savedAt))
      }
      renderDrafts()
      return true
    } catch {
      pending.task = undefined
      if (post?.id === id && revision === pending.revision) {
        dirty = true
        setDraftStatus(pending.backedUp ? '本地保存失败，已暂存到浏览器' : '尚未保存', true)
        draftTimers[1] ??= setTimeout(saveDraft, 5000)
      }
      renderDrafts()
      return pending.backedUp
    }
  })
  savingDraft = pending.task
  return pending.task
}

async function switchPost(load) {
  if (switching) return
  switching = true
  try {
    if (!await saveDraft()) return
    const next = await load()
    // Check again in case the current article was edited while the next one was loading.
    if (!next || !await saveDraft()) return false
    loadPost(next)
    return true
  } finally {
    switching = false
  }
}

async function openDraft(id) {
  const entry = draftEntries().find(draft => draft.id === id)
  if (!entry?.recovery) return api('draft?id=' + encodeURIComponent(id))
  if (!window.confirm('恢复这篇草稿在浏览器中暂存的较新内容？')) return
  return { ...browserDrafts.get(id), recover: true }
}

function openBlogPost(path) {
  const draft = draftEntries().find(entry => entry.path === path)
  return draft ? openDraft(draft.id) : api('post?path=' + encodeURIComponent(path))
}

function initializeDrafts() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(backupPrefix)) continue
      try {
        const backup = JSON.parse(localStorage.getItem(key))
        if (backup?.id && Number.isFinite(backup.savedAt)) browserDrafts.set(backup.id, backup)
      } catch {
        // An unreadable backup should not hide the other drafts.
      }
    }
  } catch {
    // The editor also works without browser storage.
  }
  renderDrafts()
  refreshDrafts().catch(() => setDraftStatus('暂时无法读取本地草稿箱', true))
}

function backupBeforeExit() {
  const pending = backupDraft()
  if (pending?.backedUp) return true
  return !pending
}

window.addEventListener('beforeunload', event => {
  if (backupBeforeExit()) return
  event.preventDefault()
  event.returnValue = ''
})

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void saveDraft()
})

draftList.addEventListener('click', async event => {
  const id = event.target.closest('button')?.dataset.draftId
  if (!id || id === post?.id || discardedDrafts.has(id)) return
  try {
    if (await switchPost(() => openDraft(id)) && !wideScreen.matches) setDraftPanel(false)
  } catch (error) {
    showStatus(error.message, true)
  }
})

draftList.addEventListener('contextmenu', event => {
  const item = event.target.closest('button[data-draft-id]')
  if (!item || discardedDrafts.has(item.dataset.draftId)) return
  event.preventDefault()
  draftMenuId = item.dataset.draftId
  draftMenu.hidden = false
  const bounds = item.getBoundingClientRect()
  draftMenu.style.left = Math.max(0, Math.min(event.clientX || bounds.left, innerWidth - draftMenu.offsetWidth)) + 'px'
  draftMenu.style.top = Math.max(0, Math.min(event.clientY || bounds.bottom, innerHeight - draftMenu.offsetHeight)) + 'px'
  element('delete-draft').focus()
})

document.addEventListener('pointerdown', event => {
  if (!draftMenu.contains(event.target)) draftMenu.hidden = true
})
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || draftMenu.hidden) return
  draftMenu.hidden = true
  draftList.querySelector(`[data-draft-id="${CSS.escape(draftMenuId)}"]`)?.focus()
})

action('delete-draft', async () => {
  const id = draftMenuId
  draftMenu.hidden = true
  const draft = draftEntries().find(entry => entry.id === id)
  if (!draft || discardedDrafts.has(id) || !window.confirm('删除草稿「' + (draft.title.trim() || '未命名草稿') + '」？')) return

  discardedDrafts.add(id)
  try {
    await savingDraft
    await api('delete-draft', { id })
    diskDrafts.delete(id)
    browserDrafts.delete(id)
    try {
      localStorage.removeItem(backupPrefix + id)
    } catch {
      // Browser storage can be unavailable.
    }
    if (post?.id === id) loadPost(blankPost())
    renderDrafts()
    showStatus('草稿已删除。')
  } catch (error) {
    discardedDrafts.delete(id)
    if (dirty && post?.id === id) markDirty()
    throw error
  }
})

function showComposer() {
  previewMode = false
  frame.hidden = true
  element('writing-view').hidden = false
  previewButton.textContent = '博客预览'
  sourceButton.disabled = false
  element('add-note').disabled = sourceMode
  noteEditor?.layout()
}

async function showPreview() {
  draftMenu.hidden = true
  const current = post
  previewButton.disabled = true
  try {
    noteEditor?.prepare()
    const { route } = await api('preview', { post: readForm() })
    if (post !== current) return
    previewMode = true
    element('writing-view').hidden = true
    frame.hidden = false
    frame.src = route
    previewButton.textContent = '返回写作'
    sourceButton.disabled = true
    element('add-note').disabled = true
  } finally {
    previewButton.disabled = false
  }
}

function showCover() {
  const image = element('cover-preview')
  element('cover-block').hidden = !post.cover
  if (post.cover) image.src = post.cover
  else image.removeAttribute('src')
  const [width, height] = post.fields.coverRatio ?? [4, 1]
  image.style.setProperty('--cover-ratio', width / height)
  image.style.setProperty('--cover-position', (post.fields.coverPosition ?? 50) + '%')
  element('adjust-cover').disabled = !post.cover
  element('remove-cover').hidden = !post.cover
}

function loadPost(next) {
  clearDraftTimers()
  checkpoint = undefined
  restoringDraft = Boolean(next.recover)
  delete next.recover
  figures.clear()
  post = next
  noteEditor?.setNotes(next.fields.stickyNotes)
  title.value = next.title
  const terms = articleTerms(next.fields, next.section)
  categoryInput.value = terms.category
  tags = terms.tags
  tagInput.value = ''
  renderTags()
  element('push-update').disabled = !next.path
  date.value = next.date
  markdown.value = next.body
  editor.setValue(next.body, true)
  richChanged = false
  richRange = undefined
  dirty = false
  showCover()
  showComposer()
  showStatus(next.path || '在正文里直接输入，回车即可换行。')
  setDraftStatus(next.savedAt ? '已保存到本地 · ' + savedTime.format(next.savedAt) : '')
  renderDrafts()
  if (restoringDraft) {
    markDirty()
    setDraftStatus('正在恢复浏览器暂存的草稿…')
    void saveDraft()
  }
}

function blankPost() {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
  return { id: crypto.randomUUID(), title: '', section: 'essay', date: today, body: '', cover: '', fields: {} }
}

frame.addEventListener('load', () => {
  frameObserver?.disconnect()
  resizeObserver?.disconnect()
  const doc = frame.contentDocument
  function syncPreview() {
    const layout = doc.querySelector('.Layout')
    if (!layout) return
    layout.style.minHeight = '0'
    frame.style.height = Math.max(380, Math.ceil(layout.getBoundingClientRect().height)) + 'px'
    for (const link of doc.querySelectorAll('.post-pager a, .post-sidebar a')) {
      link.target = '_self'
    }
  }
  frameObserver = new MutationObserver(syncPreview)
  frameObserver.observe(doc.body, { childList: true, subtree: true })
  resizeObserver = new ResizeObserver(syncPreview)
  resizeObserver.observe(doc.body)
  syncPreview()
  doc.addEventListener('click', async event => {
    const link = event.target.closest('.post-pager a, .post-sidebar a')
    if (!link) return
    event.preventDefault()
    const path = decodeURIComponent(link.pathname.slice(1)) + '.md'
    if (link.getAttribute('aria-current') === 'page' || path === post.path) return
    try {
      await switchPost(() => openBlogPost(path))
    } catch (error) {
      showStatus(error.message, true)
    }
  })
})

action('toggle-preview', () => {
  if (previewMode) showComposer()
  else return showPreview()
})

function showTermSuggestions(id, names) {
  const options = new Map()
  for (const name of names) {
    const option = document.createElement('option')
    option.value = name
    options.set(termKey(name), option)
  }
  element(id).replaceChildren(...options.values())
}

function renderTags() {
  tagList.replaceChildren(...tags.map(name => {
    const item = document.createElement('li')
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = '×'
    remove.setAttribute('aria-label', '移除标签 ' + name)
    remove.addEventListener('click', () => {
      tags = tags.filter(tag => tag !== name)
      renderTags()
      tagInput.focus()
      markDirty()
    })
    item.append('#' + name, remove)
    return item
  }))
}

function addTag() {
  const name = tagName(tagInput.value)
  if (!name) return
  tagInput.value = ''
  const next = tagNames([...tags, name])
  if (next.length === tags.length) return
  tags = next
  renderTags()
  markDirty()
}

element('add-tag').addEventListener('click', () => {
  addTag()
  tagInput.focus()
})
tagInput.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault()
    addTag()
  }
})

for (const input of [title, categoryInput, date, markdown]) {
  input.addEventListener('input', markDirty)
}
function markRichChanged() {
  richChanged = true
  markDirty()
}

rich.addEventListener('input', markRichChanged)
rich.addEventListener('keydown', event => {
  if (event.key === 'Enter') markRichChanged()
  if (event.key === 'Tab' && event.defaultPrevented) markRichChanged()
})

rich.addEventListener('keydown', event => {
  if (event.key !== 'Backspace' || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
  const selection = window.getSelection()
  if (!selection?.rangeCount || !selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const { startContainer, startOffset } = range
  if (startContainer.nodeName === 'LI' && startOffset === 0 &&
      startContainer.previousElementSibling && !startContainer.textContent) {
    // Use native Backspace to merge with the previous item instead of exiting the list.
    event.stopPropagation()
    return
  }
  const text = startContainer.nodeType === Node.TEXT_NODE
    ? (startOffset ? startContainer : startContainer.previousSibling)
    : startContainer.childNodes[startOffset - 1]
  if (text?.nodeType !== Node.TEXT_NODE) return
  const end = text === startContainer ? startOffset : text.length
  // A list item containing only whitespace would otherwise be treated as empty.
  const space = text.data.slice(0, end).match(/\u2060?[ \t\u00a0\u2002]$/)
  if (!space) return

  event.preventDefault()
  event.stopPropagation()
  range.setStart(text, end - space[0].length)
  range.setEnd(text, end)
  document.execCommand('delete')
}, { capture: true })

function isTab(event) {
  return event.key === 'Tab' && !event.isComposing && !event.metaKey && !event.ctrlKey && !event.altKey
}

rich.addEventListener('keydown', event => {
  if (!isTab(event)) return
  const selection = window.getSelection()
  if (!selection?.rangeCount) return
  const range = selection.getRangeAt(0)
  const node = range.startContainer
  const anchor = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
  if (!rich.contains(anchor) || anchor.closest('table, [data-type="code-block"]')) return

  const item = anchor.closest('li')
  const canChangeLevel = item && (event.shiftKey ? item.parentElement.closest('li') : item.previousElementSibling)
  if (canChangeLevel) {
    if (!range.collapsed) return
    const prefix = range.cloneRange()
    prefix.setStart(item, 0)
    if (!prefix.toString().replace(/\u200b/g, '').trim()) {
      // Vditor's list shortcut expects the caret at the start of the li.
      range.setStart(item, 0)
      range.collapse(true)
      return
    }
  }

  if (event.shiftKey) return
  event.preventDefault()
  event.stopPropagation()
  // The word joiner keeps Markdown from trimming the visible spaces at the start of a line.
  document.execCommand('insertText', false, '\u2060\u2002\u2002')
}, { capture: true })

markdown.addEventListener('keydown', event => {
  if (!isTab(event) || event.shiftKey) return
  event.preventDefault()
  markdown.setRangeText(tabSpaces, markdown.selectionStart, markdown.selectionEnd, 'end')
  markDirty()
})

function rememberRichRange() {
  const selection = window.getSelection()
  if (selection.rangeCount && rich.contains(selection.anchorNode) && rich.contains(selection.focusNode)) {
    richRange = selection.getRangeAt(0).cloneRange()
  }
  return richRange
}

document.addEventListener('selectionchange', rememberRichRange)
rich.addEventListener('focusout', rememberRichRange)

action('add-note', () => noteEditor.add())

action('source', () => {
  post.body = readBody()
  figures.clear()
  sourceMode = !sourceMode
  markdown.hidden = !sourceMode
  rich.hidden = sourceMode
  element('compose').classList.toggle('notes-source', sourceMode)
  element('add-note').disabled = sourceMode
  if (!sourceMode) noteEditor.layout()
  sourceButton.textContent = sourceMode ? '返回正文' : 'Markdown 源码'
  if (sourceMode) {
    markdown.value = post.body
    markdown.focus()
  } else {
    editor.setValue(post.body, true)
    richChanged = false
    richRange = undefined
    editor.focus()
  }
})

function selectedRange() {
  return sourceMode ? [markdown.selectionStart, markdown.selectionEnd] : rememberRichRange()
}

function insert(text, range, imageBlock = false) {
  if (previewMode) showComposer()
  if (sourceMode) {
    markdown.focus()
    const value = imageBlock ? '\n\n' + text + '\n\n' : text
    markdown.setRangeText(value, ...(range || [markdown.selectionStart, markdown.selectionEnd]), 'end')
  } else {
    const surface = rich.querySelector('.vditor-ir [contenteditable="true"]')
    const cursor = range?.cloneRange() || document.createRange()
    surface.focus()
    if (!range) {
      cursor.selectNodeContents(surface)
      cursor.collapse(false)
    }
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(cursor)
    if (imageBlock) {
      const block = cursor.startContainer.parentElement?.closest('p')
      if (block?.textContent.replace(/\u200b/g, '').trim()) {
        document.execCommand('insertParagraph')
      }
      editor.insertMD(text)
      document.execCommand('insertParagraph')
    } else {
      editor.insertMD(text)
    }
    richChanged = true
  }
  markDirty()
}

function markdownLabel(text) {
  return text.replace(/[\\[\]]/g, '\\$&')
}

for (const kind of ['cover', 'image', 'attachment']) {
  action(kind, () => {
    assetAction = { kind, range: selectedRange() }
    file.accept = kind === 'attachment' ? '' : 'image/*'
    file.value = ''
    file.click()
  })
}

async function insertAsset(picked, kind, range) {
  const current = post
  try {
    const content = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.onerror = reject
      reader.readAsDataURL(picked)
    })
    const extension = picked.type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg')
    const name = picked.name || '图片.' + (extension || 'png')
    const { url } = await api('asset', {
      id: current.id,
      name,
      kind: kind === 'attachment' ? 'attachments' : 'images',
      content
    })
    if (post !== current) return
    if (kind === 'cover') {
      post.cover = url
      delete post.fields.coverPosition
      delete post.fields.coverRatio
      showCover()
      markDirty()
      void saveDraft()
      if (previewMode) await showPreview()
    } else {
      const image = kind === 'image'
      insert((image ? '!' : '') + '[' + markdownLabel(name) + '](' + url + ')', range, image)
    }
    void saveDraft()
  } catch (error) {
    showStatus(error.message, true)
  }
}

file.addEventListener('change', () => {
  const picked = file.files[0]
  if (picked) insertAsset(picked, assetAction.kind, assetAction.range)
})

async function pasteImage(event) {
  const clipboard = event.clipboardData
  const file = Array.from(clipboard.files).find(item => item.type.startsWith('image/'))
  const text = clipboard.getData('text/plain').trim()
  const embedded = text.match(/^(?:!\[[^\]\n]*\]\(<?)?(data:image\/[\w.+-]+;base64,[a-z\d+/=]+)(?:>?\))?$/i)
  if (!file && !embedded) return

  event.preventDefault()
  event.stopPropagation()
  const range = selectedRange()
  try {
    const image = file || await (await fetch(embedded[1])).blob()
    await insertAsset(image, 'image', range)
  } catch (error) {
    showStatus(error.message, true)
  }
}

rich.addEventListener('paste', pasteImage, { capture: true })
markdown.addEventListener('paste', pasteImage, { capture: true })

action('remove-cover', async () => {
  post.cover = ''
  delete post.fields.coverPosition
  delete post.fields.coverRatio
  showCover()
  markDirty()
  if (previewMode) await showPreview()
})

const coverDialog = element('cover-dialog')
const cropImage = element('cover-crop-image')
const cropPosition = element('cover-position')
const cropWidth = element('cover-width')
const cropHeight = element('cover-height')

function showCropPosition() {
  if (cropWidth.validity.valid && cropHeight.validity.valid) {
    cropImage.parentElement.style.setProperty('--cover-ratio', cropWidth.valueAsNumber / cropHeight.valueAsNumber)
  }
  cropImage.style.setProperty('--cover-position', cropPosition.value + '%')
}

action('adjust-cover', () => {
  if (!post.cover) return
  cropImage.src = post.cover
  const [width, height] = post.fields.coverRatio ?? [4, 1]
  cropWidth.value = width
  cropHeight.value = height
  cropPosition.value = post.fields.coverPosition ?? 50
  showCropPosition()
  coverDialog.showModal()
})

for (const input of [cropPosition, cropWidth, cropHeight]) {
  input.addEventListener('input', showCropPosition)
}

action('reset-cover', () => {
  cropWidth.value = 4
  cropHeight.value = 1
  cropPosition.value = 50
  showCropPosition()
})

let cropDrag
cropImage.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !event.isPrimary || !cropImage.naturalWidth) return
  const { width, height } = cropImage.getBoundingClientRect()
  const overflow = width * cropImage.naturalHeight / cropImage.naturalWidth - height
  if (overflow <= 0) return
  cropDrag = { y: event.clientY, position: cropPosition.valueAsNumber, overflow }
  cropImage.setPointerCapture(event.pointerId)
})

cropImage.addEventListener('pointermove', event => {
  if (!cropDrag || !cropImage.hasPointerCapture(event.pointerId)) return
  const position = cropDrag.position - (event.clientY - cropDrag.y) / cropDrag.overflow * 100
  cropPosition.value = Math.round(Math.max(0, Math.min(100, position)))
  showCropPosition()
})

cropImage.addEventListener('lostpointercapture', () => { cropDrag = undefined })

element('cover-form').addEventListener('submit', async event => {
  event.preventDefault()
  const width = cropWidth.valueAsNumber
  const height = cropHeight.valueAsNumber
  const position = cropPosition.valueAsNumber
  if (width / height === 4) delete post.fields.coverRatio
  else post.fields.coverRatio = [width, height]
  if (position === 50) delete post.fields.coverPosition
  else post.fields.coverPosition = position
  coverDialog.close()
  showCover()
  markDirty()
  if (previewMode) {
    try {
      await showPreview()
    } catch (error) {
      showStatus(error.message, true)
    }
  }
})

const linkDialog = element('link-dialog')
action('link', () => {
  linkRange = selectedRange()
  element('link-text').value = sourceMode && linkRange
    ? markdown.value.slice(...linkRange)
    : linkRange?.toString() || ''
  element('link-url').value = ''
  linkDialog.showModal()
})
element('link-form').addEventListener('submit', event => {
  event.preventDefault()
  const url = element('link-url').value.trim()
  const label = element('link-text').value.trim() || url
  linkDialog.close()
  insert('[' + markdownLabel(label) + '](<' + url + '>)', linkRange)
})

action('new', () => switchPost(blankPost))

const openDialog = element('open-dialog')
action('open', async () => {
  const posts = await refreshDrafts()
  const choice = element('open-choice')
  choice.replaceChildren()
  for (const [label, entries] of [
    ['草稿', draftEntries().map(draft => [draft.title || '未命名草稿', 'draft?id=' + draft.id])],
    ['博客文章', posts.map(path => [path, 'post?path=' + encodeURIComponent(path)])]
  ]) {
    const group = document.createElement('optgroup')
    group.label = label
    for (const [text, value] of entries) group.append(new Option(text, value))
    if (entries.length) choice.append(group)
  }
  if (choice.options.length) openDialog.showModal()
  else showStatus('保存草稿或文章后，可以在这里打开。')
})

element('open-form').addEventListener('submit', async event => {
  event.preventDefault()
  try {
    const choice = new URLSearchParams(element('open-choice').value.split('?')[1])
    if (choice.get('id') !== post.id) {
      await switchPost(() => choice.has('id') ? openDraft(choice.get('id')) : openBlogPost(choice.get('path')))
    }
  } catch (error) {
    showStatus(error.message, true)
  }
  openDialog.close()
})

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close())
}

action('save-draft', async () => {
  await saveDraft(true)
})

action('save', async () => {
  if (!title.value.trim()) {
    showComposer()
    title.focus()
    throw new Error('请先填写标题')
  }
  if (!date.value) {
    date.focus()
    throw new Error('请填写发布日期')
  }
  if (!termName(categoryInput.value)) {
    categoryInput.focus()
    throw new Error('请填写文章分类')
  }
  addTag()
  const current = post
  noteEditor?.prepare()
  const snapshot = readForm()
  const { path } = await api('save', { post: snapshot })
  if (post !== current) return
  post.path = path
  post.section = snapshot.section
  void refreshDrafts().catch(() => {})
  markDirty()
  void saveDraft()
  element('push-update').disabled = false
  showStatus('已保存到 docs/' + path + '。点击「推送更新」查看改动。')
})

const pushDialog = element('push-dialog')
const pushStatus = element('push-status')
const confirmPush = element('confirm-push')
const cancelPush = element('cancel-push')
let pushReview

function renderPushDiff({ before, after, hunks }) {
  const lines = text => text ? text.replace(/\n$/, '').split('\n') : []
  const left = lines(before)
  const right = lines(after)
  if (!before && after) hunks = [[0, 0, 1, right.length]]
  const rows = document.createDocumentFragment()
  let oldIndex = 0
  let newIndex = 0

  function addRow(oldLine, newLine, changed = false) {
    const row = document.createElement('tr')
    for (const [line, style] of [[oldLine, 'removed'], [newLine, 'added']]) {
      const cell = row.insertCell()
      if (line !== undefined) {
        cell.textContent = line || '\u00a0'
        if (changed) cell.className = style
      }
    }
    rows.append(row)
  }

  for (const [oldLine, oldCount, newLine, newCount] of hunks) {
    const oldStart = oldCount ? oldLine - 1 : oldLine
    const newStart = newCount ? newLine - 1 : newLine
    while (oldIndex < oldStart && newIndex < newStart) addRow(left[oldIndex++], right[newIndex++])
    for (let offset = 0; offset < Math.max(oldCount, newCount); offset++) {
      addRow(offset < oldCount ? left[oldIndex++] : undefined, offset < newCount ? right[newIndex++] : undefined, true)
    }
  }
  while (oldIndex < left.length || newIndex < right.length) addRow(left[oldIndex++], right[newIndex++])
  element('push-diff').replaceChildren(rows)
  pushDialog.querySelector('.push-diff').scrollTop = 0
}

action('push-update', async () => {
  const current = post
  const review = await api('push-review', { path: current.path })
  if (post !== current || pushDialog.open) return
  if (!review.files.length) {
    showStatus('已保存的文章及素材没有改动。')
    return
  }
  pushReview = { path: current.path, token: review.token }
  renderPushDiff(review)
  element('push-files').textContent = '将提交 ' + review.files.join('、')
  pushStatus.textContent = ''
  pushDialog.showModal()
})

pushDialog.addEventListener('cancel', event => {
  if (confirmPush.disabled) event.preventDefault()
})

action('confirm-push', async () => {
  confirmPush.disabled = true
  cancelPush.disabled = true
  pushStatus.textContent = '正在提交并推送到 GitHub…'
  pushStatus.classList.remove('error')
  try {
    const { updated } = await api('push-update', pushReview)
    pushDialog.close()
    showStatus(updated ? '已推送到 GitHub，网站将自动构建。' : '已保存的文章及素材没有改动。')
  } catch (error) {
    pushStatus.textContent = error.message
    pushStatus.classList.add('error')
  } finally {
    confirmPush.disabled = false
    cancelPush.disabled = false
  }
})
