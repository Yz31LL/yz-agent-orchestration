// Tests for lens-routes.mjs: one round over every project (collect), the tick and GET /api/all-projects (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 3). The lens is a fake here (it has its own
// tests), so a round is a pure function of the world it is handed.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-routes-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const R = await import('../lens-routes.mjs')
const { ownerOf } = await import('../project-lens.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NOW = new Date(2026, 11, 23, 12).getTime()
const PROJECTS = [
  { id: 'main', name: 'Main', primary: true, repo: 'C:/Work/Main', sessionCwdMatch: 'main', match: 'main', tokens: undefined, watched: true },
  { id: 'side', name: 'Side', repo: 'C:/Work/Side', sessionCwdMatch: 'side', match: 'side', tokens: undefined, watched: false },
]
const sess = (sessionId, cwd, status = 'idle') => ({ pid: 1, sessionId, cwd, name: `Agent ${sessionId}`, status, startedAt: 0, claudeDir: 'c:/claude' })
const ORCH = { key: 'd:/odyssey', name: 'Odyssey', folder: 'D:/Odyssey', projectId: null, ide: 'Cursor', online: true, agents: [{ name: 'Agent o', status: 'busy' }], busy: 1, account: { email: 'me@x.com' }, usage: { session: { pct: 48 } } }
const GONE = { key: 'd:/old', name: 'Old', folder: 'D:/Old', projectId: null, ide: null, online: false, lastSeen: '2026-12-22T04:00:00.000Z', agents: [], busy: 0, account: null }
const MINE = { key: 'c:/work/main', name: 'Main', folder: 'C:/Work/Main', projectId: 'main', ide: 'VS Code', online: true, agents: [], busy: 0 }

/** A lens that answers from a table: { [projectId]: { flows, waits, spend, lastMove, latest, problems, missing, throws } }. */
function fakeLens(table, seen = []) {
  return (project, deps) => {
    seen.push({ id: project.id, deps })
    const t = table[project.id] || {}
    if (t.throws) throw new Error('unreadable')
    const mine = deps.live.filter(s => ownerOf(s.cwd, deps.projects) === project.id)
    return {
      project, dataDir: 'x',
      flows: () => ({ flows: t.flows || [], invalid: [] }),
      sessions: () => mine,
      waits: () => t.waits || [],
      spend: () => t.spend || [],
      lastMove: () => t.lastMove ?? null,
      latest: async () => t.latest ?? null,
      problems: () => t.problems || [],
      missing: () => !!t.missing,
    }
  }
}
const world = (extra = {}) => () => ({ projects: PROJECTS, sessions: [sess('a', 'C:/Work/Main', 'busy'), sess('b', 'C:/Work/Side'), sess('o', 'D:/Odyssey/api')], orchestrations: [MINE, ORCH, GONE], ...extra })
const round = (table, opts = {}) => R.collect({ world: world(opts.world), cost: () => ({ today: 1, week: 2, counting: false }), now: () => NOW, lens: fakeLens(table, opts.seen), waitEntries: () => opts.entries || {}, readTail: () => '', ...opts.more })

test('before the first round the answer is empty and says it is still counting', () => {
  assert.deepEqual(R.EMPTY, { builtAt: null, totals: { waiting: 0, working: 0, costToday: 0, counting: true }, projects: [], noticed: [] })
})

test('a round gives one card per added project, in the shown order, with the totals', async () => {
  const a = await round({ side: { waits: [{ sessionId: 'b' }] } })
  assert.equal(a.builtAt, new Date(NOW).toISOString())
  assert.deepEqual(a.projects.map(c => [c.id, c.state, c.watched, c.broken, c.asOf]), [['side', 'waiting', false, false, null], ['main', 'working', true, false, null]])
  assert.deepEqual(a.totals, { waiting: 1, working: 1, costToday: 2, counting: false })
  assert.deepEqual(a.projects[1].cost.parts.agentsToday, 1)
})

test('the lens is handed every live session, every project and the recorded waits', async () => {
  const seen = []
  const entries = { a: { kind: 'question' } }
  await round({}, { seen, entries })
  assert.deepEqual(seen.map(s => s.id), ['main', 'side'])
  assert.equal(seen[0].deps.live.length, 3)
  assert.equal(seen[0].deps.projects, PROJECTS)
  assert.equal(seen[0].deps.entries, entries)
})

test('noticed folders: only orchestrations with no project, with their waits, and never the account', async () => {
  const entries = { o: { kind: 'permission', reason: 'Run it?', at: '2026-12-23T03:00:00.000Z', size: 1, transcript: 'o.jsonl' } }
  const a = await round({}, { entries })
  assert.deepEqual(a.noticed, [
    { key: 'd:/odyssey', name: 'Odyssey', folder: 'D:/Odyssey', ide: 'Cursor', online: 1, busy: 1, waiting: 1, lastSeen: null },
    { key: 'd:/old', name: 'Old', folder: 'D:/Old', ide: null, online: 0, busy: 0, waiting: 0, lastSeen: '2026-12-22T04:00:00.000Z' },
  ])
  assert.ok(!JSON.stringify(a).includes('me@x.com'))
})

test('a noticed folder whose live sessions all belong to an added project is left out (never the same sessions twice); one more session of no project keeps it', async () => {
  // Loose has no repo: ownerOf gives it any session with a loose folder on its path, wider than the detection's
  // grouping (a folder that ends with /loose), so the detection can still list these folders as noticed
  const LOOSE = { id: 'loose', name: 'Loose', repo: '', sessionCwdMatch: 'loose', match: 'loose', tokens: undefined, watched: false }
  const projects = [...PROJECTS, LOOSE]
  const owned = sess('l', 'D:/Stuff/loose/app')
  const own = { key: 'd:/stuff/loose/app', name: 'App', folder: 'D:/Stuff/loose/app', projectId: null, ide: null, online: true, agents: [{ name: 'Agent l', status: 'idle' }], busy: 0 }
  const ide = { key: 'd:/stuff', name: 'Stuff', folder: 'D:/Stuff', projectId: null, ide: 'Cursor', online: true, agents: [{ name: 'Agent l', status: 'idle' }], busy: 0 }
  const entries = { l: { kind: 'question', at: '2026-12-23T03:00:00.000Z', size: 1, transcript: 'l.jsonl' }, x: { kind: 'question', at: '2026-12-23T03:00:00.000Z', size: 1, transcript: 'x.jsonl' } }
  // the folder is the session's own working folder: its only session is Loose's, shown on Loose's card
  const alone = await round({}, { entries, world: { projects, sessions: [owned], orchestrations: [own, GONE] } })
  assert.deepEqual(alone.noticed.map(n => n.key), ['d:/old']) // a remembered offline folder (no live session) stays
  // an IDE window on a parent folder: left out while its only session is Loose's...
  const parent = await round({}, { entries, world: { projects, sessions: [owned], orchestrations: [ide] } })
  assert.deepEqual(parent.noticed, [])
  // ...listed once a session under it belongs to no project, counting only that session's wait
  const mixed = await round({}, { entries, world: { projects, sessions: [owned, sess('x', 'D:/Stuff/other')], orchestrations: [ide] } })
  assert.deepEqual(mixed.noticed.map(n => [n.key, n.waiting]), [['d:/stuff', 1]])
})

test('a noticed folder with live sessions of an added project and of none counts only those of none as online and busy', async () => {
  const LOOSE = { id: 'loose', name: 'Loose', repo: '', sessionCwdMatch: 'loose', match: 'loose', tokens: undefined, watched: false }
  const projects = [...PROJECTS, LOOSE]
  // an IDE window on a parent folder: Loose's busy session (on Loose's card) and one idle session of no project
  const ide = { key: 'd:/stuff', name: 'Stuff', folder: 'D:/Stuff', projectId: null, ide: 'Cursor', online: true, agents: [{ name: 'Agent l', status: 'busy' }, { name: 'Agent x', status: 'idle' }], busy: 1 }
  const sessions = [sess('l', 'D:/Stuff/loose/app', 'busy'), sess('x', 'D:/Stuff/other')]
  const a = await round({}, { world: { projects, sessions, orchestrations: [ide] } })
  assert.deepEqual(a.noticed.map(n => [n.key, n.online, n.busy]), [['d:/stuff', 1, 0]])
  // the other way round: the session of no project is the busy one
  const b = await round({}, { world: { projects, sessions: [sess('l', 'D:/Stuff/loose/app'), sess('x', 'D:/Stuff/other', 'busy')], orchestrations: [ide] } })
  assert.deepEqual(b.noticed.map(n => [n.key, n.online, n.busy]), [['d:/stuff', 1, 1]])
})

test('a project whose data folder is missing is a broken card; the others carry on', async () => {
  const a = await round({ side: { missing: true, problems: ['The data folder of Side is missing.'] } })
  const side = a.projects.find(c => c.id === 'side')
  assert.equal(side.broken, true)
  assert.deepEqual(side.problems, ['The data folder of Side is missing.'])
  assert.equal(a.projects.find(c => c.id === 'main').broken, false)
})

test('a project that cannot be read this round keeps its last good card, with as of; with no earlier card it is broken', async () => {
  const first = await round({ side: { flows: [{ id: 'f', status: 'blocked', nodes: [] }] } })
  const again = await round({ side: { throws: true } }, { more: { prev: first, now: () => NOW + 10_000 } })
  const side = again.projects.find(c => c.id === 'side')
  assert.equal(side.state, 'stuck') // the last good card
  assert.equal(side.asOf, first.builtAt)
  const third = await round({ side: { throws: true } }, { more: { prev: again, now: () => NOW + 20_000 } })
  assert.equal(third.projects.find(c => c.id === 'side').asOf, first.builtAt) // still the time it was really read
  const cold = await round({ side: { throws: true } })
  const broken = cold.projects.find(c => c.id === 'side')
  assert.equal(broken.broken, true)
  assert.deepEqual(broken.problems, ['Side could not be read.'])
  assert.equal(cold.projects.find(c => c.id === 'main').state, 'working')
})

test('a world with nothing in it is an empty answer, never a throw', async () => {
  const a = await R.collect({ world: () => ({}), now: () => NOW, lens: fakeLens({}), waitEntries: () => ({}), readTail: () => '' })
  assert.deepEqual(a.projects, [])
  assert.deepEqual(a.noticed, [])
})

// ═══ the route ═══

function call(route, method = 'GET', pathname = '/api/all-projects') {
  return new Promise(resolve => {
    const res = { code: 0, head: {}, body: undefined, writeHead(c, h) { this.code = c; this.head = h || {} }, end(b) { this.body = b; resolve(this) } }
    route.handle({ method, headers: { host: '127.0.0.1:4317' } }, res, new URL(pathname, 'http://127.0.0.1:4317')).then(hit => { if (!hit) resolve(null) })
  })
}

test('GET answers the kept round; HEAD answers with no body; anything else is 405; another path is not ours', async () => {
  let n = 0
  const route = R.makeAllProjectsRoute({ run: async () => ({ ...R.EMPTY, builtAt: `round ${++n}` }) })
  assert.deepEqual(JSON.parse((await call(route)).body), R.EMPTY) // before the first round
  await route.tick()
  const got = await call(route)
  assert.equal(got.code, 200)
  assert.equal(got.head['cache-control'], 'no-store')
  assert.equal(JSON.parse(got.body).builtAt, 'round 1')
  assert.equal(n, 1) // a request never starts a round
  const head = await call(route, 'HEAD')
  assert.equal(head.code, 200)
  assert.equal(head.body, undefined)
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const no = await call(route, method)
    assert.equal(no.code, 405)
    assert.equal(no.head.allow, 'GET, HEAD')
  }
  assert.equal(await call(route, 'GET', '/api/all-projects/x'), null)
  assert.equal(await call(route, 'GET', '/api/projects'), null)
})

