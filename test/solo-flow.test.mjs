// Tests for solo-flow.mjs: the pure rules of solo walkthroughs. Which sessions are solo, which flow a task
// becomes, how events become steps and notes, the fold, and when a flow finishes and reopens.
// Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md. Pure: everything is built by hand.

import { test } from 'node:test'
import assert from 'node:assert/strict'

const { useTicketPrefixes } = await import('../transcripts.mjs')
const S = await import('../solo-flow.mjs')
useTicketPrefixes(['FLIN'])

const CONFIG = { coordinator: 'master', codingAgents: { 'agent-1': 'Agent 1' } }

test('a session that is not the coordinator, not a coding agent, not pinned and not the dashboard own run is solo', () => {
  assert.equal(S.isSolo({ name: 'side quest' }, CONFIG), true)
  assert.equal(S.isSolo({ name: undefined }, CONFIG), true)
  assert.equal(S.isSolo({ name: 'master' }, CONFIG), false)
  assert.equal(S.isSolo({ name: 'agent-1' }, CONFIG), false)
  assert.equal(S.isSolo({ name: 'side quest', pinned: true }, CONFIG), false)
  assert.equal(S.isSolo({ name: 'side quest', own: true }, CONFIG), false)
  assert.equal(S.isSolo(null, CONFIG), false)
})

test('a config with no coding agents still tells a solo session', () => {
  assert.equal(S.isSolo({ name: 'x' }, { coordinator: 'master' }), true)
})

test('the agent on a solo flow is the session name when the store accepts it, else Solo', () => {
  assert.equal(S.agentOf({ name: 'side quest' }), 'side quest')
  assert.equal(S.agentOf({ name: undefined }), 'Solo')
  assert.equal(S.agentOf({ name: 'has "quotes"' }), 'Solo')
  assert.equal(S.agentOf({ name: 'you' }), 'Solo')
  assert.equal(S.agentOf({ name: 'x'.repeat(41) }), 'Solo')
})

test('a ticket task has one flow id for every session; a worktree task too', () => {
  assert.equal(S.flowIdOf('FLIN-289', 'aaaaaaaa-1111', '2026-12-18T07:00:00.000Z'), 'solo-flin-289')
  assert.equal(S.flowIdOf('FLIN-289', 'bbbbbbbb-2222', '2026-12-19T07:00:00.000Z'), 'solo-flin-289')
  assert.equal(S.flowIdOf('FLIN-1+FLIN-2', 'aaaaaaaa-1111', '2026-12-18T07:00:00.000Z'), 'solo-flin-1-flin-2')
  assert.equal(S.flowIdOf('wt:Spike_One', 'aaaaaaaa-1111', '2026-12-18T07:00:00.000Z'), 'solo-wt-spike-one')
})

test('untitled work belongs to one session and is named by when it started', () => {
  assert.equal(S.flowIdOf('none', 'D75ABF38-b193-4351', '2026-12-18T07:22:05.123Z'), 'solo-ask-d75abf38-20261218072205')
  assert.match(S.flowIdOf('none', 'D75ABF38-b193-4351', '2026-12-18T07:22:05.123Z'), /^[a-z0-9-]+$/)
})

test('a task key gives the flow its tickets', () => {
  assert.deepEqual(S.ticketsOf('FLIN-289'), ['FLIN-289'])
  assert.deepEqual(S.ticketsOf('FLIN-1+FLIN-2'), ['FLIN-1', 'FLIN-2'])
  assert.deepEqual(S.ticketsOf('wt:spike'), [])
  assert.deepEqual(S.ticketsOf('none'), [])
})

const { validateFlow } = await import('../flows.mjs')

const T0 = Date.UTC(2026, 11, 18, 7, 0, 0)
const at = sec => new Date(T0 + sec * 1000).toISOString()
const blank = (extra = {}) => ({
  id: 'solo-flin-1', title: 'A task', agent: 'Solo', tickets: ['FLIN-1'], status: 'open', why: '', createdAt: at(0), updatedAt: at(0), nodes: [],
  solo: { task: 'FLIN-1', sessions: {}, lastAt: at(0), folded: 0, seq: 0, live: 'working' }, ...extra,
})
const titles = f => f.nodes.map(n => n.title)

test('a run of one kind of action is one step, and the newest step is the one in progress', () => {
  const f = S.applyItems(blank(), [
    { type: 'explore', t: at(1) }, { type: 'explore', t: at(2) },
    { type: 'edit', t: at(3), file: 'src/a.js' }, { type: 'edit', t: at(4), file: 'src/b.js' }, { type: 'edit', t: at(5), file: 'src/a.js' },
  ])
  assert.deepEqual(titles(f), ['Explored', 'Edited 2 files'])
  assert.deepEqual(f.nodes.map(n => n.status), ['done', 'doing'])
  assert.deepEqual(f.nodes.map(n => n.id), ['n1', 'n2'])
  assert.equal(f.solo.seq, 2)
  assert.deepEqual(validateFlow(f), [])
})

