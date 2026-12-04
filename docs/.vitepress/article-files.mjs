import { glob, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import matter from 'gray-matter'
import { articleTerms } from './taxonomy.mjs'

export async function readArticleTerms(root) {
  const articles = []
  for await (const path of glob(['tech/**/*.md', 'essay/**/*.md'], { cwd: root })) {
    if (/(^|\/)(index|__editor-preview)\.md$/.test(path)) continue
    const { data } = matter(await readFile(join(root, path), 'utf8'))
    articles.push({ path, ...articleTerms(data, path.split('/')[0]) })
  }
  return articles.sort((a, b) => a.path.localeCompare(b.path))
}
