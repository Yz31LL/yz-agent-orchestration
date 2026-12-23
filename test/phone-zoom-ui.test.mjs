// Tests for the phone's look inside one project and at an agent's steps (public/phone-zoom.js), and its place in
// the Projects tab (spec docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 6). Browser scripts in
// a vm with a bare window. ⚠️ An object made inside the vm has another prototype, so state is compared as a plain copy.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')
const ctx = vm.createContext({ window: {} })
for (const f of ['phone-state.js', 'phone-projects.js', 'phone-zoom.js']) vm.runInContext(read(f), ctx)
const Z = ctx.window.PhoneZoom
const plain = v => JSON.parse(JSON.stringify(v))

const NOW = new Date(2026, 11, 23, 14, 5).getTime()
const at = (h, m) => new Date(2026, 11, 23, h, m).toISOString()
const PROJECT = {
  project: { id: 'flinki-v2', name: 'Flinki <v2>', watched: true, missing: false },
  agents: [
    { sessionId: 's1', name: 'Agent <1>', status: 'busy', waiting: true, latest: { text: 'Ran: npm <test>', at: NOW - 240_000 } },
    { sessionId: 'bad id"', name: 'Agent 2', status: 'idle', waiting: false, latest: null },
  ],
  flows: [
    { id: 'a', title: 'Login <page>', status: 'blocked', agent: 'Agent <1>', solo: true, asks: 1, steps: { done: 1, total: 3 } },
    { id: 'b', title: 'Plain', status: 'open', agent: '', solo: false, asks: 0, steps: { done: 1, total: 1 } },
  ],
  done: 4,
  more: { agents: 0, flows: 2 },
}
const zoom = (extra = {}) => ({ id: 'flinki-v2', name: 'Flinki <v2>', loading: false, data: PROJECT, error: '', agent: null, ...extra })
const CARDS = { projects: [{ id: 'flinki-v2', state: 'waiting', waiting: 2 }] }
const STEPS = [
  { seq: 1, upd: 1, t: at(13, 58), kind: 'asked', text: 'Fix the <login>' },
  { seq: 2, upd: 4, t: at(13, 59), kind: 'action', label: 'Ran: npm <test>', failed: true, running: false, result: 'SECRET' },
  { seq: 3, upd: 3, t: at(14, 1), kind: 'said', text: 'One test fails.\nLooking.' },
  { seq: 5, upd: 5, t: null, kind: 'message', from: 'Master <m>', text: 'Status?' },
  { seq: 6, upd: 6, t: at(14, 4), kind: 'action', label: 'Read: server.mjs', failed: false, running: true },
]
const agentZoom = (extra = {}) => zoom({ agent: { session: 's1', name: 'Agent <1>', loading: false, steps: STEPS, cursor: 6, epoch: 'b00t.1', cutOff: false, more: false, unread: false, ended: false, error: '', ...extra } })

// ═══ the pure markup ═══

test('one project: the way back, its name, its state from the card, its agents and its open flows, all escaped', () => {
  const h = Z.view(zoom(), CARDS, NOW)
  assert.match(h, /<button type="button" class="link ph-zoom-back" data-ph-zoom-back>Back to all projects<\/button>/)
  assert.match(h, /<h2 class="ph-zoom-title" id="phZoomTitle" tabindex="-1">Flinki &lt;v2&gt;<\/h2>/)
  // the card said 2; the answer itself holds one agent waiting and no open question outside a solo flow: it says 1
  assert.match(h, /class="ph-proj-state ph-proj-waiting">Waiting on you: 1</)
  assert.match(h, /<h3 class="ph-h">Agents<\/h3>/)
  assert.match(h, /Agent &lt;1&gt;<\/span><span class="ph-proj-tag">working</)
  assert.match(h, /<p class="ph-proj-state ph-proj-waiting">Waiting on you<\/p>/)
  assert.match(h, /Ran: npm &lt;test&gt; · 14:01/)
  assert.match(h, /<h3 class="ph-h">Open flows<\/h3>/)
  assert.match(h, /Login &lt;page&gt;/)
  assert.match(h, /Agent &lt;1&gt; · 1 of 3 steps · 1 question open · blocked · solo/)
  assert.match(h, /<p class="ph-sub">1 of 1 step<\/p>/)
  assert.match(h, /2 more flows on the PC\./)
  assert.match(h, /4 finished in the last 7 days\./)
  assert.ok(!h.includes('<v2>') && !h.includes('<1>') && !h.includes('<test>') && !h.includes('<page>'))
})

