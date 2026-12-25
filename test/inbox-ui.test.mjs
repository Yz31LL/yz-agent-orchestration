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
  // a failed run is reported on the console (a painting bug must not vanish); stubbed so the output stays clean
  const reported = []
  window.console = { error: (...args) => reported.push(args) }
  try {
    const g = gated()
    const run = I.oneAtATime(g.fn)
    const a = run()
    const b = run() // asked while the failing one is in flight
    g.pending.shift().fail(new Error('the dashboard answered 500.'))
    await a // resolves: a failed run is not the caller's to catch
    assert.equal(reported.length, 1, 'the failure is reported once')
    assert.equal(reported[0].at(-1).message, 'the dashboard answered 500.')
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
    assert.equal(reported.length, 3, 'each failed run is reported once')
    await settle()
    await settle()
    assert.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', onUnhandled)
    delete window.console
  }
})

test('a failed run with no console at all is still held quietly', async () => {
  assert.equal(window.console, undefined, 'the vm has no console')
  let n = 0
  const run = I.oneAtATime(() => { n++; throw new Error('boom.') })
  await run()
  await run()
  assert.equal(n, 2)
})

test('a 200 that says ok false is a failure even with no sentence, and falls back to the plain one', async () => {
  for (const body of [{ ok: false }, { ok: false, error: '' }]) {
    const { fetchFn } = answering(200, body)
    assert.deepEqual(plain(await I.runAction(ASK, 'retry', undefined, fetchFn)), { ok: false, error: 'It did not work (200). Try again.' }, JSON.stringify(body))
  }
})

test('a stale reason is one sentence ending with a full stop, and an empty one has a plain fallback', () => {
  assert.equal(I.sentence('Could not read the flows'), 'Could not read the flows.')
  assert.equal(I.sentence('  the dashboard answered 503  '), 'the dashboard answered 503.')
  for (const done of ['Could not read the flows.', 'Stop!', 'Is it running?']) assert.equal(I.sentence(done), done)
  for (const empty of ['', '   ', null, undefined]) assert.equal(I.sentence(empty), 'the dashboard gave no reason.', String(empty))
})

// ═══ a busy row takes no second press: guarded(set, key, fn) holds the row from the POST to the end of the read after it ═══

test('a second press on a busy row while the first is in flight never runs', async () => {
  const busy = new Set()
  let calls = 0
  let release
  const first = I.guarded(busy, 'ask:pay:n3', () => (calls++, new Promise(r => (release = r))))
  const second = await I.guarded(busy, 'ask:pay:n3', () => (calls++, 'again'))
  assert.equal(second, undefined, 'the second press does nothing')
  assert.equal(calls, 1)
  release('sent')
  assert.equal(await first, 'sent', 'the first press resolves with what fn gave')
})

test('the row stays busy while fn is pending and is free once it has settled', async () => {
  const busy = new Set()
  let release
  const p = I.guarded(busy, 'session:s1', () => new Promise(r => (release = r)))
  assert.equal(busy.has('session:s1'), true)
  await settle()
  assert.equal(busy.has('session:s1'), true, 'still busy until fn settles (the read after the POST included)')
  release()
  await p
  assert.equal(busy.has('session:s1'), false)
})

test('a row whose fn fails is free again, the failure reaches the caller, and the next press runs', async () => {
  const busy = new Set()
  await assert.rejects(I.guarded(busy, 'alert:x', async () => { throw new Error('painting broke.') }), /painting broke/)
  assert.equal(busy.has('alert:x'), false)
  await assert.rejects(I.guarded(busy, 'alert:x', () => { throw new Error('thrown at once.') }), /thrown at once/)
  assert.equal(busy.has('alert:x'), false)
  assert.equal(await I.guarded(busy, 'alert:x', async () => 'ran'), 'ran')
})

