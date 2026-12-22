// Tests for the solo walkthrough's page parts: the board (public/flow-solo.js) and the opened flow (public/flow-live.js,
// flow-tabs.js, flow-head.js). Browser scripts, run in a vm with a bare window, as flow-board.test.mjs does. The
// wiring into flows.js, flows-page.js, index.html and package.json is read from the source.
// Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md, section 5.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(HERE, '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const memory = new Map()
const window = {}
const ctx = { window, localStorage: { getItem: k => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) }, URL }
const load = files => { for (const f of files) vm.runInNewContext(read(f), ctx) }
load(['shell.js', 'terms.js', 'flow-route.js', 'flow-board.js', 'flow-solo.js'])
const S = window.FlowSolo

const AT = new Date(Date.now() - 120_000).toISOString()
const soloFlow = (extra = {}) => ({
  id: 'solo-flin-289', title: 'Retire the race search secrets', agent: 'Solo', tickets: ['FLIN-289'], status: 'open', updatedAt: AT,
  nodes: [
    { id: 'n12', type: 'note', title: 'You asked: retire the secrets', solo: { kind: 'brief', t: AT, t2: AT } },
    { id: 'n13', type: 'step', title: 'Edited 3 files', status: 'done', why: 'Removed both keys from the config.', solo: { kind: 'edit', t: AT, t2: AT, files: ['a', 'b', 'c'] } },
    { id: 'n14', type: 'check', title: 'Ran tests: passed', status: 'doing', why: 'Full suite is green, checking the browser next.', solo: { kind: 'test', t: AT, t2: AT, verdict: 'passed' } },
  ],
  output: { story: [{ id: 's1', who: 'Solo', did: 'Removed both keys from the config.', at: AT }, { id: 's2', who: 'Solo', did: 'Full suite is green, checking the browser next.', at: AT }] },
  solo: { task: 'FLIN-289', sessions: { 's-1': { readTo: AT } }, lastAt: AT, folded: 11, seq: 14, live: 'working' },
  ...extra,
})
const plain = (extra = {}) => ({ id: 'dark', title: 'Add a dark mode toggle', agent: 'Agent 3', status: 'open', updatedAt: AT, nodes: [], ...extra })
const text = h => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

// ═══ the filter ═══

test('the filter opens on All, remembers a choice under flows.filter, and ignores anything else', () => {
  memory.clear()
  assert.equal(S.filter.get(), 'all')
  S.filter.set('solo')
  assert.equal(memory.get('flows.filter'), '"solo"')
  assert.equal(S.filter.get(), 'solo')
  S.filter.set('everything')
  assert.equal(S.filter.get(), 'solo')
  memory.set('flows.filter', '"nonsense"')
  assert.equal(S.filter.get(), 'all')
  memory.set('flows.filter', '{ not json')
  assert.equal(S.filter.get(), 'all')
})

test('the filter picks all flows, only orchestrated ones, or only solo ones', () => {
  const flows = [plain(), soloFlow()]
  assert.deepEqual(S.pick(flows, 'all').map(f => f.id), ['dark', 'solo-flin-289'])
  assert.deepEqual(S.pick(flows, 'orchestrated').map(f => f.id), ['dark'])
  assert.deepEqual(S.pick(flows, 'solo').map(f => f.id), ['solo-flin-289'])
  assert.equal(S.pick(undefined, 'all').length, 0) // an array made inside the vm: compare its length, not the array
})

test('the switch is three buttons, All, Orchestrated and Solo, with the current one pressed', () => {
  const h = S.switchHtml('solo')
  assert.equal(text(h), 'All Orchestrated Solo')
  assert.deepEqual([...h.matchAll(/data-filter="(\w+)" aria-pressed="(\w+)"/g)].map(m => `${m[1]}:${m[2]}`), ['all:false', 'orchestrated:false', 'solo:true'])
  assert.match(h, /role="group" aria-label="Which flows to show"/)
})

// ═══ the card ═══

test('a solo card shows the title, the Solo mark, the newest note, the live dot with the latest step, who and how many steps', () => {
  const h = S.card(soloFlow())
  assert.match(h, /data-open="solo-flin-289"/)
  assert.match(h, /<span class="fl-card-title">Retire the race search secrets<\/span><span class="fl-chip neutral sl-mark">Solo<\/span>/)
  assert.match(h, /class="fl-card-story" data-line="Full suite is green, checking the browser next\."/)
  assert.match(h, /<i class="sl-dot" data-live="working" role="img" aria-label="Working now"><\/i>Ran tests: passed · \d+m/)
  assert.match(text(h), /Solo · 14 steps/)
})

