// Tests for project-lens.mjs: the read-only readers of ONE project (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 1). FACTORY_DATA_DIR points at a fresh temp
// folder BEFORE the imports, so no test touches the real data/ folder. The primary project's data folder is that
// root; a second project lives in <root>/projects/<id>, as project-store.mjs projectDataDir says.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const F = await import('../flows.mjs')
const L = await import('../project-lens.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MAIN = { id: 'main', name: 'Main', primary: true }
const SIDE = { id: 'side', name: 'Side' }
const PROJECTS = [
  { id: 'main', repo: 'C:/Work/Main', sessionCwdMatch: 'main' },
  { id: 'side', repo: 'C:/Work/Main/packages/side', sessionCwdMatch: 'side' },
  { id: 'loose', repo: '', sessionCwdMatch: 'loose-app' },
]
const CLAUDE = path.join(ROOT, 'claude')
const sess = (sessionId, cwd, status = 'idle') => ({ pid: 1, sessionId, cwd, name: `Agent ${sessionId}`, status, startedAt: 0, claudeDir: CLAUDE })

// one real flow, made by the dashboard's own writer, so the default validator is tested against a real file
F.createFlow({ id: 'real-one', title: 'A real flow', agent: 'Agent 1' })
const REAL = fs.readFileSync(path.join(ROOT, 'flows', 'real-one.json'), 'utf8')
const sideDir = path.join(ROOT, 'projects', 'side')
fs.mkdirSync(path.join(sideDir, 'flows'), { recursive: true })

test('a working folder belongs to the project whose repo holds it, the longest first; then to a project with no repo by its match', () => {
  assert.equal(L.ownerOf('c:\\work\\main', PROJECTS), 'main')
  assert.equal(L.ownerOf('C:/Work/Main/.worktrees/x', PROJECTS), 'main')
  assert.equal(L.ownerOf('C:/Work/Main/packages/side/src', PROJECTS), 'side') // the longer repo wins
  assert.equal(L.ownerOf('C:/Work/Mainline', PROJECTS), null) // a name that only starts the same is another folder
  assert.equal(L.ownerOf('D:/code/loose-app/api', PROJECTS), 'loose')
  assert.equal(L.ownerOf('D:/backup/main', PROJECTS), null) // a project WITH a repo never falls back to its match
  assert.equal(L.ownerOf('', PROJECTS), null)
  assert.equal(L.ownerOf(undefined, PROJECTS), null)
})

test('a session file is found in the Claude folder named after its working folder, whatever the case', () => {
  const list = () => ['C--Work-Main', 'c--other']
  assert.equal(L.transcriptPath(sess('abc', 'c:/work/main'), list), path.join(CLAUDE, 'projects', 'C--Work-Main', 'abc.jsonl'))
  assert.equal(L.transcriptPath(sess('abc', 'c:/nowhere'), list), null)
  assert.equal(L.transcriptPath(sess('../x', 'c:/work/main'), list), null) // an id that is not a plain id is never a path
  assert.equal(L.transcriptPath({ sessionId: 'abc', cwd: 'c:/work/main' }, list), null) // no Claude folder known
  assert.equal(L.transcriptPath(sess('abc', 'c:/work/main'), () => { throw new Error('gone') }), null)
})

test('a lens is refused for anything that is not a project with a real id', () => {
  for (const bad of [null, {}, { id: '../x', name: 'X' }, { id: 'UPPER', name: 'X' }]) assert.throws(() => L.lensFor(bad), /needs a project/)
})

test('the primary project is read from the data root and a second one from projects/<id>', () => {
  assert.equal(L.lensFor(MAIN, { root: ROOT }).dataDir, ROOT)
  assert.equal(L.lensFor(SIDE, { root: ROOT }).dataDir, sideDir)
})

test('flows: real files are read; a broken or invalid file is left out and said in one line', () => {
  fs.writeFileSync(path.join(sideDir, 'flows', 'good.json'), REAL.replace('"real-one"', '"good"'))
  fs.writeFileSync(path.join(sideDir, 'flows', 'torn.json'), '{ "id": "torn", ')
  fs.writeFileSync(path.join(sideDir, 'flows', 'empty.json'), '{}')
  fs.writeFileSync(path.join(sideDir, 'flows', 'Not A Slug.json'), REAL)
  fs.writeFileSync(path.join(sideDir, 'flows', 'notes.txt'), 'not a flow')
  const lens = L.lensFor(SIDE, { root: ROOT })
  const { flows, invalid } = lens.flows()
  assert.deepEqual(flows.map(f => f.id), ['good'])
  assert.deepEqual([...invalid].sort(), ['empty', 'torn'])
  assert.deepEqual(lens.problems(), ['2 flow files could not be read and are left out.'])
  assert.equal(L.lensFor(MAIN, { root: ROOT }).flows().flows[0].id, 'real-one')
})

test('one flow is read by id; an id that is not a flow id never becomes a path', () => {
  const lens = L.lensFor(SIDE, { root: ROOT })
  assert.equal(lens.flow('good').id, 'good')
  assert.equal(lens.flow('missing'), null)
  assert.equal(lens.flow('torn'), null)
  for (const bad of ['../../flows/real-one', 'a/b', '', 'UPPER', null, 'x'.repeat(81)]) assert.equal(lens.flow(bad), null)
})

test('a project whose data folder is missing reads as empty and says so', () => {
  const lens = L.lensFor({ id: 'ghost', name: 'Ghost' }, { root: ROOT })
  assert.deepEqual(lens.flows(), { flows: [], invalid: [] })
  assert.deepEqual(lens.spend(), [])
  assert.deepEqual(lens.problems(), ['The data folder of Ghost is missing.'])
  assert.equal(lens.missing(), true)
})

test('a project with a data folder and no flows yet has no problem', () => {
  fs.mkdirSync(path.join(ROOT, 'projects', 'fresh'), { recursive: true })
  const lens = L.lensFor({ id: 'fresh', name: 'Fresh' }, { root: ROOT })
  assert.deepEqual(lens.flows(), { flows: [], invalid: [] })
  assert.deepEqual(lens.problems(), [])
  assert.equal(lens.missing(), false)
})

test('sessions: only those whose working folder belongs to this project', () => {
  const live = [sess('a', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side', 'busy'), sess('c', 'D:/elsewhere')]
  assert.deepEqual(L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS }).sessions().map(s => s.sessionId), ['a'])
  assert.deepEqual(L.lensFor(SIDE, { root: ROOT, live, projects: PROJECTS }).sessions().map(s => s.sessionId), ['b'])
})

test('waits: only the standing waits of this project sessions', () => {
  const live = [sess('a', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side')]
  const entries = {
    a: { kind: 'permission', reason: 'Run npm test?', at: '2026-12-23T04:00:00.000Z', size: 10, transcript: 'a.jsonl' },
    b: { kind: 'question', reason: 'Ship it?', at: '2026-12-23T05:00:00.000Z', size: 10, transcript: 'b.jsonl' },
  }
  const readTail = () => '' // nothing written since the hook ran: the wait stands
  assert.deepEqual(L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, entries, readTail }).waits().map(w => w.sessionId), ['a'])
  assert.deepEqual(L.lensFor(SIDE, { root: ROOT, live, projects: PROJECTS, entries, readTail }).waits().map(w => w.sessionId), ['b'])
  assert.deepEqual(L.lensFor(SIDE, { root: ROOT, live, projects: PROJECTS, entries, readTail: () => null }).waits(), []) // a transcript that cannot be read is no wait
})

test('spend: well-formed lines of this project file only; a torn or hand-made line is skipped', () => {
  fs.writeFileSync(path.join(sideDir, 'spend.jsonl'), [
    JSON.stringify({ at: '2026-12-23T04:00:00.000Z', kind: 'relay', usd: 0.3 }),
    '{ "at": "2026-12-23T04:0',
    JSON.stringify({ at: 'never', kind: 'chat', usd: 1 }),
    JSON.stringify({ at: '2026-12-23T05:00:00.000Z', kind: 'chat', usd: 0 }),
    JSON.stringify({ at: '2026-12-23T06:00:00.000Z', kind: 'chat', usd: '2' }),
    '',
  ].join('\n'))
  assert.deepEqual(L.lensFor(SIDE, { root: ROOT }).spend(), [{ t: Date.parse('2026-12-23T04:00:00.000Z'), usd: 0.3, kind: 'relay' }])
  assert.deepEqual(L.lensFor(MAIN, { root: ROOT }).spend(), []) // the primary has no spend file here
})

test('the last move is the newest change among this project session files; the latest step comes from the newest one', async () => {
  const dir = path.join(CLAUDE, 'projects', 'C--Work-Main')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'a.jsonl'), '{}\n')
  fs.writeFileSync(path.join(dir, 'd.jsonl'), '{}\n')
  fs.utimesSync(path.join(dir, 'a.jsonl'), new Date(1_000_000), new Date(1_000_000))
  fs.utimesSync(path.join(dir, 'd.jsonl'), new Date(2_000_000), new Date(2_000_000))
  const live = [sess('a', 'C:/Work/Main'), sess('d', 'C:/Work/Main'), sess('nofile', 'C:/Work/Main')]
  const asked = []
  const scan = async (file, cwd) => {
    asked.push([path.basename(file), cwd])
    return { feed: { events: [{ kind: 'user', t: '2026-12-23T03:00:00.000Z' }, { kind: 'tool', tool: 'Bash', summary: 'npm test', t: '2026-12-23T04:00:00.000Z' }, { kind: 'text', t: '2026-12-23T04:01:00.000Z' }] } }
  }
  const lens = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan })
  assert.equal(lens.lastMove(), 2_000_000)
  assert.deepEqual(await lens.latest(), { agent: 'Agent d', text: 'Ran: npm test', at: Date.parse('2026-12-23T04:00:00.000Z') })
  assert.deepEqual(asked, [['d.jsonl', 'C:/Work/Main']]) // ONE scan, of the session that moved last
  const quiet = L.lensFor(SIDE, { root: ROOT, live, projects: PROJECTS, scan })
  assert.equal(quiet.lastMove(), null)
  assert.equal(await quiet.latest(), null)
  const broken = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => { throw new Error('unreadable') } })
  assert.equal(await broken.latest(), null) // a scan that fails is no latest step, never a throw
})

