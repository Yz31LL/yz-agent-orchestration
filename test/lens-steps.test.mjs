// Tests for lens-steps.mjs: one feed event as a step of the zoom pages, in the PC form and in the phone form, and
// one page of a feed (spec docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 6). Pure.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const S = await import('../lens-steps.mjs')
const HERE = path.dirname(fileURLToPath(import.meta.url))
const T = '2026-12-23T04:00:00.000Z'
const tool = (seq, extra) => ({ seq, upd: seq, t: T, kind: 'tool', ...extra })

test('an action is named by what it did, in a few words', () => {
  const label = extra => S.actionLabel({ kind: 'tool', ...extra })
  assert.equal(label({ tool: 'Bash', command: 'git status\ngit log', summary: 'Check the branch' }), 'Ran: git status')
  assert.equal(label({ tool: 'PowerShell', command: '', summary: 'List the files' }), 'Ran: List the files')
  assert.equal(label({ tool: 'Read', file: 'C:\\repo\\server.mjs', summary: 'from line 40' }), 'Read: server.mjs')
  assert.equal(label({ tool: 'Edit', file: '/repo/src/a.js' }), 'Changed: a.js')
  assert.equal(label({ tool: 'MultiEdit', file: '/repo/src/b.js' }), 'Changed: b.js')
  assert.equal(label({ tool: 'NotebookEdit', file: '/repo/n.ipynb' }), 'Changed: n.ipynb')
  assert.equal(label({ tool: 'Write', file: '/repo/new.md' }), 'Wrote: new.md')
  assert.equal(label({ tool: 'Grep', summary: 'TODO in src' }), 'Searched: TODO in src')
  assert.equal(label({ tool: 'Glob', summary: '**/*.mjs' }), 'Listed: **/*.mjs')
  assert.equal(label({ tool: 'Agent', summary: 'Write the tests' }), 'Started a subagent: Write the tests')
  assert.equal(label({ tool: 'Task', summary: '' }), 'Started a subagent: a task')
  assert.equal(label({ tool: 'SendMessage', to: 'Agent 2' }), 'Messaged: Agent 2')
  assert.equal(label({ tool: 'SubagentHandback' }), 'Reported to its parent')
  assert.equal(label({ tool: 'WebFetch', summary: '{"url":"https://x"}' }), 'Used: WebFetch')
  assert.equal(label({ tool: 'Read' }), 'Read: a file')
  assert.equal(label(null), 'Used: a tool')
})

test('a PC step: an action with a short result, the words of the agent, a request, a message', () => {
  assert.deepEqual(S.stepOf(tool(2, { upd: 4, tool: 'Bash', command: 'npm test', result: '\n 12 passing \nmore lines', doneAt: T })), {
    seq: 2, upd: 4, t: T, kind: 'action', label: 'Ran: npm test', result: '12 passing', failed: false, running: false,
  })
  assert.deepEqual(S.stepOf(tool(3, { tool: 'Bash', command: 'sleep 9' })), { seq: 3, upd: 3, t: T, kind: 'action', label: 'Ran: sleep 9', result: null, failed: false, running: true })
  assert.equal(S.stepOf(tool(4, { tool: 'Bash', command: 'x', result: 'boom', isError: true, doneAt: T })).failed, true)
  assert.deepEqual(S.stepOf({ seq: 5, upd: 5, t: T, kind: 'text', text: '  All green  ' }), { seq: 5, upd: 5, t: T, kind: 'said', text: 'All green' })
  assert.deepEqual(S.stepOf({ seq: 6, upd: 6, t: T, kind: 'user', text: 'Fix it' }), { seq: 6, upd: 6, t: T, kind: 'asked', text: 'Fix it' })
  assert.deepEqual(S.stepOf({ seq: 7, upd: 7, t: 'soon', kind: 'msg-in', from: 'Master', text: 'Go' }), { seq: 7, upd: 7, t: null, kind: 'message', from: 'Master', text: 'Go' })
})

test('long text is cut: a label to 160, a result to 300, words to 4000', () => {
  const long = S.stepOf(tool(1, { tool: 'Bash', command: 'x'.repeat(500), result: 'y'.repeat(900), doneAt: T }))
  assert.equal(long.label.length, 160)
  assert.equal(long.result.length, 300)
  assert.equal(S.stepOf({ seq: 2, upd: 2, t: T, kind: 'text', text: 'z'.repeat(5000) }).text.length, 4000)
})

