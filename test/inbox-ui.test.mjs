// Tests for the pure half of public/inbox.js: which route each quick action calls (always the one that action
// already has), how a failure comes back as the dashboard's own sentence, and a redraw that never loses typed text.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const window = {}
vm.runInNewContext(read('inbox.js'), { window })
const I = window.Inbox
const plain = v => JSON.parse(JSON.stringify(v))

const ASK = { key: 'ask:pay:n3', flowId: 'pay flow', nodeId: 'n3' }
const SESSION = { key: 'session:s1', sessionId: 's/1' }
const ALERT = { key: 'alert:stuck:idx:build', alertKey: 'stuck:idx:build' }
const PAUSED = { key: 'held:refresh:sb', collection: 'sb' }
const HELD = { key: 'held:deliveries:Agent 2', agent: 'Agent 2' }
const SUGGEST = { key: 'suggestion:sg1', suggestionId: 'sg 1' }

test('every quick action calls the route that action already has, with the body that route expects', () => {
  const call = (row, what, value) => plain(I.actionCall(row, what, value))
  assert.deepEqual(call(ASK, 'answer', 'yes'), { url: '/api/flows/pay%20flow/answer', body: { node: 'n3', answer: 'yes' } })
  assert.deepEqual(call(ASK, 'retry'), { url: '/api/flows/pay%20flow/deliver', body: { node: 'n3' } })
  assert.deepEqual(call(SESSION, 'reply', 'use dev'), { url: '/api/sessions/s%2F1/reply', body: { text: 'use dev' } })
  assert.deepEqual(call(SESSION, 'reply-retry'), { url: '/api/sessions/s%2F1/reply', body: { retry: true } })
  assert.deepEqual(call(ALERT, 'dismiss'), { url: '/api/alerts/dismiss', body: { key: 'stuck:idx:build' } })
  assert.deepEqual(call(ALERT, 'snooze'), { url: '/api/alerts/snooze', body: { key: 'stuck:idx:build' } })
  assert.deepEqual(call(PAUSED, 'resume'), { url: '/api/heal/resume', body: { collection: 'sb' } })
  assert.deepEqual(call(HELD, 'release'), { url: '/api/heal/release', body: { agent: 'Agent 2' } })
  assert.deepEqual(call(SUGGEST, 'accept'), { url: '/api/insight/suggestions/sg%201', body: { do: 'accept' } })
  assert.deepEqual(call(SUGGEST, 'reject'), { url: '/api/insight/suggestions/sg%201', body: { do: 'reject', reason: '' } })
})

test('there is no inbox action that sends a pull request, completes a flow by itself, or is made up', () => {
  for (const what of ['send', 'pr', 'complete', 'open', '', undefined]) assert.equal(I.actionCall(ASK, what), null, String(what))
  assert.equal(I.actionCall(null, 'answer', 'yes'), null)
})

const answering = (status, body) => {
  const calls = []
  const fetchFn = async (url, init) => (calls.push([url, init]), { ok: status >= 200 && status < 300, status, json: async () => body })
  return { calls, fetchFn }
}

test('an action is one POST of JSON, and a 200 is a yes', async () => {
  const { calls, fetchFn } = answering(200, { ok: true })
  assert.deepEqual(plain(await I.runAction(ASK, 'answer', 'yes', fetchFn)), { ok: true })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], '/api/flows/pay%20flow/answer')
  assert.equal(calls[0][1].method, 'POST')
  assert.equal(calls[0][1].headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(calls[0][1].body), { node: 'n3', answer: 'yes' })
})

test('a refusal comes back as the sentence the dashboard gave, so the row can say it', async () => {
  const gone = answering(409, { error: 'That session is not waiting on a question now. Check its page for what it needs.' })
  assert.deepEqual(plain(await I.runAction(SESSION, 'reply', 'hi', gone.fetchFn)), { ok: false, error: 'That session is not waiting on a question now. Check its page for what it needs.' })
  const bare = answering(500, {})
  assert.deepEqual(plain(await I.runAction(ALERT, 'dismiss', undefined, bare.fetchFn)), { ok: false, error: 'It did not work (500). Try again.' })
  // the deliver route answers 200 with ok false when the answer still did not reach the agent
  const undelivered = answering(200, { ok: false, error: 'Agent 2 has no session open.' })
  assert.deepEqual(plain(await I.runAction(ASK, 'retry', undefined, undelivered.fetchFn)), { ok: false, error: 'Agent 2 has no session open.' })
})

test('a dashboard that cannot be reached, a body that is not JSON and an unknown action never throw', async () => {
  const down = async () => { throw new TypeError('fetch failed') }
  assert.deepEqual(plain(await I.runAction(ASK, 'answer', 'yes', down)), { ok: false, error: 'Could not reach the dashboard. Check it is running, then try again.' })
  const html = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <') } })
  assert.deepEqual(plain(await I.runAction(ASK, 'answer', 'yes', html)), { ok: true })
  let called = false
  const never = async () => ((called = true), { ok: true, status: 200, json: async () => ({}) })
  assert.deepEqual(plain(await I.runAction(ASK, 'send', undefined, never)), { ok: false, error: 'That cannot be done from the inbox. Open it instead.' })
  assert.equal(called, false)
})

