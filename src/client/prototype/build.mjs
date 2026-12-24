// PROTOTYPE — 把样稿内联成单个 HTML，便于直接打开或转发。
//   node src/client/prototype/build.mjs              生成 src/client/prototype/bureau-ui.prototype.html
//   node src/client/prototype/build.mjs --shots [A]  另在 .taste-skill/proto/ 生成截图预设页（可只生成某个方案）
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'

const dir = new URL('./', import.meta.url)
const read = async name => existsSync(new URL(name, dir)) ? readFile(new URL(name, dir), 'utf8') : '/* ' + name + ' 尚未生成 */'
let html = await readFile(new URL('index.html', dir), 'utf8')
for (const match of [...html.matchAll(new RegExp("<link rel='stylesheet' href='([^']+)'>", 'g'))]) {
  const content = await read(match[1])
  html = html.replace(match[0], () => '<style>' + content + '</style>')
}
for (const match of [...html.matchAll(new RegExp("<script src='([^']+)'></script>", 'g'))]) {
  const content = await read(match[1])
  html = html.replace(match[0], () => '<script>' + content + '</script>')
}
await writeFile(new URL('bureau-ui.prototype.html', dir), html)
console.log('wrote src/client/prototype/bureau-ui.prototype.html')

if (process.argv.includes('--shots')) {
  const out = new URL('../../../.taste-skill/proto/', dir)
  await mkdir(out, { recursive: true })
  const only = process.argv.find(arg => /^[ABC]$/.test(arg))
  const sections = ['conversation', 'room', 'employee', 'department', 'settings']
  for (const variant of only ? [only] : ['A', 'B', 'C']) {
    const presets = [...sections.map(section => ({ section, view: 'page', theme: 'light' })),
      { section: 'room', view: 'page', theme: 'dark' }, { section: 'room', view: 'chat', theme: 'light' }]
    for (const preset of presets) {
      const name = [variant, preset.section, preset.view, preset.theme].join('-') + '.html'
      const init = '<script>window.PROTO_INIT=' + JSON.stringify({ variant, ...preset }) + '</script>'
      await writeFile(new URL(name, out), html.replace('<body>', () => '<body>' + init))
    }
  }
  console.log('wrote presets to .taste-skill/proto/')
}
