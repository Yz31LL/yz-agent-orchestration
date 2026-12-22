// Tests for solo-watch.mjs: the wiring of solo walkthroughs. The live word (the same rule as the Agents diagram),
// the file that keeps how far each session was read, the landed check, and one pass of the watcher against a real
// flow store in a temp folder. FACTORY_DATA_DIR points at that folder BEFORE flows.mjs is imported.
// Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md, section 4.

import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-watch-test-'))
const F = await import('../flows.mjs')
const T = await import('../trash.mjs')
const { useTicketPrefixes } = await import('../transcripts.mjs')
const W = await import('../solo-watch.mjs')
useTicketPrefixes(['FLIN'])
after(() => fs.rmSync(F.DATA_DIR, { recursive: true, force: true }))

const T0 = Date.UTC(2026, 11, 22, 1, 0, 0)
const at = sec => new Date(T0 + sec * 1000).toISOString()
const NOW = T0 + 3600_000
const READ = path.join(F.DATA_DIR, 'solo-read.json')

beforeEach(() => {
  fs.rmSync(F.FLOWS_DIR, { recursive: true, force: true })
  fs.rmSync(T.TRASH_DIR, { recursive: true, force: true })
  fs.rmSync(READ, { force: true })
})

// ═══ the live word ═══

test('the live word is waiting first, then working or quiet, else idle', () => {
  const fresh = new Date(NOW - 60_000).toISOString()
  const stale = new Date(NOW - W.QUIET_MS).toISOString()
  assert.equal(W.liveWord({ status: 'busy', working: true, transcriptAt: fresh, waiting: true }, NOW), 'waiting')
  assert.equal(W.liveWord({ status: 'waiting', working: false, transcriptAt: fresh, waiting: false }, NOW), 'waiting')
  assert.equal(W.liveWord({ status: 'busy', working: true, transcriptAt: fresh, waiting: false }, NOW), 'working')
  assert.equal(W.liveWord({ status: 'busy', working: true, transcriptAt: stale, waiting: false }, NOW), 'quiet')
  assert.equal(W.liveWord({ status: 'busy', working: true, transcriptAt: null, waiting: false }, NOW), 'working')
  assert.equal(W.liveWord({ status: 'idle', working: false, transcriptAt: stale, waiting: false }, NOW), 'idle')
})

test('the live word follows the same rule as the Agents diagram, case by case', () => {
  const ctx = vm.createContext({ window: {} })
  vm.runInContext(fs.readFileSync(path.join(HERE, '..', 'public', 'pipeline-live.js'), 'utf8'), ctx)
  const P = ctx.window.PipelineLive
  assert.equal(W.QUIET_MS, P.QUIET_MS)
  for (const waiting of [false, true]) {
    for (const status of ['busy', 'idle', 'waiting']) {
      for (const working of [false, true]) {
        for (const age of [null, 60_000, W.QUIET_MS - 1, W.QUIET_MS, W.QUIET_MS + 60_000]) {
          const transcriptAt = age == null ? null : new Date(NOW - age).toISOString()
          const page = P.state({ waitingOnYou: waiting ? { reason: 'x' } : null, status, state: working ? 'active' : 'idle', transcriptAt }, { now: NOW })
          assert.equal(W.liveWord({ status, working, transcriptAt, waiting }, NOW), page, JSON.stringify({ waiting, status, working, age }))
        }
      }
    }
  }
})

// ═══ the read points ═══

test('a read point only moves forward, to the newest time any flow read that session to', () => {
  const points = new Map([['s-1', at(100)]])
  const flows = [{ solo: { sessions: { 's-1': { readTo: at(50) }, 's-2': { readTo: at(70) } } } }, { solo: { sessions: { 's-2': { readTo: at(90) } } } }]
  assert.equal(W.bumpReadPoints(points, flows), true)
  assert.deepEqual([...points], [['s-1', at(100)], ['s-2', at(90)]])
  assert.equal(W.bumpReadPoints(points, flows), false)
})

