import { fileURLToPath } from 'node:url'
import { readArticleTerms } from '../.vitepress/article-files.mjs'
import { taxonomyIndex, termSlug } from '../.vitepress/taxonomy.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))

export default {
  async paths() {
    const groups = taxonomyIndex(await readArticleTerms(root))
    return Object.entries(groups).flatMap(([kind, entries]) =>
      entries.map(({ name }) => {
        const heading = kind === 'tags' ? '#' + name : name
        return {
          params: { kind, term: termSlug(name), heading },
          content: '---\ntitle: ' + JSON.stringify(heading) + '\n---'
        }
      })
    )
  }
}
