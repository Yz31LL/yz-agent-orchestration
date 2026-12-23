// Tests for the live half of the zoom pages (public/project-zoom-live.js) and their place in the shell and on the
// All projects page (spec docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4). Browser scripts in
// a vm; the live half runs against a small fake document, so what it ASKS the server for is what is tested. How it
// looks and scrolls is the browser check's (Task 9).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')

test('the shell routes the zoom addresses to the projects view, ids decoded', () => {
  const w = {}
  vm.runInNewContext(read('shell.js'), { window: w })
  const r = h => w.Shell.resolve(h)
  assert.deepEqual(JSON.parse(JSON.stringify(r('#/projects/side'))), { view: 'projects', params: { zoom: { id: 'side', kind: null, sub: null } }, redirect: null })
  assert.deepEqual(JSON.parse(JSON.stringify(r('#/projects/side/flow/f-1').params)), { zoom: { id: 'side', kind: 'flow', sub: 'f-1' } })
  assert.deepEqual(JSON.parse(JSON.stringify(r('#/projects/side/agent/a%20b').params)), { zoom: { id: 'side', kind: 'agent', sub: 'a b' } })
  assert.deepEqual(JSON.parse(JSON.stringify(r('#/projects/side/').params)), { zoom: { id: 'side', kind: null, sub: null } })
  assert.equal(r('#/projects').view, 'projects')
  assert.equal(r('#/projects').params.zoom, undefined)
  assert.equal(w.Shell.railFor(r('#/projects/side/agent/a')), 'projects') // All projects stays lit in the rail
  for (const bad of ['#/projects/side/other/x', '#/projects/side/flow', '#/projects/side/flow/a/b']) assert.equal(r(bad).redirect, '#/', bad)
  const src = read('shell.js')
  assert.match(src, /else if \(r\.view === 'projects'\) page\?\.open\?\.\(r\.params\.zoom \? \{ zoom: r\.params\.zoom \} : r\.params\.query \|\| \{\}\)/)
})

test('the page loads the zoom styles and both scripts, after the All projects script', () => {
  const html = read('index.html')
  assert.match(html, /<link rel="stylesheet" href="project-zoom\.css">/)
  const at = s => html.indexOf(s)
  assert.ok(at('<script src="all-projects.js"></script>') > 0)
  assert.ok(at('<script src="all-projects.js"></script>') < at('<script src="project-zoom.js"></script>'))
  assert.ok(at('<script src="project-zoom.js"></script>') < at('<script src="project-zoom-live.js"></script>'))
})

/**
 * A window for the live half: a section that records its markup, a fetch that answers from a table, manual timers.
 * An answer in the table may be a function, called at the moment it is asked for (to see the page as it is then).
 */
function world(table) {
  const asked = []
  const timers = []
  const list = { innerHTML: '', lastElementChild: null, firstElementChild: null, querySelector: () => null, insertAdjacentHTML: () => {} }
  const section = {
    innerHTML: '', listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn },
    contains: () => false,
    querySelector: sel => (sel === '[data-pz-steps]' ? list : null),
    querySelectorAll: () => [],
  }
  const w = {
    document: { activeElement: null, getElementById: id => (id === 'projectsView' ? section : null), createElement: () => ({ content: { firstElementChild: null } }), scrollingElement: { scrollTop: 0 } },
    innerHeight: 800,
    setInterval: (fn, ms) => (timers.push({ fn, ms }), timers.length),
    clearInterval: id => { if (timers[id - 1]) timers[id - 1].cleared = true },
    getComputedStyle: () => ({ overflowY: 'visible' }),
    Shell: { ago: () => 'now', setTitle: (...a) => asked.push(['title', ...a]), setStatus: s => asked.push(['status', s]) },
    ProjectMenu: { switchTo: p => asked.push(['switch', { ...p }]) }, // a copy: an object made in the vm has another prototype
  }
  const fetch = async url => {
    asked.push(['get', url])
    const got = table[url] ?? table[url.split('?')[0]]
    const hit = typeof got === 'function' ? got() : got
    if (!hit) return { status: 500, json: async () => ({}) }
    return { status: hit.status ?? 200, json: async () => hit.json ?? {} }
  }
  const ctx = { window: w, fetch, console }
  for (const f of ['all-projects.js', 'project-zoom.js', 'project-zoom-live.js']) vm.runInNewContext(read(f), ctx)
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)) }
  return { w, section, list, asked, timers, settle, gets: () => asked.filter(a => a[0] === 'get').map(a => a[1]), titles: () => asked.filter(a => a[0] === 'title').map(a => a[1]) }
}
const SIDE = { id: 'side', name: 'Side', watched: false, missing: false }

