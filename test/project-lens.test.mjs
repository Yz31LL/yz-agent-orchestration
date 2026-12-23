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
  assert.deepEqual(await lens.latest(), { agent: 'Agent d', text: 'Bash npm test', at: Date.parse('2026-12-23T04:00:00.000Z') })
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
