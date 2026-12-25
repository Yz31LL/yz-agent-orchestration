// Tests for inbox-news.mjs (the Inbox's News tab) and the Since digest's `max` it relies on. Pure: the clock is passed in.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-news-test-'))
const { inboxNews, NEWS_DAYS, NEWS_MAX } = await import('../inbox-news.mjs')
const { sinceDigest, MAX_LINES } = await import('../since.mjs')

const NOW = Date.parse('2026-12-25T12:00:00.000Z')
const at = hoursAgo => new Date(NOW - hoursAgo * 3_600_000).toISOString()
const DIGEST = {
  since: at(168),
  flows: [{ text: 'Invoice PDF is done', href: '#/flows', flow: 'inv', at: at(2) }],
  deliveries: [{ text: '2 answers delivered', href: '#/flows', at: at(3) }],
  levels: [{ text: 'ABC-101 moved to Stage', href: '#/tickets', ticket: 'ABC-101', at: at(6) }],
  tickets: [{ text: 'ABC-103 changed on Switchboard: In Progress → In Review', href: '#/tickets', ticket: 'ABC-103', at: at(7) }],
  commits: [{ text: 'Agent 1 committed 3 times on ABC-102', href: '#/tickets', ticket: 'ABC-102', at: at(8) }],
}
const news = extra => inboxNews({ readAt: at(5), now: NOW, ...extra })

test('nothing happened: no lines, nothing unread', () => {
  assert.deepEqual(news(), { lines: [], unread: 0 })
  assert.deepEqual(inboxNews(), { lines: [], unread: 0 })
  assert.equal(NEWS_DAYS, 7)
  assert.equal(NEWS_MAX, 50)
})

test('the digest becomes news, newest first, each line with its kind and where it opens', () => {
  const { lines } = news({ digest: DIGEST })
  assert.deepEqual(lines.map(l => [l.kind, l.text]), [
    ['flow', 'Invoice PDF is done'],
    ['delivery', '2 answers delivered'],
    ['ticket', 'ABC-101 moved to Stage'],
    ['ticket', 'ABC-103 changed on Switchboard: In Progress → In Review'],
    ['commit', 'Agent 1 committed 3 times on ABC-102'],
  ])
  assert.deepEqual(lines[0].open, { to: 'flow', id: 'inv' })
  assert.deepEqual(lines[1].open, { to: 'page', href: '#/flows' }) // more than one flow: the Flows page
  assert.deepEqual(lines[2].open, { to: 'ticket', id: 'ABC-101' })
  assert.deepEqual(lines[4].open, { to: 'ticket', id: 'ABC-102' })
  assert.equal(lines[0].key, `flow:inv:${at(2)}`)
  assert.equal(lines[0].at, at(2))
})

test('proof added to a flow is one line per flow, at its newest proof', () => {
  const flows = [
    { id: 'pay', title: 'Retry a failed payment', agent: 'Agent 2', status: 'open', nodes: [{ id: 'n1', evidence: [{ kind: 'text', ref: 'a', at: at(30) }, { kind: 'text', ref: 'b', at: at(4) }] }, { id: 'n2', evidence: [{ kind: 'text', ref: 'c', at: at(9) }] }] },
    { id: 'inv', title: 'Invoice PDF', agent: 'Agent 3', status: 'done', nodes: [{ id: 'n1', evidence: [{ kind: 'text', ref: 'a', at: at(1) }] }] },
    { id: 'old', title: 'Old', agent: 'Agent 1', status: 'open', nodes: [{ id: 'n1', evidence: [{ kind: 'text', ref: 'a', at: at(24 * 8) }] }] },
    { id: 'gone', title: 'Dropped', agent: 'Agent 1', status: 'dropped', nodes: [{ id: 'n1', evidence: [{ kind: 'text', ref: 'a', at: at(1) }] }] },
    { id: 'bare', title: 'No proof', agent: 'Agent 1', status: 'open', nodes: [{ id: 'n1' }] },
  ]
  const { lines } = news({ flows })
  assert.deepEqual(lines.map(l => [l.kind, l.text, l.at]), [
    ['proof', 'Agent 3 added proof to Invoice PDF', at(1)],
    ['proof', 'Agent 2 added 3 proofs to Retry a failed payment', at(4)],
  ])
  assert.deepEqual(lines[0].open, { to: 'flow', id: 'inv' })
})

