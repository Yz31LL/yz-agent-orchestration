// Tests for lens-zoom-routes.mjs: one project read only, level by level (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 5). The lens is a fake here (it has its
// own tests), so a route is a pure function of the world and of what the lens answers.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-zoom-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const Z = await import('../lens-zoom-routes.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NOW = new Date(2026, 11, 23, 12).getTime()
const PROJECTS = [
  { id: 'main', name: 'Main', primary: true, repo: 'C:/Work/Main', sessionCwdMatch: 'main', match: 'main', watched: true },
  { id: 'side', name: 'Side <2>', repo: 'C:/Work/Side', sessionCwdMatch: 'side', match: 'side', watched: false },
]
const SESSIONS = [{ sessionId: 'a', cwd: 'C:/Work/Main', name: 'Agent a' }]
const FLOW = { id: 'f1', title: 'Flow one', agent: 'Agent a', status: 'open', createdAt: new Date(NOW - 5000).toISOString(), updatedAt: new Date(NOW - 1000).toISOString(), nodes: [] }

function fakeLens(seen = []) {
  return (project, deps) => {
    seen.push({ id: project.id, deps })
    if (project.id === 'side' && deps.entries?.explode) throw new Error('unreadable')
    return {
      project,
      missing: () => project.id === 'side',
      flows: () => ({ flows: [FLOW], invalid: ['torn'] }),
      flow: id => (id === 'f1' ? FLOW : null),
      sessions: () => SESSIONS,
      agents: async () => [{ sessionId: 'a', name: 'Agent a', status: 'busy', startedAt: 0, waiting: false, latest: null }],
      steps: async (sessionId, opts) => (sessionId === 'a' ? { session: { sessionId, name: 'Agent a', ended: false }, unread: false, steps: [{ seq: 1, kind: 'said', text: 'hi' }], earliest: 1, more: false, first: 1, reset: false, cursor: 1, cutOff: false, scanId: 5, opts } : null),
      // like the real lens: a raw read whose numbers are not this scan's (scan 5 here) is gone before a line is read
      rawLine: async (sessionId, seq, { current } = {}) => {
        if (sessionId !== 'a') return null
        if (current && !current(5)) return { gone: true }
        seen.push({ line: seq })
        return seq === 2 ? { gone: false, call: { text: '{"a":1}', cut: false, size: 7 }, result: null } : { gone: true }
      },
    }
  }
}
const world = () => ({ projects: PROJECTS, sessions: SESSIONS, orchestrations: [] })
const make = (extra = {}) => Z.makeLensZoomRoute({ world, lens: fakeLens(), port: 4317, waitEntries: () => ({}), now: () => NOW, boot: 'b00t', ...extra })

async function call(route, target, opts = {}) {
  const { method = 'GET' } = opts
  // ⚠️ not a destructuring default: that would turn an explicit `host: undefined` (no Host header) into localhost
  const host = 'host' in opts ? opts.host : 'localhost:4317'
  const out = { code: 0, head: {}, body: undefined }
  const res = { writeHead: (code, head) => { out.code = code; out.head = head }, end: body => { out.body = body } }
  const handled = await route.handle({ method, headers: { host } }, res, new URL(target, 'http://localhost'))
  return handled ? { ...out, json: out.body ? JSON.parse(out.body) : null } : null
}

test('only /api/lens/ is ours; an address under it that is no route is 404', async () => {
  const route = make()
  assert.equal(await call(route, '/api/all-projects'), null)
  assert.equal(await call(route, '/api/lensx/main/flows'), null)
  for (const p of ['/api/lens/main', '/api/lens/main/', '/api/lens/main/secrets', '/api/lens/main/flows/x', '/api/lens//flows']) {
    assert.equal((await call(route, p)).code, 404, p)
  }
})

test('READ ONLY: GET and HEAD are answered, anything else is 405', async () => {
  const route = make()
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const no = await call(route, '/api/lens/main/flows', { method })
    assert.equal(no.code, 405, method)
    assert.equal(no.head.allow, 'GET, HEAD')
  }
  const head = await call(route, '/api/lens/main/flows', { method: 'HEAD' })
  assert.equal(head.code, 200)
  assert.equal(head.body, undefined)
  assert.equal((await call(route, '/api/lens/main/flows')).head['cache-control'], 'no-store')
})

