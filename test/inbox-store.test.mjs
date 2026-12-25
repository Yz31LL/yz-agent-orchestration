// Tests for inbox-store.mjs: the Inbox's read mark, one small file in the data folder.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-store-test-'))
process.env.FACTORY_DATA_DIR = DIR
const { INBOX_FILE, readInboxMark, markInboxRead } = await import('../inbox-store.mjs')

const NOW = Date.parse('2026-12-25T12:00:00.000Z')
const iso = t => new Date(t).toISOString()
const fresh = name => path.join(DIR, name, 'inbox.json')
const stored = file => JSON.parse(fs.readFileSync(file, 'utf8'))

test('the mark lives in inbox.json in the data folder', () => {
  assert.equal(path.basename(INBOX_FILE), 'inbox.json')
  assert.ok(path.resolve(INBOX_FILE).toLowerCase().includes(path.basename(DIR).toLowerCase()), 'under the data folder the test set')
})

test('a fresh install starts at now, so nothing old is new, and the mark stays where it was put', () => {
  const file = fresh('a')
  assert.deepEqual(readInboxMark(file, NOW), { readAt: iso(NOW) })
  assert.deepEqual(stored(file), { readAt: iso(NOW) })
  assert.deepEqual(readInboxMark(file, NOW + 3_600_000), { readAt: iso(NOW) }) // an hour later: still the first mark
})

test('Mark read moves the mark to now', () => {
  const file = fresh('b')
  readInboxMark(file, NOW)
  assert.deepEqual(markInboxRead(file, NOW + 60_000), { readAt: iso(NOW + 60_000) })
  assert.deepEqual(readInboxMark(file, NOW + 120_000), { readAt: iso(NOW + 60_000) })
})

test('a file that does not parse, holds no time, or holds a time in the future starts again at now', () => {
  for (const [name, text] of [['c', '{ not json'], ['d', '{"readAt":"soon"}'], ['e', `{"readAt":"${iso(NOW + 86_400_000)}"}`], ['f', '[]']]) {
    const file = fresh(name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
    assert.deepEqual(readInboxMark(file, NOW), { readAt: iso(NOW) }, name)
    assert.deepEqual(stored(file), { readAt: iso(NOW) }, name)
  }
})

test('reading never throws, even where nothing can be written', () => {
  const blocked = path.join(DIR, 'a', 'inbox.json', 'inbox.json') // its folder is a FILE: nothing can be made there
  assert.deepEqual(readInboxMark(blocked, NOW), { readAt: iso(NOW) })
  assert.throws(() => markInboxRead(blocked, NOW))
})