test('a solo card has no route strip and no progress bar, and keeps Archive and Delete', () => {
  const h = S.card(soloFlow())
  assert.equal(h.includes('fl-bar'), false)
  assert.equal(h.includes('rt-'), false)
  assert.match(h, /data-card-archive="solo-flin-289"/)
  assert.match(h, /data-card-delete="solo-flin-289"/)
})

test('the dot is amber when the session waits on you, steady when quiet, and gone when idle or done', () => {
  assert.match(S.card(soloFlow({ solo: { ...soloFlow().solo, live: 'waiting' } })), /data-live="waiting" role="img" aria-label="Waiting on you"/)
  assert.match(S.card(soloFlow({ solo: { ...soloFlow().solo, live: 'quiet' } })), /data-live="quiet"/)
  assert.equal(S.card(soloFlow({ solo: { ...soloFlow().solo, live: 'idle' } })).includes('sl-dot'), false)
  assert.equal(S.card(soloFlow({ status: 'done' })).includes('sl-dot'), false) // done: whatever the last pass said
})

test('a card whose Delete waits on the question shows the question', () => {
  const h = S.card(soloFlow(), { asking: { id: 'solo-flin-289', message: 'A session may still be working on this. Delete it anyway?' } })
  assert.match(h, /A session may still be working on this/)
  assert.match(h, /data-card-delete="solo-flin-289" data-confirmed/)
})

test('one step is said in the singular, and a flow with no note has no story line', () => {
  const f = soloFlow({ nodes: [soloFlow().nodes[2]], output: {}, solo: { ...soloFlow().solo, folded: 0 } })
  assert.match(text(S.card(f)), /Solo · 1 step$|Solo · 1 step /)
  assert.equal(S.card(f).includes('fl-card-story'), false)
})

test('the Done tile of a solo flow carries the Solo mark, its step count and its two actions', () => {
  const h = S.small(soloFlow({ status: 'done' }))
  assert.match(h, /class="fl-small" data-open="solo-flin-289"/)
  assert.match(h, /sl-mark/)
  assert.match(text(h), /Solo · 14 steps · \d+m/)
  assert.match(h, /data-card-archive="solo-flin-289"/)
})

// ═══ where it sits ═══

test('solo flows get one column, named Solo, and none when there is nothing in it', () => {
  assert.equal(S.column([], {}), '')
  const h = S.column([soloFlow(), soloFlow({ id: 'solo-b' })], {})
  assert.match(text(h), /^Solo · 2 /)
  assert.equal((h.match(/class="fl-card sl-card"/g) || []).length, 2)
})

test('a solo flow is grouped by status: open is on the board, done is under Done, an archived one is off', () => {
  const g = window.FlowBoard.groups([soloFlow(), soloFlow({ id: 'solo-b', status: 'done' }), soloFlow({ id: 'solo-c', archivedAt: AT })])
  assert.deepEqual(g.live.map(f => f.id), ['solo-flin-289'])
  assert.deepEqual(g.done.map(f => f.id), ['solo-b'])
  assert.deepEqual(g.dropped, [])
})

// ═══ the wiring ═══

test('the board asks for solo flows, draws the switch and the Solo column, and the head count follows the filter', () => {
  const flows = read('flows.js')
  assert.ok(flows.includes("fetch('/api/flows?solo=any')"))
  assert.ok(flows.includes('window.FlowSolo.pick(data.flows, which)'))
  assert.ok(flows.includes('window.FlowSolo.switchHtml(which)'))
  assert.ok(flows.includes('window.FlowSolo.column('))
  assert.ok(flows.includes("e.target.closest('[data-filter]')"))
  assert.ok(read('flows-page.js').includes('window.FlowSolo.pick('))
})

test('the new files are loaded in order and are on the syntax check', () => {
  const html = read('index.html')
  const at = name => html.indexOf(`<script src="${name}"></script>`)
  assert.ok(at('flow-board.js') > 0 && at('flow-board.js') < at('flow-solo.js') && at('flow-solo.js') < at('flows.js'))
  assert.ok(html.includes('<link rel="stylesheet" href="flow-solo.css">'))
  const list = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).checkList
  assert.ok(list.includes('node --check public/flow-solo.js'))
})

// ═══ an opened solo flow ═══

