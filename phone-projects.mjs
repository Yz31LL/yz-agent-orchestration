// Every project, as the phone gets it (the Projects tab: GET /phone/api/projects, the `projects` action of
// phone-actions.mjs). Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6.
//
// PURE: lens-routes.mjs's answer, trimmed to what a 390 px screen shows and to what a phone may see.
//
//   phoneProjects(answer) -> { builtAt, totals, projects, noticed, more: { projects, noticed } }
//   phoneProject(flowsAnswer, agentsAnswer) -> null | { project, agents, flows, done, more: { agents, flows } }
//     the look inside ONE project (lens-zoom-routes.mjs flows and agents): its agents and its OPEN flows
//   phoneSteps(answer) -> { project, session, unread, steps, cursor, cutOff, more, epoch, reset }
//     an agent's steps (lens-zoom-routes.mjs steps, built with lens-steps.mjs phoneStep). `epoch` and `reset` are
//     marks, not text: they tell the phone its step numbers are no longer the server's (lens-zoom-routes.mjs THE
//     EPOCH), and each is held to its shape (a short plain string; true or false)
//
// ⚠️ WHAT NEVER GOES TO THE PHONE, taken out HERE on the server so it is never sent at all:
// - a noticed folder's path and key (the phone cannot add a project, so it has no use for where a folder is);
// - the cost parts and anything else the cards do not show;
// - the latest step is the ACTION's short label only (a tool and what it was pointed at), cut to 80 characters:
//   never a result, never a raw line. There is no phone route for either.
// ⚠️ A STEP IS PICKED AGAIN HERE, FIELD BY FIELD (phoneSteps): the server already builds it in phone form, but this
// second pick is what makes sure. If a step with a `result` were ever handed in, the result would still not be sent.
// The phone changes nothing: no Switch (it would restart the PC's server) and no Add as project.
// Whatever it is handed (nothing, text, a half-built answer), it answers a safe empty one, never a throw.

export const PHONE_LIMITS = Object.freeze({ projects: 20, noticed: 20, name: 40, latest: 80, problem: 160, problems: 3 })
const STATES = new Set(['waiting', 'stuck', 'working', 'idle', 'offline'])

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const list = v => (Array.isArray(v) ? v.filter(isObj) : [])
const count = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const cut = (s, max) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const timeText = v => (typeof v === 'string' ? v : null)
/** An epoch as lens-zoom-routes.mjs makes one (`<boot>.<scan>`): a short plain string, else nothing. */
const EPOCH = /^[A-Za-z0-9._-]{1,64}$/

function cardOf(c) {
  const done = isObj(c.done) ? c.done : {}
  const cost = isObj(c.cost) ? c.cost : null
  const latest = isObj(c.latest) ? c.latest : null
  return {
    id: String(c.id ?? ''),
    name: cut(c.name, PHONE_LIMITS.name),
    watched: c.watched === true,
    state: STATES.has(c.state) ? c.state : 'idle',
    waiting: count(c.waiting),
    online: count(c.online),
    busy: count(c.busy),
    latest: latest ? { agent: cut(latest.agent, PHONE_LIMITS.name), text: cut(latest.text, PHONE_LIMITS.latest), at: typeof latest.at === 'number' && Number.isFinite(latest.at) ? latest.at : null } : null,
    done: { today: count(done.today), week: count(done.week), prs: count(done.prs), open: count(done.open) },
    cost: cost ? { today: count(cost.today), week: count(cost.week), counting: cost.counting === true } : { today: 0, week: 0, counting: true },
    broken: c.broken === true,
    problems: (Array.isArray(c.problems) ? c.problems : []).slice(0, PHONE_LIMITS.problems).map(p => cut(p, PHONE_LIMITS.problem)),
    asOf: timeText(c.asOf),
  }
}

const noticedOf = n => ({ name: cut(n.name, PHONE_LIMITS.name), ide: typeof n.ide === 'string' ? cut(n.ide, PHONE_LIMITS.name) : null, online: count(n.online), busy: count(n.busy), waiting: count(n.waiting), lastSeen: timeText(n.lastSeen) })