test('different rows run side by side', async () => {
  const busy = new Set()
  const releases = []
  const a = I.guarded(busy, 'a', () => new Promise(r => releases.push(r)))
  const b = I.guarded(busy, 'b', () => new Promise(r => releases.push(r)))
  assert.equal(releases.length, 2, 'both started')
  assert.deepEqual([...busy].sort(), ['a', 'b'])
  releases.forEach(r => r('done'))
  assert.deepEqual(await Promise.all([a, b]), ['done', 'done'])
  assert.equal(busy.size, 0)
})

// ═══ a refusal goes with its row: errors for keys not in the new answer are dropped ═══

test('errors are kept only for rows still in the inbox', () => {
  const errors = { 'session:s1': 'Not waiting now.', 'ask:pay:n3': 'Agent 2 has no session open.', 'ticket:T-1': 'No.', 'alert:gone': 'Old.' }
  const data = { now: [{ key: 'ask:pay:n3' }], later: [{ key: 'alert:other' }], tickets: [{ key: 'ticket:T-1' }], news: [{ key: 'session:s1' }] }
  assert.deepEqual(plain(I.pruneErrors(errors, data)), { 'ask:pay:n3': 'Agent 2 has no session open.', 'ticket:T-1': 'No.' })
  assert.deepEqual(plain(I.pruneErrors(errors, {})), {}, 'no rows: no errors')
  assert.deepEqual(plain(I.pruneErrors({}, data)), {})
  assert.deepEqual(plain(I.pruneErrors(undefined, data)), {})
  assert.deepEqual(plain(I.pruneErrors(errors, { now: 'not a list', later: [null, { key: 'ask:pay:n3' }] })), { 'ask:pay:n3': 'Agent 2 has no session open.' })
})

// ═══ a sent row stays locked until a read that BEGAN after the send has worked: sendThenRead + pruneSent ═══

const KEY = 'ask:pay:n3'
/** One action the test settles by hand: its send, the read after it, and `reads`, the page's read counter. */
function sending() {
  const s = { busy: new Set(), sent: new Map(), reads: 0, sends: 0, sendDone: null, readDone: null, readFail: null }
  s.go = (key = KEY) => I.sendThenRead({
    busy: s.busy, sent: s.sent, key, readNo: () => s.reads,
    send: () => (s.sends++, new Promise(r => (s.sendDone = r))),
    read: () => new Promise((r, j) => ((s.readDone = r), (s.readFail = j))),
  })
  return s
}
const LISTED = { now: [{ key: KEY }], later: [], tickets: [] }

test('the row is busy from the send until the read after it has settled, and a second press meanwhile sends nothing', async () => {
  const s = sending()
  const first = s.go()
  assert.equal(s.busy.has(KEY), true, 'busy from the start of the send')
  assert.equal(await s.go(), undefined, 'a second press during the send does nothing')
  assert.equal(s.sends, 1)
  s.sendDone({ ok: false, error: 'No.' })
  await settle()
  assert.equal(s.busy.has(KEY), true, 'still busy while the read after the send is in flight')
  assert.equal(await s.go(), undefined, 'a second press during the read does nothing')
  assert.equal(s.sends, 1)
  s.readDone()
  assert.deepEqual(plain(await first), { ok: false, error: 'No.' })
  assert.equal(s.busy.has(KEY), false, 'free once the read has settled')
})

test('a refused send is not sent: nothing is kept in sent, and the row can be tried again', async () => {
  const s = sending()
  const first = s.go()
  s.sendDone({ ok: false, error: 'That session is not waiting now.' })
  await settle()
  s.readDone()
  await first
  assert.equal(s.sent.size, 0)
  void s.go()
  assert.equal(s.sends, 2, 'the next press sends')
})