test('a round is handed the last answer; a round that throws keeps it; two ticks never overlap', async () => {
  const handed = []
  let fail = false
  let release
  const gate = new Promise(r => { release = r })
  const route = R.makeAllProjectsRoute({
    run: async prev => {
      handed.push(prev)
      if (fail) throw new Error('disk')
      if (handed.length === 3) await gate
      return { ...R.EMPTY, builtAt: `round ${handed.length}` }
    },
  })
  await route.tick()
  assert.equal(handed[0], null)
  fail = true
  await route.tick()
  assert.equal(route.snapshot().builtAt, 'round 1')
  assert.equal(handed[1].builtAt, 'round 1')
  fail = false
  const slow = route.tick()
  await route.tick() // returns at once: the third round still runs
  assert.equal(handed.length, 3)
  release()
  await slow
  assert.equal(route.snapshot().builtAt, 'round 3')
})

test('the round scans with the real worktree names, and with none it answers no scan without touching the shared one', async () => {
  const calls = []
  const scanTranscript = async (...a) => { calls.push(a); return { last: 'x' } }
  // no worktree listed (git failed, or the watched project has no repo): the shared cached scan is never consumed
  const none = R.scanWith(new Set(), scanTranscript)
  assert.equal(await none('a.jsonl', 'C:/Work/Main'), null)
  assert.equal(calls.length, 0)
  const known = new Set(['Main', 'Main-wt'])
  const some = R.scanWith(known, scanTranscript)
  assert.deepEqual(await some('a.jsonl', 'C:/Work/Main'), { last: 'x' })
  assert.deepEqual(await some('b.jsonl', undefined), { last: 'x' })
  assert.deepEqual(calls.map(c => [c[0], c[1]]), [['a.jsonl', 'c:/work/main'], ['b.jsonl', '']])
  assert.ok(calls.every(c => c[2] === known), 'the set listed for the round, never a new one')
})