test('a read point older than two days is dropped: nothing that old can start a flow', () => {
  const points = new Map([['old', new Date(NOW - 2 * 86_400_000 - 1000).toISOString()], ['new', at(0)]])
  assert.equal(W.pruneReadPoints(points, NOW), true)
  assert.deepEqual([...points.keys()], ['new'])
  assert.equal(W.pruneReadPoints(points, NOW), false)
})

test('read points are saved and read back; a missing or broken file is no points, and a bad entry is left out', () => {
  assert.equal(W.loadReadPoints(READ).size, 0)
  W.saveReadPoints(new Map([['s-1', at(1)]]), READ)
  assert.deepEqual([...W.loadReadPoints(READ)], [['s-1', at(1)]])
  fs.writeFileSync(READ, '{ not json')
  assert.equal(W.loadReadPoints(READ).size, 0)
  fs.writeFileSync(READ, JSON.stringify({ 's-1': 5, 's-2': 'soon', 's-3': at(2) }))
  assert.deepEqual([...W.loadReadPoints(READ)], [['s-3', at(2)]])
})

// ═══ landed ═══

test('the last commit of a walkthrough is the newest one a commit step that went through holds', () => {
  const step = (commits, extra = {}) => ({ id: 'n', type: 'step', title: 'Committed', solo: { kind: 'commit', commits, ...extra } })
  assert.equal(W.lastCommit({ nodes: [step(['aaa1111']), { id: 'e', type: 'step', title: 'Edited 1 file', solo: { kind: 'edit', files: ['a.js'] } }, step(['bbb2222', 'ccc3333'])] }), 'ccc3333')
  assert.equal(W.lastCommit({ nodes: [step(['aaa1111']), step([], { failed: true })] }), 'aaa1111')
  assert.equal(W.lastCommit({ nodes: [] }), '')
})

test('a task has landed when the commit the walkthrough last saw is the tip of a branch that reached a level', () => {
  const fact = (sha, reached) => ({ newest: { name: 'fix/flin-1', sha, at: at(10) }, reached })
  assert.equal(W.hasLanded(fact('abc1234def0', { followup: false, dev: true, stage: false }), 'abc1234'), true)
  assert.equal(W.hasLanded(fact('abc1234def0', { followup: false, dev: false, stage: false }), 'abc1234'), false) // not merged yet
  assert.equal(W.hasLanded(fact('9999999aaa0', { followup: true, dev: true, stage: false }), 'abc1234'), false) // a branch just cut from dev: its tip is not this work
  assert.equal(W.hasLanded(fact('abc1234def0', { followup: false, dev: true, stage: false }), ''), false)
  assert.equal(W.hasLanded(fact('abc1234def0', { followup: false, dev: true, stage: false }), 'abc'), false) // too short to tell one commit from another
  assert.equal(W.hasLanded({ newest: undefined, reached: null }, 'abc1234'), false)
  assert.equal(W.hasLanded(undefined, 'abc1234'), false)
})

// ═══ one pass ═══

const CONFIG = { coordinator: 'Master', codingAgents: { 'Agent 1': 'Agent 1' } }
const ev = {
  user: (sec, text) => ({ kind: 'user', t: at(sec), text }),
  say: (sec, text) => ({ kind: 'text', t: at(sec), text }),
  edit: (sec, file) => ({ kind: 'tool', tool: 'Edit', t: at(sec), doneAt: at(sec), file, edits: [{}] }),
  commit: (sec, sha) => ({ kind: 'tool', tool: 'Bash', t: at(sec), doneAt: at(sec), command: 'git commit -m fix', result: `[fix/flin-1 ${sha}] Fix the check`, isError: false }),
}
const WORK = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.say(3403, 'Fixed the check.')]
const STILL = new Date(NOW - 10 * 60_000).toISOString() // a transcript nobody wrote to for ten minutes
const rec = (sessionId, extra = {}) => ({ sessionId, name: 'side quest', status: 'busy', cwd: 'c:/repo', entrypoint: 'claude-vscode', ...extra })

