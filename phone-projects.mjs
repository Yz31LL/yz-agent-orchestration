// Every project, as the phone gets it (the Projects tab: GET /phone/api/projects, the `projects` action of
// phone-actions.mjs). Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6.
//
// PURE: lens-routes.mjs's answer, trimmed to what a 390 px screen shows and to what a phone may see.
//
//   phoneProjects(answer) -> { builtAt, totals, projects, noticed, more: { projects, noticed } }
//
// ⚠️ WHAT NEVER GOES TO THE PHONE, taken out HERE on the server so it is never sent at all:
// - a noticed folder's path and key (the phone cannot add a project, so it has no use for where a folder is);
// - the cost parts and anything else the cards do not show;
// - the latest step is the ACTION's short label only (a tool and what it was pointed at), cut to 80 characters:
//   never a result, never a raw line. There is no phone route for either.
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
