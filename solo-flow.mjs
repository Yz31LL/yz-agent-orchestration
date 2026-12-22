// Solo walkthroughs: the pure rules. A session working alone (not the coordinator, not a named coding agent)
// leaves no flow behind, so the dashboard writes one for each task it works on, with a `solo` field
// (flows.mjs validateSolo). Spec: docs/superpowers/specs/2026-12-18-solo-walkthrough-design.md.
//
//   isSolo(session, config)          which sessions count
//   flowIdOf(key, sessionId, t)      the flow a task becomes: one per ticket or worktree, ACROSS sessions;
//                                    untitled work belongs to the one session that did it
//   applyItems(flow, items)          events (already classified, flow-keys.mjs) -> steps and notes, ADDED to the
//                                    flow: the dashboard holds only the newest 500 events of a transcript, so a
//                                    walkthrough is never rebuilt, only extended
//   fold(flow)                       keep the newest SOLO.maxSteps steps
//   storyOf(flow)                    the newest notes as the flow's story
//   advance({ sessions, stored, trashed, readPoints, now, ctx, onError })   one pass: the flows to write
//
// ⚠️ Only solo-watch.mjs writes what this returns. Nothing here reads or writes a file, and nothing calls a model.
// A step holds a title, times, file paths and the agent's own one-line update: never command output.

import { OUTCOME } from './flow-nodes.mjs'
import { classify, keyEvents, resolveBackgroundTests } from './flow-keys.mjs'
import { AGENT_LABEL, SOLO_LIVE } from './flows.mjs'
import { clip, YOU } from './flow-story.mjs'
import { testOutcome } from './report.mjs'

export const SOLO = Object.freeze({
  maxSteps: 40, // steps a flow keeps; older ones are folded into `Earlier: N steps`
  idleMs: 30 * 60_000, // with no session working on it this long, a flow is done
  firstStartMs: 24 * 3_600_000, // a NEW flow only comes from events this recent: history is not backfilled
  pendingMs: 15 * 60_000, // a tool call with no result yet is waited on this long, then read as it stands (holdAt)
  storyLines: 8, // flow-story.mjs STORY_MAX.lines
  title: 70, // a flow title made from the user's request
  note: 160, // one note on a step
})

const TICKET = /^[A-Z]+-\d+$/
const slug = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/**
 * True for a session working alone. `own` marks a run the dashboard itself started (the Ask drawer, the stand-up
 * writer, the generators, the answer relay): solo-watch.mjs sets it. A pinned agent is an orchestration agent
 * whose session is closed.
 */
export function isSolo(session, config) {
  if (!session || session.pinned || session.own) return false
  if (session.name === config.coordinator) return false
  return !Object.hasOwn(config.codingAgents || {}, session.name ?? '')
}

/**
 * The agent a solo flow is filed under: the session's name when the store takes it (flows.mjs AGENT_LABEL, and not
 * the name flow-story.mjs YOU keeps for the user's own story lines), else Solo.
 */
export const agentOf = session => (AGENT_LABEL.test(session?.name ?? '') && !YOU.test(session.name) ? session.name : 'Solo')

/**
 * The flow a task key (flow-keys.mjs keyEvents) becomes. A ticket and a worktree have ONE flow whatever session
 * works on them. Untitled work ('none') is one session's, named by its session and the second it started.
 */
export function flowIdOf(key, sessionId, startedAt) {
  if (key === 'none') return `solo-ask-${slug(sessionId).slice(0, 8)}-${String(startedAt).replace(/\D/g, '').slice(0, 14)}`
  if (key.startsWith('wt:')) return `solo-wt-${slug(key.slice(3))}`
  return `solo-${slug(key)}`
}

/** The ticket ids in a task key: `FLIN-1+FLIN-2` is two, a worktree or untitled work none. */
export const ticketsOf = key => String(key).split('+').filter(id => TICKET.test(id))

// ═══ Steps ═══

