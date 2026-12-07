// Tests for closing stale flows (stale-routes.mjs, mounted by factory-routes.mjs): POST /api/flows/close-stale marks
// every open or blocked flow untouched for over N days as done, keeping its updatedAt; POST /api/flows/reopen-stale undoes it.
// A real http server on port 0, FACTORY_DATA_DIR in a fresh temp folder BEFORE the imports.

import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'stale-routes-test-'))
const F = await import('../flows.mjs')
const { factoryRoute } = await import('../factory-routes.mjs')

const FIXTURE = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'dark-mode.json'), 'utf8'))
const DAY = 86_400_000
const ago = d => new Date(Date.now() - d * DAY).toISOString()
/** The fixture as flow `id` with a status and an updatedAt `days` ago, written straight to disk (no stamping). */
function put(id, status, days, edit = () => {}) {
  const f = { ...structuredClone(FIXTURE), id, status, updatedAt: ago(days) }
  f.nodes = f.nodes.map(n => (n.type === 'ask' ? { ...n, answer: 'yes' } : n))
  for (const r of f.output.result) r.ref = r.ref.replace('dark-mode/', `${id}/`)
  for (const t of f.output.testing) t.shot = t.shot.replace('dark-mode/', `${id}/`)
  edit(f)
  fs.writeFileSync(path.join(F.FLOWS_DIR, `${id}.json`), JSON.stringify(f))
}

const stub = { queue() {}, queueStatus() {}, queueRequest() {}, queueDeleted() {}, drop() {}, deliverNow: async () => ({ ok: true }) }
let server
let base
before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (!(await factoryRoute(req, res, url, { relay: stub }))) res.writeHead(404).end('not found')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => {
  server.close()
  fs.rmSync(F.DATA_DIR, { recursive: true, force: true })
})
beforeEach(() => {
  fs.rmSync(F.FLOWS_DIR, { recursive: true, force: true })
  fs.mkdirSync(F.FLOWS_DIR, { recursive: true })
})

const post = (p, body = {}, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

test('only open or blocked flows untouched for over the cutoff close; fresh, done, dropped and archived ones are left alone', async () => {
  put('old-open', 'open', 9)
  put('old-blocked', 'blocked', 20)
  put('fresh-open', 'open', 2)
  put('edge-open', 'open', 6)
  put('old-done', 'done', 30)
  put('old-dropped', 'dropped', 30)
  put('old-archived', 'open', 30, f => { f.archivedAt = ago(1) })
  const r = await post('/api/flows/close-stale', { olderThanDays: 7 })
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.deepEqual(j.ids.sort(), ['old-blocked', 'old-open'])
  assert.equal(F.readFlow('old-open').status, 'done')
  assert.equal(F.readFlow('old-blocked').status, 'done')
  for (const id of ['fresh-open', 'edge-open']) assert.equal(F.readFlow(id).status, 'open')
  assert.equal(F.readFlow('old-done').closedStaleAt, undefined)
  assert.equal(F.readFlow('old-dropped').status, 'dropped')
  assert.equal(F.readFlow('old-archived').status, 'open')
})

test('closing keeps updatedAt (so it never counts as finished today) and records closedStaleAt and statusBeforeStale', async () => {
  put('a', 'open', 9)
  put('b', 'blocked', 9)
  const was = F.readFlow('a').updatedAt
  await post('/api/flows/close-stale', { olderThanDays: 7 })
  const a = F.readFlow('a')
  assert.equal(a.updatedAt, was)
  assert.equal(a.statusBeforeStale, 'open')
  assert.equal(F.readFlow('b').statusBeforeStale, 'blocked')
  assert.ok(Date.now() - Date.parse(a.closedStaleAt) < 10_000)
})

test('reopen restores each status and clears both fields, keeping updatedAt', async () => {
  put('a', 'open', 9)
  put('b', 'blocked', 9)
  const { ids } = await (await post('/api/flows/close-stale', { olderThanDays: 7 })).json()
  const was = F.readFlow('a').updatedAt
  const r = await post('/api/flows/reopen-stale', { ids })
  assert.equal(r.status, 200)
  assert.deepEqual((await r.json()).ids.sort(), ['a', 'b'])
  assert.equal(F.readFlow('a').status, 'open')
  assert.equal(F.readFlow('b').status, 'blocked')
  assert.equal(F.readFlow('a').closedStaleAt, undefined)
  assert.equal(F.readFlow('a').statusBeforeStale, undefined)
  assert.equal(F.readFlow('a').updatedAt, was)
})

test('reopen skips a flow that changed since (no longer done, or touched after it was closed) and one never closed this way', async () => {
  put('a', 'open', 9)
  put('b', 'open', 9)
  put('c', 'open', 9)
  put('plain-done', 'done', 9)
  await post('/api/flows/close-stale', { olderThanDays: 7 })
  const b = F.readFlow('b')
  b.status = 'open'
  F.writeFlow(b) // the user reopened it by hand
  const c = F.readFlow('c')
  c.updatedAt = new Date(Date.now() + 5000).toISOString()
  fs.writeFileSync(path.join(F.FLOWS_DIR, 'c.json'), JSON.stringify(c)) // an agent wrote to it after
  const j = await (await post('/api/flows/reopen-stale', { ids: ['a', 'b', 'c', 'plain-done', 'missing'] })).json()
  assert.deepEqual(j.ids, ['a'])
  assert.equal(F.readFlow('c').status, 'done')
  assert.equal(F.readFlow('plain-done').status, 'done')
})

test('a cross-origin request is refused', async () => {
  put('a', 'open', 9)
  const r = await post('/api/flows/close-stale', { olderThanDays: 7 }, { origin: 'https://evil.example' })
  assert.equal(r.status, 403)
  assert.equal(F.readFlow('a').status, 'open')
})

test('bad input is a 400 in plain words and changes nothing', async () => {
  put('a', 'open', 9)
  for (const olderThanDays of [undefined, 0, -1, 'seven', 1.5, 4000]) {
    const r = await post('/api/flows/close-stale', olderThanDays === undefined ? {} : { olderThanDays })
    assert.equal(r.status, 400)
    assert.match((await r.json()).error, /whole number of days/)
  }
  for (const ids of [undefined, 'a', [1], []]) {
    const r = await post('/api/flows/reopen-stale', ids === undefined ? {} : { ids })
    assert.equal(r.status, 400)
    assert.match((await r.json()).error, /list of flow ids/)
  }
  assert.equal(F.readFlow('a').status, 'open')
})