test('a project is named by its id and must be in the list', async () => {
  const seen = []
  const route = make({ lens: fakeLens(seen) })
  for (const p of ['/api/lens/nobody/flows', '/api/lens/Main/flows', '/api/lens/..%2Fmain/flows', '/api/lens/%E0%A4%A/flows', '/api/lens/main%00/agents']) {
    const got = await call(route, p)
    assert.equal(got.code, 404, p)
    assert.deepEqual(got.json, { error: 'This project is no longer in the list.', what: 'project' }, p)
  }
  assert.deepEqual(seen, []) // no lens was ever built for an id that is not a project
})

test('flows: the project and its list, with how many files were left out', async () => {
  const got = await call(make(), '/api/lens/side/flows')
  assert.equal(got.code, 200)
  assert.deepEqual(got.json.project, { id: 'side', name: 'Side <2>', watched: false, missing: true })
  assert.deepEqual(got.json.open.map(f => f.id), ['f1'])
  assert.deepEqual([got.json.done, got.json.left, got.json.invalid], [[], 0, 1])
})

test('flow: one flow by id; an id the project does not have is Not found in this project', async () => {
  const route = make()
  const got = await call(route, '/api/lens/main/flow?id=f1')
  assert.equal(got.code, 200)
  assert.equal(got.json.flow.title, 'Flow one')
  assert.equal(got.json.flow.agentSession, 'a') // the live session named as the flow agent
  for (const p of ['/api/lens/main/flow?id=nope', '/api/lens/main/flow', '/api/lens/main/flow?id=../f1']) {
    const no = await call(route, p)
    assert.equal(no.code, 404, p)
    assert.deepEqual(no.json, { error: 'Not found in this project.', what: 'item', project: { id: 'main', name: 'Main', watched: true, missing: false } }, p)
  }
})

test('agents: the live sessions of the project', async () => {
  const got = await call(make(), '/api/lens/main/agents')
  assert.equal(got.code, 200)
  assert.deepEqual(got.json.agents.map(a => [a.sessionId, a.status]), [['a', 'busy']])
})

test('steps: one page of a session; since and before are whole numbers or nothing', async () => {
  const route = make()
  const got = await call(route, '/api/lens/main/steps?session=a&since=12&before=40')
  assert.equal(got.code, 200)
  assert.deepEqual([got.json.found, got.json.cursor, got.json.steps.length], [true, 1, 1])
  assert.deepEqual(got.json.opts, { since: 12, before: 40 })
  assert.deepEqual((await call(route, '/api/lens/main/steps?session=a&since=x&before=-3')).json.opts, { since: 0, before: 0 })
  assert.deepEqual((await call(route, '/api/lens/main/steps?session=a&since=1.5')).json.opts, { since: 0, before: 0 })
  for (const p of ['/api/lens/main/steps?session=zzz', '/api/lens/main/steps']) {
    const no = await call(route, p)
    assert.equal(no.code, 404, p)
    assert.equal(no.json.what, 'item', p)
  }
})

test('raw: the line behind a step; gone is 410; another session is 404', async () => {
  const route = make()
  const got = await call(route, '/api/lens/main/raw?session=a&seq=2')
  assert.equal(got.code, 200)
  assert.deepEqual(got.json, { project: { id: 'main', name: 'Main', watched: true, missing: false }, call: { text: '{"a":1}', cut: false, size: 7 }, result: null })
  const gone = await call(route, '/api/lens/main/raw?session=a&seq=9')
  assert.equal(gone.code, 410)
  assert.deepEqual([gone.json.error, gone.json.what], ['This step can no longer be read.', 'step'])
  assert.equal((await call(route, '/api/lens/main/raw?session=other&seq=2')).code, 404)
})

test('RAW LINES NEVER LEAVE THIS MACHINE: a Host that is not this PC is refused before any lens is built', async () => {
  const seen = []
  const route = make({ lens: fakeLens(seen) })
  for (const host of ['100.68.108.24:4318', 'evil.example:4317', 'localhost:9999', '', undefined]) {
    const no = await call(route, '/api/lens/main/raw?session=a&seq=2', { host })
    assert.equal(no.code, 403, String(host))
    assert.deepEqual(no.json, { error: 'Raw lines are read on this PC only.' })
  }
  assert.deepEqual(seen, [])
  assert.equal((await call(route, '/api/lens/main/raw?session=a&seq=2', { host: '127.0.0.1:4317' })).code, 200)
})

