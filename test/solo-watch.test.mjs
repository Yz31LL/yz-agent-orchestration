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