/**
 * A watch over these sessions. `feeds` maps a session id to its events (the transcript was written a second ago), to
 * `{ events, mtime }`, or to an Error to throw; a session with no entry has no transcript yet.
 */
function watch({ sessions = [], feeds = {}, ...extra } = {}) {
  const logs = []
  const w = W.makeSoloWatch({
    sessions: typeof sessions === 'function' ? sessions : async () => sessions,
    scan: async s => {
      const f = feeds[s.sessionId]
      if (f instanceof Error) throw f
      if (!f) return null
      return Array.isArray(f) ? { feed: { events: f }, mtime: new Date(NOW - 1000).toISOString() } : { feed: { events: f.events }, mtime: f.mtime }
    },
    config: () => CONFIG,
    now: () => NOW,
    log: line => logs.push(line),
    readFile: READ,
    facts: async () => new Map(),
    git: async () => ({ ok: false, out: '', err: '' }),
    ...extra,
  })
  return { ...w, logs }
}
const solo = () => F.listFlows({ solo: true, archived: 'any' }).flows

test('a solo session work becomes a stored solo flow that only a caller asking for solo flows sees', async () => {
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK } })
  assert.equal(await w.tick(), 'done')
  const [f] = solo()
  assert.equal(f.id, 'solo-flin-1')
  assert.equal(f.title, 'FLIN-1')
  assert.equal(f.agent, 'side quest')
  assert.equal(f.status, 'open')
  assert.equal(f.solo.live, 'working')
  assert.deepEqual(f.nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file'])
  assert.deepEqual(F.listFlows().flows, [])
  assert.deepEqual(w.logs, [])
})

test('the walkthrough takes the ticket title a source knows', async () => {
  await watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK }, tickets: () => ({ 'FLIN-1': { title: 'Retire the race search secrets' } }) }).tick()
  assert.equal(solo()[0].title, 'Retire the race search secrets')
})

test('a pass with nothing new writes no file, so updatedAt only moves on a real change', async () => {
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK } })
  await w.tick()
  const file = path.join(F.FLOWS_DIR, 'solo-flin-1.json')
  const before = fs.readFileSync(file, 'utf8')
  await w.tick()
  await w.tick()
  assert.equal(fs.readFileSync(file, 'utf8'), before)
})

test('the coordinator, a coding agent, a pinned agent, the Ask chat and a headless run get no walkthrough', async () => {
  const sessions = [rec('s-1', { name: 'Master' }), rec('s-2', { name: 'Agent 1' }), rec('s-3', { pinned: true }), rec('s-4'), rec('s-5', { entrypoint: 'sdk-cli' })]
  const feeds = Object.fromEntries(sessions.map(s => [s.sessionId, WORK]))
  await watch({ sessions, feeds, ownIds: () => ['s-4'] }).tick()
  assert.deepEqual(solo(), [])
})

test('the flow says what its session is doing: idle, waiting on you, or quiet', async () => {
  const feeds = { 's-1': { events: WORK, mtime: STILL } }
  await watch({ sessions: [rec('s-1', { status: 'idle' })], feeds }).tick()
  assert.equal(solo()[0].solo.live, 'idle')
  await watch({ sessions: [rec('s-1', { status: 'idle' })], feeds, waits: () => [{ sessionId: 's-1', reason: 'May I run this?' }] }).tick()
  assert.equal(solo()[0].solo.live, 'waiting')
  await watch({ sessions: [rec('s-1', { status: 'busy' })], feeds }).tick()
  assert.equal(solo()[0].solo.live, 'quiet')
})