test('the server builds the route, answers it, starts it, and hands the phone its snapshot', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'server.mjs'), 'utf8')
  assert.match(src, /import \{ collect, makeAllProjectsRoute, scanWith \} from '\.\/lens-routes\.mjs'/)
  assert.match(src, /import \{ makeLensCost \} from '\.\/lens-cost\.mjs'/)
  assert.match(src, /if \(await allProjectsRoute\.handle\(req, res, url\)\) return/)
  assert.match(src, /allProjectsRoute\.start\(\)/)
  assert.match(src, /lastSessions = sessions/)
  // the scan cache is shared with the Agents page and solo walkthroughs: an empty tree set would lose their worktrees
  const round = src.slice(src.indexOf('const allProjectsRoute = makeAllProjectsRoute('), src.indexOf('/** Predict and warn'))
  assert.match(round, /await listWorktrees\(\)/) // once per round
  assert.match(round, /new Set\(trees\.map\(w => path\.basename\(w\.path\)\)\)/)
  assert.doesNotMatch(round, /new Set\(\)/)
  assert.doesNotMatch(round.match(/scan: .*/)?.[0] ?? '', /listWorktrees/) // never once per scan
  // with no worktree listed the round still runs, but its scan is scanWith's null answer, never scanTranscript itself
  assert.match(round, /scan: scanWith\(known, scanTranscript\)/)
  assert.doesNotMatch(round, /scanTranscript\(/)
  // the first round waits for the first session scan to settle (well or not), so no card says Offline by mistake
  assert.match(src, /let sessionsRead = false/)
  const detect = src.slice(src.indexOf('const detectRoute = makeDetectRoute('), src.indexOf('/** Each agent'))
  assert.match(detect, /\} finally \{\s*sessionsRead = true\s*markSessionsRead\(\)\s*\}/)
  assert.ok(round.indexOf('if (!sessionsRead) return prev') !== -1, 'the round returns the last answer until then')
  assert.ok(round.indexOf('if (!sessionsRead) return prev') < round.indexOf('await listWorktrees()'))
  assert.ok(src.slice(src.indexOf('startPhone({')).split('\n')[0].includes('projects: () => allProjectsRoute.snapshot()')) // the phone gets the kept round
})
