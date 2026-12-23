// Tests for the phone's look inside one project: its agents and open flows, and an agent's steps in PHONE FORM
// (phone-projects.mjs phoneProject and phoneSteps, the `project` and `steps` actions of phone-actions.mjs; spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6). READ ONLY. An action is its label, never its
// result, and there is no read of a raw line at all.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-zoom-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const { PHONE_ZOOM, phoneProject, phoneSteps } = await import('../phone-projects.mjs')
const { ACTIONS, makePhoneActions } = await import('../phone-actions.mjs')
const { phoneStep, stepOf } = await import('../lens-steps.mjs')
const P = await import('../phone-server.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const ABOUT = { id: 'flinki-v2', name: 'Flinki v2', watched: true, missing: false }
const row = (id, extra = {}) => ({
  id, title: `Flow ${id}`, status: 'open', agent: 'Agent 2', solo: false, createdAt: '2026-12-22T01:00:00.000Z', updatedAt: '2026-12-23T01:00:00.000Z',
  asks: 1, steps: { done: 1, total: 3 }, pr: { url: 'https://github.com/x/y/pull/7', number: 7, state: 'open' }, ...extra,
})
const agent = (n, extra = {}) => ({ sessionId: `s${n}`, name: `Agent ${n}`, status: 'busy', startedAt: 1_000, waiting: false, latest: { text: 'Ran: npm test', at: 2_000 }, ...extra })
const FLOWS = { project: ABOUT, open: [row('a'), row('b', { status: 'blocked', solo: true })], done: [row('c', { status: 'done' })], left: 0, invalid: 0 }
const AGENTS = { project: ABOUT, agents: [agent(1), agent(2, { status: 'idle', waiting: true, latest: null })] }
const STEPS = {
  project: ABOUT, found: true, session: { sessionId: 's1', name: 'Agent 1', ended: false }, unread: false, earliest: 1, more: true, first: 1, cursor: 9, cutOff: true, epoch: '3f9a0c.12', reset: true,
  steps: [
    { seq: 1, upd: 4, t: '2026-12-23T06:00:00.000Z', kind: 'action', label: 'Ran: npm test', failed: true, running: false, result: 'SECRET=hunter2' },
    { seq: 2, upd: 2, t: '2026-12-23T06:01:00.000Z', kind: 'said', text: 'All green.\nNext: the page.', extra: 'x' },
    { seq: 3, upd: 3, t: null, kind: 'asked', text: 'Go on' },
    { seq: 5, upd: 5, t: null, kind: 'message', from: 'Master', text: 'Status?' },
    { seq: 6, upd: 6, t: null, kind: 'raw', text: '{"type":"assistant"}' },
    { seq: 0, kind: 'said', text: 'no number' },
    'text',
  ],
}

// ═══ the pure shapes ═══

test('the limits of the look inside are small and fixed', () => {
  assert.deepEqual({ ...PHONE_ZOOM }, { agents: 20, flows: 20, title: 80, steps: 200, text: 1000 })
})

test('one project: its agents and its open flows, trimmed to what the phone shows', () => {
  assert.deepEqual(phoneProject(FLOWS, AGENTS), {
    project: ABOUT,
    agents: [
      { sessionId: 's1', name: 'Agent 1', status: 'busy', waiting: false, latest: { text: 'Ran: npm test', at: 2_000 } },
      { sessionId: 's2', name: 'Agent 2', status: 'idle', waiting: true, latest: null },
    ],
    flows: [
      { id: 'a', title: 'Flow a', status: 'open', agent: 'Agent 2', solo: false, asks: 1, steps: { done: 1, total: 3 } },
      { id: 'b', title: 'Flow b', status: 'blocked', agent: 'Agent 2', solo: true, asks: 1, steps: { done: 1, total: 3 } },
    ],
    done: 1,
    more: { agents: 0, flows: 0 },
  })
})

test('long lists and long texts are cut, and what was left out is counted', () => {
  const many = { project: ABOUT, open: Array.from({ length: 25 }, (_, i) => row(`f${i}`, { title: 'x'.repeat(300) })), done: [], left: 4, invalid: 0 }
  const crowd = { project: ABOUT, agents: Array.from({ length: 23 }, (_, i) => agent(i, { latest: { text: 'y'.repeat(300), at: 1 } })) }
  const got = phoneProject(many, crowd)
  assert.equal(got.flows.length, 20)
  assert.equal(got.agents.length, 20)
  assert.deepEqual(got.more, { agents: 3, flows: 9 }) // 5 open ones past the 20, and the 4 the PC itself left out
  assert.equal(got.flows[0].title.length, 80)
  assert.equal(got.agents[0].latest.text.length, 80)
})

test('a project that is not in the list is null, and half an answer is still a safe shape', () => {
  assert.equal(phoneProject(null, null), null)
  assert.equal(phoneProject('x', []), null)
  assert.deepEqual(phoneProject({ project: ABOUT }, null), { project: ABOUT, agents: [], flows: [], done: 0, more: { agents: 0, flows: 0 } })
  assert.deepEqual(phoneProject(null, { project: { id: 'p', name: 7 }, agents: 'no' }).project, { id: 'p', name: '7', watched: false, missing: false })
})

test('steps in phone form are picked field by field, so a result text can never ride along', () => {
  const got = phoneSteps(STEPS)
  assert.deepEqual(got, {
    project: ABOUT,
    session: { sessionId: 's1', name: 'Agent 1', ended: false },
    unread: false,
    steps: [
      { seq: 1, upd: 4, t: '2026-12-23T06:00:00.000Z', kind: 'action', label: 'Ran: npm test', failed: true, running: false },
      { seq: 2, upd: 2, t: '2026-12-23T06:01:00.000Z', kind: 'said', text: 'All green.\nNext: the page.' },
      { seq: 3, upd: 3, t: null, kind: 'asked', text: 'Go on' },
      { seq: 5, upd: 5, t: null, kind: 'message', from: 'Master', text: 'Status?' },
    ],
    cursor: 9,
    cutOff: true,
    more: true,
    epoch: '3f9a0c.12',
    reset: true,
  })
  assert.ok(!JSON.stringify(got).includes('hunter2'))
})

// epoch and reset tell the phone its step numbers are no longer the server's (lens-zoom-routes.mjs THE EPOCH). They
// are marks, not text: each is held to its shape, so nothing else can ride in on them.
test('the epoch is a short plain string and reset a true or false; anything else is dropped to the empty shape', () => {
  for (const epoch of [7, null, { a: 1 }, ['x'], 'has space', 'a'.repeat(65), 'line\nbreak', 'API_KEY=sk-live-123']) {
    assert.equal(phoneSteps({ ...STEPS, epoch }).epoch, '', String(epoch))
  }
  assert.equal(phoneSteps({ ...STEPS, epoch: 'a'.repeat(64) }).epoch, 'a'.repeat(64))
  for (const reset of ['true', 1, {}, null]) assert.equal(phoneSteps({ ...STEPS, reset }).reset, false, String(reset))
  // the answer names exactly these fields, whatever the lens answer held beside them
  const keys = Object.keys(phoneSteps({ ...STEPS, earliest: 4, first: 1, found: true, scanId: 3, extra: 'x' })).sort()
  assert.deepEqual(keys, ['cursor', 'cutOff', 'epoch', 'more', 'project', 'reset', 'session', 'steps', 'unread'])
})

test('a label is cut to 80 characters, a text to 1000, and only the newest 200 steps are sent', () => {
  const long = { ...STEPS, steps: Array.from({ length: 230 }, (_, i) => ({ seq: i + 1, upd: i + 1, t: null, kind: i % 2 ? 'action' : 'said', label: 'L'.repeat(300), text: 'T'.repeat(3000) })) }
  const got = phoneSteps(long)
  assert.equal(got.steps.length, 200)
  assert.equal(got.steps[0].seq, 31)
  assert.equal(got.steps.find(s => s.kind === 'action').label.length, 80)
  assert.equal(got.steps.find(s => s.kind === 'said').text.length, 1000)
  assert.deepEqual(phoneSteps(null), { project: null, session: { sessionId: '', name: '', ended: false }, unread: false, steps: [], cursor: 0, cutOff: false, more: false, epoch: '', reset: false })
})

// ═══ the two actions ═══

const talk = { send: async () => ({ status: 202, body: {} }), threadWithReplies: async () => ({}) }
function zoomOf(over = {}) {
  const seen = []
  const zoom = {
    flows: async id => (seen.push(['flows', id]), id === 'flinki-v2' ? FLOWS : null),
    agents: async id => (seen.push(['agents', id]), id === 'flinki-v2' ? AGENTS : null),
    steps: async (id, session, opts) => (seen.push(['steps', id, session, opts]), id !== 'flinki-v2' ? null : session === 's1' ? STEPS : { project: ABOUT, found: false }),
    ...over,
  }
  return { seen, actions: makePhoneActions({ relay: {}, talk, getStatus: async () => ({ agents: [] }), zoom }) }
}

test('the two reads are on the allowlist, and a raw line is on no list', () => {
  assert.ok(ACTIONS.includes('project') && ACTIONS.includes('steps'))
  assert.ok(!ACTIONS.some(a => /raw/i.test(a)))
  assert.ok(!Object.keys(P.API).some(k => /raw/i.test(k)))
  assert.equal(P.API['GET /phone/api/project'], 'project')
  assert.equal(P.API['GET /phone/api/steps'], 'steps')
})

test('project: an id that is not a project id never reaches the lens', async () => {
  const { seen, actions } = zoomOf()
  for (const id of [undefined, null, 7, '', '../x', 'A', 'a b', 'x'.repeat(41)]) assert.equal((await actions.project({ id })).status, 400, String(id))
  assert.equal((await actions.project('text')).status, 400)
  assert.deepEqual(seen, [])
})

test('project: the trimmed view, a 404 for one that is gone, and nothing at all without the lens', async () => {
  const { seen, actions } = zoomOf()
  const r = await actions.project({ id: 'flinki-v2' })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, phoneProject(FLOWS, AGENTS))
  assert.deepEqual(seen, [['flows', 'flinki-v2'], ['agents', 'flinki-v2']])
  assert.deepEqual(await actions.project({ id: 'gone' }), { status: 404, body: { error: 'That project is no longer on the PC.' } })
  assert.deepEqual(seen.slice(2), [['flows', 'gone']]) // a project that is gone is not asked for a second time
  const bare = makePhoneActions({ relay: {}, talk, getStatus: async () => ({ agents: [] }) })
  assert.equal((await bare.project({ id: 'flinki-v2' })).status, 404)
  assert.equal((await bare.steps({ project: 'flinki-v2', session: 's1' })).status, 404)
  const broken = zoomOf({ flows: async () => { throw new Error('disk') } }).actions
  assert.deepEqual(await broken.project({ id: 'flinki-v2' }), { status: 500, body: { error: 'That project could not be read.' } })
})

