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

const NOW = T0 + 3600_000
const ctx = (extra = {}) => ({ idsOfTree: () => [], keyOfId: id => id, titleOf: () => '', landed: () => false, ...extra })
const ev = {
  user: (sec, text) => ({ kind: 'user', t: at(sec), text }),
  say: (sec, text) => ({ kind: 'text', t: at(sec), text }),
  // a tool call that has its result carries `doneAt`, as in the transcript feed (transcripts.mjs)
  edit: (sec, file) => ({ kind: 'tool', tool: 'Edit', t: at(sec), doneAt: at(sec), file, edits: [{}] }),
  read: (sec, file) => ({ kind: 'tool', tool: 'Read', t: at(sec), doneAt: at(sec), file }),
  bash: (sec, command) => ({ kind: 'tool', tool: 'Bash', t: at(sec), doneAt: at(sec), command, result: '' }),
  // a test run; with no `result` it is still running: the feed holds a call before its result arrives
  run: (sec, result) => ({ kind: 'tool', tool: 'Bash', t: at(sec), command: 'node --test', testing: true, ...(result == null ? {} : { result, isError: false, doneAt: at(sec + 5) }) }),
}
const PASSED = '\u2139 pass 12\n\u2139 fail 0'
const session = (events, extra = {}) => ({ sessionId: 'd75abf38-b193', name: undefined, events, live: 'working', ...extra })
const pass = (sessions, stored = [], extra = {}) => S.advance({ sessions, stored, trashed: new Set(), now: NOW, ctx: ctx(), ...extra })
const byId = (flows, id) => flows.find(f => f.id === id)

test('a ticket a solo session works on becomes one valid flow, with its steps and how far it was read', () => {
  const out = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.read(3401, 'a.js'), ev.edit(3402, 'a.js'), ev.say(3403, 'Fixed the check.')])])
  assert.equal(out.length, 1)
  const f = out[0]
  assert.equal(f.id, 'solo-flin-1')
  assert.deepEqual(f.tickets, ['FLIN-1'])
  assert.equal(f.agent, 'Solo')
  assert.equal(f.status, 'open')
  assert.deepEqual(f.nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Explored', 'Edited 1 file'])
  assert.equal(f.nodes[2].status, 'doing')
  assert.equal(f.solo.sessions['d75abf38-b193'].readTo, at(3403))
  assert.equal(f.solo.lastAt, at(3403))
  assert.equal(f.solo.live, 'working')
  assert.equal(f.output.story[0].did, 'Fixed the check.')
  assert.deepEqual(validateFlow(f), [])
})

test('the title is the ticket title when a source knows it, else the ticket id', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')]
  assert.equal(pass([session(events)])[0].title, 'FLIN-1')
  assert.equal(pass([session(events)], [], { ctx: ctx({ titleOf: () => 'Retire the secrets' }) })[0].title, 'Retire the secrets')
})

test('looking without doing makes no flow: a task needs an edit, a test, a commit, a merge or a push', () => {
  assert.deepEqual(pass([session([ev.user(3400, 'What is FLIN-1 about?'), ev.read(3401, 'a.js')])]), [])
})

test('a second pass adds only what is new, and returns nothing when nothing changed', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')]
  const first = pass([session(events)])
  assert.deepEqual(pass([session(events)], first), [])
  const second = pass([session([...events, ev.edit(3410, 'b.js')])], first)
  assert.deepEqual(second[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 2 files'])
})

test('the same ticket in a new session continues the same flow', () => {
  const first = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])])
  const second = pass([session([ev.user(3500, 'More on FLIN-1'), ev.edit(3502, 'c.js')], { sessionId: 'eeeeeeee-2222' })], first)
  assert.equal(second.length, 1)
  assert.equal(second[0].id, 'solo-flin-1')
  assert.deepEqual(Object.keys(second[0].solo.sessions).sort(), ['d75abf38-b193', 'eeeeeeee-2222'])
  assert.deepEqual(second[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'You asked: More on FLIN-1', 'Edited 1 file'])
})

