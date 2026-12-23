// Tests for the phone's read of every project (phone-projects.mjs, the `projects` action of phone-actions.mjs and
// GET /phone/api/projects; spec docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6). READ ONLY,
// trimmed for a 390 px screen, and never a folder path, an account or a raw line.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-projects-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const { PHONE_LIMITS, phoneProjects } = await import('../phone-projects.mjs')
const { ACTIONS, makePhoneActions } = await import('../phone-actions.mjs')
const P = await import('../phone-server.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const card = (extra = {}) => ({
  id: 'flinki-v2', name: 'Flinki v2', watched: true, state: 'working', waiting: 0, online: 2, busy: 1,
  latest: { agent: 'Agent 2', text: 'Bash npm test', at: 1_000 },
  done: { today: 2, week: 3, prs: 1, open: 2, solo: 1 },
  cost: { today: 2.3, week: 11.3, counting: false, parts: { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: 2, agentsWeek: 10 } },
  problems: [], broken: false, asOf: null, ...extra,
})
const noticed = (extra = {}) => ({ key: 'd:/odyssey', name: 'Odyssey', folder: 'D:/Secret/Odyssey', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null, ...extra })
const ANSWER = { builtAt: '2026-12-23T04:00:00.000Z', totals: { waiting: 1, working: 1, costToday: 2.3, counting: false }, projects: [card()], noticed: [noticed()] }

test('the limits are small and fixed', () => {
  assert.deepEqual({ ...PHONE_LIMITS }, { projects: 20, noticed: 20, name: 40, latest: 80, problem: 160, problems: 3 })
})

test('a card keeps what the phone shows and drops the cost parts and the solo count', () => {
  const got = phoneProjects(ANSWER)
  assert.equal(got.builtAt, ANSWER.builtAt)
  assert.deepEqual(got.totals, { waiting: 1, working: 1, costToday: 2.3, counting: false })
  assert.deepEqual(got.projects, [{
    id: 'flinki-v2', name: 'Flinki v2', watched: true, state: 'working', waiting: 0, online: 2, busy: 1,
    latest: { agent: 'Agent 2', text: 'Bash npm test', at: 1_000 },
    done: { today: 2, week: 3, prs: 1, open: 2 }, cost: { today: 2.3, week: 11.3, counting: false },
    broken: false, problems: [], asOf: null,
  }])
  assert.deepEqual(got.more, { projects: 0, noticed: 0 })
})

test('a noticed folder goes to the phone WITHOUT its folder path or its key', () => {
  const got = phoneProjects(ANSWER)
  assert.deepEqual(got.noticed, [{ name: 'Odyssey', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null }])
  assert.ok(!JSON.stringify(got).includes('Secret'))
  assert.ok(!JSON.stringify(got).includes('d:/odyssey'))
})

test('long text is cut, lists are capped and the rest is counted', () => {
  const many = Array.from({ length: 23 }, (_, i) => card({ id: `p${i}`, name: 'N'.repeat(60), latest: { agent: 'A'.repeat(60), text: `Bash ${'x'.repeat(200)}\nsecond line`, at: 5 }, problems: ['a', 'b', 'c', 'd'].map(x => x.repeat(300)) }))
  const got = phoneProjects({ ...ANSWER, projects: many, noticed: Array.from({ length: 21 }, () => noticed()) })
  assert.equal(got.projects.length, 20)
  assert.deepEqual(got.more, { projects: 3, noticed: 1 })
  const c = got.projects[0]
  assert.equal(c.name.length, 40)
  assert.equal(c.latest.agent.length, 40)
  assert.equal(c.latest.text.length, 80)
  assert.ok(!c.latest.text.includes('\n'))
  assert.equal(c.problems.length, 3)
  assert.equal(c.problems[0].length, 160)
})

test('an answer that is missing, empty or odd is a safe empty one; an unknown state is idle', () => {
  const empty = { builtAt: null, totals: { waiting: 0, working: 0, costToday: 0, counting: true }, projects: [], noticed: [], more: { projects: 0, noticed: 0 } }
  for (const bad of [null, undefined, 'x', 7, {}, { projects: 'no', noticed: 5 }]) assert.deepEqual(phoneProjects(bad), empty)
  const odd = phoneProjects({ ...ANSWER, projects: [card({ state: '<img>', waiting: -4, online: 'two', latest: 'x', cost: null, done: null, problems: 'no' }), null, 'x'] })
  assert.equal(odd.projects.length, 1)
  assert.deepEqual(odd.projects[0], {
    id: 'flinki-v2', name: 'Flinki v2', watched: true, state: 'idle', waiting: 0, online: 0, busy: 1, latest: null,
    done: { today: 0, week: 0, prs: 0, open: 0 }, cost: { today: 0, week: 0, counting: true }, broken: false, problems: [], asOf: null,
  })
})

test('the projects action answers the trimmed snapshot, and is in the list of actions', async () => {
  assert.ok(ACTIONS.includes('projects'))
  const actions = makePhoneActions({ relay: {}, talk: {}, getStatus: async () => ({}), projects: () => ANSWER })
  const r = await actions.projects()
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, phoneProjects(ANSWER))
  const none = makePhoneActions({ relay: {}, talk: {}, getStatus: async () => ({}) })
  assert.deepEqual((await none.projects()).body.projects, []) // no provider: an empty tab, never an error
  const thrown = makePhoneActions({ relay: {}, talk: {}, getStatus: async () => ({}), projects: () => { throw new Error('gone') } })
  assert.equal((await thrown.projects()).status, 200)
  assert.deepEqual((await thrown.projects()).body.projects, [])
})

test('the phone reads projects at ONE address, one project and an agent steps at one each, with GET, and has no raw line route', () => {
  assert.equal(P.API['GET /phone/api/projects'], 'projects')
  assert.deepEqual(Object.keys(P.API).filter(k => /project|raw|lens|steps/.test(k)), ['GET /phone/api/projects', 'GET /phone/api/project', 'GET /phone/api/steps'])
  assert.deepEqual(Object.keys(P.API).filter(k => /raw|lens/.test(k)), [])
})