load(['flow-tabs.js', 'flow-live.js', 'flow-head.js'])
const Tabs = window.FlowTabs
const L = window.FlowLive
const withSolo = extra => soloFlow({ solo: { ...soloFlow().solo, ...extra } })

test('a solo flow has the tabs Live, Output, Status and Process, and no Explain; any other flow is unchanged', () => {
  const names = h => [...h.matchAll(/data-view="(\w+)"/g)].map(m => m[1])
  assert.deepEqual(names(Tabs.tabs('live', soloFlow())), ['live', 'output', 'status', 'process'])
  assert.deepEqual(names(Tabs.tabs('output', plain())), ['output', 'explain', 'status', 'process'])
  assert.deepEqual(names(Tabs.tabs('output')), ['output', 'explain', 'status', 'process'])
  assert.match(Tabs.tabs('live', soloFlow()), /id="flTabLive" aria-controls="flPanelLive" aria-selected="true" tabindex="0" data-view="live">Live</)
})

test('the arrow keys step along the tabs a flow has', () => {
  assert.equal(Tabs.step('live', 1, soloFlow()), 'output')
  assert.equal(Tabs.step('live', -1, soloFlow()), 'process')
  assert.equal(Tabs.step('output', 1, soloFlow()), 'status')
  assert.equal(Tabs.step('output', 1, plain()), 'explain')
  assert.equal(Tabs.step('output', 1), 'explain')
})

test('a solo flow opens on Live and never on Explain; another flow never on Live', () => {
  assert.equal(Tabs.fit('status', soloFlow(), { fresh: true }), 'live')
  assert.equal(Tabs.fit('status', soloFlow()), 'status') // a link to one step, or a tab asked for by name
  assert.equal(Tabs.fit('explain', soloFlow()), 'live')
  assert.equal(Tabs.fit('live', plain()), 'output')
  assert.equal(Tabs.fit('explain', plain(), { fresh: true }), 'explain')
  assert.equal(Tabs.fit('status', undefined, { fresh: true }), 'status')
})

test('Live is never the remembered tab', () => {
  memory.clear()
  Tabs.view.set('status')
  assert.equal(Tabs.view.get(), 'status')
  Tabs.view.set('live')
  assert.equal(Tabs.view.get(), 'status')
})

test('the Live tab is a timeline: each step in order with its note, the step in progress last with the live dot', () => {
  const h = L.timeline(soloFlow())
  assert.deepEqual([...h.matchAll(/data-step="(\w+)"/g)].map(m => m[1]), ['n12', 'n13', 'n14'])
  assert.match(h, /class="sl-step is-doing" data-step="n14"><div class="sl-step-top"><i class="sl-dot" data-live="working"/)
  assert.match(h, /<span class="sl-t">Edited 3 files<\/span><span class="sl-at">\d+m<\/span><\/div><p class="sl-note">Removed both keys from the config\.<\/p>/)
  assert.match(h, /class="sl-step is-ask" data-step="n12"/)
  assert.equal((h.match(/class="sl-dot"/g) || []).length, 2) // the line above the timeline, and the step in progress
})

test('folded steps are said first, as Earlier: N steps', () => {
  const h = L.timeline(soloFlow())
  assert.ok(h.indexOf('Earlier: 11 steps') > 0 && h.indexOf('Earlier: 11 steps') < h.indexOf('data-step="n12"'))
  assert.equal(L.timeline(withSolo({ folded: 0 })).includes('Earlier'), false)
  assert.match(L.timeline(withSolo({ folded: 1 })), /Earlier: 1 step</)
})

test('the line above the timeline says what the session is doing and how many steps there are', () => {
  assert.match(text(L.timeline(soloFlow())), /^Working now · 14 steps/)
  assert.match(text(L.timeline(withSolo({ live: 'quiet' }))), /^Working, quiet for a while · 14 steps/)
  assert.match(text(L.timeline(withSolo({ live: 'waiting' }))), /^Waiting on you · 14 steps/)
  assert.match(text(L.timeline(withSolo({ live: 'idle' }))), /^Nobody is on it now · 14 steps/)
  const done = L.timeline(soloFlow({ status: 'done', nodes: soloFlow().nodes.map(n => (n.status ? { ...n, status: 'done' } : n)) }))
  assert.match(text(done), /^Finished · 14 steps/)
  assert.equal(done.includes('sl-dot'), false)
  assert.equal(done.includes('is-doing'), false)
})

