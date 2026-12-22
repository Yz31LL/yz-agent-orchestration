// Solo walkthroughs: the wiring. solo-flow.mjs holds the rules (pure: sessions, events and stored flows in, the flows
// to write out); this file reads the sessions and their transcripts, runs one pass every 20 seconds and writes what
// changed. Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md, section 4.
//
//   liveWord(session facts, now)     what a session is doing, in the store's words (the Agents diagram's rule)
//   loadReadPoints / bumpReadPoints / pruneReadPoints / saveReadPoints
//                                    how far each session was read, in data/solo-read.json: kept apart from the flows
//                                    so deleting a walkthrough never makes its session be read again
//   lastCommit(flow), hasLanded(fact, sha)   the finish rule's git half
//   makeSoloWatch(deps)              { tick, start, walkthroughOf }
//
// ⚠️ This is the ONLY writer of a solo flow. It calls no model. It never reads a transcript the status route does not
// already read (the same cached scan, transcripts.mjs scanTranscript).

import fs from 'node:fs'
import path from 'node:path'

import { writeAtomic } from './atomic-write.mjs'
import { DATA_DIR } from './flows.mjs'
import { SOLO } from './solo-flow.mjs'

// ═══ The live word ═══

export const QUIET_MS = 5 * 60_000 // MUST CHANGE IN LOCKSTEP with public/pipeline-live.js QUIET_MS

/**
 * What a session is doing, in the words the store takes (flows.mjs SOLO_LIVE). The same rule as the Agents diagram
 * (public/pipeline-live.js state): waiting on you first; then working, or quiet once its transcript has been still
 * for five minutes; else idle. `working` is the server's own test (server.mjs describeAgent): the registry says busy,
 * or the transcript was written in the last minute.
 */
export function liveWord({ status, working, transcriptAt, waiting }, now) {
  if (waiting || status === 'waiting') return 'waiting'
  if (!working) return 'idle'
  const t = transcriptAt ? Date.parse(transcriptAt) : NaN
  return !Number.isNaN(t) && now - t >= QUIET_MS ? 'quiet' : 'working'
}

// ═══ The read points ═══

export const READ_FILE = path.join(DATA_DIR, 'solo-read.json')
// A read point this old is dropped. Safe: an event older than SOLO.firstStartMs cannot start a flow, and a flow that
// still exists holds its own `readTo`.
const KEEP_MS = 2 * SOLO.firstStartMs

/** session id -> the newest time that session was read to (ISO). A missing or unreadable file is no points. */
export function loadReadPoints(file = READ_FILE) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    return new Map(Object.entries(raw).filter(([, at]) => typeof at === 'string' && !Number.isNaN(Date.parse(at))))
  } catch {
    return new Map()
  }
}

/** Move each session's point forward to the newest `readTo` any of these flows holds. True when one moved. */
export function bumpReadPoints(points, flows) {
  let moved = false
  for (const f of flows) {
    for (const [id, s] of Object.entries(f.solo?.sessions || {})) {
      const have = Date.parse(points.get(id))
      if (!(Date.parse(s?.readTo) > (Number.isNaN(have) ? -Infinity : have))) continue
      points.set(id, s.readTo)
      moved = true
    }
  }
  return moved
}

/** Drop the points too old to matter (KEEP_MS). True when one went. */
export function pruneReadPoints(points, now) {
  let cut = false
  for (const [id, at] of points) {
    if (now - Date.parse(at) <= KEEP_MS) continue
    points.delete(id)
    cut = true
  }
  return cut
}

export function saveReadPoints(points, file = READ_FILE) {
  writeAtomic(file, JSON.stringify(Object.fromEntries(points), null, 1))
}

// ═══ Landed ═══

const SHA_MIN = 7 // a short sha from git's own commit line

/** The newest commit a walkthrough saw its session make (a short sha), or ''. A commit step that failed made none. */
export const lastCommit = flow => (flow.nodes || []).filter(n => n.solo?.kind === 'commit' && !n.solo.failed).flatMap(n => n.solo.commits || []).at(-1) || ''

/**
 * True when the commit the walkthrough last saw (`sha`) is the tip of the task's newest branch AND that tip is in a
 * level (flow-git.mjs gitFacts: `reached`). ⚠️ The tip must be the walkthrough's OWN commit: a branch just cut from
 * dev is already in dev, and without this a walkthrough would close every time its session paused. Anything else (a
 * squash merge, a deleted branch, an amended commit) is not landed, and the 30 minute rule finishes the flow.
 */
export function hasLanded(fact, sha) {
  const tip = fact?.newest?.sha
  const r = fact?.reached
  return Boolean(sha && sha.length >= SHA_MIN && typeof tip === 'string' && tip.startsWith(sha) && r && (r.followup || r.dev || r.stage))
}