test('one project: three reads, a redraw every 10 seconds, the title is the project', async () => {
  const t = world({
    '/api/all-projects': { json: { builtAt: 'x', projects: [{ id: 'side', name: 'Side', state: 'idle', done: {}, cost: { counting: true } }], noticed: [], totals: {} } },
    '/api/lens/side/agents': { json: { project: SIDE, agents: [] } },
    '/api/lens/side/flows': { json: { project: SIDE, open: [], done: [], left: 0, invalid: 0 } },
  })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: null, sub: null })
  assert.match(t.section.innerHTML, /Reading…/)
  await t.settle()
  assert.deepEqual(t.gets().sort(), ['/api/all-projects', '/api/lens/side/agents', '/api/lens/side/flows'])
  assert.match(t.section.innerHTML, /Read-only: you are looking, not acting/)
  assert.match(t.section.innerHTML, /No agent online\./)
  assert.deepEqual(t.timers.map(x => x.ms), [10_000])
  assert.ok(t.asked.some(a => a[0] === 'title' && a[1] === 'Side' && a[2] === 'projects'))
  assert.ok(t.asked.some(a => a[0] === 'status' && a[1] === ''))
  t.w.ProjectZoom.close()
  assert.equal(t.timers[0].cleared, true)
})

test('a project that left the list, and a flow the project does not have, say so with the way back', async () => {
  const gone = world({ '/api/lens/side/agents': { status: 404, json: { what: 'project' } }, '/api/lens/side/flows': { status: 404, json: { what: 'project' } }, '/api/all-projects': { json: {} } })
  gone.w.ProjectZoom.open(gone.section, { id: 'side', kind: null, sub: null })
  await gone.settle()
  assert.match(gone.section.innerHTML, /This project is no longer in the list\./)
  const item = world({ '/api/lens/side/flow': { status: 404, json: { what: 'item', project: SIDE } } })
  item.w.ProjectZoom.open(item.section, { id: 'side', kind: 'flow', sub: 'f 1' })
  await item.settle()
  assert.deepEqual(item.gets(), ['/api/lens/side/flow?id=f%201'])
  assert.match(item.section.innerHTML, /Not found in this project\./)
  assert.match(item.section.innerHTML, /Back to Side/)
})

test('an agent: the newest page first, then only what changed since the cursor, every 5 seconds', async () => {
  const page = cursor => ({ json: { project: SIDE, found: true, session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: false, steps: [], earliest: null, more: false, first: null, cursor, cutOff: false } })
  const t = world({ '/api/lens/side/steps?session=a': page(41), '/api/lens/side/steps?session=a&since=41': page(44), '/api/lens/side/steps?session=a&since=44': page(44) })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  assert.deepEqual(t.timers.map(x => x.ms), [5000])
  assert.match(t.section.innerHTML, /<ol class="pz-steps" data-pz-steps><\/ol>/)
  t.timers[0].fn()
  await t.settle()
  t.timers[0].fn()
  await t.settle()
  assert.deepEqual(t.gets(), ['/api/lens/side/steps?session=a', '/api/lens/side/steps?session=a&since=41', '/api/lens/side/steps?session=a&since=44'])
})

test('a cursor that went backwards (the server started again) reads the newest page afresh', async () => {
  const page = cursor => ({ json: { project: SIDE, found: true, session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: false, steps: [], earliest: null, more: false, first: null, cursor, cutOff: false } })
  const t = world({ '/api/lens/side/steps?session=a': page(41), '/api/lens/side/steps?session=a&since=41': page(3) })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  t.timers[0].fn()
  await t.settle()
  t.timers[0].fn()
  await t.settle()
  assert.deepEqual(t.gets().slice(-1), ['/api/lens/side/steps?session=a'])
})

test('a read that comes back after the page closed draws nothing', async () => {
  const t = world({ '/api/lens/side/steps?session=a': { json: { project: SIDE, found: true, session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: false, steps: [], cursor: 1 } } })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  t.w.ProjectZoom.close()
  t.section.innerHTML = 'the list'
  await t.settle()
  assert.equal(t.section.innerHTML, 'the list')
})