test('THE PHONE FORM: an action is its label only, cut to 80; never a result, whatever the event holds', () => {
  const ev = tool(2, { tool: 'Bash', command: `echo ${'x'.repeat(200)}`, result: 'SECRET-RESULT', isError: true, doneAt: T, edits: [{ old: 'SECRET-OLD', new: 'SECRET-NEW' }], content: 'SECRET-CONTENT' })
  const got = S.phoneStep(ev)
  assert.deepEqual(Object.keys(got).sort(), ['failed', 'kind', 'label', 'running', 'seq', 't', 'upd'])
  assert.equal(got.label.length, S.PHONE_LABEL_MAX)
  assert.equal(got.failed, true)
  assert.ok(!JSON.stringify(got).includes('SECRET'))
  assert.equal(S.phoneStep({ seq: 3, upd: 3, t: T, kind: 'text', text: 'w'.repeat(3000) }).text.length, S.PHONE_TEXT_MAX)
  assert.deepEqual(S.phoneStep({ seq: 4, upd: 4, t: T, kind: 'msg-in', from: 'Master', text: 'Go' }), { seq: 4, upd: 4, t: T, kind: 'message', from: 'Master', text: 'Go' })
})

test('anything that is not a feed event is no step, never a throw', () => {
  for (const bad of [null, undefined, 'x', 7, [], {}, { seq: 'a', kind: 'text' }, { seq: 1, kind: 'unknown' }]) {
    assert.equal(S.stepOf(bad), null, JSON.stringify(bad))
    assert.equal(S.phoneStep(bad), null, JSON.stringify(bad))
  }
})

test('a page of a feed: the newest 200, the page before a step, and what changed since a cursor', () => {
  const events = Array.from({ length: 500 }, (_, i) => ({ seq: i + 1, upd: i + 1, t: T, kind: 'text', text: `s${i + 1}` }))
  events[9].upd = 600 // step 10 changed after the cursor (its result arrived)
  const newest = S.pageOf(events)
  assert.equal(newest.steps.length, 200)
  assert.deepEqual([newest.steps[0].seq, newest.steps.at(-1).seq, newest.earliest, newest.more, newest.first], [301, 500, 301, true, 1])
  const earlier = S.pageOf(events, { before: 301 })
  assert.deepEqual([earlier.steps[0].seq, earlier.steps.at(-1).seq, earlier.more], [101, 300, true])
  const oldest = S.pageOf(events, { before: 101 })
  assert.deepEqual([oldest.steps[0].seq, oldest.steps.at(-1).seq, oldest.more], [1, 100, false])
  assert.deepEqual(S.pageOf(events, { since: 499 }).steps.map(s => s.seq), [10, 500])
  assert.deepEqual(S.pageOf(events, { since: 600 }).steps, [])
  assert.equal(S.pageOf(events, { limit: 3 }).steps.length, 3)
  assert.deepEqual(S.pageOf(events, {}, S.phoneStep).steps[0], { seq: 301, upd: 301, t: T, kind: 'said', text: 's301' })
})

test('a page of nothing, or of junk, is an empty page', () => {
  for (const bad of [null, undefined, 'x', {}, [null, 'x', {}, { seq: 'a' }]]) {
    assert.deepEqual(S.pageOf(bad), { steps: [], earliest: null, more: false, first: null, reset: false })
  }
  assert.equal(S.pageOf([{ seq: 1, upd: 1, kind: 'text', text: 'a' }], { since: 'x', before: -4, limit: 0 }).steps.length, 1)
})

// ⚠️ More changes since the cursor than one page holds: the page keeps the newest, and the steps between the old
// last line and the first of them would be lost without a word. `reset` tells the page to start its list again.
test('since a cursor: reset when more steps matched than one page holds, never on the first page or on Load earlier', () => {
  const events = n => Array.from({ length: n + 10 }, (_, i) => ({ seq: i + 1, upd: i + 1, t: T, kind: 'text', text: `s${i + 1}` }))
  const exactly = S.pageOf(events(200), { since: 10 }) // 200 matched: one whole page, nothing lost
  assert.deepEqual([exactly.steps.length, exactly.reset], [200, false])
  const over = S.pageOf(events(201), { since: 10 }) // 201 matched: the oldest of them is not on this page
  assert.deepEqual([over.steps.length, over.steps[0].seq, over.steps.at(-1).seq, over.reset], [200, 12, 211, true])
  assert.equal(S.pageOf(events(201), { since: 10, limit: 300 }).reset, false) // the limit is the page, not a constant
  assert.equal(S.pageOf(events(500)).reset, false) // the first page: the newest, by design
  assert.equal(S.pageOf(events(500), { before: 400 }).reset, false) // Load earlier
  assert.equal(S.pageOf(events(500), { since: 10, before: 400 }).reset, false) // before wins over since
})

test('LOCKSTEP: KEPT_STEPS is the number of events transcripts.mjs keeps', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'transcripts.mjs'), 'utf8')
  assert.equal(Number(/const FEED_MAX_EVENTS = (\d+)/.exec(src)[1]), S.KEPT_STEPS)
  assert.equal(S.STEPS_PAGE, 200)
})
