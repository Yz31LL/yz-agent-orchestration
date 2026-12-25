// The Inbox's read mark: when the user last pressed Mark read on the News tab. Kept by the dashboard, so the news
// is new or not the same way in every browser (spec docs/superpowers/specs/2026-12-25-inbox-design.md).
//
//   data/inbox.json   { readAt: ISO }
//
//   readInboxMark(file, now)   { readAt }: never throws. A fresh install, a file that does not parse and a mark in
//                              the future all start at NOW, written at once, so nothing old is marked new and the
//                              mark then stays put until the user moves it.
//   markInboxRead(file, now)   { readAt }: the mark moved to now. Throws when the file cannot be written.
//
// ⚠️ Not master-inbox.jsonl: that is the coordinator agent's own notes (insight-inbox.mjs), never shown here.
// Writes go through atomic-write.mjs; `file` is passed by every caller so tests never touch data/.

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { writeAtomic } from './atomic-write.mjs'
import { DATA_DIR } from './factory-state.mjs'

export const INBOX_FILE = path.join(DATA_DIR, 'inbox.json')

const isTime = v => typeof v === 'string' && !Number.isNaN(Date.parse(v))

function write(file, now) {
  const readAt = new Date(now).toISOString()
  writeAtomic(file, `${JSON.stringify({ readAt }, null, 2)}\n`)
  return { readAt }
}

export function readInboxMark(file = INBOX_FILE, now = Date.now()) {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'))
    if (isTime(j?.readAt) && Date.parse(j.readAt) <= now) return { readAt: j.readAt }
  } catch {}
  try {
    return write(file, now)
  } catch {
    return { readAt: new Date(now).toISOString() } // it could not be kept: this read still has a mark
  }
}

export function markInboxRead(file = INBOX_FILE, now = Date.now()) {
  return write(file, now)
}