test('after an ok send and a FAILED read the row stays locked as sent, and a further press sends nothing', async () => {
  const s = sending()
  s.reads = 4
  const first = s.go()
  s.sendDone({ ok: true })
  await settle()
  assert.equal(s.sent.get(KEY), 4, 'marked with the read number at the moment the send settled')
  s.readDone() // the read failed: the page prunes nothing
  assert.deepEqual(plain(await first), { ok: true })
  assert.equal(s.busy.has(KEY), false)
  assert.equal(s.sent.has(KEY), true, 'still locked')
  assert.equal(await s.go(), undefined)
  assert.equal(s.sends, 1, 'nothing was sent again')
  // a read that throws (never the page's refresh, but a bug) leaves it locked too, and reaches the caller
  const t = sending()
  const p = t.go()
  t.sendDone({ ok: true })
  await settle()
  t.readFail(new Error('painting broke.'))
  await assert.rejects(p, /painting broke/)
  assert.equal(t.busy.has(KEY), false)
  assert.equal(t.sent.has(KEY), true)
})

test('after an ok send, a good read that began BEFORE the send settled does not unlock; one that began after does', async () => {
  const s = sending()
  s.reads = 1 // a poll is in flight: it began before the send (its number is 1)
  const first = s.go()
  s.reads = 2 // another read began during the send: still not after it
  s.sendDone({ ok: true })
  await settle()
  assert.equal(s.sent.get(KEY), 2)
  I.pruneSent(s.sent, LISTED, 1)
  assert.equal(s.sent.has(KEY), true, 'the poll that began before the send does not unlock')
  I.pruneSent(s.sent, LISTED, 2)
  assert.equal(s.sent.has(KEY), true, 'nor does the read that began during it')
  I.pruneSent(s.sent, LISTED, 3)
  assert.equal(s.sent.has(KEY), false, 'the read that began after the send unlocks')
  s.readDone()
  await first
})

test('a sent row that is no longer in a good list is dropped (nothing left to lock); others stay; the Map is the same one', () => {
  const sent = new Map([[KEY, 5], ['session:s1', 5], ['alert:x', 1]])
  const same = sent
  I.pruneSent(sent, { now: [{ key: 'session:s1' }], later: [{ key: 'alert:x' }], tickets: [] }, 3)
  assert.equal(sent, same, 'changed in place: an action in flight holds this Map')
  assert.deepEqual([...sent.entries()], [['session:s1', 5]], 'the gone row is dropped, the read before 3 unlocked alert:x')
  I.pruneSent(sent, null, 9)
  assert.equal(sent.size, 0)
})

test('a read that failed is said in words a person can read: a time-out, a dashboard out of reach, or its own sentence', () => {
  const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
  assert.equal(I.readFailure(timeout), 'the dashboard did not answer within 30 seconds.')
  assert.equal(I.readFailure(new DOMException('The operation was aborted.', 'AbortError')), 'the dashboard did not answer within 30 seconds.')
  assert.doesNotMatch(I.readFailure(timeout), /aborted/)
  assert.equal(I.readFailure(new TypeError('Failed to fetch')), 'the dashboard could not be reached.')
  assert.equal(I.readFailure(new Error('the dashboard answered 500')), 'the dashboard answered 500.')
  assert.equal(I.readFailure(undefined), 'the dashboard gave no reason.')
})

// ═══ a refusal whose row has gone is said in a toast, since the row cannot say it ═══

test('a refusal is toasted only when its row has gone, and a typed reply or answer says it was not sent', () => {
  const no = { ok: false, error: 'That session is not waiting on a question now' }
  assert.equal(I.refusalNotice({ done: no, what: 'reply', present: true }), '', 'the row is there: it says it')
  assert.equal(I.refusalNotice({ done: no, what: 'dismiss', present: false }), 'That session is not waiting on a question now.')
  assert.equal(I.refusalNotice({ done: no, what: 'reply', present: false }), 'That session is not waiting on a question now. Your reply was not sent.')
  assert.equal(I.refusalNotice({ done: no, what: 'answer', typed: true, present: false }), 'That session is not waiting on a question now. Your answer was not sent.')
  assert.equal(I.refusalNotice({ done: no, what: 'answer', typed: false, present: false }), 'That session is not waiting on a question now.', 'a button answer has no text to lose')
  assert.equal(I.refusalNotice({ done: { ok: true }, what: 'reply', present: false }), '', 'it went out: nothing to say')
  assert.equal(I.refusalNotice({ done: undefined, what: 'reply', present: false }), '', 'a second press that did nothing')
})

