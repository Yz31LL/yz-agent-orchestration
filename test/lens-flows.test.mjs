// Tests for lens-flows.mjs: a flow of ANY project as the zoom pages show it: a list row, the list of one project
// and one flow (spec docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4, levels 2 and 3a). Pure.

import { test } from 'node:test'
import assert from 'node:assert/strict'

const F = await import('../lens-flows.mjs')
const NOW = new Date(2026, 11, 23, 12).getTime()
const iso = ms => new Date(ms).toISOString()
const DAY = 86_400_000
const flow = (id, extra = {}) => ({
  id, title: `Flow ${id}`, agent: 'Agent 2', status: 'open', createdAt: iso(NOW - 3 * DAY), updatedAt: iso(NOW - 3600_000),
  nodes: [
    { id: 'n1', type: 'step', title: 'Write the code', status: 'done' },
    { id: 'n2', type: 'check', title: 'Run the tests', status: 'doing' },
    { id: 'n3', type: 'ask', title: 'Ship it <now>?', kind: 'yesno', answer: null },
    { id: 'n4', type: 'ask', title: 'Which name?', kind: 'text', answer: 'Zoom' },
    { id: 'n5', type: 'note', title: 'Careful with the cache' },
  ],
  ...extra,
})

test('a row: the counts of a flow, never its content', () => {
  assert.deepEqual(F.flowRow(flow('a', { output: { pr: { url: 'https://github.com/x/y/pull/7', number: 7, state: 'open', openedAt: iso(NOW) } } })), {
    id: 'a', title: 'Flow a', status: 'open', agent: 'Agent 2', solo: false, createdAt: iso(NOW - 3 * DAY), updatedAt: iso(NOW - 3600_000),
    asks: 1, steps: { done: 1, total: 2 }, pr: { url: 'https://github.com/x/y/pull/7', number: 7, state: 'open' },
  })
  assert.equal(F.flowRow(flow('s', { solo: { sessionId: 'x' } })).solo, true)
  assert.equal(F.flowRow(flow('d', { status: 'done' })).asks, 0) // a finished flow asks nothing
  assert.equal(F.flowRow(flow('p', { output: { pr: { url: 'javascript:alert(1)' } } })).pr, null) // only an https link is a link
  assert.equal(F.flowRow(flow('t', { title: 'x'.repeat(500) })).title.length, 200)
})

test('the list of one project: open flows first, then those finished in the last 7 local days, newest first', () => {
  const flows = [
    flow('open-1'),
    flow('blocked-1', { status: 'blocked' }),
    flow('done-today', { status: 'done', updatedAt: iso(NOW - 3600_000) }),
    flow('done-5-days', { status: 'done', updatedAt: iso(NOW - 5 * DAY) }),
    flow('done-9-days', { status: 'done', updatedAt: iso(NOW - 9 * DAY) }),
    flow('dropped', { status: 'dropped' }),
    flow('archived', { archivedAt: iso(NOW) }),
    flow('solo-1', { solo: { sessionId: 'x' } }),
  ]
  const got = F.flowsList(flows, NOW)
  assert.deepEqual(got.open.map(f => f.id), ['open-1', 'blocked-1', 'solo-1'])
  assert.deepEqual(got.done.map(f => f.id), ['done-today', 'done-5-days'])
  assert.equal(got.left, 0)
})

test('the list holds at most 50, open ones first, and says how many were left out', () => {
  const many = [...Array.from({ length: 48 }, (_, i) => flow(`o${i}`)), ...Array.from({ length: 5 }, (_, i) => flow(`d${i}`, { status: 'done' }))]
  const got = F.flowsList(many, NOW)
  assert.equal(got.open.length, 48)
  assert.equal(got.done.length, 2)
  assert.equal(got.left, 3)
  const tooMany = F.flowsList(Array.from({ length: 60 }, (_, i) => flow(`o${i}`)), NOW)
  assert.deepEqual([tooMany.open.length, tooMany.done.length, tooMany.left], [50, 0, 10])
})

test('one flow: its steps with their state, its questions with any answer, its story, its summary', () => {
  const got = F.flowDetail(flow('a', {
    why: 'Because <it> matters', tickets: ['FLIN-1', 7],
    output: { story: [{ id: 's1', who: 'Agent 2', did: 'Wrote the route', why: 'It was missing' }], summary: 'All <done>', page: { title: 'P', bytes: 10, at: iso(NOW), by: 'Agent 2' }, result: [{ ref: 'a/1.png' }, { ref: 'a/2.png' }] },
  }), [{ sessionId: 'sess-9', name: 'agent 2' }, { sessionId: 'sess-1', name: 'Agent 1' }])
  assert.equal(got.id, 'a')
  assert.equal(got.why, 'Because <it> matters')
  assert.deepEqual(got.tickets, ['FLIN-1'])
  assert.deepEqual(got.nodes, [
    { id: 'n1', type: 'step', title: 'Write the code', status: 'done' },
    { id: 'n2', type: 'check', title: 'Run the tests', status: 'doing' },
    { id: 'n3', type: 'ask', title: 'Ship it <now>?', status: null, answer: null },
    { id: 'n4', type: 'ask', title: 'Which name?', status: null, answer: 'Zoom' },
    { id: 'n5', type: 'note', title: 'Careful with the cache', status: null },
  ])
  assert.deepEqual(got.story, [{ who: 'Agent 2', did: 'Wrote the route', why: 'It was missing' }])
  assert.equal(got.summary, 'All <done>')
  assert.deepEqual([got.hasPage, got.shots, got.archived], [true, 2, false])
  assert.equal(got.agentSession, 'sess-9') // the live session with exactly the flow agent name, case ignored
  assert.equal(F.flowDetail(flow('b'), [{ sessionId: 's', name: 'Agent 22' }]).agentSession, null)
  assert.equal(F.flowDetail(flow('c'), []).agentSession, null)
  assert.deepEqual([F.flowDetail(flow('d')).hasPage, F.flowDetail(flow('d')).shots, F.flowDetail(flow('d')).summary], [false, 0, ''])
})

test('junk is safe: no flow, no nodes, text where a list should be', () => {
  assert.deepEqual(F.flowsList(null, NOW), { open: [], done: [], left: 0 })
  assert.deepEqual(F.flowsList(['x', null, 7], NOW), { open: [], done: [], left: 0 })
  const got = F.flowDetail({ id: 'x', title: 'T', agent: 'A', status: 'open', nodes: 'no', output: 'no', tickets: 'no' }, 'no')
  assert.deepEqual([got.nodes, got.story, got.tickets, got.pr, got.agentSession], [[], [], [], null, null])
})