test('steps: the ids are checked first, and the cursor is a whole number or nothing', async () => {
  const { seen, actions } = zoomOf()
  assert.equal((await actions.steps({ project: '../x', session: 's1' })).status, 400)
  for (const session of [undefined, '', 'a/b', 'a b', 'x'.repeat(101)]) assert.equal((await actions.steps({ project: 'flinki-v2', session })).status, 400, String(session))
  assert.equal((await actions.steps(null)).status, 400)
  assert.deepEqual(seen, [])
  for (const [since, want] of [['12', 12], [undefined, 0], [null, 0], ['abc', 0], ['-3', 0], ['1e9', 0], [7, 0]]) {
    await actions.steps({ project: 'flinki-v2', session: 's1', since })
    assert.equal(seen.at(-1)[3].since, want, String(since))
  }
})

test('steps: built with the PHONE step maker, then trimmed; an agent or a project that is gone is a 404', async () => {
  const { seen, actions } = zoomOf()
  const r = await actions.steps({ project: 'flinki-v2', session: 's1', since: '3' })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, phoneSteps(STEPS))
  assert.equal(seen[0][3].make, phoneStep) // ⚠️ never stepOf: that one carries the result text
  assert.notEqual(seen[0][3].make, stepOf)
  assert.ok(!('before' in seen[0][3])) // the phone has no Load earlier
  assert.deepEqual(await actions.steps({ project: 'flinki-v2', session: 'other' }), { status: 404, body: { error: 'That agent is not in this project any more.' } })
  assert.deepEqual(await actions.steps({ project: 'gone', session: 's1' }), { status: 404, body: { error: 'That project is no longer on the PC.' } })
  const broken = zoomOf({ steps: async () => { throw new Error('disk') } }).actions
  assert.deepEqual(await broken.steps({ project: 'flinki-v2', session: 's1' }), { status: 500, body: { error: 'Those steps could not be read.' } })
})