test('the lens of a read is handed the world, ONE scan function for the whole read, where, and an ended lookup bound to its project', async () => {
  const seen = []
  let scanners = 0
  const scan = async () => null
  const where = () => null
  const endedFor = []
  const route = make({ lens: fakeLens(seen), scanner: async () => (scanners++, scan), where, ended: async (p, id) => (endedFor.push([p.id, id]), null) })
  await call(route, '/api/lens/side/agents')
  assert.equal(scanners, 1)
  const { deps } = seen[0]
  assert.equal(deps.scan, scan)
  assert.equal(deps.where, where)
  assert.deepEqual([deps.live, deps.projects], [SESSIONS, PROJECTS])
  await deps.ended('gone-session')
  assert.deepEqual(endedFor, [['side', 'gone-session']])
})

test('a project that cannot be read is a 500 in plain words, never a throw, and the reason is logged on the PC', async () => {
  const logged = []
  const route = make({ waitEntries: () => ({ explode: true }), logError: (...a) => logged.push(a) })
  const got = await call(route, '/api/lens/side/flows')
  assert.equal(got.code, 500)
  assert.deepEqual(got.json, { error: 'This project could not be read.' })
  assert.equal(logged.length, 1) // ⚠️ without it, a throw in a lens is invisible: the page says only that the dashboard is not answering
  assert.match(String(logged[0][0]), /side/)
  assert.ok(logged[0].some(x => x instanceof Error && x.message === 'unreadable'))
  assert.ok(!JSON.stringify(got.json).includes('unreadable'), 'the reason stays on the PC')
  assert.equal((await call(route, '/api/lens/main/flows')).code, 200) // the other project carries on
  assert.equal(logged.length, 1)
})

test('the same reads as functions, for the phone: a project that is not in the list is null, and steps take a maker', async () => {
  const route = make()
  assert.equal(await route.flows('nobody'), null)
  assert.equal(await route.agents(7), null)
  const make1 = e => e
  assert.equal((await route.steps('main', 'a', { since: '5', make: make1 })).opts.make, make1)
  assert.deepEqual((await route.steps('main', 'a', { since: '5' })).opts, { since: 5, before: 0 })
  assert.equal((await route.steps('main', 'zzz')).found, false)
  assert.equal((await route.flow('main', 'nope')).flow, null)
})

test('the server builds the route with the real worktree names and answers it before the factory routes', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'server.mjs'), 'utf8')
  assert.match(src, /import \{ makeLensZoomRoute \} from '\.\/lens-zoom-routes\.mjs'/)
  const built = src.slice(src.indexOf('const lensZoomRoute = makeLensZoomRoute('), src.indexOf('/** Predict and warn'))
  assert.match(built, /world: lensWorld/)
  assert.match(built, /where: lineOf/)
  assert.match(built, /scanId: scanIdOf/) // the epoch names the real scan
  assert.match(built, /title: titleOf/) // an ended session is called by the name in its own file
  assert.match(built, /ready: \(\) => sessionsReady/) // no read before the first look at the live sessions
  assert.match(built, /scanner: async \(\) => scanWith\(new Set\(\(await listWorktrees\(\)\)\.map\(w => path\.basename\(w\.path\)\)\), scanTranscript\)/)
  assert.doesNotMatch(built, /new Set\(\)/) // never an empty set handed to the shared scan
  assert.match(built, /ended: \(p, sessionId\) => \(p\.match \? sessionFile\(\{ claudeDirs: CLAUDE_DIRS, match: p\.match, sessionId \}\) : null\)/)
  const answer = src.indexOf('if (await lensZoomRoute.handle(req, res, url)) return')
  assert.ok(answer > src.indexOf('if (await allProjectsRoute.handle(req, res, url)) return'))
  assert.ok(answer < src.indexOf('if (FACTORY_PREFIXES.some('))
})

// ═══ the epoch: whether the step numbers a page holds are still the server's ═══

test('steps carry an epoch: the boot of this server and the scan that numbered them; reset is passed on', async () => {
  const route = make()
  const got = await call(route, '/api/lens/main/steps?session=a&since=3')
  assert.equal(got.json.epoch, 'b00t.5')
  assert.equal(got.json.reset, false)
  assert.ok(!('scanId' in got.json), 'the scan id is folded into the epoch, not sent beside it')
  assert.equal((await route.steps('main', 'a')).epoch, 'b00t.5') // the phone's read carries it too
  assert.equal((await make({ boot: 'other' }).steps('main', 'a')).epoch, 'other.5') // a restarted server: another epoch
  const unread = make({ lens: (p, d) => ({ ...fakeLens()(p, d), steps: async () => ({ session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: true, steps: [], earliest: null, more: false, first: null, cursor: 0, cutOff: false }) }) })
  assert.equal((await unread.steps('main', 'a')).epoch, null) // no scan, no numbering
  // without a boot handed in, the server makes one at start: a short plain string, the same for every read
  const real = Z.makeLensZoomRoute({ world, lens: fakeLens(), port: 4317, waitEntries: () => ({}), now: () => NOW })
  const e1 = (await real.steps('main', 'a')).epoch
  assert.match(e1, /^[A-Za-z0-9]{6,32}\.5$/)
  assert.equal((await real.steps('main', 'a')).epoch, e1)
})