// ═══ an open Completed question survives a redraw of its row ═══

/** A row with a Completed tick: its confirm box, the tick, and the yes (Completed) and Cancel buttons. */
function tickRow(key, open = false) {
  const btn = name => ({ name, focused: false, focus() { this.focused = true } })
  const t = { tick: btn('tick'), yes: btn('yes'), no: btn('no') }
  t.box = {
    open,
    classList: { contains: c => c === 'is-open' && t.box.open },
    querySelector: s => ({ '[data-cv-ask]': t.tick, '[data-cv-yes]': t.yes, '[data-cv-no]': t.no })[s] || null,
    closest: s => (s === '[data-ib-row]' ? t.li : null),
  }
  t.li = { dataset: { ibRow: key }, querySelector: s => (s === '.cv-confirm' ? t.box : null) }
  return t
}
/** A surface holding rows: what querySelectorAll finds by selector, swapped for `next` when its markup is written. */
function rowSurface(rows) {
  const el = {
    rows, next: [],
    querySelectorAll: s => (s === '.cv-confirm' ? el.rows.map(r => r.box) : s === '[data-ib-row]' ? el.rows.map(r => r.li) : []),
    contains: x => el.rows.some(r => [r.tick, r.yes, r.no].includes(x)),
    set innerHTML(v) { el.rows = el.next },
  }
  return el
}
/** CompletedView.openConfirm as the live half passes it: records each call, and opens the box. */
function opener() {
  const calls = []
  const fn = (box, on, move) => (calls.push([box, on, move]), (box.open = on))
  return { calls, fn }
}

test('an open Completed question is open again after a redraw while its row stays, without taking the focus', () => {
  const old = tickRow('output:inv', true)
  const el = rowSurface([old])
  const fresh = tickRow('output:inv')
  el.next = [fresh]
  const o = opener()
  const elsewhere = { name: 'search box' }
  assert.equal(I.repaint(el, '<p>waiting 4m</p>', { activeElement: elsewhere }, { openConfirm: o.fn }), true)
  assert.deepEqual(o.calls, [[fresh.box, true, false]], 'opened with the move of the focus switched off')
  assert.equal(fresh.box.open, true)
  assert.deepEqual([fresh.tick, fresh.yes, fresh.no].map(b => b.focused), [false, false, false], 'nothing else has its focus taken')
})

test('a question whose row went away is simply gone, and a closed one stays closed', () => {
  const gone = tickRow('output:inv', true)
  const el = rowSurface([gone, tickRow('output:other')])
  const other = tickRow('output:other')
  el.next = [other]
  const o = opener()
  I.repaint(el, '<p>b</p>', {}, { openConfirm: o.fn })
  assert.deepEqual(o.calls, [], 'no row for the open one, and the other was closed')
  assert.equal(other.box.open, false)
})

test('the focus on Cancel or on Completed inside an open question is on the same button after the redraw', () => {
  for (const which of ['no', 'yes']) {
    const old = tickRow('output:inv', true)
    const el = rowSurface([old])
    const fresh = tickRow('output:inv')
    el.next = [fresh]
    const o = opener()
    I.repaint(el, `<p>${which}</p>`, { activeElement: old[which] }, { openConfirm: o.fn })
    assert.equal(fresh.box.open, true, which)
    assert.deepEqual([fresh.tick, fresh.yes, fresh.no].map(b => b.focused), [false, which === 'yes', which === 'no'], which)
  }
})