test('end to end: a feed event with a result reaches the phone as a label and nothing more', async () => {
  const event = { seq: 1, upd: 2, t: '2026-12-23T06:00:00.000Z', kind: 'tool', tool: 'Bash', command: 'cat .env', result: 'API_KEY=sk-live-123', isError: false, doneAt: '2026-12-23T06:00:01.000Z' }
  const steps = async (id, session, { make }) => ({ project: ABOUT, found: true, session: { sessionId: session, name: 'Agent 1', ended: false }, unread: false, steps: [make(event)], earliest: 1, more: false, first: 1, cursor: 2, cutOff: false })
  const r = await zoomOf({ steps }).actions.steps({ project: 'flinki-v2', session: 's1' })
  assert.equal(r.status, 200)
  assert.equal(r.body.steps.length, 1)
  assert.deepEqual(Object.keys(r.body.steps[0]).sort(), ['failed', 'kind', 'label', 'running', 'seq', 't', 'upd'])
  assert.match(r.body.steps[0].label, /^Ran: cat \.env/)
  assert.ok(!JSON.stringify(r.body).includes('sk-live-123'))
})

// ═══ the wiring ═══

test('the wiring hands the phone three reads by name and never the raw one', () => {
  const server = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8')
  const line = server.split('\n').find(l => l.startsWith('startPhone('))
  assert.ok(line, 'server.mjs starts the phone on one line')
  assert.ok(line.includes('zoom: { flows: lensZoomRoute.flows, agents: lensZoomRoute.agents, steps: lensZoomRoute.steps }'))
  assert.ok(!line.includes('lensZoomRoute.raw') && !/zoom: lensZoomRoute\b/.test(line), 'never the whole route object: it holds raw')
  const wiring = fs.readFileSync(new URL('../phone-wiring.mjs', import.meta.url), 'utf8')
  assert.match(wiring, /makePhoneActions\(\{ relay, talk, getStatus, alerts, prs, projects, zoom, prReader \}\)/)
  const code = fs.readFileSync(new URL('../phone-actions.mjs', import.meta.url), 'utf8').split('\n').filter(l => !l.trim().startsWith('//')).join('\n')
  assert.ok(!/\.raw\b|rawLine/.test(code), 'the actions call no raw read')
})
