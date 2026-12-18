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
//   advance({ sessions, stored, trashed, now, ctx })   one pass: the flows to write
//
// ⚠️ Only solo-watch.mjs writes what this returns. Nothing here reads or writes a file, and nothing calls a model.
// A step holds a title, times, file paths and the agent's own one-line update: never command output.

import { OUTCOME } from './flow-nodes.mjs'
import { clip } from './flow-story.mjs'
import { testOutcome } from './report.mjs'

export const SOLO = Object.freeze({
  maxSteps: 40, // steps a flow keeps; older ones are folded into `Earlier: N steps`
  idleMs: 30 * 60_000, // with no session working on it this long, a flow is done
  firstStartMs: 24 * 3_600_000, // a NEW flow only comes from events this recent: history is not backfilled
  storyLines: 8, // flow-story.mjs STORY_MAX.lines
  title: 70, // a flow title made from the user's request
  note: 160, // one note on a step
})

/** flows.mjs AGENT_LABEL: what the store accepts as a flow's agent. MUST CHANGE IN LOCKSTEP. */
const AGENT_LABEL = /^[A-Za-z0-9 ._-]{1,40}$/
const YOU = /^\s*you\s*$/i // flow-story.mjs keeps that name for the user's own story lines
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

/** The agent a solo flow is filed under: the session's name when the store takes it, else Solo. */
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
const FILES_MAX = 200 // paths one edit step remembers, to count its files across passes
const STORY_DID = 140 // flow-story.mjs STORY_MAX.did
const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const firstLine = s => String(s ?? '').trim().split('\n')[0]

/** What a step is called, from what it has counted so far. */
function titleOf(s) {
  switch (s.kind) {
    case 'explore': return 'Explored'
    case 'edit': return s.files.length ? `Edited ${s.files.length} ${s.files.length === 1 ? 'file' : 'files'}` : 'Edited via shell'
    case 'test': return s.verdict ? `Ran tests: ${s.verdict}` : 'Ran tests'
    case 'commit': return s.commits.length > 1 ? `Committed ${s.commits.length}` : 'Committed'
    case 'merge': return 'Merged'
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
      closeSteps(flow)
      last = newNode(flow, 'note', `You asked: ${clip(oneLine(firstLine(it.text)), SOLO.title) || 'something'}`, { solo: { kind: 'brief', t: it.t, t2: it.t } })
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
