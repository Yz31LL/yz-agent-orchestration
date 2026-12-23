// Tests for the routes of a flow's page (page-routes.mjs, behind factory-routes.mjs): GET /api/flows/<id>/page with
// its lock headers, and POST /api/flows/<id>/request-page. A real http server on port 0 calls factoryRoute with a
// recording relay. FACTORY_DATA_DIR points at a fresh temp folder BEFORE the imports, so no test ever touches the
// real data/ folder. Spec: docs/superpowers/specs/2026-12-23-flow-page-design.md, sections 2 and 4.

import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'

process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'page-routes-test-'))
const F = await import('../flows.mjs')
const P = await import('../flow-page.mjs')
const T = await import('../trash.mjs')
const { PAGE_HEADERS } = await import('../page-lock.mjs')
const { factoryRoute } = await import('../factory-routes.mjs')

const AT = '2026-12-23T04:00:00.000Z'
const HTML = '<!doctype html><title>x</title><p id="secret-marker">Hello</p>'
const flow = (id, extra = {}) => ({
  id, title: 'A task', agent: 'Agent 1', tickets: [], status: 'open', why: '', createdAt: AT, updatedAt: AT,
  nodes: [{ id: 'n1', type: 'step', title: 'Do it', status: 'doing' }], ...extra,
})
const record = { title: 'How it works', bytes: Buffer.byteLength(HTML), at: AT, by: 'Agent 1' }
/** Flow `id` with a page record, and its file unless `file` is false. */
function paged(id, { file = true, extra = {} } = {}) {
  F.writeFlow(flow(id, { output: { page: record }, ...extra }))
  if (!file) return
  const src = path.join(F.DATA_DIR, 'src.html')
  fs.writeFileSync(src, HTML)
  P.storePage(id, src)
}

const calls = []
const relay = {
  queueRequest: (...a) => calls.push(['queueRequest', ...a]),
  queuePageRequest: (...a) => calls.push(['queuePageRequest', ...a]),
  queueDeleted: () => {},
  drop: () => {},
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
  for (const dir of [F.FLOWS_DIR, P.PAGES_DIR, path.join(F.DATA_DIR, 'trash')]) fs.rmSync(dir, { recursive: true, force: true })
})

const get = (p, init) => fetch(base + p, init)
const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

// ═══ GET /api/flows/<id>/page ═══

test('GET page answers the file with the six lock headers, word for word', async () => {
  paged('paged')
  const r = await get('/api/flows/paged/page')
  assert.equal(r.status, 200)
  for (const [name, value] of Object.entries(PAGE_HEADERS)) assert.equal(r.headers.get(name), value, name)
  assert.equal(r.headers.get('access-control-allow-origin'), null, 'no other site may read a page')
  assert.deepEqual([...r.headers.keys()].filter(k => !['connection', 'content-length', 'date', 'keep-alive', 'transfer-encoding'].includes(k)).sort(), Object.keys(PAGE_HEADERS).sort(), 'the six and only the transport: no header of the dashboard (its frame rule, a JSON type) waters the lock down')
  assert.equal(await r.text(), HTML)
})

test('the query is for the browser and the page: the server ignores it', async () => {
  paged('paged')
  const r = await get('/api/flows/paged/page?v=2026-12-23T04%3A00%3A00.000Z&theme=dark')
  assert.equal(r.status, 200)
  assert.equal(await r.text(), HTML)
})

test('a HEAD of the page says whether it is there, with the same lock', async () => {
  paged('paged')
  const r = await get('/api/flows/paged/page', { method: 'HEAD' })
  assert.equal(r.status, 200)
  for (const [name, value] of Object.entries(PAGE_HEADERS)) assert.equal(r.headers.get(name), value, name)
  paged('nofile', { file: false })
  assert.equal((await get('/api/flows/nofile/page', { method: 'HEAD' })).status, 404)
})

test('only a GET or a HEAD reads the page: any other method gets what an unknown route gets', async () => {
  paged('paged')
  for (const method of ['PUT', 'DELETE', 'OPTIONS', 'PATCH']) {
    const r = await get('/api/flows/paged/page', { method })
    assert.equal(r.status, 404, method) // the fall-through of this server, as server.mjs's own last line answers
    assert.equal(r.headers.get('content-security-policy'), null, `${method}: not the page's answer`)
    assert.equal(await r.text(), 'not found', method)
  }
})

test('404 as JSON: no such flow, no page record, the file missing, a solo walkthrough, a deleted flow; 400 on a bad id', async () => {
  const none = await get('/api/flows/nope/page')
  assert.equal(none.status, 404)
  assert.equal(none.headers.get('content-type'), 'application/json')
  assert.deepEqual(await none.json(), { error: 'Flow nope has no page.' })

  F.writeFlow(flow('plain'))
  assert.deepEqual(await (await get('/api/flows/plain/page')).json(), { error: 'Flow plain has no page.' })

  paged('nofile', { file: false })
  const missing = await get('/api/flows/nofile/page')
  assert.equal(missing.status, 404)
  assert.deepEqual(await missing.json(), { error: 'The page file of flow nofile is missing.' })

  paged('solo-ask-1', { extra: { agent: 'Solo', solo: { task: 'none', sessions: { 's-1': { readTo: AT } }, lastAt: AT, folded: 0, seq: 1, live: 'idle' } } })
  const solo = await get('/api/flows/solo-ask-1/page')
  assert.equal(solo.status, 404, 'a walkthrough never has a page, even with a record and a file planted')
  assert.deepEqual(await solo.json(), { error: 'Flow solo-ask-1 has no page.' })

  paged('gone')
  T.moveToTrash('gone')
  assert.equal((await get('/api/flows/gone/page')).status, 404)
  assert.equal(String(P.readPage('gone')), HTML, 'the file itself stays for a restore')

  assert.equal((await get('/api/flows/Bad_Id/page')).status, 400)
})

