import { rmSync } from 'node:fs'
import { cp, mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createServer } from 'vitepress'

const repo = fileURLToPath(new URL('../', import.meta.url))
const drafts = join(repo, 'drafts')
await mkdir(drafts, { recursive: true })
const root = await mkdtemp(join(drafts, '.editor-preview-'))

process.on('exit', () => rmSync(root, { recursive: true, force: true }))
process.once('SIGINT', () => process.exit(130))
process.once('SIGTERM', () => process.exit(143))
await cp(join(repo, 'docs'), root, {
  recursive: true,
  filter: source => !/[\\/]\.vitepress[\\/](dist|cache|theme)([\\/]|$)/.test(source)
})
await symlink(join(repo, 'docs', '.vitepress', 'theme'), join(root, '.vitepress', 'theme'), 'dir')
await cp(join(root, '.vitepress', 'config.mts'), join(root, '.vitepress', 'blog-config.mts'))
await writeFile(join(root, '.vitepress', 'config.mts'), [
  "import blog from './blog-config.mts'",
  "import { editorConfig } from '../../../editor/server.mjs'",
  'export default editorConfig(blog, ' + JSON.stringify(root) + ')',
  ''
].join('\n'))

for (const section of ['tech', 'essay']) {
  await mkdir(join(root, section), { recursive: true })
  await writeFile(join(root, section, '__editor-preview.md'), '---\ndate: "2000-01-01"\n---\n# 文章标题\n')
}

const serverOptions = {
  host: '127.0.0.1',
  port: 5174,
  strictPort: true,
  open: '/__editor/'
}

let restart
async function startPreview(isRestart = false) {
  const server = await createServer(root, { ...serverOptions }, () => {
    restart ??= (async () => {
      await server.close()
      await startPreview(true)
    })().finally(() => { restart = undefined })
    return restart
  })
  await server.listen(undefined, isRestart)
}

await startPreview()
console.log('编辑器已启动 http://127.0.0.1:5174/__editor/')
console.log('保持此终端运行，按 Ctrl+C 停止。')
