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