test('work that names no ticket is a flow of its own, titled with the request, and follow-up requests continue it', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.user(3410, 'now update the dashboard UI'), ev.edit(3412, 'dash/x.js')]
  const first = pass([session(events)])
  const ask = first.find(f => f.id.startsWith('solo-ask-'))
  assert.equal(ask.id, 'solo-ask-d75abf38-' + at(3410).replace(/\D/g, '').slice(0, 14))
  assert.equal(ask.title, 'now update the dashboard UI')
  assert.deepEqual(ask.tickets, [])
  const second = pass([session([...events, ev.user(3420, 'yes build it'), ev.edit(3422, 'dash/y.js')])], first)
  assert.equal(second.length, 1)
  assert.equal(second[0].id, ask.id)
  assert.deepEqual(second[0].nodes.map(n => n.title), ['You asked: now update the dashboard UI', 'Edited 1 file', 'You asked: yes build it', 'Edited 1 file'])
})

test('untitled work after a ticket in between is a new flow, not the old one', () => {
  const events = [ev.user(3400, 'tidy the notes'), ev.edit(3401, 'n.md'), ev.user(3410, 'next, the ticket'), ev.bash(3411, 'git log FLIN-1'), ev.edit(3412, 'a.js'), ev.user(3420, 'now the changelog'), ev.edit(3422, 'c.md')]
  assert.equal(pass([session(events)]).filter(f => f.id.startsWith('solo-ask-')).length, 2)
})

test('an event is read once: when a later request files earlier untitled work under a ticket, its steps are not written again', () => {
  const tidy = [ev.user(3400, 'tidy the notes'), ev.edit(3401, 'n.md')]
  const first = pass([session(tidy)])
  assert.equal(first.length, 1)
  assert.ok(first[0].id.startsWith('solo-ask-'))
  const second = pass([session([...tidy, ev.user(3410, 'Fix FLIN-1'), ev.edit(3412, 'a.js')])], first)
  const flin = byId(second, 'solo-flin-1')
  assert.deepEqual(flin.nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file'])
  assert.deepEqual(flin.nodes[1].solo.files, ['a.js'])
  const ask = byId(second, first[0].id) || first[0]
  assert.deepEqual(ask.nodes.map(n => n.title), ['You asked: tidy the notes', 'Edited 1 file'])
})

test('a flow is done 30 minutes after its last step when no session is working on it, not before', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  const idle = [session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')], { live: 'idle' })]
  const early = S.advance({ sessions: idle, stored: first, trashed: new Set(), now: T0 + 10_000 + S.SOLO.idleMs - 1000, ctx: ctx() })
  assert.equal((byId(early, 'solo-flin-1') || first[0]).status, 'open')
  const late = S.advance({ sessions: idle, stored: first, trashed: new Set(), now: T0 + 10_000 + S.SOLO.idleMs, ctx: ctx() })
  assert.equal(late[0].status, 'done')
  assert.ok(late[0].nodes.every(n => n.status !== 'doing'))
  assert.equal(late[0].solo.live, 'idle')
})

test('a session still working on the task keeps it open however long it takes', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  const out = S.advance({ sessions: [session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')], { live: 'quiet' })], stored: first, trashed: new Set(), now: T0 + 5 * 3600_000, ctx: ctx() })
  assert.equal((byId(out, 'solo-flin-1') || first[0]).status, 'open')
})

test('a flow whose session has closed is done after the 30 minutes too', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  assert.equal(S.advance({ sessions: [], stored: first, trashed: new Set(), now: T0 + 10_000 + S.SOLO.idleMs, ctx: ctx() })[0].status, 'done')
})

test('a flow whose branch landed is done at once when no session is working on it', () => {
  const sessions = [session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')], { live: 'idle' })]
  const landed = { ctx: ctx({ landed: key => key === 'FLIN-1' }) }
  const out = pass(sessions, [], landed)
  assert.equal(out[0].status, 'done')
  assert.ok(out[0].nodes.every(n => n.status !== 'doing'))
  assert.deepEqual(pass(sessions, out, landed), [])
})

test('a landed branch does not finish a flow a session is still working on', () => {
  const sessions = [session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')], { live: 'working' })]
  const landed = { ctx: ctx({ landed: () => true }) }
  const out = pass(sessions, [], landed)
  assert.equal(out[0].status, 'open')
  assert.equal(out[0].nodes[out[0].nodes.length - 1].status, 'doing')
  assert.deepEqual(pass(sessions, out, landed), [])
})

test('one landed check that fails does not stop the pass: that flow counts as not landed', () => {
  const sessions = [
    session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')], { live: 'idle' }),
    session([ev.user(3400, 'Fix FLIN-2'), ev.edit(3402, 'b.js')], { live: 'idle', sessionId: 'eeeeeeee-2222' }),
  ]
  const shaky = { ctx: ctx({ landed: key => { if (key === 'FLIN-1') throw new Error('git is busy'); return true } }) }
  const out = pass(sessions, [], shaky)
  assert.equal(byId(out, 'solo-flin-1').status, 'open')
  assert.equal(byId(out, 'solo-flin-2').status, 'done')
  assert.deepEqual(pass(sessions, out, shaky), [])
})

test('a flow already done with nothing new is not asked about its branch again', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  const done = S.advance({ sessions: [], stored: first, trashed: new Set(), now: T0 + 2 * 3600_000, ctx: ctx() })
  assert.equal(done[0].status, 'done')
  let calls = 0
  const out = S.advance({ sessions: [], stored: done, trashed: new Set(), now: T0 + 3 * 3600_000, ctx: ctx({ landed: () => { calls++; return false } }) })
  assert.deepEqual(out, [])
  assert.equal(calls, 0)
})

test('new work on a finished flow reopens it', () => {
  const first = pass([session([ev.user(0, 'Fix FLIN-1'), ev.edit(10, 'a.js')])], [], { now: T0 + 20_000 })
  const done = S.advance({ sessions: [], stored: first, trashed: new Set(), now: T0 + 2 * 3600_000, ctx: ctx() })
  const again = S.advance({ sessions: [session([ev.user(7300, 'FLIN-1 again'), ev.edit(7302, 'b.js')])], stored: done, trashed: new Set(), now: T0 + 7400_000, ctx: ctx() })
  assert.equal(again[0].status, 'open')
  assert.equal(again[0].nodes[again[0].nodes.length - 1].status, 'doing')
})

test('a flow the user deleted is not made again', () => {
  assert.deepEqual(pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])], [], { trashed: new Set(['solo-flin-1']) }), [])
})