// A run of one of these is ONE step ("Edited 6 files"); a request and a subagent stay one each.
const COLLAPSE = new Set(['explore', 'edit', 'test', 'commit', 'merge', 'push'])
// The item kinds that are steps of a walkthrough. A message to or from another agent is not: a solo session has none worth a line.
const STEP = new Set([...COLLAPSE, 'spawn'])
// A git step says whether it went through: a hook can refuse a commit, and read once, a false `Committed` would stay.
const GIT_FAILED = { commit: 'Commit failed', merge: 'Merge failed', push: 'Push failed' }
const gitFailed = it => Object.hasOwn(GIT_FAILED, it.type) && Boolean(it.ev?.isError)
const FILES_MAX = 200 // paths one edit step remembers, to count its files across passes
const STORY_DID = 140 // flow-story.mjs STORY_MAX.did
const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim()
// The harness wraps what it adds to a request in tags whose NAME holds a `-` or `_`: <system-reminder>, <command-name>,
// <local-command-stdout>, <artifact-content-authored-by-others/>, <ide_selection>. Ordinary HTML a user types (<b>)
// has no such name and is kept.
const HARNESS_NAME = '[a-z][a-z0-9]*(?:[-_][a-z0-9]+)+'
const HARNESS_BLOCK = new RegExp(`<(${HARNESS_NAME})(?:\\s[^>]*)?>[\\s\\S]*?</\\1\\s*>`, 'gi')
const HARNESS_TAG = new RegExp(`</?${HARNESS_NAME}(?:\\s[^>]*)?/?>`, 'gi')

/**
 * What the user asked, on one line: the first non-empty line once the harness tags (and what a pair of them holds)
 * are out. '' for a request that is nothing but such tags: that is no request, and it makes no step and no title.
 */
function askText(text) {
  const rest = String(text ?? '').replace(HARNESS_BLOCK, '').replace(HARNESS_TAG, '')
  return oneLine(rest.split('\n').find(line => line.trim()) || '')
}

/** What a step is called, from what it has counted so far. */
function titleOf(s) {
  if (s.failed) return GIT_FAILED[s.kind]
  const pushed = s.pushed ? ' and pushed' : '' // `git commit && git push` is one item (flow-keys.mjs classify)
  switch (s.kind) {
    case 'explore': return 'Explored'
    case 'edit': return s.files.length ? `Edited ${s.files.length} ${s.files.length === 1 ? 'file' : 'files'}` : 'Edited via shell'
    case 'test': return s.verdict ? `Ran tests: ${s.verdict}` : 'Ran tests'
    case 'commit': return `${s.commits.length > 1 ? `Committed ${s.commits.length}` : 'Committed'}${pushed}`
    case 'merge': return `Merged${pushed}`
    case 'push': return 'Pushed'
    default: return 'Spawned subagent'
  }
}

/** How a test run ended, in a word, or '' while that is not known (report.mjs testOutcome; a background run read later, flow-keys.mjs). */
function verdictOf(ev) {
  const v = ev?._later?.verdict || (ev?.result != null ? OUTCOME[testOutcome(ev)] : '')
  return v === 'pass' ? 'passed' : v === 'fail' ? 'failed' : ''
}

function newNode(flow, type, title, extra) {
  const node = { id: `n${++flow.solo.seq}`, type, title, ...extra }
  flow.nodes.push(node)
  return node
}