test('raw with an epoch: a stale one is 410 before any line is read; the current one, or none, reads the line', async () => {
  const seen = []
  const route = make({ lens: fakeLens(seen) })
  const lines = () => seen.filter(x => 'line' in x)
  for (const epoch of ['b00t.4', 'old.5', 'b00t.5x', '']) {
    const gone = await call(route, `/api/lens/main/raw?session=a&seq=2&epoch=${encodeURIComponent(epoch)}`)
    assert.equal(gone.code, 410, epoch)
    assert.deepEqual(gone.json, { error: 'This step can no longer be read.', what: 'step', project: { id: 'main', name: 'Main', watched: true, missing: false } }, epoch)
  }
  assert.deepEqual(lines(), []) // not one line was read for a stale epoch
  assert.equal((await call(route, '/api/lens/main/raw?session=a&seq=2&epoch=b00t.5')).code, 200)
  assert.equal((await call(route, '/api/lens/main/raw?session=a&seq=2')).code, 200) // no epoch: as before
  assert.deepEqual(lines(), [{ line: 2 }, { line: 2 }])
  // ⚠️ the Host is still the first thing the raw route checks, epoch or not
  const before = seen.length
  assert.equal((await call(route, '/api/lens/main/raw?session=a&seq=2&epoch=b00t.4', { host: 'evil.example:4317' })).code, 403)
  assert.equal(seen.length, before)
})

test('only the reads that look at a session list the worktrees: flows and one flow never call the scanner', async () => {
  let scanners = 0
  const route = make({ scanner: async () => (scanners++, async () => null) })
  await call(route, '/api/lens/main/flows')
  await call(route, '/api/lens/main/flow?id=f1')
  await route.flows('main')
  await route.flow('main', 'f1')
  assert.equal(scanners, 0)
  await call(route, '/api/lens/main/agents')
  await call(route, '/api/lens/main/steps?session=a')
  await call(route, '/api/lens/main/raw?session=a&seq=2')
  assert.equal(scanners, 3) // one each
})

// ═══ the seconds after a start (seen: a project page said No agent online, an open steps page said session ended) ═══

test('every read waits for the first look at the live sessions, so a start never answers as if nobody were online', async () => {
  let go
  const ready = new Promise(r => { go = r })
  let worlds = 0
  const route = make({ ready: () => ready, world: () => (worlds++, world()) })
  const reads = [call(route, '/api/lens/main/agents'), call(route, '/api/lens/main/steps?session=a'), call(route, '/api/lens/main/flows'), route.agents('main'), route.steps('main', 'a')]
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r))
  assert.equal(worlds, 0) // nothing was read while the sessions were not known
  go()
  const [agents, steps, flows, plainAgents, plainSteps] = await Promise.all(reads)
  assert.deepEqual([agents.code, steps.code, flows.code], [200, 200, 200])
  assert.equal(plainAgents.agents.length, 1) // the phone's reads are the same functions, so they wait too
  assert.equal(plainSteps.found, true)
  assert.equal(worlds, 5)
})

test('the wait never breaks a read, and never comes before the refusals', async () => {
  const failing = make({ ready: async () => { throw new Error('x') } })
  assert.equal((await call(failing, '/api/lens/main/flows')).code, 200) // a first look that failed is still a first look
  assert.equal((await call(make(), '/api/lens/main/flows')).code, 200) // no ready handed in: no wait
  const held = make({ ready: () => new Promise(() => {}) }) // never ready
  assert.equal((await call(held, '/api/lens/main/raw?session=a&seq=2', { host: 'evil.example' })).code, 403) // a raw line for another Host is refused at once
  assert.equal((await call(held, '/api/lens/main/agents', { method: 'POST' })).code, 405)
  assert.equal((await call(held, '/api/lens/main/nothing')).code, 404)
})