export function phoneProjects(answer) {
  const a = isObj(answer) ? answer : {}
  const t = isObj(a.totals) ? a.totals : null
  const projects = list(a.projects)
  const noticed = list(a.noticed)
  return {
    builtAt: timeText(a.builtAt),
    totals: t ? { waiting: count(t.waiting), working: count(t.working), costToday: count(t.costToday), counting: t.counting === true } : { waiting: 0, working: 0, costToday: 0, counting: true },
    projects: projects.slice(0, PHONE_LIMITS.projects).map(cardOf),
    noticed: noticed.slice(0, PHONE_LIMITS.noticed).map(noticedOf),
    more: { projects: Math.max(0, projects.length - PHONE_LIMITS.projects), noticed: Math.max(0, noticed.length - PHONE_LIMITS.noticed) },
  }
}

// ═══ the look inside one project ═══

export const PHONE_ZOOM = Object.freeze({ agents: 20, flows: 20, title: 80, steps: 200, text: 1000 })

const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const seqOf = v => (Number.isSafeInteger(v) && v > 0 ? v : 0)
/** A text cut to `max` characters with its line breaks kept (an agent's words are drawn as written). */
const clip = (s, max) => {
  const t = String(s ?? '')
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const aboutOf = p => (isObj(p) ? { id: String(p.id ?? ''), name: cut(p.name, PHONE_LIMITS.name), watched: p.watched === true, missing: p.missing === true } : null)

function agentOf(a) {
  const latest = isObj(a.latest) ? a.latest : null
  return {
    sessionId: String(a.sessionId ?? ''),
    name: cut(a.name, PHONE_LIMITS.name),
    status: a.status === 'busy' ? 'busy' : 'idle',
    waiting: a.waiting === true,
    latest: latest ? { text: cut(latest.text, PHONE_LIMITS.latest), at: finite(latest.at) } : null,
  }
}

function flowOf(f) {
  const steps = isObj(f.steps) ? f.steps : {}
  return {
    id: String(f.id ?? ''),
    title: cut(f.title, PHONE_ZOOM.title),
    status: f.status === 'blocked' ? 'blocked' : 'open',
    agent: cut(f.agent, PHONE_LIMITS.name),
    solo: f.solo === true,
    asks: count(f.asks),
    steps: { done: count(steps.done), total: count(steps.total) },
  }
}

/** One project for the phone; null when neither answer names a project (it is not in the list). */
export function phoneProject(flowsAnswer, agentsAnswer) {
  const f = isObj(flowsAnswer) ? flowsAnswer : null
  const a = isObj(agentsAnswer) ? agentsAnswer : null
  const project = aboutOf(f?.project) || aboutOf(a?.project)
  if (!project) return null
  const agents = list(a?.agents)
  const open = list(f?.open)
  return {
    project,
    agents: agents.slice(0, PHONE_ZOOM.agents).map(agentOf),
    flows: open.slice(0, PHONE_ZOOM.flows).map(flowOf),
    done: list(f?.done).length, // finished in the last 7 days, as far as the PC listed them: a count, never their content
    more: { agents: Math.max(0, agents.length - PHONE_ZOOM.agents), flows: Math.max(0, open.length - PHONE_ZOOM.flows) + count(f?.left) },
  }
}

/** ONE step, picked by name. An action keeps its label and two marks; a kind this file does not know is dropped. */
function stepForPhone(s) {
  const seq = seqOf(s.seq)
  if (!seq) return null
  const head = { seq, upd: seqOf(s.upd) || seq, t: timeText(s.t) }
  if (s.kind === 'action') return { ...head, kind: 'action', label: cut(s.label, PHONE_LIMITS.latest), failed: s.failed === true, running: s.running === true }
  if (s.kind === 'said' || s.kind === 'asked') return { ...head, kind: s.kind, text: clip(s.text, PHONE_ZOOM.text) }
  if (s.kind === 'message') return { ...head, kind: 'message', from: cut(s.from, PHONE_LIMITS.name), text: clip(s.text, PHONE_ZOOM.text) }
  return null
}

export function phoneSteps(answer) {
  const a = isObj(answer) ? answer : {}
  const s = isObj(a.session) ? a.session : {}
  return {
    project: aboutOf(a.project),
    session: { sessionId: String(s.sessionId ?? ''), name: cut(s.name, PHONE_LIMITS.name), ended: s.ended === true },
    unread: a.unread === true,
    steps: list(a.steps).slice(-PHONE_ZOOM.steps).map(stepForPhone).filter(Boolean),
    cursor: count(a.cursor),
    cutOff: a.cutOff === true,
    more: a.more === true,
    epoch: typeof a.epoch === 'string' && EPOCH.test(a.epoch) ? a.epoch : '',
    reset: a.reset === true,
  }
}