/** Fold one more item into the step it belongs to, and say the step again. */
function absorb(node, it) {
  const s = node.solo
  s.t2 = it.t
  if (it.type === 'edit') {
    if (it.shell) s.shell = (s.shell || 0) + 1
    else if (it.file && !s.files.includes(it.file) && s.files.length < FILES_MAX) s.files.push(it.file)
  }
  if (it.type === 'test') s.verdict = verdictOf(it.ev) || s.verdict
  if (Object.hasOwn(GIT_FAILED, it.type)) {
    // the NEWEST item of the run says whether the step failed; a push only counts when the command went through
    if (gitFailed(it)) s.failed = true
    else {
      delete s.failed
      if (it.pushed) s.pushed = true
    }
  }
  if (it.type === 'commit') {
    for (const c of it.commits || []) {
      if (!c?.sha || s.commits.includes(c.sha)) continue
      s.commits.push(c.sha)
      node.evidence = [...(node.evidence || []), { kind: 'commit', ref: c.sha, label: clip(oneLine(c.subject) || c.sha, 80) }]
    }
  }
  node.title = titleOf(s)
}

/** Every step in progress is finished: nothing more will be added to it. */
export function closeSteps(flow) {
  for (const n of flow.nodes) if (n.status === 'doing') n.status = 'done'
  return flow
}

/**
 * Add classified events (flow-keys.mjs classify, oldest first) to the flow's steps. The step in progress is
 * extended when the next item is the same kind; anything else closes it and starts a new one. The agent's own
 * prose becomes the note of the step it followed.
 */
export function applyItems(flow, items) {
  let last = flow.nodes[flow.nodes.length - 1] || null
  for (const it of items) {
    if (it.type === 'note') {
      const note = clip(oneLine(it.text), SOLO.note)
      if (last && note) last.why = note
      continue
    }
    if (it.type === 'brief') {
      const asked = clip(askText(it.text), SOLO.title)
      if (!asked) continue // nothing but harness tags (askText): no request, so no step, and the step in progress goes on
      closeSteps(flow)
      last = newNode(flow, 'note', `You asked: ${asked}`, { solo: { kind: 'brief', t: it.t, t2: it.t } })
      continue
    }
    if (!STEP.has(it.type)) continue
    const same = last?.status === 'doing' && last.solo?.kind === it.type && COLLAPSE.has(it.type)
    if (!same) {
      closeSteps(flow)
      const solo = { kind: it.type, t: it.t, t2: it.t }
      if (it.type === 'edit') solo.files = []
      if (it.type === 'commit') solo.commits = []
      last = newNode(flow, it.type === 'test' ? 'check' : 'step', '', { status: 'doing', solo })
    }
    absorb(last, it)
  }
  return flow
}

/** Keep the newest SOLO.maxSteps nodes; count the rest in solo.folded (the page says `Earlier: N steps`). */
export function fold(flow) {
  const over = flow.nodes.length - SOLO.maxSteps
  if (over > 0) {
    flow.nodes.splice(0, over)
    flow.solo.folded += over
  }
  return flow
}

/** The newest notes as the flow's story (flow-story.mjs): who, what they said, and when. */
export function storyOf(flow) {
  return flow.nodes
    .filter(n => n.why)
    .slice(-SOLO.storyLines)
    .map((n, i) => ({ id: `s${i + 1}`, who: flow.agent, did: clip(n.why, STORY_DID), at: n.solo?.t2 || flow.solo.lastAt }))
}

// ═══ One pass ═══

// A task gets a flow only once the session DID something on it: a question, or a look around, is not a walkthrough.
// A git command that failed did nothing; a test run is work whatever its verdict.
const WORK = new Set(['edit', 'test', 'commit', 'merge', 'push'])
const isWork = it => WORK.has(it.type) && !gitFailed(it)
const ms = iso => Date.parse(iso)
// What a session is doing, in a word the store takes (flows.mjs SOLO_LIVE). The transcript feed has words of its own
// (`active`): any other word is read as idle, or the flow would fail validateFlow on every pass.
const liveOf = session => (SOLO_LIVE.includes(session?.live) ? session.live : 'idle')
// classify (flow-keys.mjs) asks these of its context for messages between agents; a solo session's are not steps.
const CLASSIFY_CTX = { nameOf: (key, fallback) => fallback || key || '', coordinator: '', subById: new Map() }

