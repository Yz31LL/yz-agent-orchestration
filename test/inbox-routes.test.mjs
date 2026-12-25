// Tests for inbox-routes.mjs: GET /api/inbox (one answer: the list, the news, the counts) and POST /api/inbox/read.
// The sources are handed in, so no real flow, session or git is read.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-routes-test-'))
process.env.FACTORY_DATA_DIR = DIR
const { makeInboxRoute, NEWS_EVERY_MS, NEWS_WAIT_MS } = await import('../inbox-routes.mjs')

const T0 = Date.parse('2026-12-25T12:00:00.000Z')
const iso = t => new Date(t).toISOString()
const ASK = { key: 'ask:pay:n3', kind: 'ask', flowId: 'pay', nodeId: 'n3', title: 'Retry a failed payment', agent: 'Agent 2', since: iso(T0 - 600_000), reason: 'Which errors count?', ask: { title: 'Which codes?', kind: 'yesno', yes: 'Only 5xx', no: '5xx and timeouts' }, tickets: [] }
let seq = 0
const file = () => path.join(DIR, `r${++seq}`, 'inbox.json')
const sources = (extra = {}) => ({
  human: () => ({ items: [ASK] }), outputs: () => ({ waiting: [{ id: 'inv', title: 'Invoice PDF', agent: 'Agent 3', finishedAt: iso(T0 - 7_200_000) }] }),
  alerts: () => ({ alerts: [] }), health: () => ({ checks: [] }), suggestions: () => ({ list: [] }), prs: () => [], flows: () => [],
  digest: () => ({ flows: [{ text: 'Invoice PDF is done', flow: 'inv', at: iso(T0 - 3_600_000) }] }), chat: () => null, agents: () => [], ...extra,
})

function call(route, method = 'GET', pathname = '/api/inbox', headers = {}) {
  return new Promise(resolve => {
    const res = { code: 0, head: {}, body: undefined, writeHead(c, h) { this.code = c; this.head = h || {} }, end(b) { this.body = b; resolve(this) } }
    route.handle({ method, headers: { host: '127.0.0.1:4317', ...headers } }, res, new URL(pathname, 'http://127.0.0.1:4317')).then(hit => { if (!hit) resolve(null) })
  })
}
const json = r => JSON.parse(r.body)
const PAGE = { origin: 'http://127.0.0.1:4317' }

test('GET /api/inbox is one answer: the list, the news, the counts, what is missing and the read mark', async () => {
  const route = makeInboxRoute({ port: 4317, sources: sources(), file: file(), now: () => T0 })
  const r = await call(route)
  assert.equal(r.code, 200)
  assert.equal(r.head['cache-control'], 'no-store')
  const j = json(r)
  assert.deepEqual(Object.keys(j).sort(), ['at', 'counts', 'later', 'missing', 'news', 'now', 'readAt', 'tickets'])
  assert.equal(j.at, iso(T0))
  assert.deepEqual(j.now.map(x => x.key), ['ask:pay:n3'])
  assert.deepEqual(j.later.map(x => x.key), ['output:inv'])
  assert.deepEqual(j.news.map(x => x.text), ['Invoice PDF is done'])
  assert.equal(j.news[0].new, false) // a fresh install: the mark is now, so nothing old is new
  assert.deepEqual(j.counts, { now: 1, later: 1, tickets: 0, unread: 0 })
  assert.deepEqual(j.missing, [])
  assert.equal(j.readAt, iso(T0))
})

test('a source that throws, or answers null, is named in missing and the answer is still 200', async () => {
  const route = makeInboxRoute({ port: 4317, file: file(), now: () => T0, sources: sources({ prs: () => { throw new Error('gh is signed out') }, alerts: async () => null, digest: () => { throw new Error('git failed') } }) })
  const r = await call(route)
  assert.equal(r.code, 200)
  const j = json(r)
  assert.deepEqual(j.missing, ['alerts', 'pull requests'])
  assert.deepEqual(j.now.map(x => x.key), ['ask:pay:n3'])
  assert.deepEqual(j.news, []) // the digest failed: no news line, never an error
  const bare = json(await call(makeInboxRoute({ port: 4317, file: file(), now: () => T0 })))
  assert.equal(bare.missing.length, 7) // no source at all: every kind is named, nothing throws
  assert.deepEqual(bare.counts, { now: 0, later: 0, tickets: 0, unread: 0 })
})

test('an answer that did not reach its agent comes from the flows; flows that cannot be read are named', async () => {
  const flows = () => [{ id: 'pay', title: 'Retry a failed payment', agent: 'Agent 2', status: 'open', updatedAt: iso(T0 - 60_000), nodes: [{ id: 'n3', type: 'ask', title: 'Which codes?', answer: 'yes', deliveryError: 'no session' }] }]
  const j = json(await call(makeInboxRoute({ port: 4317, file: file(), now: () => T0, sources: sources({ flows }) })))
  assert.deepEqual(j.now.map(x => x.key), ['undelivered:pay:n3']) // it stands in for the question
  const broken = json(await call(makeInboxRoute({ port: 4317, file: file(), now: () => T0, sources: sources({ flows: () => { throw new Error('no') } }) })))
  assert.deepEqual(broken.missing, ['undelivered answers'])
})

