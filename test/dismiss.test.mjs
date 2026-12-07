// Dismissing a question (an open ask) on the dashboard: it stops waiting everywhere, a question asked on its own
// (route type ask) is dropped with it, Undo restores it exactly, and a still-running asker gets one short note.
// FACTORY_DATA_DIR points at a fresh temp folder BEFORE the imports, so no test touches the real data/ folder.

import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'

process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dismiss-test-'))
const F = await import('../flows.mjs')
const { factoryRoute } = await import('../factory-routes.mjs')
const { pulse } = await import('../orchestration.mjs')
const { openAsksNote } = await import('../open-asks.mjs')
const { makeRelay } = await import('../relay.mjs')

const AT = '2026-12-01T00:00:00.000Z'
const ask = (id, title, extra = {}) => ({ id, type: 'ask', title, after: [], kind: 'yesno', yes: 'Go', no: 'Stop', answer: null, answeredAt: null, note: '', sentAt: null, deliveryError: null, at: AT, ...extra })
const ROUTE = { type: 'ask', steps: ['request', 'coordinator', 'outcome'], at: AT, by: 'Coordinator' }

/** A decide flow: one question asked on its own. */
const decideFlow = () => ({ id: 'ask-q', title: 'Ship it?', agent: 'Coordinator', tickets: [], status: 'open', why: '', createdAt: AT, updatedAt: AT, route: ROUTE, nodes: [ask('n1', 'Ship it?')] })
/** A work flow with a step and one question inside it. */
const workFlow = () => ({ id: 'work', title: 'Build the thing', agent: 'Builder', tickets: [], status: 'open', why: '', createdAt: AT, updatedAt: AT, nodes: [
  { id: 'n1', type: 'step', title: 'Build', after: [], status: 'doing', evidence: [], verified: null },
  ask('n2', 'Blue or green?', { after: ['n1'] }),
  ask('n3', 'Already answered?', { answer: 'yes', answeredAt: AT }),
] })

const calls = []
const relay = {
  queue: (...a) => calls.push(['queue', ...a]),
  queueDismissed: (...a) => calls.push(['queueDismissed', ...a]),
}
let live = [] // the session names the stub says are still running
let server
let base
before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!(await factoryRoute(req, res, url, { relay, liveAgents: async () => live }))) res.writeHead(404).end('not found')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => {
  server.close()
  fs.rmSync(F.DATA_DIR, { recursive: true, force: true })
})
beforeEach(() => {
  calls.length = 0
  live = []
  fs.rmSync(F.FLOWS_DIR, { recursive: true, force: true })
  fs.mkdirSync(F.FLOWS_DIR, { recursive: true })
  for (const f of [decideFlow(), workFlow()]) fs.writeFileSync(path.join(F.FLOWS_DIR, `${f.id}.json`), JSON.stringify(f))
})

const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const nodeOf = (id, node) => F.readFlow(id).nodes.find(n => n.id === node)
const settle = () => new Promise(r => setTimeout(r, 30))

// ═══ the store ═══

test('a dismissed ask leaves derived.waiting and stops blocking what follows it', () => {
  const flow = workFlow()
  assert.deepEqual(F.derive(flow).waiting, ['n2'])
  F.applyDismiss(flow, 'n2')
  assert.deepEqual(F.derive(flow).waiting, [])
  assert.deepEqual(F.derive(flow).pending, [])
  assert.equal(flow.nodes[1].dismissedBy, 'you')
  assert.ok(flow.nodes[1].dismissedAt)
  assert.equal(flow.nodes[1].answer, null)
})

test('dismissing the only open ask of a question flow drops it, and undo restores the ask and the status', () => {
  const flow = decideFlow()
  F.applyDismiss(flow, 'n1')
  assert.equal(flow.status, 'dropped')
  F.applyUndismiss(flow, 'n1')
  assert.equal(flow.status, 'open')
  assert.deepEqual(flow.nodes[0], decideFlow().nodes[0])
})

test('dismissing a question inside a work flow leaves the flow open', () => {
  const flow = workFlow()
  F.applyDismiss(flow, 'n2')
  assert.equal(flow.status, 'open')
  F.applyUndismiss(flow, 'n2')
  assert.deepEqual(flow.nodes[1], workFlow().nodes[1])
})

test('answering a dismissed ask takes it back: the answer wins and a question flow dropped by the dismiss is open again', () => {
  const flow = decideFlow()
  F.applyDismiss(flow, 'n1')
  F.applyAnswer(flow, 'n1', 'yes')
  assert.equal(flow.nodes[0].answer, 'yes')
  assert.equal(flow.nodes[0].dismissedAt, undefined)
  assert.equal(flow.nodes[0].dismissedBy, undefined)
  assert.equal(flow.status, 'open')
})

test('an agent rewrite keeps the dismiss from the stored file and can never set one itself', () => {
  const stored = workFlow()
  F.applyDismiss(stored, 'n2')
  const incoming = workFlow()
  F.mergeKeepingAnswers(incoming, stored)
  assert.equal(incoming.nodes[1].dismissedBy, 'you')
  const forged = workFlow()
  forged.nodes[1].dismissedAt = AT
  forged.nodes[1].dismissedBy = 'agent'
  F.mergeKeepingAnswers(forged, workFlow())
  assert.equal(forged.nodes[1].dismissedAt, undefined)
  assert.equal(forged.nodes[1].dismissedBy, undefined)
})

test('the open-asks reminder leaves a dismissed ask out', () => {
  const flow = workFlow()
  F.applyDismiss(flow, 'n2')
  assert.doesNotMatch(openAsksNote([flow], 'Builder', 'x'), /Blue or green/)
})

