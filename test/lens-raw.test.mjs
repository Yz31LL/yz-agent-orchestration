// Tests for lens-raw.mjs: ONE line of a session file, read by its position, for the raw line behind a step (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4 level 4 and section 5). Temp files only.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { RAW_MAX, readLine } = await import('../lens-raw.mjs')
const HERE = path.dirname(fileURLToPath(import.meta.url))
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-raw-test-'))
after(() => fs.rmSync(TMP, { recursive: true, force: true }))

const A = JSON.stringify({ a: 'héllo ✓' })
const B = JSON.stringify({ b: 2 })
const lenA = Buffer.byteLength(A)
const lenB = Buffer.byteLength(B)
const file = path.join(TMP, 's.jsonl')
fs.writeFileSync(file, `${A}\n${B}\n`)

test('a whole line is read back exactly, by bytes', () => {
  assert.equal(RAW_MAX, 256 * 1024)
  assert.deepEqual(readLine(file, { pos: 0, len: lenA }), { text: A, cut: false, size: lenA })
  assert.deepEqual(readLine(file, { pos: lenA + 1, len: lenB }), { text: B, cut: false, size: lenB })
})

test('bytes that are not ONE whole line are refused', () => {
  assert.equal(readLine(file, { pos: 1, len: lenA - 1 }), null) // does not start a line
  assert.equal(readLine(file, { pos: 0, len: lenA - 2 }), null) // does not end a line
  assert.equal(readLine(file, { pos: 0, len: lenA + 1 + lenB }), null) // two lines
  assert.equal(readLine(file, { pos: lenA + 1, len: lenB + 50 }), null) // past the end of the file
  for (const bad of [null, undefined, {}, { pos: -1, len: 4 }, { pos: 0.5, len: 4 }, { pos: '0', len: 4 }, { pos: 0, len: 0 }, { pos: 0, len: 1 }]) {
    assert.equal(readLine(file, bad), null, JSON.stringify(bad))
  }
})

test('a file that was replaced or removed since reads as gone', () => {
  const f = path.join(TMP, 'replaced.jsonl')
  fs.writeFileSync(f, `${A}\n${B}\n`)
  assert.ok(readLine(f, { pos: lenA + 1, len: lenB }))
  fs.writeFileSync(f, `${JSON.stringify({ other: 'content of another length' })}\n${B}\n`)
  assert.equal(readLine(f, { pos: lenA + 1, len: lenB }), null)
  fs.writeFileSync(f, 'x'.repeat(lenA) + `\n${'y'.repeat(lenB)}\n`)
  assert.equal(readLine(f, { pos: lenA + 1, len: lenB }), null) // a line, but not JSON
  assert.equal(readLine(path.join(TMP, 'missing.jsonl'), { pos: 0, len: 4 }), null)
})

test('a long line is cut at the limit and says its full size', () => {
  const long = JSON.stringify({ big: 'x'.repeat(5000) })
  const f = path.join(TMP, 'long.jsonl')
  fs.writeFileSync(f, `${A}\n${long}\n`)
  const got = readLine(f, { pos: lenA + 1, len: long.length }, { max: 1000 })
  assert.deepEqual({ cut: got.cut, size: got.size, length: got.text.length }, { cut: true, size: long.length, length: 1000 })
  assert.equal(got.text, long.slice(0, 1000))
  fs.writeFileSync(f, `${A}\n${'z'.repeat(long.length)}\n`)
  assert.equal(readLine(f, { pos: lenA + 1, len: long.length }, { max: 1000 }), null) // a long line that does not open as JSON
})

test('a CRLF file: the carriage return is not part of the text', () => {
  const f = path.join(TMP, 'crlf.jsonl')
  fs.writeFileSync(f, `${A}\r\n${B}\r\n`)
  assert.deepEqual(readLine(f, { pos: 0, len: lenA + 1 }), { text: A, cut: false, size: lenA + 1 })
})

test('READ ONLY: it opens a file for reading and names no way to change one', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'lens-raw.mjs'), 'utf8')
  const code = src.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  for (const word of ['writeFile', 'appendFile', 'writeSync', 'rmSync', 'unlink', 'mkdir', 'rename', 'copyFile', 'truncate', 'createWriteStream']) {
    assert.ok(!code.includes(word), `lens-raw.mjs must not name ${word}`)
  }
  assert.deepEqual(/import \{([^}]*)\} from 'node:fs'/.exec(code)[1].split(',').map(s => s.trim()).sort(), ['closeSync', 'fstatSync', 'openSync', 'readSync'])
  assert.deepEqual(code.match(/openSync\([^)]*\)/g), ["openSync(file, 'r')"])
})