test('HEAD has no body; another method is 405; another path is not ours', async () => {
  const route = makeInboxRoute({ port: 4317, sources: sources(), file: file(), now: () => T0 })
  const head = await call(route, 'HEAD')
  assert.equal(head.code, 200)
  assert.equal(head.body, undefined)
  const post = await call(route, 'POST')
  assert.equal(post.code, 405)
  assert.equal(post.head.allow, 'GET, HEAD')
  assert.equal(typeof json(post).error, 'string')
  const get = await call(route, 'GET', '/api/inbox/read')
  assert.equal(get.code, 405)
  assert.equal(get.head.allow, 'POST')
  assert.equal(await call(route, 'GET', '/api/inboxes'), null)
  assert.equal(await call(route, 'GET', '/api/inbox/other'), null)
})

test('Mark read is the user alone: only the dashboard page may move the mark', async () => {
  const f = file()
  let t = T0
  let line = { text: 'Invoice PDF is done', flow: 'inv', at: iso(T0 - 3_600_000) }
  const route = makeInboxRoute({ port: 4317, file: f, now: () => t, sources: sources({ digest: () => ({ flows: [line] }) }) })
  await call(route) // the mark is set at T0
  t = T0 + 2 * 3_600_000
  line = { text: 'Tax table is done', flow: 'tax', at: iso(T0 + 3_600_000) }
  assert.equal(json(await call(route)).counts.unread, 1)
  for (const headers of [{}, { origin: 'http://evil.example' }, { origin: 'http://127.0.0.1:9999' }]) {
    const no = await call(route, 'POST', '/api/inbox/read', headers)
    assert.equal(no.code, 403)
    assert.equal(json(no).error, 'The user does this, only from the dashboard page.')
  }
  assert.equal(json(await call(route)).counts.unread, 1) // a refused press moved nothing
  const yes = await call(route, 'POST', '/api/inbox/read', PAGE)
  assert.equal(yes.code, 200)
  assert.deepEqual(json(yes), { ok: true, readAt: iso(t) })
  const after = json(await call(route))
  assert.equal(after.counts.unread, 0)
  assert.equal(after.readAt, iso(t))
  assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { readAt: iso(t) })
})

test('the news inputs are asked for at most once a minute, with the last 7 days and room for 50 lines', async () => {
  let t = T0
  const asked = []
  const route = makeInboxRoute({ port: 4317, file: file(), now: () => t, sources: sources({ digest: (since, max) => (asked.push([since, max]), { flows: [] }) }) })
  await call(route)
  await call(route)
  assert.deepEqual(asked, [[iso(T0 - 7 * 86_400_000), 50]])
  t = T0 + NEWS_EVERY_MS - 1
  await call(route)
  assert.equal(asked.length, 1)
  t = T0 + NEWS_EVERY_MS
  await call(route)
  assert.equal(asked.length, 2)
  assert.equal(NEWS_EVERY_MS, 60_000)
})

test('requests that arrive together share ONE news read: git is never read twice at once', async () => {
  const calls = { digest: 0, chat: 0, agents: 0 }
  const route = makeInboxRoute({
    port: 4317, file: file(), now: () => T0,
    sources: sources({
      digest: async () => (calls.digest++, { flows: [] }), chat: async () => (calls.chat++, null), agents: async () => (calls.agents++, []),
    }),
  })
  const answers = await Promise.all([route.build(), route.build(), route.build()])
  assert.deepEqual(calls, { digest: 1, chat: 1, agents: 1 })
  for (const a of answers) assert.deepEqual(a.now.map(x => x.key), ['ask:pay:n3'])
})

test('a news read that never ends holds nothing back: the list answers without news, and the read is not started again', { timeout: 2_000 }, async () => {
  for (const hang of ['digest', 'agents']) {
    const calls = { digest: 0, agents: 0 }
    const never = name => () => (calls[name]++, new Promise(() => {}))
    const route = makeInboxRoute({
      port: 4317, file: file(), now: () => T0, newsWaitMs: 20,
      sources: sources({ digest: hang === 'digest' ? never('digest') : () => (calls.digest++, { flows: [] }), agents: hang === 'agents' ? never('agents') : () => (calls.agents++, []) }),
    })
    const j = await route.build()
    assert.deepEqual(j.now.map(x => x.key), ['ask:pay:n3'], hang)
    assert.deepEqual(j.later.map(x => x.key), ['output:inv'], hang)
    assert.deepEqual(j.news, [], hang)
    assert.deepEqual(j.counts, { now: 1, later: 1, tickets: 0, unread: 0 }, hang)
    assert.deepEqual(Object.keys(j).sort(), ['at', 'counts', 'later', 'missing', 'news', 'now', 'readAt', 'tickets'], hang)
    await route.build() // inside the window: the hanging read counts as started
    assert.deepEqual(calls, { digest: 1, agents: 1 }, hang)
  }
  assert.equal(NEWS_WAIT_MS, 3_000)
})

test('a slow news read keeps going in the background, and the next request inside the minute carries it', { timeout: 2_000 }, async () => {
  let calls = 0
  let finish
  const digest = () => (calls++, new Promise(resolve => { finish = resolve }))
  const route = makeInboxRoute({ port: 4317, file: file(), now: () => T0, newsWaitMs: 20, sources: sources({ digest }) })
  const first = await route.build()
  assert.deepEqual(first.news, []) // not ready in time
  finish({ flows: [{ text: 'Invoice PDF is done', flow: 'inv', at: iso(T0 - 3_600_000) }] })
  await new Promise(resolve => setImmediate(resolve))
  const second = await route.build()
  assert.deepEqual(second.news.map(x => x.text), ['Invoice PDF is done'])
  assert.equal(calls, 1)
})
