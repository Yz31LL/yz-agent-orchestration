// Tests for how the flow routes treat a solo walkthrough (factory-routes.mjs, trash-routes.mjs): listed only when
// asked, never given a route, archived and deleted like any flow, and refused every other write. A real http server
// on port 0 calls factoryRoute with a recording relay. FACTORY_DATA_DIR points at a fresh temp folder BEFORE the
// imports, so no test touches the real data/ folder.

import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'

process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-routes-test-'))
const F = await import('../flows.mjs')
const T = await import('../trash.mjs')
const { factoryRoute } = await import('../factory-routes.mjs')

const AT = '2026-12-22T01:00:00.000Z'
const flow = (id, extra = {}) => ({
  id, title: 'A task', agent: 'Agent 1', tickets: [], status: 'open', why: '', createdAt: AT, updatedAt: AT,
  nodes: [{ id: 'n1', type: 'step', title: 'Explored', status: 'doing' }], ...extra,
})
const soloFlow = (id, extra = {}) => flow(id, { agent: 'side quest', solo: { task: 'FLIN-1', sessions: { 's-1': { readTo: AT } }, lastAt: AT, folded: 0, seq: 1, live: 'working' }, ...extra })

const calls = []
const relay = {
  queue: (...a) => calls.push(['queue', ...a]),
  queueStatus: (...a) => calls.push(['queueStatus', ...a]),
  queueRequest: (...a) => calls.push(['queueRequest', ...a]),
  queueDeleted: (...a) => calls.push(['queueDeleted', ...a]),
  drop: (...a) => calls.push(['drop', ...a]),
  deliverNow: async () => ({ ok: true }),
}

let server
let base
before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!(await factoryRoute(req, res, url, { relay }))) res.writeHead(404).end('not found')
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
  fs.rmSync(F.FLOWS_DIR, { recursive: true, force: true })
  fs.rmSync(T.TRASH_DIR, { recursive: true, force: true })
  F.writeFlow(flow('plain'))
  F.writeFlow(soloFlow('solo-flin-1'))
})

const get = async p => {
  const r = await fetch(base + p)
  return { status: r.status, body: await r.json() }
}
const post = async (p, body = {}) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}
const ids = body => body.flows.map(f => f.id).sort()

test('the list leaves solo flows out unless asked: solo=1 is only them, solo=any is both', async () => {
  assert.deepEqual(ids((await get('/api/flows')).body), ['plain'])
  assert.deepEqual(ids((await get('/api/flows?solo=1')).body), ['solo-flin-1'])
  assert.deepEqual(ids((await get('/api/flows?solo=any')).body), ['plain', 'solo-flin-1'])
  assert.deepEqual(ids((await get('/api/flows?solo=yes')).body), ['plain'])
})

test('a solo flow is never given a route: an orchestrated flow has one, a walkthrough has none', async () => {
  const { body } = await get('/api/flows?solo=any')
  const plain = body.flows.find(f => f.id === 'plain')
  const solo = body.flows.find(f => f.id === 'solo-flin-1')
  assert.ok(Array.isArray(plain.progress))
  assert.equal('route' in solo, false)
  assert.equal('progress' in solo, false)
  assert.ok(solo.derived)
  const one = (await get('/api/flows/solo-flin-1')).body
  assert.equal(one.solo.task, 'FLIN-1')
  assert.equal('route' in one, false)
  assert.equal('progress' in one, false)
  assert.ok(one.derived)
  assert.ok(Array.isArray((await get('/api/flows/plain')).body.progress))
})

test('every write to a solo flow but archive and delete is refused, and changes nothing', async () => {
  const before = fs.readFileSync(path.join(F.FLOWS_DIR, 'solo-flin-1.json'), 'utf8')
  const writes = [['status', { status: 'done' }], ['status', { node: 'n1', status: 'done' }], ['drop', {}], ['answer', { node: 'n1', answer: 'yes' }], ['verify', { node: 'n1', verified: true }], ['request-tests', {}], ['complete', {}], ['hand', {}]]
  for (const [action, body] of writes) {
    const r = await post(`/api/flows/solo-flin-1/${action}`, body)
    assert.equal(r.status, 409, action)
    assert.equal(r.body.error, 'A solo walkthrough is written by the dashboard: it can only be archived or deleted.', action)
  }
  assert.equal(fs.readFileSync(path.join(F.FLOWS_DIR, 'solo-flin-1.json'), 'utf8'), before)
  assert.deepEqual(calls, [])
  assert.equal((await post('/api/flows/plain/drop')).status, 200) // an orchestrated flow is unchanged
})

test('a solo flow is archived like any flow, and the flow archive lists it', async () => {
  const r = await post('/api/flows/solo-flin-1/archive', { archived: true })
  assert.equal(r.status, 200)
  assert.ok(r.body.archivedAt)
  const list = (await get('/api/flows?solo=any')).body
  assert.deepEqual(ids(list), ['plain'])
  assert.equal(list.counts.archived, 1)
  assert.deepEqual((await get('/api/archive')).body.archived.map(f => f.id), ['solo-flin-1'])
  assert.equal((await post('/api/flows/solo-flin-1/archive', { archived: false })).status, 200)
  assert.deepEqual(ids((await get('/api/flows?solo=any')).body), ['plain', 'solo-flin-1'])
})

test('deleting an open solo flow asks first, then sends no stop line to anyone', async () => {
  const ask = await post('/api/flows/solo-flin-1/delete')
  assert.equal(ask.body.needsConfirm, true)
  assert.match(ask.body.message, /A session may still be working on this/)
  const done = await post('/api/flows/solo-flin-1/delete', { confirm: true })
  assert.equal(done.body.ok, true)
  assert.equal(T.isTrashed('solo-flin-1'), true)
  assert.equal(calls.some(c => c[0] === 'queueDeleted'), false)
  await post('/api/flows/plain/delete', { confirm: true })
  assert.deepEqual(calls.filter(c => c[0] === 'queueDeleted').map(c => c[1]), ['plain']) // an orchestrated flow still tells its agent
})

test('a deleted solo flow opens read-only with no route, and comes back on restore', async () => {
  await post('/api/flows/solo-flin-1/delete', { confirm: true })
  const gone = (await get('/api/flows/solo-flin-1')).body
  assert.ok(gone.deletedAt)
  assert.equal('route' in gone, false)
  assert.equal('progress' in gone, false)
  assert.equal((await post('/api/trash/solo-flin-1/restore')).status, 200)
  assert.deepEqual(ids((await get('/api/flows?solo=1')).body), ['solo-flin-1'])
})