test('the HTML is in no JSON answer: not the flow, not the list', async () => {
  paged('paged')
  const one = await (await get('/api/flows/paged')).text()
  const list = await (await get('/api/flows')).text()
  for (const text of [one, list]) assert.equal(text.includes('secret-marker'), false)
  assert.deepEqual(JSON.parse(one).output.page, record, 'only the record travels')
})

// ═══ POST /api/flows/<id>/request-page ═══

const { pageText } = await import('../relay.mjs')
const { CONFIG } = await import('../config.mjs')
const out = id => F.readFlow(id).output

test('POST request-page stamps the flow and queues ONE page request for its agent', async () => {
  F.writeFlow(flow('paged'))
  const before = Date.now()
  const r = await post('/api/flows/paged/request-page', { note: '  slides for standup  ' })
  assert.equal(r.status, 200)
  const body = await r.json()
  assert.deepEqual(body, { ok: true, via: 'relay', pageRequestedAt: out('paged').pageRequestedAt })
  assert.ok(Date.parse(body.pageRequestedAt) >= before - 1000)
  assert.deepEqual(calls, [['queuePageRequest', 'paged', 'slides for standup']])
  assert.deepEqual(out('paged'), { pageRequestedAt: body.pageRequestedAt, pageRequestSentAt: null, pageRequestError: null })
})

test('a new request clears the last outcome, and keeps the page that is there', async () => {
  paged('paged', { extra: { output: { page: record, pageRequestedAt: AT, pageRequestSentAt: AT, pageRequestError: 'FAILED: busy' } } })
  const r = await post('/api/flows/paged/request-page', {})
  assert.equal(r.status, 200)
  const o = out('paged')
  assert.deepEqual(o.page, record)
  assert.ok(o.pageRequestedAt > AT)
  assert.equal(o.pageRequestSentAt, null)
  assert.equal(o.pageRequestError, null)
  assert.deepEqual(calls, [['queuePageRequest', 'paged', '']])
})

test('a page request and a tests request on one flow keep their own stamps', async () => {
  F.writeFlow(flow('paged'))
  const tests = await (await post('/api/flows/paged/request-tests', {})).json()
  const page = await (await post('/api/flows/paged/request-page', {})).json()
  const o = out('paged')
  assert.equal(o.requestedAt, tests.requestedAt)
  assert.equal(o.pageRequestedAt, page.pageRequestedAt)
  assert.deepEqual(calls.map(c => c[0]), ['queueRequest', 'queuePageRequest'])
})

test('on a flow of the chat agent the text is handed back for the Ask drawer: nothing queued, nothing stamped', async () => {
  F.writeFlow(flow('paged', { agent: CONFIG.factory.chat.name }))
  const r = await post('/api/flows/paged/request-page', { note: 'Show the "guest" view.' })
  assert.equal(r.status, 200)
  const body = await r.json()
  assert.deepEqual(Object.keys(body).sort(), ['ok', 'text', 'via'])
  assert.equal(body.via, 'chat')
  assert.equal(body.text, pageText(F.readFlow('paged'), 'Show the "guest" view.'))
  assert.deepEqual(calls, [])
  assert.equal(out('paged'), undefined)
})

test('the note is text of at most 500 characters', async () => {
  F.writeFlow(flow('paged'))
  const long = await post('/api/flows/paged/request-page', { note: 'x'.repeat(501) })
  assert.equal(long.status, 400)
  assert.deepEqual(await long.json(), { error: 'note must be at most 500 characters' })
  const wrong = await post('/api/flows/paged/request-page', { note: 5 })
  assert.equal(wrong.status, 400)
  assert.deepEqual(await wrong.json(), { error: 'note must be text' })
  assert.equal((await post('/api/flows/paged/request-page', { note: 'x'.repeat(500) })).status, 200)
  assert.equal(calls.length, 1, 'only the good one was queued')
})

test('refused: no such flow, a solo walkthrough, a deleted flow, and a request from another site', async () => {
  assert.equal((await post('/api/flows/nope/request-page', {})).status, 404)
  F.writeFlow(flow('solo-ask-1', { agent: 'Solo', solo: { task: 'none', sessions: { 's-1': { readTo: AT } }, lastAt: AT, folded: 0, seq: 1, live: 'idle' } }))
  const solo = await post('/api/flows/solo-ask-1/request-page', {})
  assert.equal(solo.status, 409)
  assert.deepEqual(await solo.json(), { error: F.SOLO_LOCKED })
  F.writeFlow(flow('gone'))
  T.moveToTrash('gone')
  assert.equal((await post('/api/flows/gone/request-page', {})).status, 404)
  F.writeFlow(flow('paged'))
  assert.equal((await post('/api/flows/paged/request-page', {}, { origin: 'http://evil.example' })).status, 403)
  assert.equal((await post('/api/flows/paged/request-page', {}, { origin: 'null' })).status, 403, 'the origin a page in its frame would send')
  assert.deepEqual(calls, [])
})
