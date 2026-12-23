// Tests that the status data carries what the agent window needs from a session's transcript, cheaply: the model its
// newest reply ran on (transcripts.mjs scanTranscript, scan.model) and when each subagent started (listSubagents,
// startedAt). Temp files only.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { listSubagents, scanTranscript } = await import('../transcripts.mjs')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'session-model-test-'))
after(() => fs.rmSync(TMP, { recursive: true, force: true }))

const line = r => JSON.stringify(r)
const reply = (model, text = 'ok') => line({ type: 'assistant', message: { model, content: [{ type: 'text', text }] } })

test('scan.model is the model of the newest reply; a synthetic reply does not count; none is null', async () => {
  const file = path.join(TMP, 's.jsonl')
  fs.writeFileSync(file, [reply('claude-sonnet-5-5'), reply('claude-opus-5-5'), reply('<synthetic>')].join('\n') + '\n')
  assert.equal((await scanTranscript(file, '', null)).model, 'claude-opus-5-5')
  fs.appendFileSync(file, reply('claude-haiku-5-5') + '\n')
  assert.equal((await scanTranscript(file, '', null)).model, 'claude-haiku-5-5', 'read again as it grows')
  const none = path.join(TMP, 'none.jsonl')
  fs.writeFileSync(none, line({ type: 'user', message: { content: 'hi' } }) + '\n')
  assert.equal((await scanTranscript(none, '', null)).model, null)
})

test('a running subagent carries startedAt, never after its last write', async () => {
  const session = path.join(TMP, 'sess.jsonl')
  fs.writeFileSync(session, '')
  const dir = path.join(TMP, 'sess', 'subagents')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'agent-a1.meta.json'), JSON.stringify({ description: 'Write the tests', agentType: 'general-purpose' }))
  fs.writeFileSync(path.join(dir, 'agent-a1.jsonl'), reply('claude-opus-5-5') + '\n')
  const [sub] = await listSubagents(session, null)
  assert.equal(sub.description, 'Write the tests')
  assert.ok(!Number.isNaN(Date.parse(sub.startedAt)), sub.startedAt)
  assert.ok(Date.parse(sub.startedAt) <= Date.parse(sub.updatedAt))
})

test('two overlapping scans of one file read each appended line once', async () => {
  const file = path.join(TMP, 'race.jsonl')
  const note = text => reply('claude-opus-5-5', text)
  fs.writeFileSync(file, [note('note 1'), note('note 2'), note('note 3')].join('\n') + '\n')
  await scanTranscript(file, '', null)
  fs.appendFileSync(file, [note('note 4'), note('note 5')].join('\n') + '\n')
  const [a, b] = await Promise.all([scanTranscript(file, '', null), scanTranscript(file, '', null)])
  assert.equal(a, b, 'one scan record per file')
  assert.equal(a.lines, 5)
  assert.deepEqual(a.feed.events.map(e => e.text), ['note 1', 'note 2', 'note 3', 'note 4', 'note 5'])
})

test('a summary of the earlier conversation is not something the user said', async () => {
  // The harness stores the summary it writes when a long session runs out of room as a `user` record. Nobody typed it.
  const file = path.join(TMP, 'summary.jsonl')
  const said = (text, extra = {}) => line({ type: 'user', timestamp: '2026-12-22T04:00:00.000Z', message: { content: text }, ...extra })
  const summary = said('This session is being continued from a previous conversation. FLIN-274 was delivered.', { isCompactSummary: true, isVisibleInTranscriptOnly: true })
  fs.writeFileSync(file, [summary, said('pull main and restart the dashboard')].join('\n') + '\n')
  const { feed } = await scanTranscript(file, '', null)
  assert.deepEqual(feed.events.filter(e => e.kind === 'user').map(e => e.text), ['pull main and restart the dashboard'])
})