test('Switch to this project hands over to the existing switch; nothing else on these pages changes anything', async () => {
  const t = world({
    '/api/all-projects': { json: { projects: [] } },
    '/api/lens/side/agents': { json: { project: SIDE, agents: [] } },
    '/api/lens/side/flows': { json: { project: SIDE, open: [], done: [], left: 0, invalid: 0 } },
  })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: null, sub: null })
  await t.settle()
  const button = { dataset: { pzSwitch: 'side' } }
  t.section.listeners.click({ target: { closest: sel => (sel === '[data-pz-switch]' ? button : null) } })
  assert.deepEqual(t.asked.filter(a => a[0] === 'switch'), [['switch', { id: 'side', name: 'Side' }]])
  const src = read('project-zoom-live.js')
  assert.doesNotMatch(src, /method:\s*'(POST|PUT|PATCH|DELETE)'/)
  assert.equal((src.match(/fetch\(/g) || []).length, 1) // ONE place asks the server, and it only reads
})

test('All projects hands a zoom address to the zoom pages and takes the section back for the list', async () => {
  const t = world({ '/api/all-projects': { json: { builtAt: null } } })
  const calls = []
  const real = { open: t.w.ProjectZoom.open, close: t.w.ProjectZoom.close }
  t.w.ProjectZoom.open = (el, z) => calls.push(['open', el === t.section, z])
  t.w.ProjectZoom.close = () => calls.push(['close'])
  t.w.AllProjects.open({ zoom: { id: 'side', kind: null, sub: null } })
  assert.deepEqual(calls, [['open', true, { id: 'side', kind: null, sub: null }]])
  assert.equal(t.timers.filter(x => !x.cleared).length, 0) // the list does not poll under a zoom page
  t.w.AllProjects.open({})
  assert.deepEqual(calls.at(-1), ['close'])
  assert.deepEqual(t.timers.filter(x => !x.cleared).map(x => x.ms), [10_000])
  t.w.AllProjects.close()
  assert.deepEqual(calls.at(-1), ['close'])
  assert.equal(t.timers.filter(x => !x.cleared).length, 0)
  Object.assign(t.w.ProjectZoom, real)
})

// ⚠️ A raw line can hold a secret: it is asked for only when Show raw is pressed, drawn escaped, and dropped from
// the page as soon as its box is folded or the page is left (a reply that lands after the fold is dropped too).
test('Show raw asks for the line only when pressed, and a folded box or a closed page keeps none of it', async () => {
  const t = world({
    '/api/lens/side/steps?session=a': { json: { project: SIDE, found: true, session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: false, steps: [], cursor: 1 } },
    '/api/lens/side/raw': { json: { call: { text: '{"k":"<b>SECRET</b>"}', cut: false, size: 20 } } },
  })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  const raws = () => t.gets().filter(u => u.startsWith('/api/lens/side/raw'))
  assert.deepEqual(raws(), [])
  const box = { hidden: true, innerHTML: '', dataset: {} }
  const li = { querySelector: sel => (sel === '[data-pz-rawbox]' ? box : null) }
  const btn = { dataset: { pzRaw: '7' }, textContent: 'Show raw', attrs: {}, setAttribute(k, v) { this.attrs[k] = v }, closest: sel => (sel === '[data-pz-step]' ? li : null) }
  const press = () => t.section.listeners.click({ target: { closest: sel => (sel === '[data-pz-raw]' ? btn : null) } })
  press()
  await t.settle()
  assert.deepEqual(raws(), ['/api/lens/side/raw?session=a&seq=7'])
  assert.equal(box.hidden, false)
  assert.match(box.innerHTML, /&lt;b&gt;SECRET&lt;\/b&gt;/)
  assert.doesNotMatch(box.innerHTML, /<b>SECRET/)
  assert.equal(btn.textContent, 'Hide raw')
  assert.equal(btn.attrs['aria-expanded'], 'true')
  press() // fold: the line goes with it
  assert.equal(box.hidden, true)
  assert.equal(box.innerHTML, '')
  assert.equal(btn.textContent, 'Show raw')
  assert.equal(btn.attrs['aria-expanded'], 'false')
  press() // unfold again: asked for again
  await t.settle()
  assert.equal(raws().length, 2)
  assert.match(box.innerHTML, /SECRET/)
  press() // fold, unfold (a read on its way), fold before it lands: the late reply is dropped
  press()
  press()
  await t.settle()
  assert.equal(raws().length, 3)
  assert.equal(box.hidden, true)
  assert.equal(box.innerHTML, '')
  press() // unfolded, then the page is left
  await t.settle()
  assert.match(box.innerHTML, /SECRET/)
  t.section.querySelectorAll = sel => (sel === '[data-pz-rawbox]' ? [box] : [])
  t.w.ProjectZoom.close()
  assert.equal(box.innerHTML, '')
  assert.equal(box.hidden, true)
})

