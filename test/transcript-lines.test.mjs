// Tests for the line positions transcripts.mjs keeps beside its activity feed (lineOf): where in the session file
// the line of a step is, so the zoom path can show the raw line behind it (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4, level 4). Temp files only.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { feedSince, lineOf, scanIdOf, scanTranscript, titleOf } = await import('../transcripts.mjs')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-lines-test-'))
after(() => fs.rmSync(TMP, { recursive: true, force: true }))

const T = '2026-12-23T04:00:00.000Z'
const said = text => ({ type: 'assistant', timestamp: T, message: { content: [{ type: 'text', text }] } })
const call = (id, command) => ({ type: 'assistant', timestamp: T, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })
const result = (id, text) => ({ type: 'user', timestamp: T, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } })
const asked = text => ({ type: 'user', timestamp: T, message: { content: text } })
const write = (name, records, eol = '\n') => {
  const file = path.join(TMP, name)
  fs.writeFileSync(file, records.map(r => JSON.stringify(r) + eol).join(''))
  return file
}
/** The record the file holds at a position: exactly those bytes, parsed. */
const at = (file, w) => {
  const b = Buffer.alloc(w.len)
  const fd = fs.openSync(file, 'r')
  fs.readSync(fd, b, 0, w.len, w.pos)
  fs.closeSync(fd)
  return JSON.parse(b.toString('utf8'))
}

test('every step remembers the line it was built from, and an action also the line of its result', async () => {
  const records = [asked('Fix the bug'), said('Looking at it'), call('t1', 'git status'), result('t1', 'clean')]
  const file = write('a.jsonl', records)
  const scan = await scanTranscript(file, '', null)
  assert.deepEqual(scan.feed.events.map(e => e.kind), ['user', 'text', 'tool'])
  const [u, s, c] = scan.feed.events
  assert.deepEqual(at(file, lineOf(scan, u.seq).call), records[0])
  assert.equal(lineOf(scan, u.seq).result, null)
  assert.deepEqual(at(file, lineOf(scan, s.seq).call), records[1])
  assert.deepEqual(at(file, lineOf(scan, c.seq).call), records[2])
  assert.deepEqual(at(file, lineOf(scan, c.seq).result), records[3])
})

test('positions are bytes, so text that is not ASCII does not shift a later line; a CRLF file reads the same', async () => {
  const records = [said('héllo ✓ 你好'), call('t1', 'echo ✓'), result('t1', 'ünïcode'), said('after')]
  for (const [name, eol] of [['lf.jsonl', '\n'], ['crlf.jsonl', '\r\n']]) {
    const file = write(name, records, eol)
    const scan = await scanTranscript(file, '', null)
    const [a, b, c] = scan.feed.events
    assert.deepEqual(at(file, lineOf(scan, a.seq).call), records[0], name)
    assert.deepEqual(at(file, lineOf(scan, b.seq).call), records[1], name)
    assert.deepEqual(at(file, lineOf(scan, b.seq).result), records[2], name)
    assert.deepEqual(at(file, lineOf(scan, c.seq).call), records[3], name)
  }
})

test('a result that arrives in a later read, and a line that was half written at the first read, are placed right', async () => {
  const file = path.join(TMP, 'grow.jsonl')
  const second = JSON.stringify(said('still running'))
  fs.writeFileSync(file, `${JSON.stringify(call('t1', 'npm test'))}\n${second.slice(0, 20)}`) // the second line is not finished yet
  let scan = await scanTranscript(file, '', null)
  assert.equal(scan.feed.events.length, 1)
  assert.equal(lineOf(scan, 1).result, null)
  fs.appendFileSync(file, `${second.slice(20)}\n${JSON.stringify(result('t1', 'ok'))}\n`)
  scan = await scanTranscript(file, '', null)
  const [c, s] = scan.feed.events
  assert.deepEqual(at(file, lineOf(scan, c.seq).call), call('t1', 'npm test'))
  assert.deepEqual(at(file, lineOf(scan, c.seq).result), result('t1', 'ok'))
  assert.deepEqual(at(file, lineOf(scan, s.seq).call), said('still running'))
})

test('a step the feed has dropped has no line any more, and the positions never outgrow the feed', async () => {
  const file = write('long.jsonl', Array.from({ length: 505 }, (_, i) => said(`line ${i + 1}`)))
  const scan = await scanTranscript(file, '', null)
  assert.equal(scan.feed.events.length, 500)
  assert.equal(scan.feed.where.size, 500)
  assert.equal(lineOf(scan, 5), null)
  assert.deepEqual(at(file, lineOf(scan, 505).call), said('line 505'))
  assert.equal(lineOf(scan, 9999), null)
  assert.equal(lineOf(null, 1), null)
})