test('the chat agent replied: one line when its reply is the last word, none while you spoke last', () => {
  const log = [{ role: 'user', text: 'hi', at: at(3) }, { role: 'assistant', text: 'hello', at: at(2) }, { role: 'status', at: at(1) }]
  const got = news({ chat: { name: 'Independent', log } }).lines
  assert.deepEqual(got.map(l => [l.kind, l.text, l.at]), [['chat', 'Independent replied', at(2)]])
  assert.deepEqual(got[0].open, { to: 'ask' })
  assert.deepEqual(news({ chat: { name: 'Independent', log: [...log, { role: 'user', text: 'and?', at: at(0.5) }] } }).lines, [])
  assert.deepEqual(news({ chat: { name: 'Independent', log: [] } }).lines, [])
  assert.deepEqual(news({ chat: null }).lines, [])
})

test('an agent that went idle is a line at its last activity; one at work is not', () => {
  const agents = [{ label: 'Agent 2', state: 'idle', at: at(1) }, { label: 'Agent 3', state: 'active', at: at(0.1) }, { label: 'Agent 4', state: 'testing', at: at(0.2) }, { label: 'Agent 5', state: 'idle', at: '' }, { state: 'idle', at: at(1) }]
  const { lines } = news({ agents })
  assert.deepEqual(lines.map(l => [l.kind, l.text, l.at]), [['agent', 'Agent 2 stopped working', at(1)]])
  assert.deepEqual(lines[0].open, { to: 'page', href: '#/tickets' })
})

test('only the last 7 days, and nothing from the future', () => {
  const digest = { flows: [{ text: 'Inside is done', flow: 'a', at: at(24 * 7 - 1) }, { text: 'Outside is done', flow: 'b', at: at(24 * 7 + 1) }, { text: 'Tomorrow is done', flow: 'c', at: at(-24) }, { text: 'No time is done', flow: 'd', at: '' }] }
  assert.deepEqual(news({ digest }).lines.map(l => l.text), ['Inside is done'])
})

test('at most 50 lines: the newest are kept', () => {
  const flows = Array.from({ length: 60 }, (_, i) => ({ text: `Flow ${i} is done`, flow: `f${i}`, at: at(i + 1) }))
  const { lines } = news({ digest: { flows } })
  assert.equal(lines.length, 50)
  assert.equal(lines[0].text, 'Flow 0 is done')
  assert.equal(lines.at(-1).text, 'Flow 49 is done')
})

test('a line is new when it is later than the read mark; the count of new ones is unread', () => {
  const r = news({ digest: DIGEST }) // read 5 hours ago
  assert.deepEqual(r.lines.map(l => l.new), [true, true, false, false, false])
  assert.equal(r.unread, 2)
  assert.equal(news({ digest: DIGEST, readAt: at(0) }).unread, 0)
  assert.equal(news({ digest: DIGEST, readAt: 'not a time' }).unread, 5) // no mark to compare with: all of it is new
})

test('the Since digest keeps eight lines unless a caller asks for more with max', () => {
  const flows = Array.from({ length: 12 }, (_, i) => ({ id: `f${i}`, title: `Flow ${i}`, status: 'done', nodes: [] }))
  const flowsPrev = Object.fromEntries(flows.map((f, i) => [f.id, { status: 'open', at: at(i + 1) }]))
  const base = { since: at(100), now: NOW, flows, flowsPrev }
  assert.equal(MAX_LINES, 8)
  assert.equal(sinceDigest(base).flows.length, 8)
  assert.equal(sinceDigest({ ...base, max: 50 }).flows.length, 12)
  assert.equal(sinceDigest({ ...base, max: undefined }).flows.length, 8)
})