test('a card name is the way in, and keeps focus over a redraw like the other controls', () => {
  const w = {}
  for (const f of ['shell.js', 'all-projects.js']) vm.runInNewContext(read(f), { window: w })
  const h = w.AllProjects.cardHtml({ id: 'side', name: 'Side <2>', watched: false, state: 'idle', done: {}, cost: { counting: true }, problems: [] }, Date.now())
  assert.match(h, /<h2 class="ap-name"><a class="link" href="#\/projects\/side" data-ap-look="side">Side &lt;2&gt;<\/a><\/h2>/)
  const src = read('all-projects.js')
  assert.match(src, /\['apSwitch', 'apAdd', 'apOpen', 'apLook'\]/)
  assert.match(src, /apLook: '\[data-ap-look\]'/)
})

// ═══ the epoch: the step numbers on the page are the server's, or the page starts its list again ═══

const stepsPage = (cursor, extra = {}) => ({ json: { project: SIDE, found: true, session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: false, steps: [], earliest: null, more: false, first: null, cursor, cutOff: false, reset: false, epoch: 'b00t.1', ...extra } })

/**
 * An agent page that drew its newest page (cursor 41, epoch b00t.1), with one raw box unfolded and a line in its
 * list; then the next round answers `next` to since=41. Records the page as it is at the moment the newest page is
 * asked for AGAIN.
 */
async function staleRound(next) {
  let firsts = 0
  const box = { hidden: false, innerHTML: 'RAW LINE', dataset: {} }
  const atReask = []
  const t = world({
    '/api/lens/side/steps?session=a': () => (++firsts === 1 ? stepsPage(41) : (atReask.push({ list: t.list.innerHTML, box: { hidden: box.hidden, innerHTML: box.innerHTML } }), stepsPage(60, { epoch: 'b00t.2' }))),
    '/api/lens/side/steps?session=a&since=41': next,
  })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  t.list.innerHTML = '<li>an old step</li>'
  t.section.querySelectorAll = sel => (sel === '[data-pz-rawbox]' ? [box] : [])
  t.timers[0].fn() // ONE round
  await t.settle()
  return { t, box, atReask }
}

for (const [why, next] of [
  ['an epoch that changed, with a HIGHER cursor (the server started again and counted past the old one)', stepsPage(44, { epoch: 'n3w.1' })],
  ['reset (more changed since the cursor than one page holds)', stepsPage(300, { reset: true })],
  ['a cursor that went backwards', stepsPage(3)],
]) {
  test(`on ${why}: every line and raw box go at once, and the newest page is read again in the same round`, async () => {
    const { t, box, atReask } = await staleRound(next)
    assert.deepEqual(t.gets(), ['/api/lens/side/steps?session=a', '/api/lens/side/steps?session=a&since=41', '/api/lens/side/steps?session=a'])
    assert.deepEqual(atReask, [{ list: '', box: { hidden: true, innerHTML: '' } }]) // gone BEFORE the newest page was asked for
    assert.equal(box.innerHTML, '')
    assert.match(t.section.innerHTML, /<ol class="pz-steps" data-pz-steps><\/ol>/) // the page drawn again from the newest page
    t.timers[0].fn()
    await t.settle()
    assert.equal(t.gets().at(-1), '/api/lens/side/steps?session=a&since=60') // and goes on from ITS cursor
  })
}

test('an unread answer (cursor 0, no epoch) changes nothing but the unread note: the steps stay, the cursor stays', async () => {
  const { t, box, atReask } = await staleRound(stepsPage(0, { unread: true, epoch: null }))
  assert.deepEqual(t.gets(), ['/api/lens/side/steps?session=a', '/api/lens/side/steps?session=a&since=41'])
  assert.deepEqual(atReask, [])
  assert.equal(t.list.innerHTML, '<li>an old step</li>')
  assert.equal(box.innerHTML, 'RAW LINE')
  assert.match(t.section.innerHTML, /The steps cannot be read right now\./)
  t.timers[0].fn()
  await t.settle()
  assert.equal(t.gets().at(-1), '/api/lens/side/steps?session=a&since=41') // still asked from where it was
})

