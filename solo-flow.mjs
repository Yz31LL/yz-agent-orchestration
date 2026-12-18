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
