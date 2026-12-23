// Tests for project-summary.mjs: one All projects card from what the lens read (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 2). Pure: no file is read here.
// Times are built with the LOCAL Date constructor, because a day is the local calendar day.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CARD_ORDER, STUCK_AFTER_MS, doneTime, noticedCard, openAsks, orderCards, stateOf, summarize, totals, weekDays } from '../project-summary.mjs'

const at = (d, h = 12, m = 0) => new Date(2026, 11, d, h, m).getTime() // December 2026, local
const NOW = at(23)
const P = { id: 'flinki-v2', name: 'Flinki v2' }
const flow = (extra = {}) => ({ id: 'f', title: 'A flow', agent: 'Agent 1', status: 'open', updatedAt: new Date(at(23, 9)).toISOString(), nodes: [], ...extra })
const ask = (answer = null) => ({ id: 'q', type: 'ask', title: 'Ship it?', answer })
const session = (status = 'idle') => ({ sessionId: 's1', name: 'Agent 1', status, cwd: 'c:/w/flinki' })
const base = (extra = {}) => ({ project: P, watched: true, flows: [], sessions: [], waits: [], spend: [], tokens: { today: 0, week: 0, counting: false }, lastMove: null, latest: null, problems: [], now: NOW, ...extra })

test('the constants are the spec ones', () => {
  assert.equal(STUCK_AFTER_MS, 30 * 60_000)
  assert.deepEqual([...CARD_ORDER], ['waiting', 'stuck', 'working', 'idle', 'offline'])
})

test('weekDays is today and the six local days before it, today first', () => {
  assert.deepEqual(weekDays(NOW), ['2026-12-23', '2026-12-22', '2026-12-21', '2026-12-20', '2026-12-19', '2026-12-18', '2026-12-17'])
  assert.equal(weekDays(new Date(2026, 0, 2, 0, 1).getTime())[2], '2025-12-31') // across a year end
})

test('the state is decided in the order waiting, offline, working, stuck, idle', () => {
  const s = o => stateOf({ waiting: 0, online: 1, busy: 0, open: 0, blocked: 0, lastMove: null, now: NOW, ...o })
  assert.equal(s({ waiting: 1, online: 0 }), 'waiting') // a question with no session open still waits on you
  assert.equal(s({ online: 0, busy: 0, open: 3 }), 'offline')
  assert.equal(s({ busy: 1, blocked: 1 }), 'working') // a busy agent is not stuck
  assert.equal(s({ blocked: 1 }), 'stuck')
  assert.equal(s({ open: 1, lastMove: NOW - STUCK_AFTER_MS - 1 }), 'stuck')
  assert.equal(s({ open: 1, lastMove: NOW - STUCK_AFTER_MS }), 'idle') // exactly 30 minutes is not yet stuck
  assert.equal(s({ open: 1, lastMove: null }), 'idle') // an unknown last move never makes it stuck
  assert.equal(s({ open: 0, lastMove: NOW - 10 * STUCK_AFTER_MS }), 'idle') // quiet with nothing open is idle
})

test('open questions are counted only on flows that are neither finished nor archived', () => {
  assert.equal(openAsks(flow({ nodes: [ask(), ask('yes'), { id: 'w', type: 'work' }] })), 1)
  assert.equal(openAsks(flow({ nodes: [{ id: 'q', type: 'ask' }] })), 1) // no answer key at all is open too
  assert.equal(openAsks(flow({ status: 'done', nodes: [ask()] })), 0)
  assert.equal(openAsks(flow({ status: 'dropped', nodes: [ask()] })), 0)
  assert.equal(openAsks(flow({ archivedAt: '2026-12-23T00:00:00.000Z', nodes: [ask()] })), 0)
  assert.equal(openAsks(null), 0)
})

test('a finished time is the newest pass the flow records, else its last update; an unfinished flow has none', () => {
  const iso = ms => new Date(ms).toISOString()
  assert.equal(doneTime(flow()), null)
  assert.equal(doneTime(flow({ status: 'done' })), at(23, 9))
  assert.equal(doneTime(flow({ status: 'done', qa: { status: 'passed', at: iso(at(22, 8)) } })), at(22, 8))
  assert.equal(doneTime(flow({ status: 'done', qa: { status: 'passed', at: iso(at(22, 8)), security: { status: 'passed', at: iso(at(22, 10)) } } })), at(22, 10))
  assert.equal(doneTime(flow({ status: 'done', senior: { status: 'passed', at: iso(at(21, 7)) } })), at(21, 7))
  assert.equal(doneTime(flow({ status: 'done', qa: { status: 'qa-failed', at: iso(at(22, 8)) } })), at(23, 9)) // a failed verdict is no pass
  assert.equal(doneTime(flow({ status: 'done', updatedAt: 'nonsense' })), null)
})