test('Show raw sends the epoch the steps were drawn under', async () => {
  const t = world({ '/api/lens/side/steps?session=a': stepsPage(41, { epoch: 'b00t.7' }), '/api/lens/side/raw': { json: { call: { text: '{}', cut: false, size: 2 } } } })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  const box = { hidden: true, innerHTML: '', dataset: {} }
  const btn = { dataset: { pzRaw: '7' }, textContent: 'Show raw', setAttribute() {}, closest: sel => (sel === '[data-pz-step]' ? { querySelector: () => box } : null) }
  t.section.listeners.click({ target: { closest: sel => (sel === '[data-pz-raw]' ? btn : null) } })
  await t.settle()
  assert.equal(t.gets().at(-1), '/api/lens/side/raw?session=a&seq=7&epoch=b00t.7')
})

test('Load earlier that lands after the list started again adds nothing to the new list', async () => {
  let land
  const t = world({
    '/api/lens/side/steps?session=a': stepsPage(41, { more: true, earliest: 30, steps: [{ seq: 30, upd: 30, kind: 'said', text: 'new numbering' }] }),
    '/api/lens/side/steps?session=a&before=30': () => new Promise(r => { land = r }),
    '/api/lens/side/steps?session=a&since=41': stepsPage(3),
  })
  const added = []
  t.list.insertAdjacentHTML = (where, html) => added.push([where, html])
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  t.section.listeners.click({ target: { closest: sel => (sel === '[data-pz-earlier]' ? {} : null) } })
  await t.settle()
  t.timers[0].fn() // the numbering changed meanwhile: the list starts again
  await t.settle()
  const before = added.length
  land({ status: 200, json: async () => ({ steps: [{ seq: 12, upd: 12, kind: 'said', text: 'OLD NUMBERING' }], more: false }) })
  await t.settle()
  assert.equal(added.length, before)
  assert.ok(!added.some(([, h]) => h.includes('OLD NUMBERING')))
})

test('Load earlier answered under another epoch (the server started again before the page read on) adds nothing, and the page reads on at once', async () => {
  let firsts = 0
  const t = world({
    '/api/lens/side/steps?session=a': () => (++firsts === 1
      ? stepsPage(41, { more: true, earliest: 30, steps: [{ seq: 30, upd: 30, kind: 'said', text: 'drawn under b00t.1' }] })
      : stepsPage(20, { epoch: 'n3w.1', earliest: 20, steps: [{ seq: 20, upd: 20, kind: 'said', text: 'the newest page of n3w.1' }] })),
    '/api/lens/side/steps?session=a&before=30': stepsPage(20, { epoch: 'n3w.1', earliest: 12, steps: [{ seq: 12, upd: 12, kind: 'said', text: 'ANOTHER NUMBERING' }] }),
    '/api/lens/side/steps?session=a&since=41': stepsPage(20, { epoch: 'n3w.1' }),
  })
  const added = []
  t.list.insertAdjacentHTML = (where, html) => added.push([where, html])
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  t.section.listeners.click({ target: { closest: sel => (sel === '[data-pz-earlier]' ? {} : null) } })
  await t.settle()
  // no timer fired: the answer itself said the numbers are not the page's any more
  assert.ok(!added.some(([, h]) => h.includes('ANOTHER NUMBERING')), 'a step of another numbering was put above the old ones')
  assert.deepEqual(t.gets(), [
    '/api/lens/side/steps?session=a',
    '/api/lens/side/steps?session=a&before=30',
    '/api/lens/side/steps?session=a&since=41', // the page's own read, at once
    '/api/lens/side/steps?session=a', // which sees the new epoch and starts the list again
  ])
  assert.ok(added.some(([, h]) => h.includes('the newest page of n3w.1')))
})

