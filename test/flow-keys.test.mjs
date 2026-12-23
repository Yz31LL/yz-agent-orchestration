// Tests for flow-keys.mjs: which task a transcript event belongs to, and what kind of step it is. The Flow view
// (flow.mjs) and solo walkthroughs (solo-flow.mjs) both read events through it. Pure: events built by hand.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { useTicketPrefixes } = await import('../transcripts.mjs')
const K = await import('../flow-keys.mjs')
useTicketPrefixes(['FLIN'])

const ctx = {
  idsOfTree: name => (name === 'flin-7-tree' ? ['FLIN-7'] : []),
  keyOfId: id => id,
  nameOf: (key, fallback) => fallback || key,
  coordinator: 'Master',
  subById: new Map(),
}
let n = 0
const t = () => new Date(Date.UTC(2026, 11, 18, 7, 0, n++)).toISOString()
const user = text => ({ kind: 'user', t: t(), text })
const bash = (command, extra = {}) => ({ kind: 'tool', tool: 'Bash', t: t(), command, result: '', ...extra })
const edit = file => ({ kind: 'tool', tool: 'Edit', t: t(), file, edits: [{}] })
const text = s => ({ kind: 'text', t: t(), text: s })

test('an event that names a ticket is keyed to it, and what follows with no name carries it', () => {
  assert.deepEqual(K.keyEvents([user('Fix FLIN-1 please'), edit('src/a.js'), bash('npm test')], ctx), ['FLIN-1', 'FLIN-1', 'FLIN-1'])
})

test('a request that names nothing takes the task of what comes right after it', () => {
  assert.deepEqual(K.keyEvents([user('continue'), bash('git log FLIN-2'), edit('src/a.js')], ctx), ['FLIN-2', 'FLIN-2', 'FLIN-2'])
})

test('a request that names nothing, with nothing named after it, is its own untitled work', () => {
  const keys = K.keyEvents([user('Fix FLIN-1'), edit('src/a.js'), user('now look at the dashboard'), edit('other/b.js')], ctx)
  assert.deepEqual(keys, ['FLIN-1', 'FLIN-1', 'none', 'none'])
})

test('a worktree path is keyed by the ticket in its branch, else by the worktree', () => {
  assert.deepEqual(K.keyEvents([edit('C:/repo/.claude/worktrees/flin-7-tree/src/a.js')], ctx), ['FLIN-7'])
  assert.deepEqual(K.keyEvents([edit('C:/repo/.claude/worktrees/spike/src/a.js')], ctx), ['wt:spike'])
})

test('the agent own prose never names a task', () => {
  assert.equal(K.explicitKey(text('FLIN-9 looks related'), ctx), null)
})

test('classify says what kind of step an event is', () => {
  const kind = e => K.classify(e, { briefFrom: 'You' }, ctx)?.type
  assert.equal(kind(user('hello')), 'brief')
  assert.equal(kind(text('Checking the tests next')), 'note')
  assert.equal(kind(edit('src/a.js')), 'edit')
  assert.equal(kind(bash('git commit -m x')), 'commit')
  assert.equal(kind(bash('git push origin feat/x')), 'push')
  assert.equal(kind(bash('git merge origin/dev')), 'merge')
  assert.equal(kind(bash('npm test', { testing: true })), 'test')
  assert.equal(kind(bash('ls')), 'explore')
  assert.equal(kind({ kind: 'tool', tool: 'Read', t: t(), file: 'a.js' }), 'explore')
  assert.equal(kind({ kind: 'tool', tool: 'Agent', t: t(), summary: 'look' }), 'spawn')
  // Harness plumbing is no step at all: classify itself returns null (kind() would turn that into undefined).
  assert.equal(K.classify({ kind: 'tool', tool: 'TodoWrite', t: t() }, { briefFrom: 'You' }, ctx), null)
})

test('a commit and push on one line is a commit that was pushed', () => {
  const it = K.classify(bash('git commit -m x && git push'), { briefFrom: 'You' }, ctx)
  assert.equal(it.type, 'commit')
  assert.equal(it.pushed, true)
})

test('flow.mjs no longer holds its own copy of the keying', async () => {
  const fs = await import('node:fs')
  const src = fs.readFileSync(new URL('../flow.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /^function (classify|explicitKey|keyEvents|resolveBackgroundTests|gitSteps)\b/m)
  assert.match(src, /from '\.\/flow-keys\.mjs'/)
})

test('a worktree stands for the tickets its branch names, else the ones its folder names', () => {
  const k = K.treeKeys([{ path: 'C:/repo/.worktrees/login', branch: 'fix/flin-7-login' }, { path: 'C:/repo/.worktrees/flin-9-x', branch: 'chore/tidy' }])
  assert.deepEqual(k.idsOfTree('login'), ['FLIN-7'])
  assert.deepEqual(k.idsOfTree('flin-9-x'), ['FLIN-9'])
  assert.deepEqual(k.idsOfTree('unknown'), [])
})

test('a branch that names two tickets makes them one task, unless one has a branch of its own', () => {
  const both = K.treeKeys([{ path: '/r/a', branch: 'feat/flin-1-flin-2' }])
  assert.equal(both.keyOfId('FLIN-1'), 'FLIN-1+FLIN-2')
  assert.equal(both.keyOfId('FLIN-2'), 'FLIN-1+FLIN-2')
  assert.equal(both.keyOfId('FLIN-3'), 'FLIN-3')
  const own = K.treeKeys([{ path: '/r/a', branch: 'feat/flin-1-flin-2' }, { path: '/r/b', branch: 'fix/flin-1' }])
  assert.equal(own.keyOfId('FLIN-1'), 'FLIN-1')
  assert.equal(own.keyOfId('FLIN-2'), 'FLIN-1+FLIN-2')
})

test('no worktrees is no lookups, not an error', () => {
  const k = K.treeKeys([])
  assert.equal(k.keyOfId('FLIN-1'), 'FLIN-1')
  assert.deepEqual(k.idsOfTree('flin-4-tree'), ['FLIN-4'])
})

test('a ticket named only in a summary of the earlier conversation does not name the task of what follows', async () => {
  // Regression (2026-12-22): after a long session was summarised, every later request landed on the first ticket the
  // summary named. Read through the real transcript scan: the summary is a `user` record that nobody typed.
  const { scanTranscript } = await import('../transcripts.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-keys-test-'))
  try {
    const file = path.join(dir, 's.jsonl')
    const rec = (type, content, extra = {}) => JSON.stringify({ type, timestamp: t(), message: { content }, ...extra })
    const lines = [
      rec('user', 'pull main and restart the dashboard'),
      rec('user', 'This session is being continued from a previous conversation. FLIN-274 and FLIN-275 were delivered.', { isCompactSummary: true, isVisibleInTranscriptOnly: true }),
      rec('assistant', [{ type: 'tool_use', id: 'toolu_1', name: 'Edit', input: { file_path: 'src/a.js', old_string: 'a', new_string: 'b' } }]),
    ]
    fs.writeFileSync(file, lines.join('\n') + '\n')
    const { feed } = await scanTranscript(file, '', null)
    assert.deepEqual(feed.events.map(e => e.kind), ['user', 'tool'])
    assert.deepEqual(K.keyEvents(feed.events, ctx), ['none', 'none'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
