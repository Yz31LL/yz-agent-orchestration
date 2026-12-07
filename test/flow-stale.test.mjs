// Tests for Close stale flows on the Flows board: public/flow-stale.js (the button, the inline confirm, the request
// and the Undo toast) and FlowBoard.closable (which flows count). Browser scripts, run in a vm with a stub fetch.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(HERE, '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const plain = v => JSON.parse(JSON.stringify(v))
const NOW = Date.parse('2026-12-07T10:00:00Z')
const flow = (id, status, days, extra = {}) => ({ id, status, updatedAt: new Date(NOW - days * 86_400_000).toISOString(), ...extra })

/** flow-board.js and flow-stale.js with a stub fetch; `answers` maps a URL to { status, body }. */
function load(answers = {}) {
  const fetches = []
  const loads = []
  const toasts = []
  const fetch = async (url, init) => {
    fetches.push([url, init?.method, JSON.parse(init.body)])
    const a = answers[url] || { status: 200, body: { ok: true, ids: ['a', 'b'] } }
    return { ok: a.status < 400, status: a.status, json: async () => structuredClone(a.body) }
  }
  const window = { FlowsView: { load: () => loads.push(1) }, Notifier: { toast: (h, o) => toasts.push([h, o]) } }
  vm.runInNewContext(read('flow-board.js'), { window })
  vm.runInNewContext(read('flow-stale.js'), { window, fetch })
  return { S: window.FlowStale, B: window.FlowBoard, fetches, loads, toasts }
}

test('closable counts open and blocked flows untouched for MORE than 3 days, not archived, deleted, done or dropped ones', () => {
  const { B } = load()
  const flows = [flow('a', 'open', 4), flow('b', 'blocked', 30), flow('c', 'open', 3), flow('d', 'open', 2), flow('e', 'done', 40), flow('f', 'open', 40, { archivedAt: 'x' }),
    flow('g', 'done', 40, { progress: [{ state: 'current' }] }), flow('h', 'dropped', 40), flow('i', 'open', 40, { deletedAt: 'x' })]
  assert.deepEqual(B.closable(flows, NOW).map(f => f.id), ['a', 'b'])
  assert.equal(B.STALE_DAYS, 3)
})

test('the button shows only when there are stale flows, with a hover text that says what it does', () => {
  const { S } = load()
  assert.equal(S.barHtml(0), '')
  const h = S.barHtml(3)
  assert.match(h, /<button type="button" class="fl-stale-btn" data-stale-open title="Marks every open flow untouched for over 3 days as done\. You can undo it\.">Close 3 stale flows<\/button>/)
  assert.match(S.barHtml(1), />Close 1 stale flow</)
})

test('confirming is inline: an alertdialog that asks first, Keep them is the safe default', () => {
  const { S } = load()
  const h = S.barHtml(5, { confirming: true })
  assert.match(h, /role="alertdialog" aria-labelledby="flStaleQ"/)
  assert.match(h, /Mark 5 flows untouched for over 3 days as done\? You can undo this\./)
  assert.match(h, /data-stale-keep[^>]*>Keep them<\/button>/)
  assert.match(h, /data-stale-confirm[^>]*>Mark them as done<\/button>/)
  assert.ok(h.indexOf('data-stale-keep') < h.indexOf('data-stale-confirm'), 'Keep them comes first')
  assert.doesNotMatch(h, /data-stale-open/)
})

test('confirming sends ONE request, then toasts Closed N stale flows with an Undo that carries the ids', async () => {
  const { S, fetches, toasts, loads } = load()
  assert.equal(await S.close(), true)
  assert.deepEqual(plain(fetches), [['/api/flows/close-stale', 'POST', { olderThanDays: 3 }]])
  assert.deepEqual(plain(toasts), [['Closed 2 stale flows.', { kind: 'info', action: { label: 'Undo', kind: 'reopen-stale', ids: ['a', 'b'] }, keep: false }]])
  assert.equal(loads.length, 1)
})

test('Undo posts the ids once and says how many came back; a refusal is said in plain words, never the server text', async () => {
  const { S, fetches, toasts } = load({ '/api/flows/reopen-stale': { status: 200, body: { ok: true, ids: ['a'] } } })
  assert.equal(await S.reopen(['a', 'b']), true)
  assert.deepEqual(plain(fetches), [['/api/flows/reopen-stale', 'POST', { ids: ['a', 'b'] }]])
  assert.equal(toasts[0][0], 'Reopened 1 flow. 1 had changed since, so it stayed as it is.')
  const bad = load({ '/api/flows/close-stale': { status: 500, body: { error: 'EPERM: C:\\data\\flows' } } })
  assert.equal(await bad.S.close(), false)
  assert.deepEqual(bad.toasts.map(t => t[0]), ['Could not close the stale flows. Check the dashboard is still running, then try again.'])
  assert.equal(bad.loads.length, 0)
})

test('closing with nothing to close says so instead of a toast with an empty Undo', async () => {
  const { S, toasts } = load({ '/api/flows/close-stale': { status: 200, body: { ok: true, ids: [] } } })
  await S.close()
  assert.deepEqual(plain(toasts), [['No stale flows to close.', { kind: 'info', keep: false }]])
})

test('wired: the script loads after flow-board.js and before flows.js, notify.js can Undo, the board draws the bar, npm run check covers it', () => {
  const html = read('index.html')
  const at = s => html.indexOf(`<script src="${s}"></script>`)
  assert.ok(at('flow-stale.js') > at('flow-board.js') && at('flow-stale.js') < at('flows.js'))
  assert.match(read('notify.js'), /const KINDS = \[[^\]]*'reopen-stale'/)
  assert.match(read('notify.js'), /case 'reopen-stale': return window\.FlowStale\?\.reopen\(a\.ids\)/)
  assert.match(read('flows.js'), /FlowStale\?\.barHtml\(/)
  assert.match(read('flows.js'), /\[data-stale-keep\]/)
  const list = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).checkList
  assert.ok(list.includes('node --check public/flow-stale.js') && list.includes('node --check stale-routes.mjs'))
})