test('IN MEMORY ONLY: no event carries a position, so no answer built from the feed can send one', async () => {
  const file = write('plain.jsonl', [call('t1', 'ls'), result('t1', 'a')])
  const scan = await scanTranscript(file, '', null)
  const sent = JSON.stringify(feedSince(scan, 0))
  assert.ok(!/"pos"|"len"|"where"|"line"/.test(sent), sent)
  const copy = lineOf(scan, 1)
  copy.call.pos = -1
  assert.notEqual(lineOf(scan, 1).call.pos, -1) // a copy: a caller cannot move the kept position
})

// The steps pages number a session's steps by its scan. A scan that is REPLACED (the file shrank) numbers from 1
// again, so the pages are told by the scan's id (scanIdOf), which the steps answer carries in its epoch.
test('a scan has an id: the same over every read of that scan, a new one when the scan is replaced', async () => {
  const file = write('epoch.jsonl', [said('one'), said('two')])
  const first = await scanTranscript(file, '', null)
  const id = scanIdOf(first)
  assert.equal(typeof id, 'number')
  fs.appendFileSync(file, `${JSON.stringify(said('three'))}\n`)
  const again = await scanTranscript(file, '', null)
  assert.equal(scanIdOf(again), id) // read on: the same numbering, the same id
  fs.writeFileSync(file, `${JSON.stringify(said('fresh'))}\n`) // the file shrank: a new scan, numbered from 1 again
  const fresh = await scanTranscript(file, '', null)
  assert.equal(fresh.feed.events[0].seq, 1)
  assert.notEqual(scanIdOf(fresh), id)
  const other = await scanTranscript(write('epoch-other.jsonl', [said('x')]), '', null)
  assert.ok(![id, scanIdOf(fresh)].includes(scanIdOf(other))) // every new scan, of any file, has its own
  assert.equal(scanIdOf(null), null)
  assert.equal(scanIdOf({}), null)
})

// ═══ the name of a session, as its own file holds it (an ended session has no other) ═══

const named = customTitle => ({ type: 'custom-title', customTitle, sessionId: 's' })
const madeUp = aiTitle => ({ type: 'ai-title', aiTitle, sessionId: 's' })

test('a scan remembers the name of its session: the one the user gave wins over the one Claude Code made up, the newest of each', async () => {
  assert.equal(titleOf(await scanTranscript(write('t0.jsonl', [asked('x')]), '', null)), '')
  assert.equal(titleOf(await scanTranscript(write('t1.jsonl', [madeUp('Made up'), said('x'), madeUp('Made up again')]), '', null)), 'Made up again')
  assert.equal(titleOf(await scanTranscript(write('t2.jsonl', [named('Master'), said('x'), madeUp('Made up later')]), '', null)), 'Master')
  assert.equal(titleOf(await scanTranscript(write('t3.jsonl', [named('First'), said('x'), named('Second')]), '', null)), 'Second')
  assert.equal(titleOf(null), '')
  assert.equal(titleOf({}), '')
})

test('a name is one short line of text; anything else is no name', async () => {
  const odd = await scanTranscript(write('t4.jsonl', [madeUp('Kept'), named(7), named(''), named('   '), named(null), { type: 'custom-title' }]), '', null)
  assert.equal(titleOf(odd), 'Kept') // none of the odd ones took the place of a real name
  const long = await scanTranscript(write('t5.jsonl', [named(`  Two\nlines\tand xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`)]), '', null)
  assert.equal(titleOf(long).length, 80)
  assert.ok(titleOf(long).startsWith('Two lines and x'))
})

test('a name written before the feed window counts, and so does one that arrives in a later read', async () => {
  const filler = said('x'.repeat(1000))
  const file = write('t6.jsonl', [named('Early name'), ...Array.from({ length: 4600 }, () => filler)])
  const first = await scanTranscript(file, '', null)
  assert.ok(first.feedFrom > 0, 'the file must be longer than the feed window for this test to mean anything')
  assert.equal(titleOf(first), 'Early name')
  fs.appendFileSync(file, JSON.stringify(named('Renamed')) + '\n')
  assert.equal(titleOf(await scanTranscript(file, '', null)), 'Renamed')
})