test('a walkthrough the user deleted is not written again while it waits in the archive, nor from old events after Delete for good', async () => {
  const sessions = [rec('s-1')]
  await watch({ sessions, feeds: { 's-1': WORK } }).tick()
  T.moveToTrash('solo-flin-1')
  // a restart in between: the read points come from the file
  const more = watch({ sessions, feeds: { 's-1': [...WORK, ev.edit(3410, 'b.js')] } })
  await more.tick()
  assert.deepEqual(solo(), [], 'not written again while it waits in the archive, even with new work')
  T.purge('solo-flin-1')
  await watch({ sessions, feeds: { 's-1': WORK } }).tick()
  assert.deepEqual(solo(), [], 'what was read before the delete does not come back')
  await more.tick()
  assert.deepEqual(solo()[0].nodes.map(n => n.title), ['Edited 1 file'], 'new work after that starts a new walkthrough, with the new step only')
})

test('an ordinary flow that already sits at a solo id is never written over, and that is said once', async () => {
  F.writeFlow({ id: 'solo-flin-1', title: 'An older flow', agent: 'Agent 1', tickets: [], status: 'open', why: '', createdAt: at(0), updatedAt: at(0), nodes: [{ id: 'n1', type: 'step', title: 'Built it', status: 'doing' }] })
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK } })
  await w.tick()
  await w.tick()
  assert.equal(F.readFlow('solo-flin-1').title, 'An older flow')
  assert.equal(F.readFlow('solo-flin-1').solo, undefined)
  assert.equal(w.logs.length, 1)
  assert.match(w.logs[0], /solo-flin-1 is not written/)
})

test('an archived walkthrough stays archived while its session keeps working', async () => {
  const sessions = [rec('s-1')]
  await watch({ sessions, feeds: { 's-1': WORK } }).tick()
  const f = F.readFlow('solo-flin-1')
  f.archivedAt = at(3500)
  F.writeFlow(f)
  await watch({ sessions, feeds: { 's-1': [...WORK, ev.edit(3410, 'b.js')] } }).tick()
  const now = F.readFlow('solo-flin-1')
  assert.equal(now.archivedAt, at(3500))
  assert.equal(now.nodes.at(-1).title, 'Edited 2 files')
})

test('a transcript that cannot be read is said once, and the other sessions still get their walkthrough', async () => {
  const w = watch({ sessions: [rec('s-1'), rec('s-2')], feeds: { 's-1': new Error('boom'), 's-2': WORK } })
  await w.tick()
  await w.tick()
  assert.equal(solo().length, 1)
  assert.deepEqual(w.logs, ['solo: the transcript of session s-1 could not be read: boom'])
})

test('a session with no transcript yet is not an error', async () => {
  const none = Object.assign(new Error('no such file'), { code: 'ENOENT' })
  const w = watch({ sessions: [rec('s-1'), rec('s-2')], feeds: { 's-1': none } })
  assert.equal(await w.tick(), 'done')
  assert.deepEqual(w.logs, [])
  assert.deepEqual(solo(), [])
})

test('a walkthrough finishes at once when its session is idle and its last commit landed', async () => {
  const facts = async (git, tasks) => new Map(tasks.map(t => [t.key, { newest: { name: 'fix/flin-1', sha: 'abc1234def0', at: at(3420) }, reached: { followup: false, dev: true, stage: false } }]))
  const w = watch({ sessions: [rec('s-1', { status: 'idle' })], feeds: { 's-1': { events: [...WORK, ev.commit(3420, 'abc1234')], mtime: STILL } }, facts })
  await w.tick()
  assert.equal(solo()[0].status, 'open') // the first pass has no open task to ask git about yet
  await w.tick()
  assert.equal(solo()[0].status, 'done')
})