test('See the steps is drawn only for an agent whose id is a plain session id', () => {
  const h = Z.view(zoom(), CARDS, NOW)
  assert.deepEqual([...h.matchAll(/data-ph-agent="([^"]*)"/g)].map(m => m[1]), ['s1'])
  assert.match(h, /<button type="button" class="ph-btn" data-ph-agent="s1">See the steps<\/button>/)
  assert.ok(!/<a |<form|<input/.test(h), 'nothing to change, nowhere to go')
})

test('one project: reading, a failure, nothing online, no open flow, a missing folder', () => {
  const reading = Z.view(zoom({ data: null, loading: true }), CARDS, NOW)
  assert.match(reading, /<p class="ph-line" role="status">Reading the project…<\/p>/)
  assert.match(reading, /Back to all projects/)
  const failed = Z.view(zoom({ data: null, error: 'That project is no longer on the PC.' }), null, NOW)
  assert.match(failed, /<p class="ph-sub ph-proj-problem" role="status">That project is no longer on the PC\.<\/p>/)
  assert.ok(!failed.includes('Reading the project'))
  assert.ok(!failed.includes('ph-proj-state'), 'no card held: no state line')
  const empty = Z.view(zoom({ data: { ...PROJECT, project: { ...PROJECT.project, missing: true }, agents: [], flows: [], done: 0, more: { agents: 2, flows: 0 } } }), CARDS, NOW)
  assert.match(empty, /The data folder of this project is missing on the PC\./)
  assert.match(empty, /No agent is online in this project\./)
  assert.match(empty, /2 more agents on the PC\./)
  assert.match(empty, /No open flow\./)
  assert.match(empty, /0 finished in the last 7 days\./)
  // a failed refresh keeps what is on screen and says why
  const stale = Z.view(zoom({ error: 'Cannot reach your PC.' }), CARDS, NOW)
  assert.match(stale, /Cannot reach your PC\./)
  assert.match(stale, /See the steps/)
  assert.equal(Z.view(null, CARDS, NOW), '')
})

test('an agent steps: newest first, an action by its label and its mark, the words as written, never a result', () => {
  const h = Z.view(agentZoom(), CARDS, NOW)
  assert.match(h, /data-ph-zoom-back>Back to Flinki &lt;v2&gt;<\/button>/)
  assert.match(h, /<h2 class="ph-zoom-title" id="phZoomTitle" tabindex="-1">Agent &lt;1&gt;<\/h2>/)
  assert.match(h, /Newest first\. An action is shown by its name only: results stay on the PC\./)
  const order = [...h.matchAll(/<li class="ph-step ph-step-([a-z]+)/g)].map(m => m[1])
  assert.deepEqual(order, ['action', 'message', 'said', 'action', 'asked'])
  assert.match(h, /<li class="ph-step ph-step-action"><span class="ph-step-time">14:04<\/span><span class="ph-step-text">Read: server\.mjs<\/span><span class="ph-step-mark">running<\/span><\/li>/)
  assert.match(h, /<li class="ph-step ph-step-action is-failed"><span class="ph-step-time">13:59<\/span><span class="ph-step-text">Ran: npm &lt;test&gt;<\/span><span class="ph-step-mark">failed<\/span><\/li>/)
  assert.match(h, /<span class="ph-step-who">From Master &lt;m&gt;<\/span>Status\?/)
  assert.match(h, /<span class="ph-step-who">You<\/span>Fix the &lt;login&gt;/)
  assert.match(h, /<p class="ph-step-text">One test fails\.\nLooking\.<\/p>/)
  assert.ok(!h.includes('SECRET'), 'a field the view does not know is never drawn')
  assert.ok(!/<button(?![^>]*data-ph-zoom-back)|<a |<form|<input/.test(h), 'the only thing to press is Back')
})

test('an agent steps: reading, none yet, unreadable, ended, a failure, and earlier steps left on the PC', () => {
  assert.match(Z.view(agentZoom({ steps: [], loading: true }), CARDS, NOW), /<p class="ph-line" role="status">Reading the steps…<\/p>/)
  assert.match(Z.view(agentZoom({ steps: [] }), CARDS, NOW), /No step yet\./)
  assert.match(Z.view(agentZoom({ steps: [], unread: true }), CARDS, NOW), /The steps cannot be read right now\./)
  assert.match(Z.view(agentZoom({ ended: true }), CARDS, NOW), /This session has ended\./)
  const failed = Z.view(agentZoom({ steps: [], error: 'That agent is not in this project any more.' }), CARDS, NOW)
  assert.match(failed, /role="status">That agent is not in this project any more\.</)
  assert.ok(!failed.includes('No step yet'))
  assert.ok(!Z.view(agentZoom(), CARDS, NOW).includes('Earlier steps are on the PC.'))
  assert.match(Z.view(agentZoom({ cutOff: true }), CARDS, NOW), /Earlier steps are on the PC\./)
  assert.match(Z.view(agentZoom({ more: true }), CARDS, NOW), /Earlier steps are on the PC\./)
  assert.match(Z.view(agentZoom({ name: '' }), CARDS, NOW), /tabindex="-1">Agent<\/h2>/)
})

test('nothing from the data reaches an attribute raw', () => {
  const nasty = `x"><b a='1'>&y`
  const data = {
    project: { id: nasty, name: nasty, watched: true, missing: false },
    agents: [{ sessionId: nasty, name: nasty, status: nasty, waiting: true, latest: { text: nasty, at: NOW } }],
    flows: [{ id: nasty, title: nasty, status: nasty, agent: nasty, solo: true, asks: 2, steps: { done: 1, total: 2 } }],
    done: 0, more: {},
  }
  const steps = [{ seq: 1, upd: 1, t: nasty, kind: 'action', label: nasty, failed: true, running: true }, { seq: 2, upd: 2, t: nasty, kind: 'message', from: nasty, text: nasty }, { seq: 3, upd: 3, t: null, kind: nasty, text: nasty }]
  const pages = [
    Z.view(zoom({ id: nasty, name: nasty, data, error: nasty }), { projects: [{ id: nasty, state: nasty, waiting: 1 }] }, NOW),
    Z.view(zoom({ id: nasty, name: nasty, data, agent: { session: nasty, name: nasty, loading: false, steps, cursor: 3, cutOff: true, more: true, unread: false, ended: true, error: nasty } }), null, NOW),
  ]
  for (const h of pages) {
    assert.ok(!h.includes(nasty), 'the raw value is never drawn')
    assert.ok(h.includes('x&quot;&gt;&lt;b a=&#39;1&#39;&gt;&amp;y'), 'it is drawn escaped')
    for (const tag of h.match(/<[^>]+>/g)) assert.match(tag, /^<\/?[a-z0-9]+(\s+(class|role|type|id|tabindex|data-ph-zoom-back)(="[A-Za-z0-9 -]*")?)*>$/, tag)
  }
  assert.match(pages[1], /<li class="ph-step ph-step-said">/) // a kind that is not one of the four is drawn as plain words, never as a class from the data
})

test('steps are merged by their number: a changed one replaces the old, the order holds, the newest 200 are kept', () => {
  const got = Z.mergeSteps([{ seq: 1, text: 'a' }, { seq: 3, text: 'c' }], [{ seq: 3, text: 'c2' }, { seq: 2, text: 'b' }, { seq: 'x' }, null])
  assert.deepEqual(plain(got), [{ seq: 1, text: 'a' }, { seq: 2, text: 'b' }, { seq: 3, text: 'c2' }])
  assert.equal(Z.KEEP, 200)
  const many = Z.mergeSteps(Array.from({ length: 150 }, (_, i) => ({ seq: i + 1 })), Array.from({ length: 150 }, (_, i) => ({ seq: i + 151 })))
  assert.equal(many.length, 200)
  assert.equal(many[0].seq, 101)
  assert.equal(Z.mergeSteps(null, undefined).length, 0)
})

// ═══ the live half ═══

const ok = json => ({ status: 200, json })
function harness(answers = []) {
  const asked = []
  const focused = []
  const lists = []
  let draws = 0
  const el = name => ({ focus: () => focused.push(name) })
  const root = {
    querySelector: sel => (sel === '#phZoomTitle' ? el('title') : null),
    querySelectorAll: sel => (sel === '[data-ph-project]' ? [{ getAttribute: () => 'flinki-v2', focus: () => focused.push('look') }] : sel === '[data-ph-agent]' ? [{ getAttribute: () => 's1', focus: () => focused.push('agent') }] : []),
  }
  const st = { zoom: null, projects: { projects: [{ id: 'flinki-v2', name: 'Flinki v2' }] } }
  const call = async (method, url) => {
    asked.push(`${method} ${url}`)
    const next = answers.shift()
    return typeof next === 'function' ? next() : next
  }
  const live = Z.make({ root, st, call, draw: () => { draws++ }, offline: 'Cannot reach your PC.', reloadList: () => lists.push(st.zoom) })
  return { asked, focused, st, live, answers, draws: () => draws, lists }
}
const page = (cursor, steps, extra = {}) => ok({ project: PROJECT.project, session: { sessionId: 's1', name: 'Agent 1', ended: false }, unread: false, steps, cursor, cutOff: false, more: false, ...extra })

test('Look inside opens the project: its name from the card at once, then what the PC answers', async () => {
  const h = harness([ok(PROJECT)])
  assert.equal(h.live.isOpen(), false)
  const done = h.live.open('flinki-v2')
  assert.deepEqual(plain(h.st.zoom), { id: 'flinki-v2', name: 'Flinki v2', loading: true, data: null, error: '', agent: null })
  assert.equal(h.live.isOpen(), true)
  assert.deepEqual(h.focused, ['title'])
  await done
  assert.deepEqual(h.asked, ['GET /phone/api/project?id=flinki-v2'])
  assert.equal(h.st.zoom.loading, false)
  assert.equal(h.st.zoom.data.done, 4)
})

test('a failed read keeps what is on screen and says why; a session that ended says nothing here', async () => {
  const h = harness([ok(PROJECT), { status: 500, json: { error: 'That project could not be read.' } }, { status: 0, json: {} }, { status: 401, json: {} }, ok(PROJECT)])
  await h.live.open('flinki-v2')
  await h.live.load()
  assert.equal(h.st.zoom.error, 'That project could not be read.')
  assert.equal(h.st.zoom.data.done, 4)
  await h.live.load()
  assert.equal(h.st.zoom.error, 'Cannot reach your PC.')
  h.st.zoom.error = ''
  await h.live.load()
  assert.equal(h.st.zoom.error, '') // 401: phone-app.js goes back to the PIN by itself
  await h.live.load()
  assert.equal(h.st.zoom.error, '')
})

test('an answer that arrives after Back is dropped', async () => {
  let land
  const h = harness([() => new Promise(r => { land = r })])
  const done = h.live.open('flinki-v2')
  h.live.back()
  assert.equal(h.st.zoom, null)
  assert.deepEqual(h.focused, ['title', 'look']) // the focus goes back to the card's own button
  land(ok(PROJECT))
  await done
  assert.equal(h.st.zoom, null)
})

test('See the steps reads the newest page, then only what changed since, and merges it', async () => {
  const h = harness([ok(PROJECT), page(5, [{ seq: 4, upd: 4, kind: 'said', text: 'a' }, { seq: 5, upd: 5, kind: 'action', label: 'Ran: x', running: true }], { more: true }), page(7, [{ seq: 5, upd: 7, kind: 'action', label: 'Ran: x', running: false }, { seq: 6, upd: 6, kind: 'said', text: 'b' }], { more: true, session: { sessionId: 's1', name: 'Agent 1', ended: true } })])
  await h.live.open('flinki-v2')
  const first = h.live.openAgent('s1')
  assert.deepEqual(plain(h.st.zoom.agent), { session: 's1', name: 'Agent <1>', loading: true, steps: [], cursor: 0, epoch: '', cutOff: false, more: false, unread: false, ended: false, error: '' })
  await first
  assert.equal(h.asked[1], 'GET /phone/api/steps?project=flinki-v2&session=s1')
  assert.equal(h.st.zoom.agent.cursor, 5)
  assert.equal(h.st.zoom.agent.more, true)
  assert.equal(h.st.zoom.agent.name, 'Agent 1')
  await h.live.load()
  assert.equal(h.asked[2], 'GET /phone/api/steps?project=flinki-v2&session=s1&since=5')
  assert.deepEqual(plain(h.st.zoom.agent.steps.map(s => s.seq)), [4, 5, 6])
  assert.equal(h.st.zoom.agent.steps[1].running, false) // the changed step replaced the old one
  assert.equal(h.st.zoom.agent.cursor, 7)
  assert.equal(h.st.zoom.agent.ended, true)
  assert.equal(h.st.zoom.agent.more, true) // set by the first page only: a later page always has older steps before it
})

test('a cursor that went backwards means the PC started its numbers again: the page is read afresh, once', async () => {
  const h = harness([ok(PROJECT), page(9, [{ seq: 8, upd: 8, kind: 'said', text: 'old' }]), page(2, []), page(2, [{ seq: 1, upd: 1, kind: 'said', text: 'new' }])])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.load()
  assert.deepEqual(h.asked.slice(2), ['GET /phone/api/steps?project=flinki-v2&session=s1&since=9', 'GET /phone/api/steps?project=flinki-v2&session=s1'])
  assert.deepEqual(plain(h.st.zoom.agent.steps), [{ seq: 1, upd: 1, kind: 'said', text: 'new' }])
  assert.equal(h.st.zoom.agent.cursor, 2)
})

test('a session that ends while its steps are open keeps the name on screen; one opened after it ended takes the name the PC found', async () => {
  const gone = name => ({ session: { sessionId: 's1', name, ended: true } })
  const h = harness([ok(PROJECT), page(3, [{ seq: 3, upd: 3, kind: 'said', text: 'a' }]), page(3, [], gone('Ended session'))])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  const shown = h.st.zoom.agent.name
  await h.live.load()
  assert.deepEqual([h.st.zoom.agent.ended, h.st.zoom.agent.name], [true, shown])
  assert.notEqual(shown, 'Ended session')
  const late = harness([ok(PROJECT), page(3, [{ seq: 3, upd: 3, kind: 'said', text: 'a' }], gone('Master'))])
  await late.live.open('flinki-v2')
  await late.live.openAgent('s1')
  assert.deepEqual([late.st.zoom.agent.ended, late.st.zoom.agent.name], [true, 'Master']) // the first answer names it
})

test('an agent that is gone keeps its steps and says so; Back goes to the project, then to the list', async () => {
  const h = harness([ok(PROJECT), page(3, [{ seq: 3, upd: 3, kind: 'said', text: 'a' }]), { status: 404, json: { error: 'That agent is not in this project any more.' } }, ok(PROJECT)])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.load()
  assert.equal(h.st.zoom.agent.error, 'That agent is not in this project any more.')
  assert.equal(h.st.zoom.agent.steps.length, 1)
  await h.live.back()
  assert.equal(h.st.zoom.agent, null)
  assert.equal(h.asked.at(-1), 'GET /phone/api/project?id=flinki-v2') // the project is read again on the way back
  assert.equal(h.focused.at(-1), 'agent')
  h.live.back()
  assert.equal(h.st.zoom, null)
  assert.equal(h.live.isOpen(), false)
})

test('a tap is taken only when it is on one of the three hooks', async () => {
  const h = harness([ok(PROJECT), page(1, []), ok(PROJECT)])
  const on = (hook, value) => ({ closest: sel => (sel === hook ? { getAttribute: () => value } : null) })
  assert.equal(h.live.onClick(on('[data-ph-tab]', 'needs')), false)
  assert.equal(h.live.onClick(on('[data-ph-agent]', 's1')), false, 'no project is open: an agent hook is not ours yet')
  assert.equal(h.live.onClick(on('[data-ph-project]', 'flinki-v2')), true)
  await Promise.resolve()
  assert.equal(h.st.zoom.id, 'flinki-v2')
  assert.equal(h.live.onClick(on('[data-ph-agent]', 's1')), true)
  assert.equal(h.st.zoom.agent.session, 's1')
  assert.equal(h.live.onClick(on('[data-ph-zoom-back]', '')), true)
  assert.equal(h.st.zoom.agent, null)
})

// ═══ its place in the page ═══

test('the page loads the script between the Projects tab and the app, and the server serves it', () => {
  const html = read('phone.html')
  const order = [...html.matchAll(/<script src="\/phone\/([^"]+)"><\/script>/g)].map(m => m[1])
  assert.ok(order.indexOf('phone-projects.js') < order.indexOf('phone-zoom.js'), 'after the tab it extends')
  assert.ok(order.indexOf('phone-zoom.js') < order.indexOf('phone-app.js'), 'before the app that makes it')
  assert.match(fs.readFileSync(path.join(ROOT, 'phone-server.mjs'), 'utf8'), /'\/phone\/phone-zoom\.js': \['phone-zoom\.js', 'text\/javascript; charset=utf-8'\]/)
})

test('the app makes one look inside, draws it in the Projects tab, refreshes it at the summary pace and closes it on a tab change', () => {
  const app = read('phone-app.js')
  assert.match(app, /'PhoneProjects', 'PhoneZoom'/)
  // Back to the list reads the list again through the page's own load (no timer here)
  assert.match(app, /const zoom = window\.PhoneZoom\.make\(\{ root, st, call, draw, offline: OFFLINE, reloadList: \(\) => loadProjects\(\) \}\)/)
  assert.match(app, /st\.tab === 'projects' \? \(st\.zoom \? window\.PhoneZoom\.view\(st\.zoom, st\.projects, Date\.now\(\)\) : window\.PhoneProjects\.view\(st\.projects, Date\.now\(\)\)\)/)
  assert.match(app, /if \(zoom\.isOpen\(\)\) return zoom\.load\(\)/)
  assert.match(app, /if \(zoom\.onClick\(t\)\) return/)
  assert.match(app, /st\.sheet = st\.pr = st\.options = st\.zoom = null/)
  assert.equal([...app.matchAll(/projects: null, zoom: null/g)].length, 2) // the state, and signing out forgets it
  assert.ok(!/setInterval/.test(read('phone-zoom.js')), 'no timer of its own: the app polls it')
})

test('the styles are there, and an agent words keep their line breaks', () => {
  const css = read('phone.css')
  for (const cls of ['.ph-zoom-back', '.ph-zoom-title', '.ph-steps', '.ph-zoom .ph-step', '.ph-step-time', '.ph-step-who', '.ph-step-mark']) assert.ok(css.includes(`${cls} {`), cls)
  assert.match(/\.ph-zoom \.ph-step-text\s*\{([^}]*)\}/.exec(css)[1], /white-space:\s*pre-wrap/)
  // ⚠️ the by-hand flow checklist (phone-view.js) owns the bare .ph-step and .ph-step-text: one rule each, its own
  for (const cls of ['.ph-steps', '.ph-step', '.ph-step-text']) assert.equal(css.match(new RegExp(`^\\${cls} \\{`, 'gm')).length, 1, cls)
})

test('the id rule of the Look inside button is the project id rule', () => {
  const rule = /export const PROJECT_ID = (\/.+\/)/.exec(fs.readFileSync(path.join(ROOT, 'project-store.mjs'), 'utf8'))[1]
  assert.ok(read('phone-projects.js').includes(`const PROJECT_ID = ${rule}`), 'MUST CHANGE IN LOCKSTEP with project-store.mjs')
})

// ═══ the epoch: the step numbers on the phone are the server's, or its list starts again ═══

test('an epoch that changed, even with a HIGHER cursor, drops the list and reads the newest page again, once', async () => {
  const h = harness([ok(PROJECT), page(9, [{ seq: 8, upd: 8, kind: 'said', text: 'old' }], { epoch: 'b00t.1' }), page(14, [{ seq: 12, upd: 12, kind: 'said', text: 'partial' }], { epoch: 'n3w.1' }), page(14, [{ seq: 13, upd: 13, kind: 'said', text: 'new' }, { seq: 14, upd: 14, kind: 'said', text: 'newer' }], { epoch: 'n3w.1', more: true })])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.load()
  assert.deepEqual(h.asked.slice(2), ['GET /phone/api/steps?project=flinki-v2&session=s1&since=9', 'GET /phone/api/steps?project=flinki-v2&session=s1'])
  assert.deepEqual(plain(h.st.zoom.agent.steps.map(s => s.text)), ['new', 'newer']) // nothing of the old numbering, nor of the fragment
  assert.deepEqual([h.st.zoom.agent.cursor, h.st.zoom.agent.epoch, h.st.zoom.agent.more], [14, 'n3w.1', true])
})

test('reset: the answer is the newest of what CHANGED, which can hold an old step with a gap after it, so the newest page is read again, once', async () => {
  const said = n => ({ seq: n, upd: n, kind: 'said', text: `n${n}` })
  // an old call whose result just landed (seq 40, changed at 303) rides in front of the new steps; 41 to 299 are not on it
  const changed = [{ seq: 40, upd: 303, kind: 'action', label: 'Ran: an old call' }, said(300), said(301), said(302)]
  const h = harness([ok(PROJECT), page(9, [{ seq: 8, upd: 8, kind: 'said', text: 'old' }], { epoch: 'b00t.1' }), page(303, changed, { epoch: 'b00t.1', reset: true }), page(303, [said(299), said(300), said(301), said(302)], { epoch: 'b00t.1', more: true })])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.load()
  assert.deepEqual(h.asked.slice(2), ['GET /phone/api/steps?project=flinki-v2&session=s1&since=9', 'GET /phone/api/steps?project=flinki-v2&session=s1'])
  assert.deepEqual(plain(h.st.zoom.agent.steps.map(s => s.seq)), [299, 300, 301, 302]) // no step 40 standing before a gap, and nothing of the old list
  assert.deepEqual([h.st.zoom.agent.cursor, h.st.zoom.agent.epoch, h.st.zoom.agent.more], [303, 'b00t.1', true])
})

test('reset: the second read is the last one, whatever it says', async () => {
  const one = [{ seq: 300, upd: 300, kind: 'said', text: 'n300' }]
  const h = harness([ok(PROJECT), page(9, [{ seq: 8, upd: 8, kind: 'said', text: 'old' }], { epoch: 'b00t.1' }), page(300, one, { epoch: 'b00t.1', reset: true }), page(300, one, { epoch: 'b00t.1', reset: true })])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.load()
  assert.equal(h.asked.length, 4) // the project, the first page, the reset answer, the newest page: no fifth
  assert.deepEqual(plain(h.st.zoom.agent.steps.map(s => s.seq)), [300])
})

test('an unread answer (cursor 0, no epoch) keeps the steps and the cursor, and says the steps cannot be read', async () => {
  const h = harness([ok(PROJECT), page(9, [{ seq: 8, upd: 8, kind: 'said', text: 'kept' }], { epoch: 'b00t.1' }), page(0, [], { unread: true, epoch: '' }), page(9, [], { epoch: 'b00t.1' })])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.load()
  assert.equal(h.asked.length, 3) // no second read: unread is not a new numbering
  assert.deepEqual(plain(h.st.zoom.agent.steps.map(s => s.text)), ['kept'])
  assert.deepEqual([h.st.zoom.agent.cursor, h.st.zoom.agent.epoch, h.st.zoom.agent.unread], [9, 'b00t.1', true])
  const shown = Z.view(h.st.zoom, CARDS, NOW)
  assert.match(shown, /The steps cannot be read right now\./)
  assert.match(shown, /kept/)
  await h.live.load()
  assert.equal(h.asked.at(-1), 'GET /phone/api/steps?project=flinki-v2&session=s1&since=9') // asked on from where it was
  assert.equal(h.st.zoom.agent.unread, false)
  assert.deepEqual(plain(h.st.zoom.agent.steps.map(s => s.text)), ['kept'])
})

// ═══ the one-project state line, and the list on the way back ═══

test('the state line is worked out from the answer once it is there, never from the card held when Look inside was pressed', () => {
  const data = extra => ({ ...PROJECT, ...extra })
  const line = (d, cards = CARDS) => (/<p class="ph-proj-state ph-proj-([a-z]+)">([^<]*)<\/p>/.exec(Z.view(zoom({ data: d }), cards, NOW)) || []).slice(1)
  const idle = { sessionId: 's1', name: 'A', status: 'idle', waiting: false, latest: null }
  const busy = { ...idle, status: 'busy' }
  const quiet = [{ id: 'q', title: 'Q', status: 'open', agent: '', solo: false, asks: 0, steps: { done: 0, total: 1 } }]
  // the card says 2 waiting; nobody waits now, and the line follows the answer
  assert.deepEqual(line(data({ agents: [busy], flows: quiet })), ['working', 'Working'])
  assert.deepEqual(line(data({ agents: [idle], flows: quiet })), ['idle', 'Idle'])
  assert.deepEqual(line(data({ agents: [], flows: quiet, more: { agents: 0, flows: 0 } })), ['offline', 'Offline'])
  assert.deepEqual(line(data({ agents: [idle], flows: [{ ...quiet[0], status: 'blocked' }] })), ['stuck', 'Stuck'])
  // waiting: every agent that waits, and every open question of a flow that is not solo (as the card counts them)
  assert.deepEqual(line(data({ agents: [{ ...idle, waiting: true }, { ...busy, waiting: true }], flows: [{ ...quiet[0], asks: 2 }, { ...quiet[0], solo: true, asks: 5 }] })), ['waiting', 'Waiting on you: 4'])
  // the one thing the answer cannot tell (how long since the last move): an idle answer keeps the card's Stuck
  assert.deepEqual(line(data({ agents: [idle], flows: quiet }), { projects: [{ id: 'flinki-v2', state: 'stuck' }] }), ['stuck', 'Stuck'])
  // agents past the 20 the phone is sent are online too
  assert.deepEqual(line(data({ agents: [], flows: quiet, more: { agents: 3, flows: 0 } })), ['idle', 'Idle'])
  // before the answer: the card's line, as before
  assert.match(Z.view(zoom({ data: null, loading: true }), CARDS, NOW), /ph-proj-waiting">Waiting on you: 2</)
})

test('Back to all projects reads the list again at once, through the page own load', async () => {
  const h = harness([ok(PROJECT), page(1, []), ok(PROJECT)])
  await h.live.open('flinki-v2')
  await h.live.openAgent('s1')
  await h.live.back() // to the project: that is read again, the list is not
  assert.equal(h.lists.length, 0)
  await h.live.back() // to the list
  assert.deepEqual(h.lists, [null]) // asked after the look inside was closed, so the page's own load reads the list
  assert.equal(h.st.zoom, null)
})