// a stand-in for an element: its [data-key] fields are swapped for `next` when its markup is written
const field = (key, value = '') => ({ dataset: { key }, value, focused: false, focus() { this.focused = true } })
function surface(fields) {
  let html = ''
  const el = {
    writes: 0, fields, next: [],
    querySelectorAll: () => el.fields,
    contains: x => el.fields.includes(x),
    get innerHTML() { return html },
    set innerHTML(v) { html = v; el.writes++; el.fields = el.next },
  }
  return el
}

test('a redraw keeps what was typed and where the cursor was', () => {
  const typed = field('ibreply:s1', 'use the dev bra')
  const other = field('ib:pay:n4', 'orders')
  const el = surface([typed, other])
  const fresh = [field('ibreply:s1'), field('ib:pay:n4'), field('ib:new:n1')]
  el.next = fresh
  assert.equal(I.repaint(el, '<p>new</p>', { activeElement: typed }), true)
  assert.equal(el.innerHTML, '<p>new</p>')
  assert.deepEqual(fresh.map(f => f.value), ['use the dev bra', 'orders', ''])
  assert.deepEqual(fresh.map(f => f.focused), [true, false, false])
})

test('the same markup is not written again, so an open question and the cursor are left alone', () => {
  const typed = field('ibreply:s1', 'half a rep')
  const el = surface([typed])
  el.next = [field('ibreply:s1')]
  assert.equal(I.repaint(el, '<p>a</p>', {}), true)
  el.fields[0].value = 'half a reply'
  const kept = el.fields[0]
  assert.equal(I.repaint(el, '<p>a</p>', { activeElement: kept }), false)
  assert.equal(el.writes, 1)
  assert.equal(el.fields[0], kept)
  assert.equal(kept.value, 'half a reply')
})

test('a row that went away takes its text with it, and a field outside the surface is never focused', () => {
  const el = surface([field('ibreply:gone', 'lost')])
  const fresh = [field('ibreply:s1')]
  el.next = fresh
  const elsewhere = field('ibreply:s1', 'typed on another page')
  assert.equal(I.repaint(el, '<p>b</p>', { activeElement: elsewhere }), true)
  assert.equal(fresh[0].value, '')
  assert.equal(fresh[0].focused, false)
})

// ═══ one refresh at a time: the poll, the read after an action and outputs:change all go through oneAtATime ═══

/** A stand-in for the refresh body: each call waits until the test settles it, and the most ever in flight is kept. */
function gated() {
  const g = { calls: 0, inFlight: 0, most: 0, pending: [] }
  g.fn = () => {
    g.calls++
    g.inFlight++
    g.most = Math.max(g.most, g.inFlight)
    return new Promise((resolve, reject) => g.pending.push({
      ok: () => (g.inFlight--, resolve()),
      fail: e => (g.inFlight--, reject(e)),
    }))
  }
  return g
}
const settle = () => new Promise(r => setImmediate(r))

test('runs asked for while one is in flight start exactly ONE more when it ends, never two at once', async () => {
  const g = gated()
  const run = I.oneAtATime(g.fn)
  const done = []
  const first = run().then(() => done.push('first'))
  const later = [run(), run(), run()].map((p, i) => p.then(() => done.push(`later ${i}`)))
  assert.equal(g.calls, 1, 'nothing more starts while the first is in flight')
  await settle()
  assert.equal(g.calls, 1)
  g.pending.shift().ok()
  await first
  await settle()
  assert.equal(g.calls, 2, 'the three asks share one more run')
  assert.deepEqual(done, ['first'], 'the later asks wait for the run that covers them')
  g.pending.shift().ok()
  await Promise.all(later)
  await settle()
  assert.equal(g.calls, 2)
  assert.equal(g.most, 1, 'never two at once')
  assert.deepEqual(done, ['first', 'later 0', 'later 1', 'later 2'])
})

test('once everything has settled, the next ask starts a run straight away', async () => {
  const g = gated()
  const run = I.oneAtATime(g.fn)
  const a = run()
  g.pending.shift().ok()
  await a
  await settle()
  const b = run()
  assert.equal(g.calls, 2)
  g.pending.shift().ok()
  await b
  assert.equal(g.most, 1)
})

test('a run that fails does not stop the next one and leaves no unhandled rejection', async () => {
  const unhandled = []
  const onUnhandled = e => unhandled.push(e)
  process.on('unhandledRejection', onUnhandled)
  try {
    const g = gated()
    const run = I.oneAtATime(g.fn)
    const a = run()
    const b = run() // asked while the failing one is in flight
    g.pending.shift().fail(new Error('the dashboard answered 500.'))
    await a // resolves: a failed run is not the caller's to catch
    await settle()
    assert.equal(g.calls, 2, 'the run asked for meanwhile still happens')
    g.pending.shift().ok()
    await b
    // a body that throws before it even returns a promise is held the same way
    let thrown = 0
    const sync = I.oneAtATime(() => { thrown++; throw new Error('boom.') })
    await sync()
    await sync()
    assert.equal(thrown, 2)
    await settle()
    await settle()
    assert.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})
