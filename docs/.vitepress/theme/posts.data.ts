import { createContentLoader, createMarkdownRenderer } from 'vitepress'
import type { ContentData } from 'vitepress'
import matter from 'gray-matter'
import { articleSection, type Section } from '../sections'
import { articleTerms } from '../taxonomy.mjs'

export interface Post {
  url: string
  section: Section
  title: string
  description: string
  excerpt: string
  category: string
  tags: string[]
  date: string
  minutes: number
  wordCount: number
}

declare const data: Post[]
export { data }

function readingStats(source: string) {
  const prose = source
    .replace(/^\s*(```|~~~)[\s\S]*?^\s*\1[^\S\r\n]*$/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  const hanCount = (prose.match(/\p{Script=Han}/gu) ?? []).length
  const otherWordCount = (prose.replace(/\p{Script=Han}/gu, ' ').match(/[\p{L}\p{N}]+/gu) ?? []).length
  return {
    wordCount: hanCount + otherWordCount,
    minutes: Math.max(1, Math.ceil(hanCount / 350 + otherWordCount / 200))
  }
}

type Markdown = Awaited<ReturnType<typeof createMarkdownRenderer>>

function articleExcerpt(markdown: Markdown, source: string) {
  let skipTitle = false
  let firstHeading = true
  let stopped = false
  const text: string[] = []
  for (const token of markdown.parse(source, {})) {
    if (['fence', 'code_block', 'math_block'].includes(token.type)) {
      stopped = true
      break
    }
    if (token.type === 'heading_open') {
      skipTitle = firstHeading && token.tag === 'h1'
      firstHeading = false
    }
    if (token.type === 'heading_close') skipTitle = false
    if (token.type === 'inline' && !skipTitle) {
      text.push((token.children ?? []).map(child => {
        if (['text', 'text_special', 'code_inline', 'emoji', 'math_inline'].includes(child.type)) return child.content
        if (child.type === 'softbreak' || child.type === 'hardbreak') return ' '
        return ''
      }).join(''))
    }
  }
  const visible = text.join(' ').replace(/\s+/g, ' ').trim()
  let count = 0
  let excerpt = ''
  for (const { segment } of new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(visible)) {
    if (segment.trim() && ++count > 40) return excerpt.trimEnd() + '…'
    excerpt += segment
  }
  return stopped ? excerpt + '…' : excerpt
}

function toPost(markdown: Markdown, { url, frontmatter, src = '' }: ContentData): Post | undefined {
  const section = articleSection(`${url.slice(1).replace(/\.html$/, '')}.md`)
  if (!section || url.endsWith('/')) return

  const body = matter(src).content
  const title = frontmatter.title || body.match(/^#\s+(.+)$/m)?.[1]
  const date = frontmatter.date instanceof Date
    ? frontmatter.date.toISOString().slice(0, 10)
    : frontmatter.date
  if (!title || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`${url} 需要文章标题和 YYYY-MM-DD 格式的 date`)
  }

  return {
    url,
    section,
    title,
    date,
    description: frontmatter.description || '',
    excerpt: articleExcerpt(markdown, body),
    ...articleTerms(frontmatter, section),
    ...readingStats(body)
  }
}

export default createContentLoader(['tech/**/*.md', 'essay/**/*.md'], {
  includeSrc: true,
  async transform(entries) {
    // The content loader has already initialized the site's Markdown renderer.
    const markdown = await createMarkdownRenderer('')
    return entries.map(entry => toPost(markdown, entry))
      .filter((post): post is Post => Boolean(post))
      .sort((a, b) => b.date.localeCompare(a.date) || a.url.localeCompare(b.url))
  }
})