test('a card: waits and open questions add up, and the figures are counted over local days', () => {
  const iso = ms => new Date(ms).toISOString()
  const flows = [
    flow({ id: 'a', nodes: [ask()] }),
    flow({ id: 'b', status: 'blocked' }),
    flow({ id: 'c', status: 'done', updatedAt: iso(at(23, 1)), output: { pr: { url: 'https://github.com/o/r/pull/1', openedAt: iso(at(22, 23)) } } }),
    flow({ id: 'd', status: 'done', updatedAt: iso(at(17, 0, 5)) }), // the first of the 7 days
    flow({ id: 'e', status: 'done', updatedAt: iso(at(16, 23, 55)), output: { pr: { openedAt: iso(at(16, 23)) } } }), // the day before: out
    flow({ id: 'f', status: 'done', updatedAt: iso(at(23, 2)), archivedAt: iso(at(23, 3)) }), // archived, still finished today
    flow({ id: 's', solo: { session: 'x' } }), // a solo walkthrough: never in the flow figures
    flow({ id: 't', solo: { session: 'y' }, status: 'done', updatedAt: iso(at(23, 4)) }),
  ]
  const c = summarize(base({ flows, sessions: [session('busy'), session()], waits: [{ sessionId: 's1', kind: 'permission' }], lastMove: NOW - 5000, latest: { agent: 'Agent 1', text: 'Bash npm test', at: NOW - 40_000 } }))
  assert.equal(c.id, 'flinki-v2')
  assert.equal(c.name, 'Flinki v2')
  assert.equal(c.watched, true)
  assert.equal(c.waiting, 2) // one standing wait and one open question
  assert.equal(c.state, 'waiting')
  assert.equal(c.online, 2)
  assert.equal(c.busy, 1)
  assert.deepEqual(c.done, { today: 2, week: 3, prs: 1, open: 2, solo: 1 })
  assert.deepEqual(c.latest, { agent: 'Agent 1', text: 'Bash npm test', at: NOW - 40_000 })
})

test('cost is the paid turns plus the agents tokens, today and over the 7 days; no token count yet says counting', () => {
  const spend = [{ t: at(23, 8), usd: 0.3, kind: 'relay' }, { t: at(20, 8), usd: 1, kind: 'chat' }, { t: at(16, 8), usd: 5, kind: 'chat' }, { t: NOW + 1000, usd: 9, kind: 'chat' }, { t: at(23, 9), usd: -1, kind: 'chat' }, null]
  const c = summarize(base({ spend, tokens: { today: 2, week: 10, counting: false } }))
  assert.equal(c.cost.today, 2.3)
  assert.equal(c.cost.week, 11.3)
  assert.equal(c.cost.counting, false)
  assert.deepEqual(c.cost.parts, { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: 2, agentsWeek: 10 })
  const none = summarize(base({ spend, tokens: null }))
  assert.equal(none.cost.counting, true)
  assert.equal(none.cost.today, 0.3)
  assert.deepEqual(none.cost.parts, { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: null, agentsWeek: null })
  assert.equal(summarize(base({ tokens: { today: 1, week: 1, counting: true } })).cost.counting, true)
})

test('problems are carried on the card as a copy', () => {
  const problems = ['The data folder of Flinki v2 is missing.']
  const c = summarize(base({ problems }))
  assert.deepEqual(c.problems, problems)
  assert.notEqual(c.problems, problems)
})

test('cards are shown waiting, stuck, working, idle, offline; inside a state the watched one first, then by name', () => {
  const card = (name, state, watched = false) => ({ id: name.toLowerCase(), name, state, watched })
  const out = orderCards([card('Zed', 'offline'), card('Bee', 'idle'), card('Ant', 'idle'), card('Cat', 'idle', true), card('Dog', 'working'), card('Eel', 'stuck'), card('Fox', 'waiting')])
  assert.deepEqual(out.map(c => c.name), ['Fox', 'Eel', 'Dog', 'Cat', 'Ant', 'Bee', 'Zed'])
})

test('the totals sum what waits on you, the busy agents and today cost; counting when any card still counts', () => {
  const c = (waiting, busy, today, counting) => ({ waiting, busy, cost: { today, counting } })
  assert.deepEqual(totals([c(2, 1, 1.5, false), c(0, 3, 2, false)]), { waiting: 2, working: 4, costToday: 3.5, counting: false })
  assert.deepEqual(totals([c(1, 0, 1, true), { waiting: 1, busy: 0, cost: null }]), { waiting: 2, working: 0, costToday: 1, counting: true })
  assert.deepEqual(totals([]), { waiting: 0, working: 0, costToday: 0, counting: false })
})

test('a noticed folder card carries no account and no usage', () => {
  const orch = { key: 'c:/w/odyssey', name: 'Odyssey', folder: 'C:/W/Odyssey', ide: 'Cursor', projectId: null, agents: [{ name: 'A', status: 'busy' }, { name: 'B', status: 'idle' }], busy: 1, account: { email: 'me@x.com' }, usage: { session: { pct: 48 } } }
  assert.deepEqual(noticedCard(orch, 1), { key: 'c:/w/odyssey', name: 'Odyssey', folder: 'C:/W/Odyssey', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null })
  assert.deepEqual(noticedCard({ key: 'k', name: 'K', folder: 'c:/k' }, 0), { key: 'k', name: 'K', folder: 'c:/k', ide: null, online: 0, busy: 0, waiting: 0, lastSeen: null })
  // a folder the dashboard remembers and no longer sees (detect-routes.mjs: online false) says when it was last seen
  assert.equal(noticedCard({ key: 'k', name: 'K', folder: 'c:/k', online: false, lastSeen: '2026-12-22T04:00:00.000Z', agents: [], busy: 0 }, 0).lastSeen, '2026-12-22T04:00:00.000Z')
  assert.equal(noticedCard({ key: 'k', name: 'K', folder: 'c:/k', online: true, lastSeen: '2026-12-22T04:00:00.000Z' }, 0).lastSeen, null)
})