test('one file is said as one file, and an edit through the shell as that', () => {
  assert.deepEqual(titles(S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'src/a.js' }])), ['Edited 1 file'])
  assert.deepEqual(titles(S.applyItems(blank(), [{ type: 'edit', t: at(1), shell: true }])), ['Edited via shell'])
})

test('the user request is a line of its own, cut short at a whole word', () => {
  const f = S.applyItems(blank(), [{ type: 'brief', t: at(1), text: 'Please retire the race search secrets from every environment and the rotation runbook too\nmore lines' }])
  assert.equal(f.nodes[0].type, 'note')
  assert.match(f.nodes[0].title, /^You asked: Please retire the race search secrets/)
  assert.ok(f.nodes[0].title.length <= 'You asked: '.length + S.SOLO.title)
  assert.equal(f.nodes[0].status, undefined)
  assert.deepEqual(validateFlow(f), [])
})

test('the agent own update rides along with the step it followed, on one line', () => {
  const f = S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'a.js' }, { type: 'note', t: at(2), text: 'Full suite is green.\n\nChecking the browser next.' }])
  assert.equal(f.nodes[0].why, 'Full suite is green. Checking the browser next.')
})

test('a test step is a check that says how the tests ended', () => {
  const run = (result, isError) => ({ type: 'test', t: at(1), ev: { kind: 'tool', tool: 'Bash', command: 'node --test', t: at(1), doneAt: at(2), result, isError } })
  const pass = S.applyItems(blank(), [run('ℹ pass 12\nℹ fail 0', false)])
  assert.equal(pass.nodes[0].type, 'check')
  assert.equal(pass.nodes[0].title, 'Ran tests: passed')
  assert.equal(S.applyItems(blank(), [run('ℹ pass 11\nℹ fail 1', true)]).nodes[0].title, 'Ran tests: failed')
  assert.equal(S.applyItems(blank(), [{ type: 'test', t: at(1), ev: { kind: 'tool', tool: 'Bash', command: 'node --test', t: at(1) } }]).nodes[0].title, 'Ran tests')
})

test('a commit step carries its commits as evidence', () => {
  const f = S.applyItems(blank(), [{ type: 'commit', t: at(1), commits: [{ sha: 'a08f496', subject: 'Show the state' }] }, { type: 'commit', t: at(2), commits: [{ sha: 'b7a4959', subject: 'Second' }] }])
  assert.deepEqual(titles(f), ['Committed 2'])
  assert.deepEqual(f.nodes[0].evidence.map(e => [e.kind, e.ref]), [['commit', 'a08f496'], ['commit', 'b7a4959']])
  assert.deepEqual(validateFlow(f), [])
})

test('push, merge and a subagent are a step each; messages are not steps', () => {
  const f = S.applyItems(blank(), [{ type: 'push', t: at(1) }, { type: 'merge', t: at(2) }, { type: 'spawn', t: at(3) }, { type: 'message', t: at(4) }, { type: 'heard', t: at(5) }])
  assert.deepEqual(titles(f), ['Pushed', 'Merged', 'Spawned subagent'])
})

test('a second pass extends the step in progress and never writes it twice', () => {
  const f = S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'a.js' }])
  S.applyItems(f, [{ type: 'edit', t: at(2), file: 'b.js' }, { type: 'edit', t: at(3), file: 'a.js' }])
  assert.deepEqual(titles(f), ['Edited 2 files'])
  assert.equal(f.nodes[0].solo.t, at(1))
  assert.equal(f.nodes[0].solo.t2, at(3))
})

test('a step that was closed is not extended: the same kind again is a new step', () => {
  const f = S.closeSteps(S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'a.js' }]))
  assert.deepEqual(f.nodes.map(n => n.status), ['done'])
  S.applyItems(f, [{ type: 'edit', t: at(9), file: 'b.js' }])
  assert.deepEqual(titles(f), ['Edited 1 file', 'Edited 1 file'])
})

test('past 40 steps the oldest are folded away and counted', () => {
  const f = blank()
  for (let i = 0; i < 45; i++) S.applyItems(f, [{ type: i % 2 ? 'edit' : 'explore', t: at(i), file: `f${i}.js` }])
  S.fold(f)
  assert.equal(f.nodes.length, S.SOLO.maxSteps)
  assert.equal(f.solo.folded, 5)
  assert.equal(f.nodes[f.nodes.length - 1].id, 'n45')
  assert.deepEqual(validateFlow(f), [])
})

test('the story is the newest eight notes, each within the story limit', () => {
  const f = blank()
  for (let i = 0; i < 10; i++) S.applyItems(f, [{ type: i % 2 ? 'edit' : 'explore', t: at(i), file: 'a.js' }, { type: 'note', t: at(i), text: `Note ${i} ${'word '.repeat(40)}` }])
  const story = S.storyOf(f)
  assert.equal(story.length, 8)
  assert.match(story[0].did, /^Note 2 /)
  assert.match(story[7].did, /^Note 9 /)
  assert.ok(story.every(l => l.did.length <= 140 && l.who === 'Solo'))
  assert.deepEqual(story.map(l => l.id), ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'])
  f.output = { story }
  assert.deepEqual(validateFlow(f), [])
})
