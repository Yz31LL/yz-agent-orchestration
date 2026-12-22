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
import { CONFIG } from './config.mjs'
import { gitFacts } from './flow-git.mjs'
import { treeKeys } from './flow-keys.mjs'
import { DATA_DIR, listFlows, readFlow, writeFlow } from './flows.mjs'
import { beat, registerLoop } from './heal-beats.mjs'
import { advance, isSolo, SOLO } from './solo-flow.mjs'
import { isTrashed } from './trash.mjs'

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

// ═══ The watch ═══

const EVERY_MS = 20_000
const LANDED_EVERY_MS = 60_000 // git is asked this often at most: landed only finishes a flow sooner than 30 minutes
const FRESH_MS = 60_000 // server.mjs describeAgent: a transcript written this recently means the session is working

const ms = iso => Date.parse(iso)
/** The flow this session was last read on: the one it is on now, for Home's Walkthrough link. */
function newestFor(flows, sessionId) {
  let best = null
  for (const f of flows) {
    const at = ms(f.solo.sessions[sessionId]?.readTo)
    if (!Number.isNaN(at) && (!best || at > best.at)) best = { at, id: f.id }
  }
  return best?.id || ''
}
/** True when a flow file is at this id: one the store did not list as a solo flow, so not ours to write over. */
function taken(id) {
  try {
    return readFlow(id) != null
  } catch {
    return true // a file that does not parse is still a file
  }
}

/**
 * The solo watcher: tick() is one pass (it resolves 'busy' when one is running already, and never rejects), start()
 * runs one now and every 20 seconds, walkthroughOf(sessionId) is the flow a session is on now. `deps` are the
 * server's own readers (server.mjs builds them), so a test can stand in for each.
 */
