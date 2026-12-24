// Tests for the manual (docs/MANUAL.md): the look-it-up reference beside the user guide and the README. A manual
// that misses a page or a setting is worse than none, so these pin it to the two lists the code already owns: the
// pages of the rail (public/rail-groups.js, with the links shell.js registers) and the keys of config.example.json.
// A page or a setting added later fails here until the manual names it. Its links are checked too.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const text = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')
const MANUAL = text('docs/MANUAL.md')

/** Every page link the shell draws: the groups, then the foot (Settings). */
function pages() {
  const window = {}
  const ctx = { window, console: { warn() {} } }
  for (const f of ['rail-groups.js', 'shell.js']) vm.runInNewContext(text(`public/${f}`), ctx)
  const R = window.RailGroups
  const all = [...R.groups().flatMap(g => g.entries), ...R.foot()]
  return all.map(e => ({ view: e.view, label: e.label, href: e.href }))
}
/** GitHub's anchor for a heading: lower case, punctuation dropped, spaces to dashes. */
const anchor = h => h.toLowerCase().replace(/[^a-z0-9 \-]/g, '').trim().replace(/ /g, '-')
const headings = MANUAL.split('\n').filter(l => /^#{1,4} /.test(l)).map(l => l.replace(/^#+ /, ''))

test('the manual has a section for every page the shell links to', () => {
  const list = pages()
  assert.ok(list.length >= 19, `the shell links to ${list.length} pages`)
  for (const p of list) {
    assert.ok(headings.some(h => h === p.label || h.startsWith(`${p.label} `)), `no section for the ${p.label} page`)
  }
})

test('the table of every page names each page with its address', () => {
  const table = MANUAL.slice(MANUAL.indexOf('### Every page'), MANUAL.indexOf('### I want to'))
  for (const p of pages()) {
    const row = table.split('\n').find(l => l.startsWith(`| ${p.label} |`))
    assert.ok(row, `no row for ${p.label}`)
    assert.ok(row.includes(`\`${p.href}\``), `the ${p.label} row does not give ${p.href}`)
  }
})

test('the settings reference names every top-level key of config.example.json', () => {
  const ref = MANUAL.slice(MANUAL.indexOf('## 9. Settings reference'), MANUAL.indexOf('## 10. '))
  for (const key of Object.keys(JSON.parse(text('config.example.json')))) {
    assert.ok(new RegExp(`\`${key}[\`.]`).test(ref), `the settings reference does not name ${key}`)
  }
})

test('every link in the manual leads somewhere', () => {
  const anchors = new Set(headings.map(anchor))
  for (const [, to] of MANUAL.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:/.test(to)) continue
    if (to.startsWith('#')) assert.ok(anchors.has(to.slice(1)), `no heading for ${to}`)
    else assert.ok(fs.existsSync(path.join(ROOT, 'docs', to.split('#')[0])), `no file for ${to}`)
  }
})

/** Every picture the manual shows: its alt text and its file name under docs/manual/. */
const pictures = [...MANUAL.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)].map(m => ({ alt: m[1], to: m[2] }))
/** The text of one `### ` section of the manual, up to the next heading of the same or a higher level. */
function section(title) {
  const from = MANUAL.indexOf(`\n### ${title}\n`)
  assert.ok(from >= 0, `no section ${title}`)
  const rest = MANUAL.slice(from + 1)
  const end = rest.slice(4).search(/\n#{2,3} /)
  return end < 0 ? rest : rest.slice(0, end + 4)
}

test('every picture in the manual is a file in docs/manual with words for a reader who cannot see it', () => {
  assert.ok(pictures.length >= 15, `the manual shows ${pictures.length} pictures`)
  for (const p of pictures) {
    assert.match(p.to, /^manual\/[a-z0-9-]+\.png$/, `${p.to} is not a picture in docs/manual`)
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', p.to)), `no file for ${p.to}`)
    assert.ok(p.alt.trim().length >= 20, `the picture ${p.to} has no real alt text`)
  }
  assert.equal(new Set(pictures.map(p => p.to)).size, pictures.length, 'a picture is shown twice')
})

test('no picture sits in docs/manual that the manual does not show', () => {
  const shown = new Set(pictures.map(p => p.to.replace('manual/', '')))
  for (const f of fs.readdirSync(path.join(ROOT, 'docs', 'manual'))) assert.ok(shown.has(f), `${f} is not shown anywhere`)
})

test('the pages you live on each have a picture in their own section', () => {
  for (const title of ['Home', 'All projects', 'Flows', 'Tickets', 'Agents', 'One agent, live', 'QA', 'Settings', 'The sidebar']) {
    assert.match(section(title), /!\[[^\]]+\]\(manual\/[a-z0-9-]+\.png\)/, `the ${title} section has no picture`)
  }
})

test('the contents list every numbered section, in order', () => {
  const numbered = headings.filter(h => /^\d+\. /.test(h))
  const listed = [...MANUAL.matchAll(/^\d+\. \[([^\]]+)\]\(#([^)]+)\)$/gm)]
  assert.deepEqual(listed.map(m => `${listed.indexOf(m) + 1}. ${m[1]}`), numbered)
  for (const m of listed) assert.equal(m[2], anchor(`${listed.indexOf(m) + 1}. ${m[1]}`))
})

test('the README and the user guide both point to the manual', () => {
  assert.match(text('README.md'), /\]\(docs\/MANUAL\.md\)/)
  assert.match(text('docs/USER_GUIDE.md'), /\]\(MANUAL\.md\)/)
})

test('the user guide covers a page for a flow, solo walkthroughs and the three hooks', () => {
  const guide = text('docs/USER_GUIDE.md')
  for (const h of ['#### A page for a flow', '#### Solo walkthroughs', '### Three optional hooks']) {
    assert.ok(guide.includes(`\n${h}\n`), `the user guide has no section ${h}`)
  }
  for (const script of ['flow-gate.mjs', 'waiting-hook.mjs', 'open-asks-hook.mjs']) {
    assert.ok(guide.includes(`tools/${script}`), `the user guide does not name tools/${script}`)
    assert.ok(fs.existsSync(path.join(ROOT, 'tools', script)), `tools/${script} is gone`)
  }
})
