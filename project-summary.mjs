// One All projects card, worked out from what the lens read (project-lens.mjs). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 2.
//
// PURE: no file is read here, so every state and every figure is a unit test (test/project-summary.test.mjs).
//
//   stateOf({ waiting, online, busy, open, blocked, lastMove, now })   one of the five states
//   summarize({ project, watched, flows, sessions, waits, spend, tokens, lastMove, latest, problems, now }) -> Card
//   orderCards(cards)   the order they are SHOWN in       totals(cards)   the strip across the top
//   noticedCard(orch, waiting)   a folder the dashboard only noticed (no done or cost figures: nothing is recorded)
//
// ⚠️ TWO ORDERS, on purpose. The state is DECIDED waiting, offline, working, stuck, idle: a project with an open
// question and no session is Waiting on you (the answer is sent when a session opens), and a project with a busy
// agent is Working even when one flow is blocked. The cards are SHOWN by how much they need you: CARD_ORDER.
//
// A DAY is the local calendar day (token-usage.mjs localDay, as spend.mjs counts today), and THE WEEK is today and
// the 6 local days before it, for done and cost alike: token totals are kept per local day.
// A FLOW IS FINISHED at the newest pass it records (QA, Security, Senior), else at its last update. The scorecard's
// own time (completed.mjs finishedAt) needs the project's pipeline graph, which only the watched project has built.

import { localDay } from './token-usage.mjs'

/** No agent moved for this long, with flows open: Stuck. A constant, not a setting. */
export const STUCK_AFTER_MS = 30 * 60_000
/** The order the cards are shown in. */
export const CARD_ORDER = Object.freeze(['waiting', 'stuck', 'working', 'idle', 'offline'])

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const timeOf = v => {
  const t = typeof v === 'number' ? v : Date.parse(v)
  return Number.isFinite(t) ? t : null
}
const CLOSED = new Set(['done', 'dropped'])

/** Today and the 6 local days before it, as day keys, today first. */
export function weekDays(now) {
  const d = new Date(now)
  return Array.from({ length: 7 }, (_, i) => localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i).getTime()))
}

/** How many questions of this flow still wait for an answer; none on a finished, dropped or archived flow. */
export function openAsks(flow) {
  if (!isObj(flow) || flow.archivedAt || CLOSED.has(flow.status)) return 0
  return (Array.isArray(flow.nodes) ? flow.nodes : []).filter(n => n?.type === 'ask' && n.answer == null).length
}

/** When a done flow finished, in ms; null for a flow that is not done or has no usable time. */
export function doneTime(flow) {
  if (!isObj(flow) || flow.status !== 'done') return null
  const qa = isObj(flow.qa) ? flow.qa : null
  const passes = [
    qa?.status === 'passed' ? timeOf(qa.at) : null,
    qa?.status === 'passed' && qa.security?.status === 'passed' ? timeOf(qa.security.at) : null,
    flow.senior?.status === 'passed' ? timeOf(flow.senior.at) : null,
  ].filter(t => t !== null)
  return passes.length ? Math.max(...passes) : timeOf(flow.updatedAt)
}

export function stateOf({ waiting = 0, online = 0, busy = 0, open = 0, blocked = 0, lastMove = null, now }) {
  if (waiting > 0) return 'waiting'
  if (online === 0) return 'offline'
  if (busy > 0) return 'working'
  if (blocked > 0) return 'stuck'
  if (open > 0 && lastMove !== null && now - lastMove > STUCK_AFTER_MS) return 'stuck'
  return 'idle'
}

/** What got done: orchestrated flows only; solo walkthroughs are counted apart. */
function doneFigures(flows, now) {
  const week = new Set(weekDays(now))
  const today = localDay(now)
  const within = t => t !== null && t <= now && week.has(localDay(t))
  const work = flows.filter(f => !f.solo)
  const live = work.filter(f => !f.archivedAt)
  const finished = work.map(doneTime).filter(within)
  return {
    today: finished.filter(t => localDay(t) === today).length,
    week: finished.length,
    prs: work.filter(f => within(timeOf(f.output?.pr?.openedAt))).length,
    open: live.filter(f => f.status === 'open' || f.status === 'blocked').length,
    blocked: live.filter(f => f.status === 'blocked').length,
    solo: flows.filter(f => f.solo && !f.archivedAt && f.status === 'open').length,
  }
}

/** What it costs: the dashboard's own paid turns (`spend`: [{ t, usd }]) plus the agents' tokens (`tokens`, in dollars). */
function costFigures(spend, tokens, now) {
  const week = new Set(weekDays(now))
  const today = localDay(now)
  let turnsToday = 0
  let turnsWeek = 0
  for (const l of Array.isArray(spend) ? spend : []) {
    if (!isObj(l) || !(l.usd > 0) || !Number.isFinite(l.t) || l.t > now) continue
    const day = localDay(l.t)
    if (!week.has(day)) continue
    turnsWeek += l.usd
    if (day === today) turnsToday += l.usd
  }
  const agents = isObj(tokens) ? tokens : null
  return {
    today: turnsToday + (agents?.today || 0),
    week: turnsWeek + (agents?.week || 0),
    counting: !agents || agents.counting === true,
    parts: { turnsToday, turnsWeek, agentsToday: agents ? agents.today || 0 : null, agentsWeek: agents ? agents.week || 0 : null },
  }
}

export function summarize({ project, watched = false, flows = [], sessions = [], waits = [], spend = [], tokens = null, lastMove = null, latest = null, problems = [], now = Date.now() }) {
  const list = (Array.isArray(flows) ? flows : []).filter(isObj)
  const done = doneFigures(list, now)
  const live = Array.isArray(sessions) ? sessions : []
  const waiting = (Array.isArray(waits) ? waits.length : 0) + list.filter(f => !f.solo).reduce((n, f) => n + openAsks(f), 0)
  const busy = live.filter(s => s?.status === 'busy').length
  return {
    id: project.id,
    name: project.name,
    watched: !!watched,
    state: stateOf({ waiting, online: live.length, busy, open: done.open, blocked: done.blocked, lastMove, now }),
    waiting,
    online: live.length,
    busy,
    latest,
    done: { today: done.today, week: done.week, prs: done.prs, open: done.open, solo: done.solo },
    cost: costFigures(spend, tokens, now),
    problems: [...(Array.isArray(problems) ? problems : [])],
  }
}

/** The cards in the order they are shown: by state, then the watched project, then by name. */
export function orderCards(cards) {
  const rank = c => { const i = CARD_ORDER.indexOf(c.state); return i < 0 ? CARD_ORDER.length : i }
  return [...cards].sort((a, b) => rank(a) - rank(b) || Number(!!b.watched) - Number(!!a.watched) || String(a.name).localeCompare(String(b.name)))
}

/** The strip across the top, summed over the added projects. */
export function totals(cards) {
  const out = { waiting: 0, working: 0, costToday: 0, counting: false }
  for (const c of cards) {
    out.waiting += c.waiting || 0
    out.working += c.busy || 0
    out.costToday += c.cost?.today || 0
    if (!c.cost || c.cost.counting) out.counting = true
  }
  return out
}

/** A folder the dashboard only noticed (orchestration-detect.mjs group, projectId null): never its account or usage. `lastSeen` only for one that is no longer online. */
export function noticedCard(orch, waiting = 0) {
  return { key: orch.key, name: orch.name, folder: orch.folder, ide: orch.ide ?? null, online: Array.isArray(orch.agents) ? orch.agents.length : 0, busy: orch.busy || 0, waiting, lastSeen: orch.online === false ? orch.lastSeen ?? null : null }
}