test('a flow the user archived stays archived while steps are added', () => {
  const first = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])])
  first[0].archivedAt = at(3405)
  const second = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.edit(3410, 'b.js')])], first)
  assert.equal(second[0].archivedAt, at(3405))
  assert.equal(second[0].nodes.length, 2)
})

test('events older than 24 hours start no flow', () => {
  const old = [ev.user(-90_000, 'Fix FLIN-1'), ev.edit(-89_990, 'a.js')]
  assert.deepEqual(pass([session(old)]), [])
})

test('a call still running is not read past, so a test step waits for its verdict', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')]
  const first = pass([session([...events, ev.run(3410)])])
  assert.deepEqual(first[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file'])
  assert.equal(first[0].solo.sessions['d75abf38-b193'].readTo, at(3402))
  assert.equal(first[0].solo.live, 'working')
  assert.deepEqual(pass([session([...events, ev.run(3410)])], first), [])
  const second = pass([session([...events, ev.run(3410, PASSED)])], first)
  assert.deepEqual(second[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'Ran tests: passed'])
  assert.equal(second[0].solo.sessions['d75abf38-b193'].readTo, at(3410))
})

test('what was said in the same moment as the running call waits with it, and is not lost', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.say(3410, 'Running the tests.')]
  const first = pass([session([...events, ev.run(3410)])])
  assert.equal(first[0].solo.sessions['d75abf38-b193'].readTo, at(3402))
  assert.equal(first[0].nodes[1].why, undefined)
  const second = pass([session([...events, ev.run(3410, PASSED)])], first)
  assert.equal(second[0].nodes[1].why, 'Running the tests.')
  assert.equal(second[0].nodes[2].title, 'Ran tests: passed')
})

