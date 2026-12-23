// ONE line of a session file, read by its position: the raw line behind a step (project-lens.mjs rawLine, the
// `raw` route of lens-zoom-routes.mjs). Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4
// (level 4) and section 5.
//
//   readLine(file, { pos, len }, { max? }) -> { text, cut, size } | null
//     text   the line as the file holds it, at most `max` bytes of it (RAW_MAX, 256 KB), without its line ending
//     cut    true when the line is longer than `max`: `text` is then its first `max` bytes
//     size   the line's full length in bytes
//     null   those bytes are not ONE whole JSON line any more (the file was replaced, cut short or removed since
//            the feed placed the step), or the position is not one
//
// THE CHECKS, so a stale position never shows a slice of some other line: the byte before `pos` and the byte after
// the line are both a newline (or the file's start and end), the line opens with `{`, it holds no newline, and,
// when it is not cut, it parses as JSON. A cut line cannot be parsed, so it has the other checks only.
//
// ⚠️ READ ONLY: the file is opened with 'r' and nothing here can change a file (test/lens-raw.test.mjs).
// ⚠️ A RAW LINE CAN HOLD A SECRET: it is whatever the agent read or printed. It is served to this PC only
// (lens-zoom-routes.mjs), and there is no phone route for it.

import { closeSync, fstatSync, openSync, readSync } from 'node:fs'

export const RAW_MAX = 256 * 1024
const NEWLINE = 10
const OPEN_BRACE = 123

export function readLine(file, at, { max = RAW_MAX } = {}) {
  const pos = at?.pos
  const len = at?.len
  if (!Number.isSafeInteger(pos) || !Number.isSafeInteger(len) || pos < 0 || len < 2) return null
  let fd
  try {
    fd = openSync(file, 'r')
    const size = fstatSync(fd).size
    if (pos + len > size) return null
    const byteAt = p => {
      const one = Buffer.alloc(1)
      return readSync(fd, one, 0, 1, p) === 1 ? one[0] : -1
    }
    if (pos > 0 && byteAt(pos - 1) !== NEWLINE) return null
    if (pos + len < size && byteAt(pos + len) !== NEWLINE) return null
    const take = Math.min(len, max)
    const buf = Buffer.alloc(take)
    if (readSync(fd, buf, 0, take, pos) !== take) return null
    if (buf[0] !== OPEN_BRACE || buf.includes(NEWLINE)) return null
    const text = buf.toString('utf8')
    if (len > max) return { text, cut: true, size: len }
    JSON.parse(text) // throws when it is not one JSON value: caught below
    return { text: text.replace(/\r$/, ''), cut: false, size: len }
  } catch {
    return null
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        /* already closed */
      }
    }
  }
}