test('a walkthrough whose branch tip is not its own commit waits out the thirty minutes', async () => {
  const facts = async (git, tasks) => new Map(tasks.map(t => [t.key, { newest: { name: 'fix/flin-1', sha: '9999999aaa0', at: at(3000) }, reached: { followup: true, dev: true, stage: false } }]))
  const w = watch({ sessions: [rec('s-1', { status: 'idle' })], feeds: { 's-1': { events: [...WORK, ev.commit(3420, 'abc1234')], mtime: STILL } }, facts })
  await w.tick()
  await w.tick()
  assert.equal(solo()[0].status, 'open')
})

test('git is not asked about a walkthrough that holds no commit', async () => {
  let asked = 0
  const w = watch({ sessions: [rec('s-1', { status: 'idle' })], feeds: { 's-1': { events: WORK, mtime: STILL } }, facts: async () => (asked++, new Map()) })
  await w.tick()
  await w.tick()
  assert.equal(asked, 0)
})

test('a landed check that fails is said once and counts as not landed', async () => {
  const w = watch({ sessions: [rec('s-1', { status: 'idle' })], feeds: { 's-1': { events: [...WORK, ev.commit(3420, 'abc1234')], mtime: STILL } }, facts: async () => { throw new Error('git is gone') } })
  await w.tick()
  await w.tick()
  assert.equal(solo()[0].status, 'open')
  assert.deepEqual(w.logs, ['solo: the landed check failed: git is gone'])
})

test('the watcher knows which walkthrough a session is on now', async () => {
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK } })
  assert.equal(w.walkthroughOf('s-1'), '')
  await w.tick()
  assert.equal(w.walkthroughOf('s-1'), 'solo-flin-1')
  assert.equal(w.walkthroughOf('nobody'), '')
})

test('a pass is skipped while the last one still runs', async () => {
  let open
  const gate = new Promise(r => (open = r))
  const w = watch({ sessions: [rec('s-1')], scan: async () => (await gate, null) })
  const first = w.tick()
  assert.equal(await w.tick(), 'busy')
  open()
  assert.equal(await first, 'done')
})

test('a pass that fails is said once, and the next pass still runs', async () => {
  let fail = true
  const w = watch({ sessions: async () => { if (fail) throw new Error('registry gone'); return [] } })
  assert.equal(await w.tick(), 'failed')
  assert.equal(await w.tick(), 'failed')
  assert.deepEqual(w.logs, ['solo: the pass failed: registry gone'])
  fail = false
  assert.equal(await w.tick(), 'done')
})

test('an answer for an older commit does not finish a walkthrough that holds a newer one', async () => {
  let asked = 0
  const facts = async (git, tasks) => (asked++, new Map(tasks.map(t => [t.key, { newest: { name: 'fix/flin-1', sha: 'abc1234def0', at: at(3420) }, reached: { followup: false, dev: true, stage: false } }])))
  const session = rec('s-1', { status: 'busy' })
  const feeds = { 's-1': [...WORK, ev.commit(3420, 'abc1234')] }
  const w = watch({ sessions: async () => [session], feeds, facts })
  await w.tick() // the first pass has no open task to ask git about yet
  await w.tick() // git is asked now and says abc1234 landed; the session is still on the task
  assert.equal(asked, 1)
  assert.equal(solo()[0].status, 'open')
  // within the minute: the session commits def5678 on the same task and goes idle, so git is not asked again
  session.status = 'idle'
  feeds['s-1'] = { events: [...WORK, ev.commit(3420, 'abc1234'), ev.commit(3430, 'def5678')], mtime: STILL }
  await w.tick()
  assert.equal(asked, 1)
  assert.equal(solo()[0].status, 'open')
})

test('an error inside one session pass is said once, naming the session, however many passes it lasts', async () => {
  const w = watch({ sessions: [rec('s-1')], feeds: { 's-1': WORK }, tickets: () => ({ get 'FLIN-1'() { throw new Error('bad source') } }) })
  await w.tick()
  await w.tick()
  assert.equal(w.logs.length, 1)
  assert.match(w.logs[0], /s-1/)
  assert.match(w.logs[0], /bad source/)
  assert.deepEqual(solo(), [])
})