test('a call with no result after 15 minutes is read as it stands, so a lost result cannot stall the walkthrough', () => {
  assert.equal(S.SOLO.pendingMs, 15 * 60_000)
  const out = pass([session([ev.user(2000, 'Fix FLIN-1'), ev.edit(2002, 'a.js'), ev.run(2010), ev.edit(2020, 'b.js')])])
  assert.deepEqual(out[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'Ran tests', 'Edited 1 file'])
  assert.equal(out[0].solo.sessions['d75abf38-b193'].readTo, at(2020))
})

test('a call is waited on until the 15 minutes are up, not a moment less', () => {
  const events = [ev.user(0, 'Fix FLIN-1'), ev.edit(2, 'a.js'), ev.run(10)]
  const just = S.advance({ sessions: [session(events)], stored: [], trashed: new Set(), now: T0 + 10_000 + S.SOLO.pendingMs - 1, ctx: ctx() })
  assert.deepEqual(just[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file'])
  const over = S.advance({ sessions: [session(events)], stored: [], trashed: new Set(), now: T0 + 10_000 + S.SOLO.pendingMs, ctx: ctx() })
  assert.deepEqual(over[0].nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'Ran tests'])
})

test('one session that fails does not stop the others', () => {
  const bad = { sessionId: 'bad-bad-bad', name: undefined, live: 'working', get events() { throw new Error('boom') } }
  const out = pass([bad, session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')])])
  assert.equal(out.length, 1)
})

test('a session whose pass fails partway writes nothing, so nothing is lost: the next pass reads it all', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.user(3410, 'Fix FLIN-2'), ev.edit(3412, 'b.js'), ev.user(3420, 'and FLIN-1 again'), ev.edit(3422, 'c.js')]
  const broken = ctx({ titleOf: key => { if (key === 'FLIN-2') throw new Error('boom'); return '' } })
  const other = session([ev.user(3400, 'Fix FLIN-3'), ev.edit(3402, 'z.js')], { sessionId: 'eeeeeeee-2222' })
  const first = pass([session(events), other], [], { ctx: broken })
  assert.deepEqual(first.map(f => f.id), ['solo-flin-3'])
  const second = pass([session(events), other], first)
  assert.deepEqual(byId(second, 'solo-flin-1').nodes.map(n => n.title), ['You asked: Fix FLIN-1', 'Edited 1 file', 'You asked: and FLIN-1 again', 'Edited 1 file'])
  assert.deepEqual(byId(second, 'solo-flin-2').nodes.map(n => n.title), ['You asked: Fix FLIN-2', 'Edited 1 file'])
})

test('a live word the store does not know is read as idle, so the flow it gives is still one the store takes', () => {
  // the transcript feed says `active`; flows.mjs SOLO_LIVE has working, quiet, waiting and idle
  const out = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')], { live: 'active' })])
  assert.equal(out[0].solo.live, 'idle')
  assert.deepEqual(validateFlow(out[0]), [])
})

// ═══ Git steps say what really happened ═══

const git = (type, sec, { failed = false, pushed, sha } = {}) => ({
  type, t: at(sec), ...(type === 'commit' ? { commits: sha ? [{ sha, subject: 'A change' }] : [] } : {}), ...(pushed === undefined ? {} : { pushed }),
  ev: { kind: 'tool', tool: 'Bash', t: at(sec), doneAt: at(sec), command: `git ${type}`, result: failed ? 'error: the hook refused it' : '', isError: failed },
})

test('a commit, merge or push that failed is said as failed', () => {
  const f = S.applyItems(blank(), [git('commit', 1, { failed: true })])
  assert.deepEqual(titles(f), ['Commit failed'])
  assert.equal(f.nodes[0].solo.failed, true)
  assert.equal(f.nodes[0].status, 'doing')
  assert.deepEqual(titles(S.applyItems(blank(), [git('merge', 1, { failed: true })])), ['Merge failed'])
  assert.deepEqual(titles(S.applyItems(blank(), [git('push', 1, { failed: true })])), ['Push failed'])
  assert.deepEqual(validateFlow(f), [])
})

test('a failed commit followed by a good one in the same run is said as committed', () => {
  const f = S.applyItems(blank(), [git('commit', 1, { failed: true }), git('commit', 2, { sha: 'a08f496' })])
  assert.deepEqual(titles(f), ['Committed'])
  assert.equal(f.nodes[0].solo.failed, undefined)
  assert.deepEqual(f.nodes[0].evidence.map(e => e.ref), ['a08f496'])
  // and the newest item rules the other way round too
  assert.deepEqual(titles(S.applyItems(blank(), [git('commit', 1, { sha: 'a08f496' }), git('commit', 2, { failed: true })])), ['Commit failed'])
})

test('a commit or merge that pushed in the same command says so', () => {
  assert.deepEqual(titles(S.applyItems(blank(), [git('commit', 1, { sha: 'a08f496', pushed: true })])), ['Committed and pushed'])
  const three = S.applyItems(blank(), [git('commit', 1, { sha: 'a08f496' }), git('commit', 2, { sha: 'b7a4959' }), git('commit', 3, { sha: 'c1d2e3f', pushed: true })])
  assert.deepEqual(titles(three), ['Committed 3 and pushed'])
  assert.equal(three.nodes[0].solo.pushed, true)
  assert.deepEqual(titles(S.applyItems(blank(), [git('merge', 1, { pushed: true })])), ['Merged and pushed'])
  // a push that failed pushed nothing
  assert.deepEqual(titles(S.applyItems(blank(), [git('commit', 1, { failed: true, pushed: true })])), ['Commit failed'])
  assert.deepEqual(validateFlow(three), [])
})

test('git commit and push in one command reaches the step through classify', () => {
  const e = { kind: 'tool', tool: 'Bash', t: at(3402), doneAt: at(3402), command: 'git commit -m x && git push', result: '[fix/flin-1 a08f496] Fix the check\n', isError: false }
  const out = pass([session([ev.user(3400, 'Fix FLIN-1'), e])])
  assert.deepEqual(titles(out[0]), ['You asked: Fix FLIN-1', 'Committed and pushed'])
  assert.deepEqual(validateFlow(out[0]), [])
})

test('a session whose only action is a failed commit makes no flow; a failed test run still does', () => {
  const refused = { kind: 'tool', tool: 'Bash', t: at(3402), doneAt: at(3402), command: 'git commit -m x', result: 'error: the hook refused it', isError: true }
  assert.deepEqual(pass([session([ev.user(3400, 'Fix FLIN-1'), refused])]), [])
  const red = { ...ev.run(3402, 'ℹ pass 11\nℹ fail 1'), isError: true }
  const out = pass([session([ev.user(3400, 'Fix FLIN-1'), red])])
  assert.deepEqual(titles(out[0]), ['You asked: Fix FLIN-1', 'Ran tests: failed'])
  assert.deepEqual(validateFlow(out[0]), [])
})

test('a read point kept for a session whose flow is gone is not read past again', () => {
  const events = [ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js'), ev.say(3403, 'Fixed the check.')]
  // the flow these made was deleted for good: nothing is stored, but the watcher kept how far the session was read
  const kept = new Map([['d75abf38-b193', at(3403)]])
  assert.deepEqual(pass([session(events)], [], { readPoints: kept }), [])
  const out = pass([session([...events, ev.edit(3410, 'b.js')])], [], { readPoints: kept })
  assert.equal(out.length, 1)
  assert.deepEqual(out[0].nodes.map(n => n.title), ['Edited 1 file'])
})

test('untitled work read before a kept read point does not stop the session: later work still gets its flow', () => {
  const events = [ev.user(3400, 'tidy up'), ev.edit(3402, 'a.js'), ev.user(3410, 'and the other file'), ev.edit(3412, 'b.js')]
  const out = pass([session(events)], [], { readPoints: new Map([['d75abf38-b193', at(3402)]]) })
  assert.equal(out.length, 1)
  assert.match(out[0].id, /^solo-ask-d75abf38-/)
  assert.deepEqual(out[0].nodes.map(n => n.title), ['You asked: and the other file', 'Edited 1 file'])
})

test('untitled work after a deleted flow starts a new walkthrough, not the older untitled one', () => {
  const first = pass([session([ev.user(3290, 'tidy up'), ev.edit(3300, 'a.js')])])
  assert.equal(first.length, 1)
  // a later flow of this session (read to 3350) was deleted: the stored untitled flow is no longer the one it was last on
  const events = [ev.user(3290, 'tidy up'), ev.edit(3300, 'a.js'), ev.user(3400, 'one more thing'), ev.edit(3402, 'b.js')]
  const out = pass([session(events)], first, { readPoints: new Map([['d75abf38-b193', at(3350)]]) })
  const fresh = out.find(f => f.id !== first[0].id)
  assert.ok(fresh, 'a new flow')
  assert.match(fresh.id, /^solo-ask-d75abf38-/)
  assert.deepEqual(fresh.nodes.map(n => n.title), ['You asked: one more thing', 'Edited 1 file'])
  assert.equal((byId(out, first[0].id) || first[0]).nodes.length, first[0].nodes.length)
})

test('the finish rule hands the landed check the flow it asks about, so the answer can be held to its last commit', () => {
  const asked = []
  const sessions = [session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')], { live: 'idle' })]
  pass(sessions, [], { ctx: ctx({ landed: (key, flow) => (asked.push([key, flow?.id]), false) }) })
  assert.deepEqual(asked, [['FLIN-1', 'solo-flin-1']])
})

test('an error in one session pass is reported once with its session id, and the others still come back', () => {
  const errors = []
  const broken = ctx({ titleOf: () => { throw new Error('bad source') } })
  const other = session([ev.user(3400, 'tidy the notes'), ev.edit(3402, 'n.md')], { sessionId: 'eeeeeeee-2222' })
  const out = pass([session([ev.user(3400, 'Fix FLIN-1'), ev.edit(3402, 'a.js')]), other], [], { ctx: broken, onError: (id, err) => errors.push([id, err.message]) })
  assert.deepEqual(errors, [['d75abf38-b193', 'bad source']])
  assert.deepEqual(out.map(f => f.id), ['solo-ask-eeeeeeee-' + at(3400).replace(/\D/g, '').slice(0, 14)])
})

test('a request that is nothing but a harness tag is not a request: no step, no title, and the step in progress goes on', () => {
  const tagged = pass([session([ev.user(3400, '<artifact-content-authored-by-others/>'), ev.edit(3402, 'a.js')])])
  assert.deepEqual(titles(tagged[0]), ['Edited 1 file'])
  assert.equal(tagged[0].title, 'Untitled work')
  const next = pass([session([ev.user(3400, '<artifact-content-authored-by-others/>'), ev.user(3401, 'Fix the login'), ev.edit(3402, 'a.js')])])
  assert.equal(next[0].title, 'Fix the login')
  const between = S.applyItems(blank(), [{ type: 'edit', t: at(1), file: 'a.js' }, { type: 'brief', t: at(2), text: '<system-reminder>x</system-reminder>' }, { type: 'edit', t: at(3), file: 'b.js' }])
  assert.deepEqual(titles(between), ['Edited 2 files'])
  assert.deepEqual(between.nodes.map(n => n.status), ['doing'])
})

test('harness tags are taken out of a request before its first line, and ordinary tags are kept', () => {
  const brief = text => titles(S.applyItems(blank(), [{ type: 'brief', t: at(1), text }]))
  assert.deepEqual(brief('<system-reminder>x</system-reminder>\nFix the login'), ['You asked: Fix the login'])
  assert.deepEqual(brief('<ide_selection>a.js lines 1-4</ide_selection>Fix <command-name>/x</command-name>the login'), ['You asked: Fix the login'])
  assert.deepEqual(brief('make the <b>title</b> bold'), ['You asked: make the <b>title</b> bold'])
})