test('Load earlier under the SAME epoch still puts its steps above', async () => {
  const t = world({
    '/api/lens/side/steps?session=a': stepsPage(41, { more: true, earliest: 30, steps: [{ seq: 30, upd: 30, kind: 'said', text: 'first shown' }] }),
    '/api/lens/side/steps?session=a&before=30': stepsPage(41, { earliest: 12, steps: [{ seq: 12, upd: 12, kind: 'said', text: 'AN EARLIER STEP' }] }),
  })
  const added = []
  t.list.insertAdjacentHTML = (where, html) => added.push([where, html])
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  t.section.listeners.click({ target: { closest: sel => (sel === '[data-pz-earlier]' ? {} : null) } })
  await t.settle()
  assert.ok(added.some(([where, h]) => where === 'afterbegin' && h.includes('AN EARLIER STEP')))
  assert.deepEqual(t.gets(), ['/api/lens/side/steps?session=a', '/api/lens/side/steps?session=a&before=30'])
})

test('a session that ends while its page is open keeps the name the page showed', async () => {
  const t = world({
    '/api/lens/side/steps?session=a': stepsPage(41),
    '/api/lens/side/steps?session=a&since=41': stepsPage(41, { session: { sessionId: 'a', name: 'Ended session', ended: true } }),
  })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  assert.match(t.section.innerHTML, /Agent a/)
  t.timers[0].fn()
  await t.settle()
  assert.match(t.section.innerHTML, /session ended/)
  assert.match(t.section.innerHTML, /Agent a/)
  assert.doesNotMatch(t.section.innerHTML, /Ended session/)
})

test('a page opened on a session that has already ended shows the name the PC found for it', async () => {
  const t = world({ '/api/lens/side/steps?session=a': stepsPage(41, { session: { sessionId: 'a', name: 'Master', ended: true } }) })
  t.w.ProjectZoom.open(t.section, { id: 'side', kind: 'agent', sub: 'a' })
  await t.settle()
  assert.match(t.section.innerHTML, /Master/)
  assert.match(t.section.innerHTML, /session ended/)
})

// ═══ the header title (seen in a browser: it kept the last project's name over a page that was not it) ═══

test('the title: neutral at once, the project once read, its name on Not found, All projects when the project is gone or the first read fails', async () => {
  const flows = { project: SIDE, open: [], done: [], left: 0, invalid: 0 }
  const ok = world({ '/api/all-projects': { json: { projects: [] } }, '/api/lens/side/agents': { json: { project: SIDE, agents: [] } }, '/api/lens/side/flows': { json: flows } })
  ok.w.Shell.setTitle('Old project', 'projects')
  ok.w.ProjectZoom.open(ok.section, { id: 'side', kind: null, sub: null })
  assert.equal(ok.titles().at(-1), 'Project') // before any read: never the last page's name
  await ok.settle()
  assert.equal(ok.titles().at(-1), 'Side')
  const item = world({ '/api/lens/side/flow': { status: 404, json: { what: 'item', project: SIDE } } })
  item.w.ProjectZoom.open(item.section, { id: 'side', kind: 'flow', sub: 'nope' })
  await item.settle()
  assert.equal(item.titles().at(-1), 'Side')
  const gone = world({ '/api/lens/side/steps?session=a': { status: 404, json: { what: 'project' } } })
  gone.w.ProjectZoom.open(gone.section, { id: 'side', kind: 'agent', sub: 'a' })
  await gone.settle()
  assert.equal(gone.titles().at(-1), 'All projects')
  assert.match(gone.section.innerHTML, /This project is no longer in the list\./)
  for (const kind of [null, 'flow', 'agent']) {
    const down = world({}) // every read is a 500
    down.w.ProjectZoom.open(down.section, { id: 'side', kind, sub: 'x' })
    await down.settle()
    assert.equal(down.titles().at(-1), 'All projects', String(kind))
    assert.match(down.section.innerHTML, /The dashboard is not answering\./, String(kind))
  }
})

test('#/projects?zoom=x is the list, not a zoom page with an empty id: only a zoom address the shell made opens one', () => {
  const t = world({ '/api/all-projects': { json: { builtAt: null } } })
  const calls = []
  t.w.ProjectZoom.open = (el, z) => calls.push(['open', z])
  t.w.ProjectZoom.close = () => calls.push(['close'])
  for (const zoom of ['x', '', 7, null, true]) {
    calls.length = 0
    t.w.AllProjects.open({ zoom })
    assert.deepEqual(calls, [['close']], String(zoom))
  }
  t.w.AllProjects.open({ zoom: { id: 'side', kind: null, sub: null } })
  assert.deepEqual(calls.at(-1), ['open', { id: 'side', kind: null, sub: null }])
  t.w.AllProjects.close()
})