test('a walkthrough with no step yet says so', () => {
  assert.match(text(L.timeline(soloFlow({ nodes: [], solo: { ...soloFlow().solo, folded: 0 } }))), /No steps yet\.$/)
})

test('the Output tab of a solo flow is its story, each note with who said it; or one line when there is none', () => {
  assert.match(text(L.storyHtml(soloFlow())), /^Story Removed both keys from the config\. Solo · \d+m Full suite is green, checking the browser next\. Solo · \d+m$/)
  assert.match(text(L.storyHtml(soloFlow({ output: {} }))), /^No notes yet\./)
})

test('the menu of an opened solo flow has Archive and Delete only', () => {
  const parts = { tickets: () => '', envPill: () => '', statusPill: s => s, statuses: ['open', 'blocked', 'done', 'dropped'] }
  const solo = window.FlowHead.html(soloFlow(), parts).sub
  assert.equal(solo.includes('data-flow-status'), false)
  assert.equal(solo.includes('data-drop'), false)
  assert.match(solo, /data-archive>Archive</)
  assert.match(solo, /data-delete>Delete</)
  const other = window.FlowHead.html(plain(), parts).sub
  assert.match(other, /data-flow-status/)
  assert.match(other, /data-drop/)
})

test('an opened solo flow draws Live, never asks the server to learn words or score it, and locks its controls', () => {
  const flows = read('flows.js')
  const lines = [
    'window.FlowTabs.tabs(view, f)',
    "if (view === 'live') return window.FlowLive.fill($('.fl-live', board), f)",
    "f.solo ? window.FlowLive.story($('.fl-out', board), f) : window.FlowOutput.fill($('.fl-out', board), f)",
    'if (!f.solo) window.Glossary?.autoLearn(f)',
    'if (!f.solo) window.QualityFlow?.fill(',
    'window.FlowTabs.fit(view, flowOf(flowId), { fresh: !as && !nodeId })',
    "classList.toggle('is-solo', !!f.solo)",
    'if (f.solo) return // a solo walkthrough',
    'if (value && opened && !readonly(flowOf(opened.id)) && !flowOf(opened.id)?.solo)',
  ]
  for (const line of lines) assert.ok(flows.includes(line), line)
  assert.match(read('flow-solo.css'), /\.fl-open\.is-solo :is\(\[data-answer\]/)
  const html = read('index.html')
  const at = name => html.indexOf(`<script src="${name}"></script>`)
  assert.ok(at('flow-solo.js') < at('flow-live.js') && at('flow-live.js') < at('flows.js'))
  assert.ok(JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).checkList.includes('node --check public/flow-live.js'))
})

// ═══ the fixes of the whole-branch review ═══

test('the Live panel is padded like the Output and Status panels, so the line and its step marks show', () => {
  assert.match(read('flow-solo.css'), /\.fl-live\s*\{[^}]*padding:\s*16px 24px 24px/)
})

test('on a Done tile the Solo mark sits beside the title, in one row', () => {
  assert.match(S.small(soloFlow({ status: 'done' })), /<span class="sl-small-top"><span class="fl-card-title">[^<]*<\/span><span class="fl-chip neutral sl-mark">Solo<\/span><\/span>/)
  assert.match(read('flow-solo.css'), /\.sl-small-top\s*\{[^}]*display:\s*flex/)
})

test('text from a transcript or a ticket source is escaped on the card, the tile, the timeline and the story', () => {
  const H = '<img src=x onerror=alert(1)> "q"'
  const f = soloFlow({
    title: H, agent: H,
    nodes: soloFlow().nodes.map(n => ({ ...n, title: H, ...(n.why ? { why: H } : {}) })),
    output: { story: [{ id: 's1', who: H, did: H, at: AT }] },
  })
  for (const [name, h] of [['card', S.card(f)], ['small', S.small(f)], ['timeline', L.timeline(f)], ['story', L.storyHtml(f)]]) {
    assert.equal(h.includes('<img'), false, name)
    assert.ok(h.includes('&lt;img'), name)
  }
  assert.match(S.card(f), /data-line="&lt;img src=x onerror=alert\(1\)&gt; &quot;q&quot;"/)
})

test('an empty board says which filter is on', () => {
  assert.equal(S.none('all'), 'No open flows.')
  assert.equal(S.none('orchestrated'), 'No open orchestrated flows.')
  assert.equal(S.none('solo'), 'No open solo walkthroughs.')
  assert.ok(read('flows.js').includes('${window.FlowSolo.none(which)} <button type="button" class="help" aria-label="How flows start">?</button>'))
})