export function makeSoloWatch({ sessions, scan, waits = () => [], worktrees = async () => [], tickets = () => ({}), git, facts = gitFacts, ownIds = () => [], config = () => CONFIG, now = () => Date.now(), log = console.error, every = EVERY_MS, readFile = READ_FILE } = {}) {
  let ticking = false
  let points = null // session id -> ISO, read from the file on the first pass
  let open = [] // the open tasks that hold a commit, as of the last pass: what git is asked about
  let landed = new Map() // task key -> { sha: the last commit git was asked about, ok: true when that one landed }
  let landedAt = 0
  let onNow = new Map() // session id -> the flow it is on now
  const said = new Set() // each failure is said ONCE, and again only after it went away

  function say(key, line) {
    if (said.has(key)) return
    said.add(key)
    log(line)
  }

  /** The solo sessions with their events and what each is doing. One whose transcript cannot be read is left out. */
  async function gather(solo, trees, at) {
    const waiting = new Set(waits().map(w => w.sessionId)) // after sessions(): the server's list of waits is read from it
    const out = []
    for (const s of solo) {
      try {
        const sc = await scan(s, trees)
        said.delete(`scan:${s.sessionId}`)
        if (!sc) continue // no transcript yet: a session opened and not spoken to
        const working = s.status === 'busy' || (sc.mtime != null && at - ms(sc.mtime) < FRESH_MS)
        out.push({ sessionId: s.sessionId, name: s.name, events: sc.feed.events, live: liveWord({ status: s.status, working, transcriptAt: sc.mtime, waiting: waiting.has(s.sessionId) }, at) })
      } catch (err) {
        if (err?.code === 'ENOENT') continue // the same: its transcript file is not there yet
        say(`scan:${s.sessionId}`, `solo: the transcript of session ${s.sessionId} could not be read: ${err?.message || err}`)
      }
    }
    return out
  }

  /** Ask git which open tasks landed, once a minute at most. A check that fails counts as nothing landed. */
  async function refreshLanded(trees, at) {
    if (!open.length) {
      landed = new Map()
      return
    }
    if (at - landedAt < LANDED_EVERY_MS) return
    landedAt = at
    try {
      const found = await facts(git, open, Math.min(...open.map(t => t.firstT)), trees)
      // the sha stays with the answer: it is kept up to a minute, and a commit made since is not what git was asked about
      landed = new Map(open.map(t => [t.key, { sha: t.sha, ok: hasLanded(found.get(t.key), t.sha) }]))
      said.delete('landed')
    } catch (err) {
      landed = new Map()
      say('landed', `solo: the landed check failed: ${err?.message || err}`)
    }
  }

  /**
   * Read the stored walkthroughs, work out what changed, write it. ⚠️ ONE synchronous block, no await: a press on
   * Archive or Delete is handled before it or after it, never in the middle, so the watcher cannot write a flow back
   * over the user's change.
   */
  function store(solo, trees, at) {
    const stored = listFlows({ solo: true, archived: 'any' }).flows.map(({ derived, ...flow }) => flow) // `derived` is listFlows' own: never stored
    const known = new Set(stored.map(f => f.id))
    const titles = tickets()
    const ctx = {
      ...treeKeys(trees),
      titleOf: key => (key.startsWith('wt:') ? '' : key.split('+').map(id => titles[id]?.title).find(Boolean) || ''),
      // landed only for the commit the walkthrough holds NOW (solo-flow.mjs hands over the flow as it stands)
      landed: (key, flow) => {
        const a = landed.get(key)
        return a?.ok === true && a.sha === lastCommit(flow)
      },
    }
    const onError = (id, err) => say(`steps:${id}`, `solo: the events of session ${id} could not be turned into steps: ${err?.message || err}`)
    const changed = advance({ sessions: solo, stored, trashed: { has: isTrashed }, readPoints: points, now: at, ctx, onError })
    const after = new Map(stored.map(f => [f.id, f]))
    for (const flow of changed) {
      // A file is at this id that the store did not list as a walkthrough: an older ordinary flow, or one that no
      // longer validates. Never written over.
      if (!known.has(flow.id) && taken(flow.id)) {
        say(`taken:${flow.id}`, `solo: ${flow.id} is not written: a flow that is not a walkthrough already has that id.`)
        continue
      }
      try {
        writeFlow(flow)
        after.set(flow.id, flow)
        said.delete(`write:${flow.id}`)
      } catch (err) {
        say(`write:${flow.id}`, `solo: ${flow.id} could not be written: ${err?.message || err}`)
      }
    }
    const flows = [...after.values()]
    const moved = bumpReadPoints(points, flows)
    const cut = pruneReadPoints(points, at)
    if (moved || cut) saveReadPoints(points, readFile)
    open = flows
      .filter(f => f.status !== 'done' && f.solo.task !== 'none')
      .map(f => ({ key: f.solo.task, ids: f.tickets || [], firstT: ms(f.createdAt), sha: lastCommit(f) }))
      .filter(t => t.sha && Number.isFinite(t.firstT))
    onNow = new Map(solo.map(s => [s.sessionId, newestFor(flows, s.sessionId)]).filter(([, id]) => id))
  }

  async function tick() {
    if (ticking) return 'busy'
    ticking = true
    const t = Date.now()
    try {
      const at = now()
      points ??= loadReadPoints(readFile)
      const c = config()
      const own = new Set(ownIds())
      // `own`: a run the dashboard itself started. The Ask drawer chat is known by its id; any headless run says
      // sdk-cli (a walkthrough is for a session someone sits in).
      const solo = (await sessions()).filter(s => isSolo({ ...s, own: own.has(s.sessionId) || s.entrypoint === 'sdk-cli' }, c))
      const trees = solo.length || open.length ? await worktrees() : []
      const read = await gather(solo, trees, at)
      await refreshLanded(trees, at)
      store(read, trees, at)
      said.delete('pass')
      return 'done'
    } catch (err) {
      say('pass', `solo: the pass failed: ${err?.message || err}`)
      return 'failed'
    } finally {
      ticking = false
      beat('solo', Date.now() - t) // the watchdog's heartbeat (heal-beats.mjs)
    }
  }

  function start() {
    // the watchdog's one restart drops a hung pass's guard and runs one more
    registerLoop('solo', { label: 'Solo walkthroughs (a flow for work done without the orchestration)', everyMs: every, restart: () => ((ticking = false), tick()) })
    void tick()
    return setInterval(() => void tick(), every).unref()
  }

  return { tick, start, walkthroughOf: sessionId => onNow.get(sessionId) || '' }
}