test('a long latest step is cut to one line', async () => {
  const dir = path.join(CLAUDE, 'projects', 'C--Work-Main')
  const live = [sess('a', 'C:/Work/Main')]
  const scan = async () => ({ feed: { events: [{ kind: 'tool', tool: 'Bash', command: `echo ${'x'.repeat(300)}\nsecond line`, t: 5 }] } })
  const got = await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan }).latest()
  assert.ok(fs.existsSync(dir))
  assert.equal(got.at, 5)
  assert.ok(got.text.length <= 120)
  assert.ok(!got.text.includes('\n'))
})

test('THE LENS NEVER WRITES: it imports no write function and names none', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'project-lens.mjs'), 'utf8')
  const code = src.split('\n').filter(l => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/*')).join('\n')
  for (const word of ['writeFile', 'appendFile', 'rmSync', 'unlink', 'mkdir', 'rename', 'copyFile', 'truncate', 'createWriteStream', 'writeAtomic', 'writeFlow', 'createFlow', 'writeWait', 'pruneWaits']) {
    assert.ok(!code.includes(word), `project-lens.mjs must not name ${word}`)
  }
  assert.ok(!/from '\.\/atomic-write\.mjs'/.test(code))
  const fsImport = /import \{([^}]*)\} from 'node:fs'/.exec(code)
  assert.deepEqual(fsImport[1].split(',').map(s => s.trim()).sort(), ['readFileSync', 'readdirSync', 'statSync'])
  const flowsImport = /import \{([^}]*)\} from '\.\/flows\.mjs'/.exec(code)
  assert.deepEqual(flowsImport[1].split(',').map(s => s.trim()), ['validateFlow'])
})

// ═══ Part 2: one agent's steps, and the raw line behind a step (spec section 4) ═══

const { phoneStep } = await import('../lens-steps.mjs')
const FEED = {
  seq: 4,
  events: [
    { seq: 1, upd: 1, kind: 'user', t: '2026-12-23T03:00:00.000Z', text: 'Fix it' },
    { seq: 2, upd: 4, kind: 'tool', tool: 'Bash', command: 'npm test', t: '2026-12-23T03:01:00.000Z', result: 'RESULT-TEXT\nmore', doneAt: '2026-12-23T03:02:00.000Z' },
    { seq: 3, upd: 3, kind: 'text', t: '2026-12-23T03:03:00.000Z', text: 'All green' },
  ],
}
const mainDir = path.join(CLAUDE, 'projects', 'C--Work-Main')

test('agents: each live session of the project with its latest action and whether it waits on you', async () => {
  fs.mkdirSync(mainDir, { recursive: true })
  fs.writeFileSync(path.join(mainDir, 'a.jsonl'), '{}\n')
  const live = [sess('a', 'C:/Work/Main', 'busy'), sess('nofile', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side')]
  const entries = { nofile: { kind: 'question', reason: 'Ship it?', at: '2026-12-23T05:00:00.000Z', size: 10, transcript: 'x.jsonl' } }
  const got = await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, entries, readTail: () => '', scan: async () => ({ feed: FEED }) }).agents()
  assert.deepEqual(got, [
    { sessionId: 'a', name: 'Agent a', status: 'busy', startedAt: 0, waiting: false, latest: { text: 'Ran: npm test', at: Date.parse('2026-12-23T03:01:00.000Z') } },
    { sessionId: 'nofile', name: 'Agent nofile', status: 'idle', startedAt: 0, waiting: true, latest: null },
  ])
  const broken = await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => { throw new Error('unreadable') } }).agents()
  assert.equal(broken[0].latest, null) // a scan that fails is no latest step, never a throw
})

test('steps: a session that has ended is called by the name its file holds, else Ended session; a live one keeps its own', async () => {
  const live = [sess('a', 'C:/Work/Main')]
  const scan = async file => ({ feed: FEED, feedFrom: 0, named: { 'old.jsonl': 'Master', 'a.jsonl': 'A NAME IN THE FILE' }[path.basename(file)] })
  const ended = async id => (['old', 'bare'].includes(id) ? path.join(mainDir, `${id}.jsonl`) : null)
  const lens = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan, ended, title: s => s.named })
  assert.deepEqual((await lens.steps('old')).session, { sessionId: 'old', name: 'Master', ended: true })
  assert.deepEqual((await lens.steps('bare')).session, { sessionId: 'bare', name: 'Ended session', ended: true }) // its file holds none
  assert.deepEqual((await lens.steps('a')).session, { sessionId: 'a', name: 'Agent a', ended: false }) // a live session is named by the registry
  // a reader that throws, or answers something that is not text, is no name; and with no reader handed in there is none
  const throws = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan, ended, title: () => { throw new Error('x') } })
  assert.equal((await throws.steps('old')).session.name, 'Ended session')
  const odd = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan, ended, title: () => ({ not: 'text' }) })
  assert.equal((await odd.steps('old')).session.name, 'Ended session')
  assert.equal((await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan, ended }).steps('old')).session.name, 'Ended session')
  // a scan that cannot be read has no name either, and the answer is still the unread one
  const blind = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => null, ended, title: s => s.named })
  assert.deepEqual([(await blind.steps('old')).session.name, (await blind.steps('old')).unread], ['Ended session', true])
})

test('steps: a live session of this project is read; one of another project, a bad id and an unknown id find nothing', async () => {
  const live = [sess('a', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side')]
  const asked = []
  const scan = async (file, cwd) => {
    asked.push([path.basename(file), cwd])
    return { feed: FEED, feedFrom: 0 }
  }
  const ended = async id => (id === 'old' || id === 'b' ? path.join(mainDir, `${id}.jsonl`) : null)
  const lens = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan, ended })
  const got = await lens.steps('a')
  assert.deepEqual(got.session, { sessionId: 'a', name: 'Agent a', ended: false })
  assert.equal(got.unread, false)
  assert.deepEqual(got.steps.map(s => [s.seq, s.kind]), [[1, 'asked'], [2, 'action'], [3, 'said']])
  assert.equal(got.steps[1].result, 'RESULT-TEXT')
  assert.deepEqual([got.cursor, got.cutOff, got.more, got.earliest], [4, false, false, 1])
  assert.deepEqual((await lens.steps('a', { since: 3 })).steps.map(s => s.seq), [2]) // the action whose result came after the cursor
  assert.deepEqual((await lens.steps('a', { before: 3 })).steps.map(s => s.seq), [1, 2])
  assert.equal(await lens.steps('b'), null) // a LIVE session of another project, even where the ended lookup would find a file
  assert.equal(await lens.steps('../a'), null)
  assert.equal(await lens.steps('nobody'), null)
  assert.equal(await lens.steps(7), null)
  const old = await lens.steps('old')
  assert.deepEqual(old.session, { sessionId: 'old', name: 'Ended session', ended: true })
  assert.deepEqual(asked[0], ['a.jsonl', 'C:/Work/Main'])
  assert.deepEqual(asked.at(-1), ['old.jsonl', '']) // an ended session is scanned with the project repo; MAIN has none here
  const withRepo = L.lensFor({ ...MAIN, repo: 'C:/Work/Main' }, { root: ROOT, live, projects: PROJECTS, scan, ended })
  await withRepo.steps('old')
  assert.deepEqual(asked.at(-1), ['old.jsonl', 'C:/Work/Main'])
  const throwing = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan, ended: async () => { throw new Error('x') } })
  assert.equal(await throwing.steps('old'), null)
})

test('steps: the phone form carries no result; a scan that answers nothing is unread; a feed that starts late is cut off', async () => {
  const live = [sess('a', 'C:/Work/Main')]
  const lens = scan => L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan })
  const phone = await lens(async () => ({ feed: FEED })).steps('a', { make: phoneStep })
  assert.ok(!JSON.stringify(phone).includes('RESULT-TEXT'), 'no result text in the phone form')
  assert.equal(phone.steps[1].label, 'Ran: npm test')
  const none = await lens(async () => null).steps('a')
  assert.deepEqual(none, { session: { sessionId: 'a', name: 'Agent a', ended: false }, unread: true, steps: [], earliest: null, more: false, first: null, cursor: 0, cutOff: false })
  assert.equal((await lens(async () => { throw new Error('x') }).steps('a')).unread, true)
  assert.equal((await lens(async () => ({ feed: FEED, feedFrom: 4096 })).steps('a')).cutOff, true)
  assert.equal((await lens(async () => ({ feed: { seq: 9, events: [{ seq: 7, upd: 7, kind: 'text', text: 'late' }] }, feedFrom: 0 })).steps('a')).cutOff, true)
})

test('rawLine: the bytes the feed remembers for a step, read from the session file; gone when they are no longer a line', async () => {
  const one = JSON.stringify({ type: 'assistant', n: 1 })
  const two = JSON.stringify({ type: 'user', n: 2 })
  fs.writeFileSync(path.join(mainDir, 'a.jsonl'), `${one}\n${two}\n`)
  const live = [sess('a', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side')]
  const where = (scan, seq) => (seq === 2 ? { call: { pos: 0, len: one.length }, result: { pos: one.length + 1, len: two.length } } : seq === 3 ? { call: { pos: 3, len: 5 }, result: null } : null)
  const lens = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => ({ feed: FEED }), where })
  assert.deepEqual(await lens.rawLine('a', 2), { gone: false, call: { text: one, cut: false, size: one.length }, result: { text: two, cut: false, size: two.length } })
  assert.deepEqual(await lens.rawLine('a', 3), { gone: true }) // bytes that are not one whole line
  assert.deepEqual(await lens.rawLine('a', 1), { gone: true }) // a step the feed no longer places
  assert.equal(await lens.rawLine('b', 2), null) // another project's session
  assert.equal(await lens.rawLine('a', 0), null)
  assert.equal(await lens.rawLine('a', '2'), null)
  assert.deepEqual(await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => null, where }).rawLine('a', 2), { gone: true })
  assert.deepEqual(await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => { throw new Error('x') }, where }).rawLine('a', 2), { gone: true })
  // with no `where` handed in, nothing is placed: the default never guesses a position
  assert.deepEqual(await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => ({ feed: FEED }) }).rawLine('a', 2), { gone: true })
})

// ⚠️ A step number means a line only under the scan it was numbered by. The steps answer names that scan (scanId,
// read with the handed-in reader, never from the object), and a raw read that names another scan is gone BEFORE
// any line is read: the same number may now be another step's line.
test('steps name their scan; rawLine under a scan that is not the current one is gone without reading a line', async () => {
  const live = [sess('a', 'C:/Work/Main')]
  const scanned = { feed: FEED, feedFrom: 0, tag: 7 }
  const scanId = got => got?.tag ?? null
  const reads = []
  const readRaw = (file, at) => (reads.push(at), { text: 'LINE', cut: false, size: 4 })
  const where = (scan, seq) => (seq === 2 ? { call: { pos: 0, len: 4 }, result: null } : null)
  const lens = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => scanned, where, scanId, readRaw })
  assert.equal((await lens.steps('a')).scanId, 7)
  assert.equal((await lens.steps('a', { since: 1 })).scanId, 7)
  const asked = []
  assert.deepEqual(await lens.rawLine('a', 2, { current: id => (asked.push(id), id === 6) }), { gone: true })
  assert.deepEqual(asked, [7])
  assert.deepEqual(reads, []) // not one byte of the session file was read
  assert.deepEqual(await lens.rawLine('a', 2, { current: id => id === 7 }), { gone: false, call: { text: 'LINE', cut: false, size: 4 }, result: null })
  assert.deepEqual(await lens.rawLine('a', 2), { gone: false, call: { text: 'LINE', cut: false, size: 4 }, result: null }) // no epoch asked: as before
  assert.equal(reads.length, 2)
  // with no scanId handed in, no scan is named, so a raw read that names one is never taken for the current one
  const bare = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => scanned, where, readRaw })
  assert.equal((await bare.steps('a')).scanId, null)
  assert.deepEqual(await bare.rawLine('a', 2, { current: id => id === 7 }), { gone: true })
})

test('THE LENS STILL NEVER WRITES: byte reading is in lens-raw.mjs, and the lens imports only its readLine', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'project-lens.mjs'), 'utf8')
  assert.match(src, /import \{ readLine \} from '\.\/lens-raw\.mjs'/)
  assert.doesNotMatch(src, /openSync|readSync|createReadStream/)
})