/** The newest time this session was read to, on any flow, and that flow. */
function lastRead(flows, sessionId) {
  let best = null
  for (const f of flows.values()) {
    const at = f.solo.sessions[sessionId]?.readTo
    if (at && (!best || ms(at) > ms(best.at))) best = { at, flow: f }
  }
  return best
}

function newFlow(id, key, session, items, ctx, at) {
  // the first real request: one that is nothing but harness tags (askText) is no title
  const asked = clip(items.filter(it => it.type === 'brief').map(it => askText(it.text)).find(Boolean) || '', SOLO.title)
  const title = key === 'none' ? asked || 'Untitled work' : oneLine(ctx.titleOf(key)) || (key.startsWith('wt:') ? key.slice(3) : key)
  return {
    id, title, agent: agentOf(session), tickets: ticketsOf(key), status: 'open', why: '', createdAt: at, updatedAt: at, nodes: [],
    solo: { task: key, sessions: {}, lastAt: at, folded: 0, seq: 0, live: 'idle' },
  }
}

/**
 * The time this session's reading waits at on this pass, or Infinity. A tool call is in the feed BEFORE its result
 * is (transcripts.mjs sets `doneAt` when the result arrives). Read then, a test would be filed with no verdict and
 * `readTo` would move past it for good. So nothing at or after the time of the first call still running is read:
 * by TIME, not by position, because what the agent said and the call it made in one message share a time, and
 * `readTo` is a time too. A result that never comes (a killed session) must not stall the walkthrough, so after
 * SOLO.pendingMs the call is read as it stands.
 */
function holdAt(events, now) {
  const pending = events.find(e => e.kind === 'tool' && !e.doneAt && now - ms(e.t) < SOLO.pendingMs)
  return pending ? ms(pending.t) : Infinity
}

/**
 * One session's new events, sorted into the flows they belong to. Returns the id of the flow the session is on
 * now (its newest event's), or null. Its changes (steps added, flows created) reach `flows` only when the whole
 * session went through.
 */
function advanceSession(session, flows, { trashed, readPoints, now, ctx }) {
  const events = session.events.filter(e => e?.t)
  resolveBackgroundTests(events)
  const keys = keyEvents(events, ctx)
  const hold = holdAt(events, now)
  const read = lastRead(flows, session.sessionId)
  // The read point is the newest of: a stored flow's, and the one the caller kept (solo-watch.mjs). A flow the user
  // deleted takes its `readTo` with it, and without the kept one its events would be read again into another flow.
  const kept = ms(readPoints.get(session.sessionId))
  const readTo = Math.max(read ? ms(read.at) : -Infinity, Number.isNaN(kept) ? -Infinity : kept)
  // the stored flow this session was last on: none when the flow that holds the read point is gone
  const last = read && ms(read.at) >= readTo ? read.flow : null
  // untitled work continues the flow this session was last on when that one is untitled too, until a ticket comes between
  let ask = last?.solo.task === 'none' ? last.id : null
  const batches = new Map() // flow id -> { key, items }
  let current = null
  events.forEach((e, i) => {
    const key = keys[i]
    let id
    if (key === 'none') {
      if (ms(e.t) <= readTo) {
        // already folded in, or passed over, on an earlier pass. It was this session's untitled flow if that is
        // the flow it was last read on; a later event in the feed says otherwise by setting `current` again.
        current = last?.solo.task === 'none' ? last.id : null
        return
      }
      ask ??= flowIdOf('none', session.sessionId, e.t)
      id = ask
    } else {
      if (ms(e.t) > readTo) ask = null
      id = flowIdOf(key, session.sessionId, e.t)
    }
    current = id
    if (ms(e.t) >= hold) return // waits for a result (holdAt); the session is still ON this flow
    // Read ONCE. keyEvents can file an earlier event under another task once a later event names one, so the check
    // is the session's read point on ANY flow, not this flow's: a step must never be written into two flows.
    if (ms(e.t) <= readTo) return
    if (!flows.has(id) && ms(e.t) < now - SOLO.firstStartMs) return
    const it = classify(e, { briefFrom: 'You' }, { ...CLASSIFY_CTX, ...ctx })
    if (!it) return
    if (!batches.has(id)) batches.set(id, { key, items: [] })
    batches.get(id).items.push(it)
  })
  const touched = new Map() // flow id -> this session's copy of it, written to `flows` only once every batch is in
  for (const [id, { key, items }] of batches) {
    let flow = flows.has(id) ? structuredClone(flows.get(id)) : null
    if (!flow) {
      if (trashed.has(id) || !items.some(isWork)) continue
      flow = newFlow(id, key, session, items, ctx, items[0].t)
    }
    applyItems(flow, items)
    const at = items[items.length - 1].t
    flow.solo.sessions[session.sessionId] = { readTo: at }
    if (ms(at) > ms(flow.solo.lastAt)) flow.solo.lastAt = at
    flow.status = 'open' // new work reopens a finished flow
    touched.set(id, flow)
  }
  // All or nothing. A half-written pass would move the read point (the newest readTo on any flow) past events that
  // were never turned into steps, and the next pass would never read them. A throw above leaves `flows` untouched.
  for (const [id, flow] of touched) flows.set(id, flow)
  return current && flows.has(current) ? current : null
}

