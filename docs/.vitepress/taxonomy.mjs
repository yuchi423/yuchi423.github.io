export const defaultCategories = { essay: '随笔', tech: '技术' }

export function termName(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : ''
}

export function termKey(value) {
  return termName(value).toLocaleLowerCase('en-US')
}

export function tagName(value) {
  return termName(termName(value).replace(/^#/, ''))
}

export function tagNames(values) {
  if (!Array.isArray(values)) return []
  const tags = new Map()
  for (const value of values) {
    const name = tagName(value)
    const key = termKey(name)
    if (name && !tags.has(key)) tags.set(key, name)
  }
  return [...tags.values()]
}

export function articleTerms(fields, section) {
  return {
    category: termName(fields?.category) || defaultCategories[section] || defaultCategories.essay,
    tags: tagNames(fields?.tags)
  }
}

export function termSlug(name) {
  const key = termKey(name)
  if (key === 'index') return '~index'
  return key.replace(/[^\p{L}\p{N}_-]/gu, char => '~' + char.codePointAt(0).toString(16) + '~')
}

export function archivePath(kind, name) {
  return '/' + kind + '/' + encodeURIComponent(termSlug(name))
}

export function taxonomyIndex(posts) {
  const categories = new Map()
  const tags = new Map()

  function count(terms, name) {
    const key = termKey(name)
    const item = terms.get(key)
    if (item) item.count++
    else terms.set(key, { name, count: 1 })
  }

  for (const post of posts) {
    count(categories, post.category)
    for (const tag of post.tags) count(tags, tag)
  }
  const sorted = terms => [...terms.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
  return { categories: sorted(categories), tags: sorted(tags) }
}