// ═══ the routes ═══

test('POST dismiss marks the ask and removes it from the list and from pulse().waiting', async () => {
  const r = await post('/api/flows/work/dismiss', { node: 'n2' })
  assert.equal(r.status, 200)
  const n = nodeOf('work', 'n2')
  assert.equal(n.dismissedBy, 'you')
  assert.equal(n.answer, null)
  assert.equal(F.readFlow('work').status, 'open')
  const { flows } = F.listFlows({ waiting: true })
  assert.deepEqual(flows.map(f => f.id), ['ask-q'])
  const p = await pulse({ getStatus: async () => ({ agents: [] }), chatStatus: () => ({}) })
  assert.deepEqual(p.waiting.map(w => `${w.flowId}:${w.nodeId}`), ['ask-q:n1'])
})

test('POST dismiss drops a question flow, and POST undismiss restores it as it was', async () => {
  const r = await post('/api/flows/ask-q/dismiss', { node: 'n1' })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).flowStatus, 'dropped')
  assert.equal(F.readFlow('ask-q').status, 'dropped')
  const u = await post('/api/flows/ask-q/undismiss', { node: 'n1' })
  assert.equal(u.status, 200)
  const flow = F.readFlow('ask-q')
  assert.equal(flow.status, 'open')
  assert.deepEqual(flow.nodes[0], decideFlow().nodes[0])
  assert.deepEqual(F.derive(flow).waiting, ['n1'])
})

test('POST dismiss: 404 for an unknown flow or node, 409 for an answered or already dismissed ask or a step', async () => {
  assert.equal((await post('/api/flows/nope/dismiss', { node: 'n1' })).status, 404)
  assert.equal((await post('/api/flows/work/dismiss', { node: 'n9' })).status, 404)
  assert.equal((await post('/api/flows/work/dismiss', { node: 'n3' })).status, 409)
  assert.equal((await post('/api/flows/work/dismiss', { node: 'n1' })).status, 409)
  await post('/api/flows/work/dismiss', { node: 'n2' })
  const again = await post('/api/flows/work/dismiss', { node: 'n2' })
  assert.equal(again.status, 409)
  assert.match((await again.json()).error, /already dismissed/)
  assert.equal((await post('/api/flows/work/undismiss', { node: 'n3' })).status, 409)
  assert.equal((await post('/api/flows/work/undismiss', { node: 'n9' })).status, 404)
})

test('POST dismiss or undismiss from another origin is refused with 403 and nothing changes', async () => {
  const r = await post('/api/flows/work/dismiss', { node: 'n2' }, { origin: 'http://evil.example' })
  assert.equal(r.status, 403)
  assert.equal(nodeOf('work', 'n2').dismissedAt, undefined)
  await post('/api/flows/work/dismiss', { node: 'n2' })
  assert.equal((await post('/api/flows/work/undismiss', { node: 'n2' }, { origin: 'http://evil.example' })).status, 403)
  assert.ok(nodeOf('work', 'n2').dismissedAt)
})

test('a dismiss on an ask whose agent is still running queues exactly one note; undo queues nothing', async () => {
  live = ['builder']
  await post('/api/flows/work/dismiss', { node: 'n2' })
  await settle()
  assert.deepEqual(calls, [['queueDismissed', 'work', 'n2']])
  await post('/api/flows/work/undismiss', { node: 'n2' })
  await settle()
  assert.equal(calls.length, 1)
})

test('a dismiss on an ask whose session has ended queues nothing', async () => {
  live = ['Someone else']
  await post('/api/flows/work/dismiss', { node: 'n2' })
  await settle()
  assert.deepEqual(calls, [])
})

// ═══ the relay note ═══

/** Wait until `check` is true (or fail after a second). */
async function waitFor(check) {
  for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 5))
  assert.ok(check(), 'timed out')
}

test('the relay sends the dismiss note in its wording and stamps nothing on the ask, even when delivery fails', async () => {
  const flow = workFlow()
  F.applyDismiss(flow, 'n2')
  F.writeFlow(flow)
  const prompts = []
  const r = makeRelay({ run: async p => (prompts.push(p), { ok: true, out: 'FAILED: no such session', err: '' }), delayMs: 5 })
  const logged = []
  const orig = console.error
  console.error = (...a) => logged.push(a.join(' '))
  try {
    r.queueDismissed('work', 'n2')
    await waitFor(() => prompts.length === 1 && r.status().last)
  } finally {
    console.error = orig
  }
  assert.match(prompts[0], /The user dismissed your question "Blue or green\?" \(flow work\)\. Treat it as closed and do not act on it\./)
  const n = nodeOf('work', 'n2')
  assert.equal(n.answer, null)
  assert.equal(n.deliveryError, null)
  assert.ok(n.dismissedAt)
  assert.ok(logged.some(l => /dismiss/i.test(l)), 'the failure is logged on the server')
})

test('the relay sends nothing when the ask was undone before the batch went', async () => {
  const flow = workFlow()
  F.applyDismiss(flow, 'n2')
  F.writeFlow(flow)
  const prompts = []
  const r = makeRelay({ run: async p => (prompts.push(p), { ok: true, out: 'SENT', err: '' }), delayMs: 20 })
  r.queueDismissed('work', 'n2')
  const back = F.readFlow('work')
  F.applyUndismiss(back, 'n2')
  F.writeFlow(back)
  await new Promise(res => setTimeout(res, 80))
  assert.equal(prompts.length, 0)
})