/**
 * ctx.landed, where a check that throws counts as not landed: one bad git call must not stop the pass. It is handed
 * the flow as it stands NOW, steps of this pass included, so the caller can hold its answer to the flow's last commit
 * (solo-watch.mjs): an answer about an older commit must not finish a walkthrough that has made a newer one since.
 */
function landed(ctx, task, flow) {
  try {
    return Boolean(ctx.landed(task, flow))
  } catch {
    return false
  }
}

/**
 * One pass. `stored`: the solo flows on disk, without the `derived` field listFlows adds. `trashed`: anything with
 * `has(id)`, true for a flow that waits in the archive (it is not made again). `readPoints`: session id -> the
 * newest time that session was ever read to, kept by the caller so it outlives a deleted flow. `onError(sessionId,
 * err)`: told when one session's pass throws (its changes are dropped, the other sessions go on). Returns only the
 * flows that changed.
 */
export function advance({ sessions, stored, trashed = new Set(), readPoints = new Map(), now, ctx, onError = () => {} }) {
  const flows = new Map(stored.map(f => [f.id, structuredClone(f)]))
  const before = new Map(stored.map(f => [f.id, JSON.stringify(f)]))
  const on = new Map() // flow id -> what the session on it is doing
  for (const s of sessions) {
    try {
      const id = advanceSession(s, flows, { trashed, readPoints, now, ctx })
      const live = liveOf(s)
      if (id && (live !== 'idle' || !on.has(id))) on.set(id, live)
    } catch (err) {
      // one session that cannot be turned into steps must not stop the others; the caller says it (solo-watch.mjs
      // logs it once per session)
      onError(s?.sessionId, err)
    }
  }
  const changed = []
  for (const flow of flows.values()) {
    const live = on.get(flow.id) || 'idle'
    flow.solo.live = live
    // Done once no session is working on it AND its branch landed or 30 minutes passed. A session still on it keeps
    // it open, landed or not (new work reopens a flow). Quiet first: landed is a git check, asked only when needed.
    const quiet = now - ms(flow.solo.lastAt) >= SOLO.idleMs
    if (live === 'idle' && flow.status !== 'done' && (quiet || landed(ctx, flow.solo.task, flow))) flow.status = 'done'
    if (flow.status === 'done') closeSteps(flow)
    else if (!on.has(flow.id)) closeSteps(flow) // nobody is on it now: nothing is in progress, though it is not done yet
    fold(flow)
    const story = storyOf(flow)
    if (story.length) flow.output = { ...(flow.output || {}), story }
    if (before.get(flow.id) !== JSON.stringify(flow)) changed.push(flow)
  }
  return changed
}
