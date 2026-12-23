# All Projects, Part 1 (the all-projects view) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One page, All projects, that shows every project on this machine at once: what is happening right now first, then what got done and what it costs, for the PC and the phone.

**Architecture:** A read-only lens (`project-lens.mjs`) reads one project's flows, sessions, waits and spend straight from its own folder, never through the modules that fix their folder at import. A pure summary (`project-summary.mjs`) turns that into one card. `lens-cost.mjs` counts agent tokens with the existing token index, kept in a cache under the data root. `lens-routes.mjs` builds every card on a 10 second tick and serves `GET /api/all-projects`; the page (`public/all-projects.js`) and the phone tab (`public/phone-projects.js`) draw it.

**Tech Stack:** Node 20+ ESM, no dependencies. Browser files are plain scripts (an IIFE that sets ONE `window.X`). Tests: `node:test` and `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-12-23-all-projects-design.md` (sections 1, 2, 3, 5, 6, 7, 8, 9 and Part 1 of section 10). Part 2 (the zoom path) has its own plan later and is NOT built here.

## Global Constraints

- **Worktree:** `C:\Users\jjt_j\agent-dashboard\.worktrees\all-projects`, branch `feat/all-projects`. Never work on `main`.
- **No new dependencies.** No build step. No CI.
- **The lens never writes.** `project-lens.mjs` imports no write function of `node:fs`, nothing from `atomic-write.mjs`, and no writer of `flows.mjs`. The one file this feature writes is the token cache, `data/lens-cache/<projectId>-tokens.json` under the data ROOT, owned by `lens-cost.mjs`.
- **Reads only.** `GET /api/all-projects` and `GET /phone/api/projects` answer GET (and HEAD on the PC); anything else is 405.
- **Ids before paths.** A project id must match `PROJECT_ID` (`/^[a-z0-9][a-z0-9-]{0,39}$/`) and be in the list. A flow id must match `/^[a-z0-9-]{1,80}$/`. A session id must match `/^[A-Za-z0-9_-]{1,100}$/`.
- **Constants, not settings:** `STUCK_AFTER_MS = 30 * 60_000`; the tick is 10 000 ms; a cost recount is at most once every 60 000 ms per project, one project at a time.
- **The five states and their exact words:** `waiting` "Waiting on you", `stuck` "Stuck", `working` "Working", `idle` "Idle", `offline` "Offline". Decided in the order waiting, offline, working, stuck, idle. SHOWN in the order waiting, stuck, working, idle, offline; inside a state the watched project first, then by name.
- **Other exact words on the page:** `watched`, `not watched`, `counting`, `estimate`, `Add as project`, `Switch to this project`, `as of`.
- **Everything read from a file is escaped where it is drawn.** Never put flow, session or folder text into markup unescaped.
- **Browser files:** the pure half comes BEFORE `if (!window.document) return`, so a test can run the file in a `vm` with a bare `window`.
- **Data-bound tests** set `process.env.FACTORY_DATA_DIR` to a fresh temp folder BEFORE importing any module, then import with `await import(...)`. No test touches the real `data/` folder.
- **`package.json` `checkList`** is ONE 12 KB line of `node --check <file>` joined by ` && `. Every new `.mjs` and `.js` file is added to it, and it must still END with `node --check public/glow.js`. Never print package.json with grep or cat. Add a file with the snippet in Task 1, Step 6 (change only the file name).
- **Line endings:** the working tree is CRLF (`core.autocrlf=true`). Never use `sed -i`. Edit with the editor tools.
- **Never touch the running dashboard** (ports 4317 and 4318, the main checkout). A manual check uses its own server on port 4319 with scratch data (Task 9).
- **Commits:** the controller commits, never a subagent. Subjects are plain-English sentences. No double quote and no apostrophe anywhere in a commit message. No attribution lines of any kind.
- **Run one test file:** `node --test test/<name>.test.mjs`. **Whole suite** (about 70 s): `node --test --test-reporter=tap test/*.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`. **Syntax check:** `node tools/check.mjs`.

## Corrections to the spec, made while planning

These are already written into the spec in the same commit as this plan:

1. **The lens does not call `derive`.** `derive` (flows.mjs) looks words up in the WATCHED project's glossary. The lens validates a flow with `validateFlow` and the summary counts open questions itself (`openAsks`).
2. **A flow's finished time needs no pipeline graph.** `completed.mjs finishedAt` needs the project's pipeline graph, which exists only for the watched project. The summary uses `doneTime(flow)`: the newest pass time the flow records (QA, Security, Senior), else its last update.
3. **The week is 7 local days** (today and the 6 before), for done and for cost alike, because token totals are kept per local day.

## File Structure

| File | Responsibility |
| --- | --- |
| `project-summary.mjs` (new) | PURE. One card's facts from what was read: the state, the done and cost figures, the card order, the totals |
| `project-lens.mjs` (new) | The read-only readers for ONE added project: flows, sessions, waits, spend, last move, latest step |
| `lens-cost.mjs` (new) | Agent token cost per project: the pure pricing of an index, and one token index per project under `data/lens-cache/` |
| `lens-routes.mjs` (new) | One round over every project (`collect`), the 10 s tick and `GET /api/all-projects` |
| `server.mjs` (modify) | Keeps the last registry read, builds the route, answers it, starts it |
| `public/all-projects.js` (new) | The All projects page: pure markup, then the live half |
| `public/all-projects.css` (new) | Its styles |
| `public/shell.js`, `public/index.html`, `public/project-menu.js` (modify) | The view, its rail link, its section, the menu entry |
| `phone-projects.mjs` (new) | PURE. The cards trimmed for the phone |
| `phone-actions.mjs`, `phone-server.mjs`, `phone-wiring.mjs` (modify) | The `projects` action and `GET /phone/api/projects` |
| `public/phone-projects.js` (new) | The phone's Projects tab markup |
| `public/phone-state.js`, `public/phone-view.js`, `public/phone-app.js`, `public/phone.html`, `public/phone.css` (modify) | The fifth tab |
| `README.md` (modify) | The feature, its limits and its one cache file |
| `test/project-summary.test.mjs`, `test/project-lens.test.mjs`, `test/lens-cost.test.mjs`, `test/lens-routes.test.mjs`, `test/all-projects-ui.test.mjs`, `test/phone-projects.test.mjs`, `test/phone-projects-ui.test.mjs` (new) | Tests |

---

### Task 1: The summary (pure)

**Files:**
- Create: `project-summary.mjs`
- Test: `test/project-summary.test.mjs`
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: `localDay(ms)` from `token-usage.mjs` (a local day key, `YYYY-MM-DD`).
- Produces (later tasks import exactly these):
  - `STUCK_AFTER_MS`, `CARD_ORDER`
  - `weekDays(now) -> string[]` (7 local day keys, today first)
  - `openAsks(flow) -> number`
  - `doneTime(flow) -> number | null` (ms)
  - `stateOf({ waiting, online, busy, open, blocked, lastMove, now }) -> 'waiting' | 'offline' | 'working' | 'stuck' | 'idle'`
  - `summarize({ project, watched, flows, sessions, waits, spend, tokens, lastMove, latest, problems, now }) -> Card`
  - `orderCards(cards) -> Card[]`, `totals(cards) -> { waiting, working, costToday, counting }`
  - `noticedCard(orch, waiting) -> { key, name, folder, ide, online, busy, waiting, lastSeen }` (`lastSeen` is the time text of a folder that is no longer online, else null)
  - `Card = { id, name, watched, state, waiting, online, busy, latest, done: { today, week, prs, open, solo }, cost: { today, week, counting, parts }, problems }`

- [ ] **Step 1: Write the failing test**

Create `test/project-summary.test.mjs`:

```js
// Tests for project-summary.mjs: one All projects card from what the lens read (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 2). Pure: no file is read here.
// Times are built with the LOCAL Date constructor, because a day is the local calendar day.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CARD_ORDER, STUCK_AFTER_MS, doneTime, noticedCard, openAsks, orderCards, stateOf, summarize, totals, weekDays } from '../project-summary.mjs'

const at = (d, h = 12, m = 0) => new Date(2026, 11, d, h, m).getTime() // December 2026, local
const NOW = at(23)
const P = { id: 'flinki-v2', name: 'Flinki v2' }
const flow = (extra = {}) => ({ id: 'f', title: 'A flow', agent: 'Agent 1', status: 'open', updatedAt: new Date(at(23, 9)).toISOString(), nodes: [], ...extra })
const ask = (answer = null) => ({ id: 'q', type: 'ask', title: 'Ship it?', answer })
const session = (status = 'idle') => ({ sessionId: 's1', name: 'Agent 1', status, cwd: 'c:/w/flinki' })
const base = (extra = {}) => ({ project: P, watched: true, flows: [], sessions: [], waits: [], spend: [], tokens: { today: 0, week: 0, counting: false }, lastMove: null, latest: null, problems: [], now: NOW, ...extra })

test('the constants are the spec ones', () => {
  assert.equal(STUCK_AFTER_MS, 30 * 60_000)
  assert.deepEqual([...CARD_ORDER], ['waiting', 'stuck', 'working', 'idle', 'offline'])
})

test('weekDays is today and the six local days before it, today first', () => {
  assert.deepEqual(weekDays(NOW), ['2026-12-23', '2026-12-22', '2026-12-21', '2026-12-20', '2026-12-19', '2026-12-18', '2026-12-17'])
  assert.equal(weekDays(new Date(2026, 0, 2, 0, 1).getTime())[2], '2025-12-31') // across a year end
})

test('the state is decided in the order waiting, offline, working, stuck, idle', () => {
  const s = o => stateOf({ waiting: 0, online: 1, busy: 0, open: 0, blocked: 0, lastMove: null, now: NOW, ...o })
  assert.equal(s({ waiting: 1, online: 0 }), 'waiting') // a question with no session open still waits on you
  assert.equal(s({ online: 0, busy: 0, open: 3 }), 'offline')
  assert.equal(s({ busy: 1, blocked: 1 }), 'working') // a busy agent is not stuck
  assert.equal(s({ blocked: 1 }), 'stuck')
  assert.equal(s({ open: 1, lastMove: NOW - STUCK_AFTER_MS - 1 }), 'stuck')
  assert.equal(s({ open: 1, lastMove: NOW - STUCK_AFTER_MS }), 'idle') // exactly 30 minutes is not yet stuck
  assert.equal(s({ open: 1, lastMove: null }), 'idle') // an unknown last move never makes it stuck
  assert.equal(s({ open: 0, lastMove: NOW - 10 * STUCK_AFTER_MS }), 'idle') // quiet with nothing open is idle
})

test('open questions are counted only on flows that are neither finished nor archived', () => {
  assert.equal(openAsks(flow({ nodes: [ask(), ask('yes'), { id: 'w', type: 'work' }] })), 1)
  assert.equal(openAsks(flow({ nodes: [{ id: 'q', type: 'ask' }] })), 1) // no answer key at all is open too
  assert.equal(openAsks(flow({ status: 'done', nodes: [ask()] })), 0)
  assert.equal(openAsks(flow({ status: 'dropped', nodes: [ask()] })), 0)
  assert.equal(openAsks(flow({ archivedAt: '2026-12-23T00:00:00.000Z', nodes: [ask()] })), 0)
  assert.equal(openAsks(null), 0)
})

test('a finished time is the newest pass the flow records, else its last update; an unfinished flow has none', () => {
  const iso = ms => new Date(ms).toISOString()
  assert.equal(doneTime(flow()), null)
  assert.equal(doneTime(flow({ status: 'done' })), at(23, 9))
  assert.equal(doneTime(flow({ status: 'done', qa: { status: 'passed', at: iso(at(22, 8)) } })), at(22, 8))
  assert.equal(doneTime(flow({ status: 'done', qa: { status: 'passed', at: iso(at(22, 8)), security: { status: 'passed', at: iso(at(22, 10)) } } })), at(22, 10))
  assert.equal(doneTime(flow({ status: 'done', senior: { status: 'passed', at: iso(at(21, 7)) } })), at(21, 7))
  assert.equal(doneTime(flow({ status: 'done', qa: { status: 'qa-failed', at: iso(at(22, 8)) } })), at(23, 9)) // a failed verdict is no pass
  assert.equal(doneTime(flow({ status: 'done', updatedAt: 'nonsense' })), null)
})

test('a card: waits and open questions add up, and the figures are counted over local days', () => {
  const iso = ms => new Date(ms).toISOString()
  const flows = [
    flow({ id: 'a', nodes: [ask()] }),
    flow({ id: 'b', status: 'blocked' }),
    flow({ id: 'c', status: 'done', updatedAt: iso(at(23, 1)), output: { pr: { url: 'https://github.com/o/r/pull/1', openedAt: iso(at(22, 23)) } } }),
    flow({ id: 'd', status: 'done', updatedAt: iso(at(17, 0, 5)) }), // the first of the 7 days
    flow({ id: 'e', status: 'done', updatedAt: iso(at(16, 23, 55)), output: { pr: { openedAt: iso(at(16, 23)) } } }), // the day before: out
    flow({ id: 'f', status: 'done', updatedAt: iso(at(23, 2)), archivedAt: iso(at(23, 3)) }), // archived, still finished today
    flow({ id: 's', solo: { session: 'x' } }), // a solo walkthrough: never in the flow figures
    flow({ id: 't', solo: { session: 'y' }, status: 'done', updatedAt: iso(at(23, 4)) }),
  ]
  const c = summarize(base({ flows, sessions: [session('busy'), session()], waits: [{ sessionId: 's1', kind: 'permission' }], lastMove: NOW - 5000, latest: { agent: 'Agent 1', text: 'Bash npm test', at: NOW - 40_000 } }))
  assert.equal(c.id, 'flinki-v2')
  assert.equal(c.name, 'Flinki v2')
  assert.equal(c.watched, true)
  assert.equal(c.waiting, 2) // one standing wait and one open question
  assert.equal(c.state, 'waiting')
  assert.equal(c.online, 2)
  assert.equal(c.busy, 1)
  assert.deepEqual(c.done, { today: 2, week: 3, prs: 1, open: 2, solo: 1 })
  assert.deepEqual(c.latest, { agent: 'Agent 1', text: 'Bash npm test', at: NOW - 40_000 })
})

test('cost is the paid turns plus the agents tokens, today and over the 7 days; no token count yet says counting', () => {
  const spend = [{ t: at(23, 8), usd: 0.3, kind: 'relay' }, { t: at(20, 8), usd: 1, kind: 'chat' }, { t: at(16, 8), usd: 5, kind: 'chat' }, { t: NOW + 1000, usd: 9, kind: 'chat' }, { t: at(23, 9), usd: -1, kind: 'chat' }, null]
  const c = summarize(base({ spend, tokens: { today: 2, week: 10, counting: false } }))
  assert.equal(c.cost.today, 2.3)
  assert.equal(c.cost.week, 11.3)
  assert.equal(c.cost.counting, false)
  assert.deepEqual(c.cost.parts, { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: 2, agentsWeek: 10 })
  const none = summarize(base({ spend, tokens: null }))
  assert.equal(none.cost.counting, true)
  assert.equal(none.cost.today, 0.3)
  assert.deepEqual(none.cost.parts, { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: null, agentsWeek: null })
  assert.equal(summarize(base({ tokens: { today: 1, week: 1, counting: true } })).cost.counting, true)
})

test('problems are carried on the card as a copy', () => {
  const problems = ['The data folder of Flinki v2 is missing.']
  const c = summarize(base({ problems }))
  assert.deepEqual(c.problems, problems)
  assert.notEqual(c.problems, problems)
})

test('cards are shown waiting, stuck, working, idle, offline; inside a state the watched one first, then by name', () => {
  const card = (name, state, watched = false) => ({ id: name.toLowerCase(), name, state, watched })
  const out = orderCards([card('Zed', 'offline'), card('Bee', 'idle'), card('Ant', 'idle'), card('Cat', 'idle', true), card('Dog', 'working'), card('Eel', 'stuck'), card('Fox', 'waiting')])
  assert.deepEqual(out.map(c => c.name), ['Fox', 'Eel', 'Dog', 'Cat', 'Ant', 'Bee', 'Zed'])
})

test('the totals sum what waits on you, the busy agents and today cost; counting when any card still counts', () => {
  const c = (waiting, busy, today, counting) => ({ waiting, busy, cost: { today, counting } })
  assert.deepEqual(totals([c(2, 1, 1.5, false), c(0, 3, 2, false)]), { waiting: 2, working: 4, costToday: 3.5, counting: false })
  assert.deepEqual(totals([c(1, 0, 1, true), { waiting: 1, busy: 0, cost: null }]), { waiting: 2, working: 0, costToday: 1, counting: true })
  assert.deepEqual(totals([]), { waiting: 0, working: 0, costToday: 0, counting: false })
})

test('a noticed folder card carries no account and no usage', () => {
  const orch = { key: 'c:/w/odyssey', name: 'Odyssey', folder: 'C:/W/Odyssey', ide: 'Cursor', projectId: null, agents: [{ name: 'A', status: 'busy' }, { name: 'B', status: 'idle' }], busy: 1, account: { email: 'me@x.com' }, usage: { session: { pct: 48 } } }
  assert.deepEqual(noticedCard(orch, 1), { key: 'c:/w/odyssey', name: 'Odyssey', folder: 'C:/W/Odyssey', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null })
  assert.deepEqual(noticedCard({ key: 'k', name: 'K', folder: 'c:/k' }, 0), { key: 'k', name: 'K', folder: 'c:/k', ide: null, online: 0, busy: 0, waiting: 0, lastSeen: null })
  // a folder the dashboard remembers and no longer sees (detect-routes.mjs: online false) says when it was last seen
  assert.equal(noticedCard({ key: 'k', name: 'K', folder: 'c:/k', online: false, lastSeen: '2026-12-22T04:00:00.000Z', agents: [], busy: 0 }, 0).lastSeen, '2026-12-22T04:00:00.000Z')
  assert.equal(noticedCard({ key: 'k', name: 'K', folder: 'c:/k', online: true, lastSeen: '2026-12-22T04:00:00.000Z' }, 0).lastSeen, null)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/project-summary.test.mjs`
Expected: FAIL, `Cannot find module` naming `project-summary.mjs`.

- [ ] **Step 3: Write the implementation**

Create `project-summary.mjs`:

```js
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/project-summary.test.mjs`
Expected: PASS, 11 tests.

If the cost test fails on `2.3` against `2.3000000000000003`, the test is wrong, not the code: sums are raw floats (the page rounds). Then compare with a tolerance in that one test, `assert.ok(Math.abs(c.cost.today - 2.3) < 1e-9)`, and do the same for `11.3`, `0.3` and `1.3`.

- [ ] **Step 5: Run the check-list test to see the new file is missing from the list**

Run: `node --test test/check-list.test.mjs`
Expected: FAIL, naming `project-summary.mjs` as a file the check list does not hold. (If it passes, the list is not checked per file; still do Step 6.)

- [ ] **Step 6: Add the file to the check list**

Run from the worktree root (Git Bash). For a later task, change ONLY the value of `NAME`:

```bash
NAME=project-summary.mjs py -3 - <<'EOF'
import io, os
name = os.environ['NAME']
p = 'package.json'
s = io.open(p, encoding='utf-8', newline='').read()
tail = ' && node --check public/glow.js'
add = ' && node --check ' + name
assert s.count(tail) == 1, 'the check list must end with glow.js exactly once'
assert add + ' ' not in s and not s.count(add + tail), name + ' is already listed'
s = s.replace(tail, add + tail)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('added', name)
EOF
```

Then run: `node --test test/check-list.test.mjs && node tools/check.mjs`
Expected: PASS, and a line ending `files checked.` with a count one higher than before.

- [ ] **Step 7: Commit** (the controller does this)

```bash
git add project-summary.mjs test/project-summary.test.mjs package.json
git commit -m "Work out one project card from what was read: its state, what got done and what it cost"
```

---

### Task 2: The lens

**Files:**
- Create: `project-lens.mjs`
- Test: `test/project-lens.test.mjs`
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: `validateFlow(flow) -> string[]` from `flows.mjs`; `DATA_ROOT`, `PROJECT_ID`, `projectDataDir(project, root)` from `project-store.mjs`; `folderKey(path)` from `orchestration-detect.mjs`; `standingWaits(entries, sessions, readTail)`, `readWaits(dir?)`, `tailAfter(file, size)` from `waiting.mjs`.
- Produces:
  - `ownerOf(cwd, projects) -> string | null`: the id of the project a working folder belongs to. `projects` is `[{ id, repo, sessionCwdMatch }]`.
  - `transcriptPath(session, list?) -> string | null`: the session file of `{ sessionId, cwd, claudeDir }`.
  - `lensFor(project, deps) -> Lens`, where `deps = { root?, live?, projects?, entries?, readTail?, scan?, validate? }` and
    `Lens = { project, dataDir, flows() -> { flows, invalid }, flow(id) -> object | null, sessions() -> Session[], waits() -> Wait[], spend() -> [{ t, usd, kind }], lastMove() -> number | null, latest() -> Promise<{ agent, text, at } | null>, problems() -> string[], missing() -> boolean }`
  - `Session = { pid, sessionId, cwd, name, status: 'busy' | 'idle', startedAt, claudeDir }` (as `claude-registry.mjs readSessions` gives them).

- [ ] **Step 1: Write the failing test**

Create `test/project-lens.test.mjs`:

```js
// Tests for project-lens.mjs: the read-only readers of ONE project (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 1). FACTORY_DATA_DIR points at a fresh temp
// folder BEFORE the imports, so no test touches the real data/ folder. The primary project's data folder is that
// root; a second project lives in <root>/projects/<id>, as project-store.mjs projectDataDir says.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const F = await import('../flows.mjs')
const L = await import('../project-lens.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MAIN = { id: 'main', name: 'Main', primary: true }
const SIDE = { id: 'side', name: 'Side' }
const PROJECTS = [
  { id: 'main', repo: 'C:/Work/Main', sessionCwdMatch: 'main' },
  { id: 'side', repo: 'C:/Work/Main/packages/side', sessionCwdMatch: 'side' },
  { id: 'loose', repo: '', sessionCwdMatch: 'loose-app' },
]
const CLAUDE = path.join(ROOT, 'claude')
const sess = (sessionId, cwd, status = 'idle') => ({ pid: 1, sessionId, cwd, name: `Agent ${sessionId}`, status, startedAt: 0, claudeDir: CLAUDE })

// one real flow, made by the dashboard's own writer, so the default validator is tested against a real file
F.createFlow({ id: 'real-one', title: 'A real flow', agent: 'Agent 1' })
const REAL = fs.readFileSync(path.join(ROOT, 'flows', 'real-one.json'), 'utf8')
const sideDir = path.join(ROOT, 'projects', 'side')
fs.mkdirSync(path.join(sideDir, 'flows'), { recursive: true })

test('a working folder belongs to the project whose repo holds it, the longest first; then to a project with no repo by its match', () => {
  assert.equal(L.ownerOf('c:\\work\\main', PROJECTS), 'main')
  assert.equal(L.ownerOf('C:/Work/Main/.worktrees/x', PROJECTS), 'main')
  assert.equal(L.ownerOf('C:/Work/Main/packages/side/src', PROJECTS), 'side') // the longer repo wins
  assert.equal(L.ownerOf('C:/Work/Mainline', PROJECTS), null) // a name that only starts the same is another folder
  assert.equal(L.ownerOf('D:/code/loose-app/api', PROJECTS), 'loose')
  assert.equal(L.ownerOf('D:/backup/main', PROJECTS), null) // a project WITH a repo never falls back to its match
  assert.equal(L.ownerOf('', PROJECTS), null)
  assert.equal(L.ownerOf(undefined, PROJECTS), null)
})

test('a session file is found in the Claude folder named after its working folder, whatever the case', () => {
  const list = () => ['C--Work-Main', 'c--other']
  assert.equal(L.transcriptPath(sess('abc', 'c:/work/main'), list), path.join(CLAUDE, 'projects', 'C--Work-Main', 'abc.jsonl'))
  assert.equal(L.transcriptPath(sess('abc', 'c:/nowhere'), list), null)
  assert.equal(L.transcriptPath(sess('../x', 'c:/work/main'), list), null) // an id that is not a plain id is never a path
  assert.equal(L.transcriptPath({ sessionId: 'abc', cwd: 'c:/work/main' }, list), null) // no Claude folder known
  assert.equal(L.transcriptPath(sess('abc', 'c:/work/main'), () => { throw new Error('gone') }), null)
})

test('a lens is refused for anything that is not a project with a real id', () => {
  for (const bad of [null, {}, { id: '../x', name: 'X' }, { id: 'UPPER', name: 'X' }]) assert.throws(() => L.lensFor(bad), /needs a project/)
})

test('the primary project is read from the data root and a second one from projects/<id>', () => {
  assert.equal(L.lensFor(MAIN, { root: ROOT }).dataDir, ROOT)
  assert.equal(L.lensFor(SIDE, { root: ROOT }).dataDir, sideDir)
})

test('flows: real files are read; a broken or invalid file is left out and said in one line', () => {
  fs.writeFileSync(path.join(sideDir, 'flows', 'good.json'), REAL.replace('"real-one"', '"good"'))
  fs.writeFileSync(path.join(sideDir, 'flows', 'torn.json'), '{ "id": "torn", ')
  fs.writeFileSync(path.join(sideDir, 'flows', 'empty.json'), '{}')
  fs.writeFileSync(path.join(sideDir, 'flows', 'Not A Slug.json'), REAL)
  fs.writeFileSync(path.join(sideDir, 'flows', 'notes.txt'), 'not a flow')
  const lens = L.lensFor(SIDE, { root: ROOT })
  const { flows, invalid } = lens.flows()
  assert.deepEqual(flows.map(f => f.id), ['good'])
  assert.deepEqual([...invalid].sort(), ['empty', 'torn'])
  assert.deepEqual(lens.problems(), ['2 flow files could not be read and are left out.'])
  assert.equal(L.lensFor(MAIN, { root: ROOT }).flows().flows[0].id, 'real-one')
})

test('one flow is read by id; an id that is not a flow id never becomes a path', () => {
  const lens = L.lensFor(SIDE, { root: ROOT })
  assert.equal(lens.flow('good').id, 'good')
  assert.equal(lens.flow('missing'), null)
  assert.equal(lens.flow('torn'), null)
  for (const bad of ['../../flows/real-one', 'a/b', '', 'UPPER', null, 'x'.repeat(81)]) assert.equal(lens.flow(bad), null)
})

test('a project whose data folder is missing reads as empty and says so', () => {
  const lens = L.lensFor({ id: 'ghost', name: 'Ghost' }, { root: ROOT })
  assert.deepEqual(lens.flows(), { flows: [], invalid: [] })
  assert.deepEqual(lens.spend(), [])
  assert.deepEqual(lens.problems(), ['The data folder of Ghost is missing.'])
  assert.equal(lens.missing(), true)
})

test('a project with a data folder and no flows yet has no problem', () => {
  fs.mkdirSync(path.join(ROOT, 'projects', 'fresh'), { recursive: true })
  const lens = L.lensFor({ id: 'fresh', name: 'Fresh' }, { root: ROOT })
  assert.deepEqual(lens.flows(), { flows: [], invalid: [] })
  assert.deepEqual(lens.problems(), [])
  assert.equal(lens.missing(), false)
})

test('sessions: only those whose working folder belongs to this project', () => {
  const live = [sess('a', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side', 'busy'), sess('c', 'D:/elsewhere')]
  assert.deepEqual(L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS }).sessions().map(s => s.sessionId), ['a'])
  assert.deepEqual(L.lensFor(SIDE, { root: ROOT, live, projects: PROJECTS }).sessions().map(s => s.sessionId), ['b'])
})

test('waits: only the standing waits of this project sessions', () => {
  const live = [sess('a', 'C:/Work/Main'), sess('b', 'C:/Work/Main/packages/side')]
  const entries = {
    a: { kind: 'permission', reason: 'Run npm test?', at: '2026-12-23T04:00:00.000Z', size: 10, transcript: 'a.jsonl' },
    b: { kind: 'question', reason: 'Ship it?', at: '2026-12-23T05:00:00.000Z', size: 10, transcript: 'b.jsonl' },
  }
  const readTail = () => '' // nothing written since the hook ran: the wait stands
  assert.deepEqual(L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, entries, readTail }).waits().map(w => w.sessionId), ['a'])
  assert.deepEqual(L.lensFor(SIDE, { root: ROOT, live, projects: PROJECTS, entries, readTail }).waits().map(w => w.sessionId), ['b'])
  assert.deepEqual(L.lensFor(SIDE, { root: ROOT, live, projects: PROJECTS, entries, readTail: () => null }).waits(), []) // a transcript that cannot be read is no wait
})

test('spend: well-formed lines of this project file only; a torn or hand-made line is skipped', () => {
  fs.writeFileSync(path.join(sideDir, 'spend.jsonl'), [
    JSON.stringify({ at: '2026-12-23T04:00:00.000Z', kind: 'relay', usd: 0.3 }),
    '{ "at": "2026-12-23T04:0',
    JSON.stringify({ at: 'never', kind: 'chat', usd: 1 }),
    JSON.stringify({ at: '2026-12-23T05:00:00.000Z', kind: 'chat', usd: 0 }),
    JSON.stringify({ at: '2026-12-23T06:00:00.000Z', kind: 'chat', usd: '2' }),
    '',
  ].join('\n'))
  assert.deepEqual(L.lensFor(SIDE, { root: ROOT }).spend(), [{ t: Date.parse('2026-12-23T04:00:00.000Z'), usd: 0.3, kind: 'relay' }])
  assert.deepEqual(L.lensFor(MAIN, { root: ROOT }).spend(), []) // the primary has no spend file here
})

test('the last move is the newest change among this project session files; the latest step comes from the newest one', async () => {
  const dir = path.join(CLAUDE, 'projects', 'C--Work-Main')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'a.jsonl'), '{}\n')
  fs.writeFileSync(path.join(dir, 'd.jsonl'), '{}\n')
  fs.utimesSync(path.join(dir, 'a.jsonl'), new Date(1_000_000), new Date(1_000_000))
  fs.utimesSync(path.join(dir, 'd.jsonl'), new Date(2_000_000), new Date(2_000_000))
  const live = [sess('a', 'C:/Work/Main'), sess('d', 'C:/Work/Main'), sess('nofile', 'C:/Work/Main')]
  const asked = []
  const scan = async (file, cwd) => {
    asked.push([path.basename(file), cwd])
    return { feed: { events: [{ kind: 'user', t: '2026-12-23T03:00:00.000Z' }, { kind: 'tool', tool: 'Bash', summary: 'npm test', t: '2026-12-23T04:00:00.000Z' }, { kind: 'text', t: '2026-12-23T04:01:00.000Z' }] } }
  }
  const lens = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan })
  assert.equal(lens.lastMove(), 2_000_000)
  assert.deepEqual(await lens.latest(), { agent: 'Agent d', text: 'Bash npm test', at: Date.parse('2026-12-23T04:00:00.000Z') })
  assert.deepEqual(asked, [['d.jsonl', 'C:/Work/Main']]) // ONE scan, of the session that moved last
  const quiet = L.lensFor(SIDE, { root: ROOT, live, projects: PROJECTS, scan })
  assert.equal(quiet.lastMove(), null)
  assert.equal(await quiet.latest(), null)
  const broken = L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan: async () => { throw new Error('unreadable') } })
  assert.equal(await broken.latest(), null) // a scan that fails is no latest step, never a throw
})

test('a long latest step is cut to one line', async () => {
  const dir = path.join(CLAUDE, 'projects', 'C--Work-Main')
  const live = [sess('a', 'C:/Work/Main')]
  const scan = async () => ({ feed: { events: [{ kind: 'tool', tool: 'Bash', command: `echo ${'x'.repeat(300)}\nsecond line`, t: 5 }] } })
  const got = await L.lensFor(MAIN, { root: ROOT, live, projects: PROJECTS, scan }).latest()
  assert.ok(fs.existsSync(dir))
  assert.equal(got.at, 5)
  assert.ok(got.text.length <= 120)
  assert.ok(!got.text.includes('\n'))
})

test('THE LENS NEVER WRITES: it imports no write function and names none', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'project-lens.mjs'), 'utf8')
  const code = src.split('\n').filter(l => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/*')).join('\n')
  for (const word of ['writeFile', 'appendFile', 'rmSync', 'unlink', 'mkdir', 'rename', 'copyFile', 'truncate', 'createWriteStream', 'writeAtomic', 'writeFlow', 'createFlow', 'writeWait', 'pruneWaits']) {
    assert.ok(!code.includes(word), `project-lens.mjs must not name ${word}`)
  }
  assert.ok(!/from '\.\/atomic-write\.mjs'/.test(code))
  const fsImport = /import \{([^}]*)\} from 'node:fs'/.exec(code)
  assert.deepEqual(fsImport[1].split(',').map(s => s.trim()).sort(), ['readFileSync', 'readdirSync', 'statSync'])
  const flowsImport = /import \{([^}]*)\} from '\.\/flows\.mjs'/.exec(code)
  assert.deepEqual(flowsImport[1].split(',').map(s => s.trim()), ['validateFlow'])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/project-lens.test.mjs`
Expected: FAIL, `Cannot find module` naming `project-lens.mjs`.

- [ ] **Step 3: Write the implementation**

Create `project-lens.mjs`:

```js
// The lens: the READ-ONLY readers of ONE added project, for the All projects page (lens-routes.mjs). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 1.
//
// WHY IT EXISTS: flows.mjs, factory-state.mjs, spend.mjs and about forty more fix their data folder at first import
// (project-store.mjs DATA_DIR), so the server can only watch one project. The lens goes around them: it builds its
// own paths from the project it is handed and reads the files itself.
//
//   lensFor(project, { root?, live?, projects?, entries?, readTail?, scan?, validate? }) -> {
//     project, dataDir,
//     flows()      { flows, invalid }: every valid flow file (archived and solo ones too: the caller filters),
//                  newest first, and the ids of the files that did not parse or validate
//     flow(id)     one flow, or null
//     sessions()   the live sessions whose working folder belongs to this project (ownerOf)
//     waits()      the standing waits of those sessions (waiting.mjs standingWaits)
//     spend()      [{ t, usd, kind }]: the dashboard's own paid turns, from this project's spend.jsonl
//     lastMove()   ms: the newest change among those sessions' files (a stat each; no file is read), or null
//     latest()     { agent, text, at } | null: the last action of the session that moved last (ONE scan)
//     problems()   plain lines for the card, about what could not be read so far
//     missing()    true when the project's data folder is not there (the card is then a broken one)
//   }
//   `live` is every live session on this machine (claude-registry.mjs readSessions); `projects` every project as
//   [{ id, repo, sessionCwdMatch }], so a session is given to the project whose repo holds it, the longest first.
//
// ⚠️ RULES (test/project-lens.test.mjs holds each one):
// - NO WRITES. This file imports three read functions of node:fs and nothing that changes a file. Looking at a
//   project must never change it.
// - A PROJECT IS NAMED BY ITS ID: the id is held to PROJECT_ID before a path is built. A flow id is held to
//   FLOW_ID and a session id to SAFE_ID the same way.
// - EVERY READER FAILS SOFT: a missing folder, a missing file or a file caught mid-write is an empty answer and a
//   line in problems(), never a throw that would stop the other projects.
// - It does NOT call flows.mjs derive: that looks words up in the WATCHED project's glossary. A flow is checked
//   with validateFlow, and project-summary.mjs counts the open questions itself.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { validateFlow } from './flows.mjs'
import { folderKey } from './orchestration-detect.mjs'
import { DATA_ROOT, PROJECT_ID, projectDataDir } from './project-store.mjs'
import { standingWaits, tailAfter } from './waiting.mjs'

/** A flow id, as flows.mjs holds one (its SLUG), with the phone's cap of 80. */
const FLOW_ID = /^[a-z0-9-]{1,80}$/
/** A session id used in a file name: never a path (waiting.mjs keeps the same rule). */
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/
const LATEST_MAX = 120

const holds = (folder, cwd) => cwd === folder || cwd.startsWith(`${folder}/`)

/**
 * The project a working folder belongs to: the one whose repo holds it (the longest repo first, so a project inside
 * another wins), else a project with NO repo whose sessionCwdMatch names one of the folders on the way. The rule of
 * orchestration-detect.mjs group, on the working folder.
 */
export function ownerOf(cwd, projects) {
  const here = folderKey(cwd)
  if (!here) return null
  let best = null
  for (const p of projects || []) {
    const repo = folderKey(p.repo)
    if (repo && holds(repo, here) && (!best || repo.length > best.length)) best = { id: p.id, length: repo.length }
  }
  if (best) return best.id
  for (const p of projects || []) {
    const match = folderKey(p.sessionCwdMatch)
    if (!folderKey(p.repo) && match && `${here}/`.includes(`/${match}/`)) return p.id
  }
  return null
}

/** The session file of a live session: <claudeDir>/projects/<its folder, every other character a dash>/<id>.jsonl. */
export function transcriptPath(session, list = dir => readdirSync(dir)) {
  if (!session?.claudeDir || !SAFE_ID.test(String(session.sessionId ?? ''))) return null
  const want = String(session.cwd || '').replace(/[^A-Za-z0-9]/g, '-').toLowerCase()
  const base = path.join(session.claudeDir, 'projects')
  let names
  try {
    names = list(base)
  } catch {
    return null
  }
  const hit = names.find(d => d.toLowerCase() === want)
  return hit ? path.join(base, hit, `${session.sessionId}.jsonl`) : null
}

const oneLine = s => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length <= LATEST_MAX ? t : `${t.slice(0, LATEST_MAX - 1)}…`
}
const msOf = t => {
  const n = typeof t === 'number' ? t : Date.parse(t)
  return Number.isFinite(n) ? n : null
}

export function lensFor(project, { root = DATA_ROOT, live = [], projects = [], entries = {}, readTail = tailAfter, scan = async () => null, validate = validateFlow } = {}) {
  if (!project || typeof project.id !== 'string' || !PROJECT_ID.test(project.id)) throw new Error('A lens needs a project from the list.')
  const dataDir = projectDataDir(project, root)
  const flowsDir = path.join(dataDir, 'flows')
  const mine = (Array.isArray(live) ? live : []).filter(s => ownerOf(s?.cwd, projects) === project.id)
  const said = []
  const say = line => {
    if (!said.includes(line)) said.push(line)
  }
  const isDir = dir => {
    try {
      return statSync(dir).isDirectory()
    } catch {
      return false
    }
  }
  /** False (and one line said) when the project's data folder is not there. */
  const here = () => {
    if (isDir(dataDir)) return true
    say(`The data folder of ${project.name} is missing.`)
    return false
  }

  function readOne(id) {
    const flow = JSON.parse(readFileSync(path.join(flowsDir, `${id}.json`), 'utf8'))
    if (validate(flow).length) throw new Error('not a valid flow')
    return flow
  }

  function flows() {
    if (!here()) return { flows: [], invalid: [] }
    let names = []
    try {
      names = readdirSync(flowsDir)
    } catch {
      return { flows: [], invalid: [] } // no flows folder yet: a project with nothing recorded
    }
    const out = []
    const invalid = []
    for (const name of names) {
      const id = name.endsWith('.json') ? name.slice(0, -5) : ''
      if (!FLOW_ID.test(id)) continue
      try {
        out.push(readOne(id))
      } catch {
        invalid.push(id) // half written or not a flow: left out this round
      }
    }
    if (invalid.length) say(`${invalid.length} flow file${invalid.length === 1 ? '' : 's'} could not be read and ${invalid.length === 1 ? 'is' : 'are'} left out.`)
    out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    return { flows: out, invalid }
  }

  function flow(id) {
    if (typeof id !== 'string' || !FLOW_ID.test(id)) return null
    try {
      return readOne(id)
    } catch {
      return null
    }
  }

  const sessions = () => mine.map(s => ({ ...s }))

  const waits = () => standingWaits(entries, mine.map(s => ({ sessionId: s.sessionId, label: s.name })), readTail)

  function spend() {
    if (!here()) return []
    let text = ''
    try {
      text = readFileSync(path.join(dataDir, 'spend.jsonl'), 'utf8')
    } catch {
      return [] // no file yet: nothing spent
    }
    const out = []
    for (const line of text.split(/\r?\n/)) {
      let l
      try {
        l = JSON.parse(line)
      } catch {
        continue // a torn or hand-made line never hides the rest
      }
      const t = typeof l?.at === 'string' ? Date.parse(l.at) : NaN
      if (!Number.isFinite(t) || typeof l.usd !== 'number' || !(l.usd > 0)) continue
      out.push({ t, usd: l.usd, kind: String(l.kind ?? '') })
    }
    return out
  }

  /** Each of this project's sessions with its file and when that file last changed, the newest first. */
  function moved() {
    const out = []
    for (const s of mine) {
      const file = transcriptPath(s)
      if (!file) continue
      try {
        out.push({ s, file, at: statSync(file).mtimeMs })
      } catch {
        /* no file yet: a session that has not written */
      }
    }
    return out.sort((a, b) => b.at - a.at)
  }

  const lastMove = () => moved()[0]?.at ?? null

  async function latest() {
    const top = moved()[0]
    if (!top) return null
    try {
      const got = await scan(top.file, top.s.cwd)
      const events = Array.isArray(got?.feed?.events) ? got.feed.events : []
      const last = [...events].reverse().find(e => e?.kind === 'tool')
      if (!last) return null
      const what = last.summary || last.file || last.command || ''
      return { agent: top.s.name || 'Unnamed session', text: oneLine(`${last.tool || 'Tool'} ${what}`), at: msOf(last.t) }
    } catch {
      return null
    }
  }

  return { project, dataDir, flows, flow, sessions, waits, spend, lastMove, latest, problems: () => [...said], missing: () => !isDir(dataDir) }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/project-lens.test.mjs`
Expected: PASS, 14 tests.

Two things to check if a test fails, before changing any code:
- `flows: real files are read` fails because `empty.json` (`{}`) is reported VALID: then `validateFlow({})` returns no problems in this codebase. Do not weaken the lens. Change the fixture to a flow that is certainly invalid, `fs.writeFileSync(path.join(sideDir, 'flows', 'empty.json'), JSON.stringify({ id: 'empty', title: 7 }))`, and report it as a concern.
- `flows: real files are read` fails because `good.json` is INVALID: the id inside the file must equal the file name. The `REAL.replace('"real-one"', '"good"')` line does that for the `id` field only; if the title or another field also holds `real-one`, replace every occurrence with `REAL.replaceAll('real-one', 'good')`.

- [ ] **Step 5: Add the file to the check list**

Run the snippet of Task 1, Step 6 with `NAME=project-lens.mjs`, then:
Run: `node --test test/check-list.test.mjs && node tools/check.mjs`
Expected: PASS and `files checked.`

- [ ] **Step 6: Commit** (the controller does this)

```bash
git add project-lens.mjs test/project-lens.test.mjs package.json
git commit -m "Read one project flows, sessions, waits and spend through a lens that cannot write"
```

---

### Task 3: The cost counter

**Files:**
- Create: `lens-cost.mjs`
- Test: `test/lens-cost.test.mjs`
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: `weekDays(now)` from `project-summary.mjs` (Task 1); `makeTokenIndex({ claudeDirs, match, file }) -> { refresh(): Promise, snapshot(): { files, building } }` from `token-index.mjs`; `priceTable(block) -> { prices, errors }`, `priceFor(model, prices) -> { match, price } | null`, `costOf(vec, price) -> number` from `token-usage.mjs`; `DATA_ROOT`, `PROJECT_ID` from `project-store.mjs`.
- Produces:
  - `CACHE_DIR` (`<DATA_ROOT>/lens-cache`), `RECOUNT_MS` (60 000)
  - `agentCost(files, prices, now) -> { today, week }` (dollars; pure)
  - `makeLensCost({ claudeDirs, cacheDir?, now?, makeIndex?, watched? }) -> { cost(project, { match, tokens, isWatched }) -> { today, week, counting } | null, forget(id) }`
    - `tokens` is the project's `tokens` config block (`{ prices: {...} }`), or undefined.
    - `watched` is a function returning the watched project's existing index snapshot (`tokenRoute.snapshot()`), so the watched project's transcripts are never indexed twice.

- [ ] **Step 1: Write the failing test**

Create `test/lens-cost.test.mjs`:

```js
// Tests for lens-cost.mjs: what a project's agents spent, from the token index (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 1, The cost counter). The index itself is
// token-index.mjs, tested on its own; here it is a fake, so no transcript is read.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-cost-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const C = await import('../lens-cost.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const NOW = new Date(2026, 11, 23, 12).getTime()
// a vector is [input, output, 5 minute cache writes, 1 hour cache writes, cache reads, replies] (token-usage.mjs)
const M = 1_000_000
const PRICES = { 'model-a': { input: 1, output: 10, cacheWrite: 2, cacheRead: 0.5 }, 'model-free': null }
const files = [
  { sessionId: 's1', days: { '2026-12-23': { 'model-a': [M, M, 0, 0, 0, 1] }, '2026-12-20': { 'model-a-mini': [2 * M, 0, 0, 0, 0, 1] }, '2026-12-16': { 'model-a': [M, 0, 0, 0, 0, 1] } } },
  { sessionId: 's2', days: { '2026-12-23': { 'model-free': [M, M, 0, 0, 0, 1], 'unknown-model': [M, 0, 0, 0, 0, 1] } } },
  { sessionId: 's3' }, null,
]

test('the cache is kept under the data root, apart from every project folder', () => {
  assert.equal(C.CACHE_DIR, path.join(ROOT, 'lens-cache'))
  assert.equal(C.RECOUNT_MS, 60_000)
})

test('agent cost: priced per model over the 7 local days; a model with no price and a day outside the week add nothing', () => {
  const got = C.agentCost(files, PRICES, NOW)
  assert.equal(got.today, 11) // 1 M input at 1 and 1 M output at 10
  assert.equal(got.week, 13) // plus 2 M input on the 20th, priced by the longest id it starts with
  assert.deepEqual(C.agentCost([], PRICES, NOW), { today: 0, week: 0 })
  assert.deepEqual(C.agentCost(null, PRICES, NOW), { today: 0, week: 0 })
})

function fakeIndex(log) {
  return opts => {
    const index = { opts, refreshes: 0, building: true, files: [], refresh: async () => { index.refreshes++; log.push(`refresh ${path.basename(opts.file)}`) }, snapshot: () => ({ files: index.files, building: index.building }) }
    log.made.push(index)
    return index
  }
}

test('a project gets ONE index, in the cache folder, recounted at most once a minute', async () => {
  const log = Object.assign([], { made: [] })
  let now = NOW
  const cost = C.makeLensCost({ claudeDirs: ['c:/claude'], now: () => now, makeIndex: fakeIndex(log) })
  const P = { id: 'side', name: 'Side' }
  const first = cost.cost(P, { match: 'side', tokens: { prices: PRICES } })
  assert.deepEqual(first, { today: 0, week: 0, counting: true }) // never waits on a read
  assert.equal(log.made.length, 1)
  assert.deepEqual(log.made[0].opts, { claudeDirs: ['c:/claude'], match: 'side', file: path.join(ROOT, 'lens-cache', 'side-tokens.json') })
  await new Promise(r => setImmediate(r))
  assert.equal(log.made[0].refreshes, 1)
  now += 59_000
  cost.cost(P, { match: 'side', tokens: { prices: PRICES } })
  await new Promise(r => setImmediate(r))
  assert.equal(log.made[0].refreshes, 1) // under a minute: no recount
  now += 1_000
  log.made[0].building = false
  log.made[0].files = files
  assert.deepEqual(cost.cost(P, { match: 'side', tokens: { prices: PRICES } }), { today: 11, week: 13, counting: false })
  await new Promise(r => setImmediate(r))
  assert.equal(log.made[0].refreshes, 2)
  assert.equal(log.made.length, 1)
})

test('recounts run one project at a time', async () => {
  const order = []
  let release
  const gate = new Promise(r => { release = r })
  const makeIndex = opts => ({
    refresh: async () => { order.push(`start ${path.basename(opts.file)}`); if (opts.match === 'one') await gate; order.push(`end ${path.basename(opts.file)}`) },
    snapshot: () => ({ files: [], building: true }),
  })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => NOW, makeIndex })
  cost.cost({ id: 'one', name: 'One' }, { match: 'one' })
  cost.cost({ id: 'two', name: 'Two' }, { match: 'two' })
  await new Promise(r => setImmediate(r))
  assert.deepEqual(order, ['start one-tokens.json'])
  release()
  await new Promise(r => setTimeout(r, 10))
  assert.deepEqual(order, ['start one-tokens.json', 'end one-tokens.json', 'start two-tokens.json', 'end two-tokens.json'])
})

test('a recount that fails does not stop the next one, and the card keeps its last figures', async () => {
  let calls = 0
  let now = NOW
  const makeIndex = () => ({ refresh: async () => { calls++; throw new Error('disk') }, snapshot: () => ({ files, building: false }) })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => now, makeIndex })
  const P = { id: 'side', name: 'Side' }
  assert.equal(cost.cost(P, { match: 'side', tokens: { prices: PRICES } }).week, 13)
  await new Promise(r => setImmediate(r))
  now += 60_000
  assert.equal(cost.cost(P, { match: 'side', tokens: { prices: PRICES } }).week, 13)
  await new Promise(r => setImmediate(r))
  assert.equal(calls, 2)
})

test('the watched project uses the index the server already keeps: no second index, no second read', () => {
  const log = Object.assign([], { made: [] })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => NOW, makeIndex: fakeIndex(log), watched: () => ({ files, building: false }) })
  assert.deepEqual(cost.cost({ id: 'main', name: 'Main' }, { match: 'main', tokens: { prices: PRICES }, isWatched: true }), { today: 11, week: 13, counting: false })
  assert.equal(log.made.length, 0)
})

test('a project with no way to find its sessions costs nothing, and a bad id is refused: never a match on every folder', () => {
  const log = Object.assign([], { made: [] })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => NOW, makeIndex: fakeIndex(log) })
  assert.deepEqual(cost.cost({ id: 'side', name: 'Side' }, { match: '' }), { today: 0, week: 0, counting: false })
  assert.equal(cost.cost({ id: '../x', name: 'X' }, { match: 'x' }), null)
  assert.equal(log.made.length, 0)
})

test('a changed match makes a fresh index, and forget drops a removed project', () => {
  const log = Object.assign([], { made: [] })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => NOW, makeIndex: fakeIndex(log) })
  const P = { id: 'side', name: 'Side' }
  cost.cost(P, { match: 'side' })
  cost.cost(P, { match: 'side-renamed' })
  assert.equal(log.made.length, 2)
  cost.forget('side')
  cost.cost(P, { match: 'side-renamed' })
  assert.equal(log.made.length, 3)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/lens-cost.test.mjs`
Expected: FAIL, `Cannot find module` naming `lens-cost.mjs`.

- [ ] **Step 3: Write the implementation**

Create `lens-cost.mjs`:

```js
// What a project's agents spent, for its All projects card (lens-routes.mjs). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 1, The cost counter.
//
// Agent tokens are counted from Claude's session files exactly as the Pipeline tokens block counts them for the
// watched project: token-index.mjs reads each transcript once and then only what was added, and token-usage.mjs
// prices the totals. The same functions on the same input, so a card and the Tokens page cannot disagree.
//
//   agentCost(files, prices, now)   PURE: { today, week } in dollars, over the 7 local days (project-summary.mjs weekDays)
//   makeLensCost({ claudeDirs, cacheDir?, now?, makeIndex?, watched? }) -> { cost(project, { match, tokens, isWatched }), forget(id) }
//     cost()   { today, week, counting }, NEVER waiting on a read: what the index holds now, and a recount started
//              in the background when the last one is a minute old. `counting` while the first count still runs.
//
// ⚠️ THE ONE FILE THIS FEATURE WRITES: the index is a cache so that a 100 MB transcript is read once. It is kept in
// data/lens-cache/<projectId>-tokens.json under the data ROOT, the dashboard's own folder, NEVER under a project's
// folder: project-lens.mjs writes nothing at all. Deleting the folder only costs a recount.
// - THE WATCHED PROJECT has an index already (token-routes.mjs, data/token-index.json): `watched()` hands its
//   snapshot over, so its transcripts are never read twice.
// - `match` is how the project's sessions are found (its sessionCwdMatch, else the last part of its repo). ⚠️ An
//   EMPTY match would hold every folder, so a project with none costs nothing instead of everything.
// - Recounts run ONE PROJECT AT A TIME, each at most once every RECOUNT_MS, and a failed one never stops the next.

import path from 'node:path'

import { weekDays } from './project-summary.mjs'
import { DATA_ROOT, PROJECT_ID } from './project-store.mjs'
import { makeTokenIndex } from './token-index.mjs'
import { costOf, priceFor, priceTable } from './token-usage.mjs'

export const CACHE_DIR = path.join(DATA_ROOT, 'lens-cache')
export const RECOUNT_MS = 60_000
const SLOTS = 5 // the five token kinds a vector must hold to be priced

/** Dollars the transcripts in `files` (a token index's files) spent today and over the 7 local days. */
export function agentCost(files, prices, now) {
  const days = weekDays(now)
  const today = days[0]
  const out = { today: 0, week: 0 }
  for (const f of Array.isArray(files) ? files : []) {
    const per = f && typeof f === 'object' ? f.days : null
    if (!per || typeof per !== 'object') continue
    for (const day of days) {
      const models = per[day]
      if (!models || typeof models !== 'object') continue
      for (const [model, vec] of Object.entries(models)) {
        if (!Array.isArray(vec) || vec.length < SLOTS) continue
        const p = priceFor(model, prices)
        if (!p) continue // a model with no price: counted by the Tokens page as unpriced, and worth nothing here
        const usd = costOf(vec, p.price)
        out.week += usd
        if (day === today) out.today += usd
      }
    }
  }
  return out
}

export function makeLensCost({ claudeDirs = [], cacheDir = CACHE_DIR, now = () => Date.now(), makeIndex = makeTokenIndex, watched = null } = {}) {
  const kept = new Map() // project id -> { index, match, last }
  let chain = Promise.resolve() // recounts, one project at a time

  function entryFor(id, match) {
    const hit = kept.get(id)
    if (hit && hit.match === match) return hit
    const entry = { index: makeIndex({ claudeDirs, match, file: path.join(cacheDir, `${id}-tokens.json`) }), match, last: -Infinity }
    kept.set(id, entry)
    return entry
  }

  function cost(project, { match = '', tokens, isWatched = false } = {}) {
    const id = project?.id
    if (typeof id !== 'string' || !PROJECT_ID.test(id)) return null
    const { prices } = priceTable(tokens)
    if (isWatched && watched) {
      const snap = watched() || {}
      return { ...agentCost(snap.files, prices, now()), counting: snap.building === true }
    }
    if (!match) return { today: 0, week: 0, counting: false }
    const entry = entryFor(id, match)
    if (now() - entry.last >= RECOUNT_MS) {
      entry.last = now()
      chain = chain.then(() => entry.index.refresh()).catch(() => {})
    }
    const snap = entry.index.snapshot() || {}
    return { ...agentCost(snap.files, prices, now()), counting: snap.building === true }
  }

  return { cost, forget: id => void kept.delete(id) }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/lens-cost.test.mjs`
Expected: PASS, 8 tests.

If `agent cost` fails because `model-a-mini` is not priced: `priceFor` prices a model by the longest id it STARTS WITH, so `model-a-mini` takes `model-a`. If it does not in this codebase, read `priceFor` in `token-usage.mjs` and fix the TEST's expectation to what `priceFor` really does; do not reimplement pricing.

- [ ] **Step 5: Add the file to the check list**

Run the snippet of Task 1, Step 6 with `NAME=lens-cost.mjs`, then:
Run: `node --test test/check-list.test.mjs && node tools/check.mjs`
Expected: PASS and `files checked.`

- [ ] **Step 6: Commit** (the controller does this)

```bash
git add lens-cost.mjs test/lens-cost.test.mjs package.json
git commit -m "Count what the agents of a project spent, with its token index kept in the dashboard own cache folder"
```

---

### Task 4: One round over every project, the route and the server wiring

**Files:**
- Create: `lens-routes.mjs`
- Test: `test/lens-routes.test.mjs`
- Modify: `detect-routes.mjs` (one new method, `list()`), `test/detect-routes.test.mjs` (one new test)
- Modify: `server.mjs` (imports near line 66; the detect scan near line 950; after the `tokenRoute` line near line 965; the request handler near line 990; the start list near line 1069)
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: `lensFor` (Task 2, including `missing()`); `summarize`, `orderCards`, `totals`, `noticedCard` (Task 1); `ownerOf` (Task 2); `makeLensCost` (Task 3); `readWaits`, `standingWaits`, `tailAfter` from `waiting.mjs`; `folderKey` from `orchestration-detect.mjs`.
- Produces:
  - `EMPTY`: the answer before the first round.
  - `collect({ world, cost, root?, now?, prev?, lens?, waitEntries?, readTail?, scan? }) -> Promise<Answer>`
    - `world() -> { projects: [{ id, name, primary?, repo, sessionCwdMatch, match, tokens, watched }], sessions: Session[], orchestrations: Orchestration[] }`
    - `cost(project) -> { today, week, counting } | null`
  - `makeAllProjectsRoute({ run, everyMs? }) -> { handle(req, res, url), tick(), snapshot(), start(), stop() }`, where `run(prev) -> Promise<Answer>`.
  - `Answer = { builtAt, totals: { waiting, working, costToday, counting }, projects: Card[], noticed: Noticed[] }`. Each card also has `broken: boolean` and `asOf: string | null`.
  - `detectRoute.list() -> Orchestration[]`: the live and the remembered offline orchestrations (as `GET /api/detected` lists them).

- [ ] **Step 1: Write the failing test for `detectRoute.list()`**

Add at the end of `test/detect-routes.test.mjs`:

```js
test('list() gives the same orchestrations as the route, for the All projects round, with no request', async (t) => {
  const { route } = setup(t, [[O('flinki'), O('odyssey')], [O('flinki')]])
  await route.tick()
  assert.deepEqual(route.list().map(o => [o.key, o.online]).sort(), [['flinki', true], ['odyssey', true]])
  await route.tick()
  const r = await call(route, '/api/detected')
  assert.deepEqual(route.list(), JSON.parse(r.body).orchestrations)
})
```

Run: `node --test test/detect-routes.test.mjs`
Expected: FAIL, `route.list is not a function`.

- [ ] **Step 2: Add `list()` to the detect route**

In `detect-routes.mjs`, in the object `makeDetectRoute` returns, add one line after `tick,`:

```js
    tick,
    /** The orchestrations as the route lists them (live, then remembered offline), for lens-routes.mjs: no request, no Host check. ⚠️ Carries the account: a caller that serves it further must drop that (project-summary.mjs noticedCard does). */
    list: () => body(null).orchestrations,
```

And add `list()` to the header comment line that names what the route returns:

```js
//   makeDetectRoute({ scan, file, now?, port, everyMs? }) -> { handle(req, res, url), tick(), list(), start(), stop() }
```

Run: `node --test test/detect-routes.test.mjs`
Expected: PASS.

- [ ] **Step 3: Write the failing test for the round and the route**

Create `test/lens-routes.test.mjs`:

```js
// Tests for lens-routes.mjs: one round over every project (collect), the tick and GET /api/all-projects (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 3). The lens is a fake here (it has its own
// tests), so a round is a pure function of the world it is handed.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-routes-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const R = await import('../lens-routes.mjs')
const { ownerOf } = await import('../project-lens.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const HERE = path.dirname(fileURLToPath(import.meta.url))
const NOW = new Date(2026, 11, 23, 12).getTime()
const PROJECTS = [
  { id: 'main', name: 'Main', primary: true, repo: 'C:/Work/Main', sessionCwdMatch: 'main', match: 'main', tokens: undefined, watched: true },
  { id: 'side', name: 'Side', repo: 'C:/Work/Side', sessionCwdMatch: 'side', match: 'side', tokens: undefined, watched: false },
]
const sess = (sessionId, cwd, status = 'idle') => ({ pid: 1, sessionId, cwd, name: `Agent ${sessionId}`, status, startedAt: 0, claudeDir: 'c:/claude' })
const ORCH = { key: 'd:/odyssey', name: 'Odyssey', folder: 'D:/Odyssey', projectId: null, ide: 'Cursor', online: true, agents: [{ name: 'Agent o', status: 'busy' }], busy: 1, account: { email: 'me@x.com' }, usage: { session: { pct: 48 } } }
const GONE = { key: 'd:/old', name: 'Old', folder: 'D:/Old', projectId: null, ide: null, online: false, lastSeen: '2026-12-22T04:00:00.000Z', agents: [], busy: 0, account: null }
const MINE = { key: 'c:/work/main', name: 'Main', folder: 'C:/Work/Main', projectId: 'main', ide: 'VS Code', online: true, agents: [], busy: 0 }

/** A lens that answers from a table: { [projectId]: { flows, waits, spend, lastMove, latest, problems, missing, throws } }. */
function fakeLens(table, seen = []) {
  return (project, deps) => {
    seen.push({ id: project.id, deps })
    const t = table[project.id] || {}
    if (t.throws) throw new Error('unreadable')
    const mine = deps.live.filter(s => ownerOf(s.cwd, deps.projects) === project.id)
    return {
      project, dataDir: 'x',
      flows: () => ({ flows: t.flows || [], invalid: [] }),
      sessions: () => mine,
      waits: () => t.waits || [],
      spend: () => t.spend || [],
      lastMove: () => t.lastMove ?? null,
      latest: async () => t.latest ?? null,
      problems: () => t.problems || [],
      missing: () => !!t.missing,
    }
  }
}
const world = (extra = {}) => () => ({ projects: PROJECTS, sessions: [sess('a', 'C:/Work/Main', 'busy'), sess('b', 'C:/Work/Side'), sess('o', 'D:/Odyssey/api')], orchestrations: [MINE, ORCH, GONE], ...extra })
const round = (table, opts = {}) => R.collect({ world: world(opts.world), cost: () => ({ today: 1, week: 2, counting: false }), now: () => NOW, lens: fakeLens(table, opts.seen), waitEntries: () => opts.entries || {}, readTail: () => '', ...opts.more })

test('before the first round the answer is empty and says it is still counting', () => {
  assert.deepEqual(R.EMPTY, { builtAt: null, totals: { waiting: 0, working: 0, costToday: 0, counting: true }, projects: [], noticed: [] })
})

test('a round gives one card per added project, in the shown order, with the totals', async () => {
  const a = await round({ side: { waits: [{ sessionId: 'b' }] } })
  assert.equal(a.builtAt, new Date(NOW).toISOString())
  assert.deepEqual(a.projects.map(c => [c.id, c.state, c.watched, c.broken, c.asOf]), [['side', 'waiting', false, false, null], ['main', 'working', true, false, null]])
  assert.deepEqual(a.totals, { waiting: 1, working: 1, costToday: 2, counting: false })
  assert.deepEqual(a.projects[1].cost.parts.agentsToday, 1)
})

test('the lens is handed every live session, every project and the recorded waits', async () => {
  const seen = []
  const entries = { a: { kind: 'question' } }
  await round({}, { seen, entries })
  assert.deepEqual(seen.map(s => s.id), ['main', 'side'])
  assert.equal(seen[0].deps.live.length, 3)
  assert.equal(seen[0].deps.projects, PROJECTS)
  assert.equal(seen[0].deps.entries, entries)
})

test('noticed folders: only orchestrations with no project, with their waits, and never the account', async () => {
  const entries = { o: { kind: 'permission', reason: 'Run it?', at: '2026-12-23T03:00:00.000Z', size: 1, transcript: 'o.jsonl' } }
  const a = await round({}, { entries })
  assert.deepEqual(a.noticed, [
    { key: 'd:/odyssey', name: 'Odyssey', folder: 'D:/Odyssey', ide: 'Cursor', online: 1, busy: 1, waiting: 1, lastSeen: null },
    { key: 'd:/old', name: 'Old', folder: 'D:/Old', ide: null, online: 0, busy: 0, waiting: 0, lastSeen: '2026-12-22T04:00:00.000Z' },
  ])
  assert.ok(!JSON.stringify(a).includes('me@x.com'))
})

test('a project whose data folder is missing is a broken card; the others carry on', async () => {
  const a = await round({ side: { missing: true, problems: ['The data folder of Side is missing.'] } })
  const side = a.projects.find(c => c.id === 'side')
  assert.equal(side.broken, true)
  assert.deepEqual(side.problems, ['The data folder of Side is missing.'])
  assert.equal(a.projects.find(c => c.id === 'main').broken, false)
})

test('a project that cannot be read this round keeps its last good card, with as of; with no earlier card it is broken', async () => {
  const first = await round({ side: { flows: [{ id: 'f', status: 'blocked', nodes: [] }] } })
  const again = await round({ side: { throws: true } }, { more: { prev: first, now: () => NOW + 10_000 } })
  const side = again.projects.find(c => c.id === 'side')
  assert.equal(side.state, 'stuck') // the last good card
  assert.equal(side.asOf, first.builtAt)
  const third = await round({ side: { throws: true } }, { more: { prev: again, now: () => NOW + 20_000 } })
  assert.equal(third.projects.find(c => c.id === 'side').asOf, first.builtAt) // still the time it was really read
  const cold = await round({ side: { throws: true } })
  const broken = cold.projects.find(c => c.id === 'side')
  assert.equal(broken.broken, true)
  assert.deepEqual(broken.problems, ['Side could not be read.'])
  assert.equal(cold.projects.find(c => c.id === 'main').state, 'working')
})

test('a world with nothing in it is an empty answer, never a throw', async () => {
  const a = await R.collect({ world: () => ({}), now: () => NOW, lens: fakeLens({}), waitEntries: () => ({}), readTail: () => '' })
  assert.deepEqual(a.projects, [])
  assert.deepEqual(a.noticed, [])
})

// ═══ the route ═══

function call(route, method = 'GET', pathname = '/api/all-projects') {
  return new Promise(resolve => {
    const res = { code: 0, head: {}, body: undefined, writeHead(c, h) { this.code = c; this.head = h || {} }, end(b) { this.body = b; resolve(this) } }
    route.handle({ method, headers: { host: '127.0.0.1:4317' } }, res, new URL(pathname, 'http://127.0.0.1:4317')).then(hit => { if (!hit) resolve(null) })
  })
}

test('GET answers the kept round; HEAD answers with no body; anything else is 405; another path is not ours', async () => {
  let n = 0
  const route = R.makeAllProjectsRoute({ run: async () => ({ ...R.EMPTY, builtAt: `round ${++n}` }) })
  assert.deepEqual(JSON.parse((await call(route)).body), R.EMPTY) // before the first round
  await route.tick()
  const got = await call(route)
  assert.equal(got.code, 200)
  assert.equal(got.head['cache-control'], 'no-store')
  assert.equal(JSON.parse(got.body).builtAt, 'round 1')
  assert.equal(n, 1) // a request never starts a round
  const head = await call(route, 'HEAD')
  assert.equal(head.code, 200)
  assert.equal(head.body, undefined)
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const no = await call(route, method)
    assert.equal(no.code, 405)
    assert.equal(no.head.allow, 'GET, HEAD')
  }
  assert.equal(await call(route, 'GET', '/api/all-projects/x'), null)
  assert.equal(await call(route, 'GET', '/api/projects'), null)
})

test('a round is handed the last answer; a round that throws keeps it; two ticks never overlap', async () => {
  const handed = []
  let fail = false
  let release
  const gate = new Promise(r => { release = r })
  const route = R.makeAllProjectsRoute({
    run: async prev => {
      handed.push(prev)
      if (fail) throw new Error('disk')
      if (handed.length === 3) await gate
      return { ...R.EMPTY, builtAt: `round ${handed.length}` }
    },
  })
  await route.tick()
  assert.equal(handed[0], null)
  fail = true
  await route.tick()
  assert.equal(route.snapshot().builtAt, 'round 1')
  assert.equal(handed[1].builtAt, 'round 1')
  fail = false
  const slow = route.tick()
  await route.tick() // returns at once: the third round still runs
  assert.equal(handed.length, 3)
  release()
  await slow
  assert.equal(route.snapshot().builtAt, 'round 3')
})

test('the server builds the route, answers it, starts it, and hands the phone its snapshot', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'server.mjs'), 'utf8')
  assert.match(src, /import \{ collect, makeAllProjectsRoute \} from '\.\/lens-routes\.mjs'/)
  assert.match(src, /import \{ makeLensCost \} from '\.\/lens-cost\.mjs'/)
  assert.match(src, /if \(await allProjectsRoute\.handle\(req, res, url\)\) return/)
  assert.match(src, /allProjectsRoute\.start\(\)/)
  assert.match(src, /lastSessions = sessions/)
})
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `node --test test/lens-routes.test.mjs`
Expected: FAIL, `Cannot find module` naming `lens-routes.mjs`.

- [ ] **Step 5: Write the implementation**

Create `lens-routes.mjs`:

```js
// Every project at once, the server half: one round over the added projects and the noticed folders, kept in
// memory, and the page's one read. Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 3.
//
//   GET /api/all-projects -> { builtAt, totals, projects, noticed }      (HEAD too; anything else is 405)
//     projects   one card per ADDED project (project-summary.mjs summarize), in the order they are shown, each with
//                `broken` (its data folder is missing, or it could not be read and has no earlier card) and `asOf`
//                (null, or when it was last really read: the card is the last good one)
//     noticed    one small card per folder the dashboard only noticed (detect-routes.mjs list(), no project):
//                { key, name, folder, ide, online, busy, waiting, lastSeen }. ⚠️ NEVER the account or its usage:
//                those are on the Agents page, for this machine only, and this answer also goes to the phone.
//
//   collect({ world, cost, ... })            ONE round. world() gives the projects (with how to find their sessions),
//                                            every live session and the detection's orchestrations.
//   makeAllProjectsRoute({ run, everyMs? })  -> { handle, tick, snapshot, start, stop }
//
// THE TICK: on its own 10 second timer, never on a request, so opening the page costs nothing. One round at a time
// (a tick that starts while another still runs returns at once). A round that throws keeps the last answer.
// A PROJECT THAT FAILS never stops the others: it keeps its last good card, marked `asOf`.
// READ ONLY: every project is read through project-lens.mjs, which cannot write.

import { folderKey } from './orchestration-detect.mjs'
import { lensFor, ownerOf } from './project-lens.mjs'
import { noticedCard, orderCards, summarize, totals } from './project-summary.mjs'
import { readWaits, standingWaits, tailAfter } from './waiting.mjs'

/** The answer before the first round ends. */
export const EMPTY = Object.freeze({ builtAt: null, totals: Object.freeze({ waiting: 0, working: 0, costToday: 0, counting: true }), projects: Object.freeze([]), noticed: Object.freeze([]) })

const holds = (folder, cwd) => cwd === folder || cwd.startsWith(`${folder}/`)
const list = v => (Array.isArray(v) ? v : [])

export async function collect({ world, cost = () => null, root, now = () => Date.now(), prev = null, lens = lensFor, waitEntries = readWaits, readTail = tailAfter, scan }) {
  const w = world() || {}
  const at = now()
  const projects = list(w.projects)
  const sessions = list(w.sessions)
  const entries = waitEntries() || {}
  const before = new Map(list(prev?.projects).map(c => [c.id, c]))
  const cards = []
  for (const p of projects) {
    try {
      const l = lens(p, { root, live: sessions, projects, entries, readTail, scan })
      const { flows } = l.flows()
      const card = summarize({ project: p, watched: !!p.watched, flows, sessions: l.sessions(), waits: l.waits(), spend: l.spend(), tokens: cost(p), lastMove: l.lastMove(), latest: await l.latest(), problems: l.problems(), now: at })
      cards.push({ ...card, broken: l.missing(), asOf: null })
    } catch {
      const old = before.get(p.id)
      if (old && !old.broken) cards.push({ ...old, asOf: old.asOf || prev.builtAt })
      else cards.push({ ...summarize({ project: p, watched: !!p.watched, problems: [`${p.name} could not be read.`], now: at }), broken: true, asOf: null })
    }
  }
  const noticed = list(w.orchestrations).filter(o => o && !o.projectId).map(o => {
    const theirs = sessions.filter(s => {
      const cwd = folderKey(s?.cwd)
      return cwd && holds(o.key, cwd) && ownerOf(s.cwd, projects) === null
    })
    return noticedCard(o, standingWaits(entries, theirs.map(s => ({ sessionId: s.sessionId, label: s.name })), readTail).length)
  })
  return { builtAt: new Date(at).toISOString(), totals: totals(cards), projects: orderCards(cards), noticed }
}

export function makeAllProjectsRoute({ run, everyMs = 10_000 }) {
  let last = null
  let running = false
  let timer = null

  async function tick() {
    if (running) return
    running = true
    try {
      last = await run(last)
    } catch {
      /* a round that failed: the last answer stays */
    } finally {
      running = false
    }
  }

  async function handle(req, res, url) {
    if (url.pathname !== '/api/all-projects') return false
    const head = { 'content-type': 'application/json', 'cache-control': 'no-store' }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...head, allow: 'GET, HEAD' })
      res.end(JSON.stringify({ error: 'GET only.' }))
      return true
    }
    res.writeHead(200, head)
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(last || EMPTY))
    return true
  }

  return {
    handle,
    tick,
    snapshot: () => last || EMPTY,
    start() {
      if (timer) return
      const go = () => void tick().catch(() => {}) // on a timer an unhandled rejection would stop the dashboard
      go()
      timer = setInterval(go, everyMs)
      timer.unref?.()
    },
    stop() {
      clearInterval(timer)
      timer = null
    },
  }
}
```

- [ ] **Step 6: Run the test; only the server wiring test should still fail**

Run: `node --test test/lens-routes.test.mjs`
Expected: 9 pass, 1 fail (`the server builds the route...`).

- [ ] **Step 7: Wire the server**

All five edits are in `server.mjs`. Find each anchor by its text (the line numbers are a guide only).

(a) Imports. Directly after the line `import { DETECT_FILE } from './detect-store.mjs'` add:

```js
// every project at once (lens-routes.mjs): a read-only card per project, built on its own 10 second tick
import { collect, makeAllProjectsRoute } from './lens-routes.mjs'
import { makeLensCost } from './lens-cost.mjs'
```

(b) Keep the sessions the detection scan read. Directly ABOVE the line `const accountOf = makeAccountCache()` add:

```js
/** Every live session as the detection scan last read them (claude-registry.mjs): the All projects round reads this, never the registry a second time. */
let lastSessions = []
```

and inside `makeDetectRoute({ ... scan: async () => {`, directly after the line that starts `const [sessions, locks] = await Promise.all(`, add:

```js
    lastSessions = sessions
```

(c) Build the route. Directly AFTER the line that starts `const tokenRoute = makeTokenRoute(` add:

```js
/**
 * All projects (lens-routes.mjs): every added project and every noticed folder, read only. A project's settings are
 * read each round, so one added since start counts; `match` is how its sessions' transcripts are found (its
 * sessionCwdMatch, else the last part of its repo), as project-store.mjs projectForCwd finds them.
 */
function lensWorld() {
  let base = {}
  try { base = JSON.parse(readFileSync(CONFIG_JSON, 'utf8')) } catch { /* no config.json: the store alone */ }
  const store = effectiveStore(readProjects(undefined, () => {}), base)
  const currentId = CURRENT_PROJECT?.id ?? store.projects.find(p => p.primary)?.id
  const projects = store.projects.map(p => {
    const raw = projectRaw(base, store, p)
    const repo = typeof raw.repo === 'string' ? raw.repo : ''
    const sessionCwdMatch = typeof raw.sessionCwdMatch === 'string' ? raw.sessionCwdMatch : ''
    return {
      id: p.id, name: p.name, ...(p.primary ? { primary: true } : {}), repo, sessionCwdMatch,
      match: sessionCwdMatch || repo.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '',
      tokens: raw.tokens, watched: p.id === currentId,
    }
  })
  return { projects, sessions: lastSessions, orchestrations: detectRoute.list() }
}
/** What each project's agents spent (lens-cost.mjs): the watched project from Pipeline tokens' own index, any other from its cache under data/lens-cache. */
const lensCost = makeLensCost({ claudeDirs: CLAUDE_DIRS, watched: () => tokenRoute.snapshot() })
const allProjectsRoute = makeAllProjectsRoute({
  run: prev => collect({
    world: lensWorld,
    prev,
    cost: p => lensCost.cost(p, { match: p.match, tokens: p.tokens, isWatched: p.watched }),
    scan: (file, cwd) => scanTranscript(file, String(cwd || '').toLowerCase(), new Set()),
  }),
})
```

`readFileSync`, `CONFIG_JSON`, `effectiveStore`, `readProjects`, `projectRaw`, `CURRENT_PROJECT`, `CLAUDE_DIRS` and `scanTranscript` are already imported in `server.mjs` (the function `detectProjects` just above uses the first six). Confirm with a search for each name in the import lines; add an import only for one that is really missing.

(d) Answer it. Directly after the line `if (await detectRoute.handle(req, res, url)) return` add:

```js
    if (await allProjectsRoute.handle(req, res, url)) return
```

(e) Start it. Directly after the line that starts `detectRoute.start()` add:

```js
allProjectsRoute.start() // All projects: a round now and every 10 seconds, after the detection scan it reads from
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `node --test test/lens-routes.test.mjs test/detect-routes.test.mjs && node --check server.mjs`
Expected: PASS (10 tests in the first file), and no output from the syntax check.

- [ ] **Step 9: Add the file to the check list**

Run the snippet of Task 1, Step 6 with `NAME=lens-routes.mjs`, then:
Run: `node --test test/check-list.test.mjs && node tools/check.mjs`
Expected: PASS and `files checked.`

- [ ] **Step 10: Commit** (the controller does this)

```bash
git add lens-routes.mjs test/lens-routes.test.mjs detect-routes.mjs test/detect-routes.test.mjs server.mjs package.json
git commit -m "Build a card for every project on a ten second tick and serve them at one read-only address"
```

---

### Task 5: The page markup (pure)

**Files:**
- Create: `public/all-projects.js` (the pure half only in this task)
- Test: `test/all-projects-ui.test.mjs`
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: the `Answer` of Task 4.
- Produces `window.AllProjects` with: `WORDS`, `ageText(at, now)`, `money(usd)`, `clock(iso)`, `cardHtml(card, now)`, `noticedHtml(n)`, `stripHtml(totals, asOf)`, `parts(data, now, failedAt)`, `pageHtml(data, now, failedAt)`, `sameOrder(a, b)`.
  - `parts(...) -> { strip: string, cards: [id, html][], noticed: [key, html][] }`
  - Markup hooks the live half (Task 6) relies on: `[data-ap-strip]`, `[data-ap-grid]`, `[data-ap-card="<id>"]`, `[data-ap-switch="<id>"]`, `[data-ap-noticed-grid]`, `[data-ap-noticed="<key>"]`, `[data-ap-add="<key>"]`.

- [ ] **Step 1: Write the failing test**

Create `test/all-projects-ui.test.mjs`:

```js
// Tests for public/all-projects.js (the All projects page, spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 3) and its place in the shell. Browser scripts
// in a vm with a bare window: only the pure half runs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const w = {}
vm.runInNewContext(read('all-projects.js'), { window: w })
const A = w.AllProjects

const NOW = new Date(2026, 11, 23, 14, 5).getTime()
const card = (extra = {}) => ({
  id: 'flinki-v2', name: 'Flinki <v2>', watched: true, state: 'working', waiting: 0, online: 2, busy: 1,
  latest: { agent: 'Agent <2>', text: 'Bash npm <test>', at: NOW - 200_000 },
  done: { today: 2, week: 3, prs: 1, open: 2, solo: 1 },
  cost: { today: 2.3, week: 11.3, counting: false, parts: { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: 2, agentsWeek: 10 } },
  problems: [], broken: false, asOf: null, ...extra,
})
const noticed = (extra = {}) => ({ key: 'd:/odyssey', name: 'Odyssey <app>', folder: 'D:/Odyssey', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null, ...extra })

test('the five states have their exact words', () => {
  assert.deepEqual({ ...A.WORDS }, { waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' })
})

test('an age is said in whole units, and under a minute is just now (so a card does not change every round)', () => {
  assert.equal(A.ageText(NOW - 40_000, NOW), 'just now')
  assert.equal(A.ageText(NOW - 60_000, NOW), '1 min ago')
  assert.equal(A.ageText(NOW - 59 * 60_000, NOW), '59 min ago')
  assert.equal(A.ageText(NOW - 3 * 3_600_000, NOW), '3 h ago')
  assert.equal(A.ageText(NOW - 2 * 86_400_000, NOW), '2 d ago')
  assert.equal(A.ageText(NOW + 5000, NOW), 'just now') // a clock a little ahead is not a negative age
  assert.equal(A.ageText(null, NOW), '')
  assert.equal(A.ageText(NaN, NOW), '')
})

test('money is dollars and cents; a time is the local hour and minute', () => {
  assert.equal(A.money(2.3), '$2.30')
  assert.equal(A.money(0), '$0.00')
  assert.equal(A.money(undefined), '$0.00')
  assert.equal(A.clock(new Date(2026, 11, 23, 9, 5).toISOString()), '09:05')
  assert.equal(A.clock('never'), '')
})

test('a full card: name, tag, state in words, right now, latest step, done and cost, all escaped', () => {
  const h = A.cardHtml(card(), NOW)
  assert.match(h, /data-ap-card="flinki-v2"/)
  assert.match(h, /class="card ap-card is-working"/)
  assert.match(h, /Flinki &lt;v2&gt;/)
  assert.match(h, /<span class="ap-tag">watched<\/span>/)
  assert.match(h, /<p class="ap-state ap-working">.*Working<\/p>/)
  assert.match(h, /2 agents online, 1 working/)
  assert.match(h, /Agent &lt;2&gt;: Bash npm &lt;test&gt;.*3 min ago/)
  assert.match(h, /2 today · 3 in 7 days · 1 pull request · 2 open/)
  assert.match(h, /1 solo walkthrough running/)
  assert.match(h, /Cost \(estimate\)/)
  assert.match(h, /\$2\.30 today · \$11\.30 in 7 days/)
  assert.match(h, /title="Today: \$0\.30 the dashboard, \$2\.00 the agents\. 7 days: \$1\.30 the dashboard, \$10\.00 the agents\."/)
  assert.ok(!h.includes('<v2>') && !h.includes('<test>') && !h.includes('<2>'))
})

test('the watched card opens its own pages; any other offers Switch to this project', () => {
  assert.match(A.cardHtml(card(), NOW), /<a class="link" href="#\/agents">Open<\/a>/)
  assert.ok(!A.cardHtml(card(), NOW).includes('data-ap-switch'))
  const other = A.cardHtml(card({ id: 'side', watched: false }), NOW)
  assert.match(other, /<span class="ap-tag">not watched<\/span>/)
  assert.match(other, /<button type="button" class="ap-btn" data-ap-switch="side">Switch to this project<\/button>/)
})

test('each state says itself in words; waiting says how many', () => {
  assert.match(A.cardHtml(card({ state: 'waiting', waiting: 3 }), NOW), /Waiting on you: 3/)
  for (const [state, word] of [['stuck', 'Stuck'], ['idle', 'Idle'], ['offline', 'Offline']]) {
    const h = A.cardHtml(card({ state }), NOW)
    assert.ok(h.includes(`ap-state ap-${state}`), state)
    assert.ok(h.includes(word), word)
  }
  assert.match(A.cardHtml(card({ state: 'nonsense' }), NOW), /ap-state ap-idle/) // an unknown state is drawn as idle, never as markup
})

test('one agent and one of each figure are said in the singular; nothing online says so', () => {
  const h = A.cardHtml(card({ online: 1, busy: 0, done: { today: 1, week: 1, prs: 2, open: 1, solo: 0 } }), NOW)
  assert.match(h, /1 agent online, none working/)
  assert.match(h, /1 today · 1 in 7 days · 2 pull requests · 1 open/)
  assert.ok(!h.includes('solo walkthrough'))
  assert.match(A.cardHtml(card({ online: 0, busy: 0, latest: null }), NOW), /No agent online/)
})

test('cost still being counted says counting where the figure goes', () => {
  const h = A.cardHtml(card({ cost: { today: 0.3, week: 1.3, counting: true, parts: { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: null, agentsWeek: null } } }), NOW)
  assert.match(h, /<dd[^>]*>counting<\/dd>/)
  assert.ok(!h.includes('$0.30 today'))
})

test('a card read earlier says as of and the time; a broken card shows its lines instead of figures', () => {
  const old = A.cardHtml(card({ asOf: new Date(2026, 11, 23, 13, 50).toISOString() }), NOW)
  assert.match(old, /<p class="ap-asof">as of 13:50<\/p>/)
  const broken = A.cardHtml(card({ broken: true, problems: ['The data folder of <Side> is missing.'] }), NOW)
  assert.match(broken, /<p class="ap-problem">The data folder of &lt;Side&gt; is missing\.<\/p>/)
  assert.ok(!broken.includes('ap-figs') && !broken.includes('agents online'))
  const noted = A.cardHtml(card({ problems: ['2 flow files could not be read and are left out.'] }), NOW)
  assert.match(noted, /ap-problem/)
  assert.match(noted, /ap-figs/) // a card that is not broken keeps its figures under the line
})

test('a noticed folder: its name, online with the IDE and agents, what waits, and Add as project', () => {
  const h = A.noticedHtml(noticed())
  assert.match(h, /data-ap-noticed="d:\/odyssey"/)
  assert.match(h, /Odyssey &lt;app&gt;/)
  assert.match(h, /Online · Cursor · 2 agents, 1 working · 1 waiting on you/)
  assert.match(h, /<button type="button" class="ap-btn" data-ap-add="d:\/odyssey">Add as project<\/button>/)
  const off = A.noticedHtml(noticed({ online: 0, busy: 0, waiting: 0, ide: null, lastSeen: new Date(2026, 11, 22, 9).toISOString() }))
  assert.match(off, /Offline · last seen 22 Dec/)
  assert.ok(!off.includes('waiting on you'))
  assert.match(A.noticedHtml(noticed({ ide: null, busy: 0, waiting: 0, online: 1 })), /Online · 1 agent, none working/)
})

test('the strip sums what waits, who works and today cost; a failed read says as of', () => {
  const h = A.stripHtml({ waiting: 2, working: 4, costToday: 3.5, counting: false }, null)
  assert.match(h, /data-ap-strip/)
  assert.match(h, /<b>2<\/b> waiting on you/)
  assert.match(h, /<b>4<\/b> agents working/)
  assert.match(h, /<b>\$3\.50<\/b> today \(estimate\)/)
  assert.match(A.stripHtml({ waiting: 1, working: 1, costToday: 1, counting: true }, null), /<b>counting<\/b> today/)
  assert.match(A.stripHtml({ waiting: 1, working: 1, costToday: 1, counting: false }, '13:50'), /as of 13:50/)
})

test('the page: the strip, the cards in the order given, then the noticed folders under their own heading', () => {
  const data = { builtAt: new Date(NOW).toISOString(), totals: { waiting: 0, working: 1, costToday: 2.3, counting: false }, projects: [card({ id: 'b' }), card({ id: 'a', watched: false })], noticed: [noticed()] }
  const h = A.pageHtml(data, NOW, null)
  assert.ok(h.indexOf('data-ap-strip') < h.indexOf('data-ap-grid'))
  assert.ok(h.indexOf('data-ap-card="b"') < h.indexOf('data-ap-card="a"'))
  assert.match(h, /<h2 class="ap-h">Also running on this machine<\/h2>/)
  assert.ok(h.indexOf('data-ap-card="a"') < h.indexOf('data-ap-noticed-grid'))
  assert.ok(!A.pageHtml({ ...data, noticed: [] }, NOW, null).includes('Also running on this machine'))
  const p = A.parts(data, NOW, null)
  assert.deepEqual(p.cards.map(c => c[0]), ['b', 'a'])
  assert.deepEqual(p.noticed.map(c => c[0]), ['d:/odyssey'])
  assert.equal(p.cards[0][1], A.cardHtml(data.projects[0], NOW))
})

test('before the first answer the page says it is reading; a read that failed says so with the time it last worked', () => {
  assert.match(A.pageHtml(null, NOW, null), /role="status">Reading the projects…/)
  assert.match(A.pageHtml({ builtAt: null, totals: {}, projects: [], noticed: [] }, NOW, null), /Reading the projects…/)
  assert.match(A.pageHtml(null, NOW, NOW), /The dashboard is not answering\./)
  const data = { builtAt: new Date(2026, 11, 23, 13, 50).toISOString(), totals: { waiting: 0, working: 0, costToday: 0, counting: false }, projects: [card()], noticed: [] }
  assert.match(A.pageHtml(data, NOW, NOW), /as of 13:50/)
})

test('sameOrder compares the ids of two lists of parts', () => {
  assert.equal(A.sameOrder([['a', 'x'], ['b', 'y']], [['a', 'z'], ['b', 'y']]), true)
  assert.equal(A.sameOrder([['a', 'x'], ['b', 'y']], [['b', 'y'], ['a', 'x']]), false)
  assert.equal(A.sameOrder([['a', 'x']], [['a', 'x'], ['b', 'y']]), false)
  assert.equal(A.sameOrder([], []), true)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/all-projects-ui.test.mjs`
Expected: FAIL, `ENOENT` naming `public/all-projects.js`.

- [ ] **Step 3: Write the pure half**

Create `public/all-projects.js`:

```js
// The All projects page (#/projects, lens-routes.mjs GET /api/all-projects): every project on this machine at
// once. Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 3.
//
// A strip across the top (what waits on you, agents working, cost today), then TWO TIERS:
// - a full card per ADDED project: its state in words and colour (never colour alone), what is happening right
//   now, then what got done and what it costs as smaller figures;
// - a small card per folder the dashboard only NOTICED, with Add as project (detect-add.js, the same dialog as the
//   Agents page).
// The server orders the cards by how much they need you; this file only lays them out.
//
// READ ONLY: the page reads one address every 10 seconds. Its two buttons hand over to what already exists:
// Switch to this project (project-menu.js switchTo, the same switch and waiting screen as the menu) and Add as
// project. ⚠️ Until the zoom path lands (Part 2 of the spec), the watched project's card opens its Agents page and
// any other card offers the switch.
//
// NO FLICKER: a refresh replaces only the cards whose markup changed (parts, sameOrder), so scroll and focus stay.
// An age under a minute says `just now`, so a working card is not redrawn every round.
// Everything from a project (names, the latest step, problem lines) is escaped before it is drawn.
//
//   PURE, for the tests: WORDS, ageText, money, clock, cardHtml, noticedHtml, stripHtml, parts, pageHtml, sameOrder
//   AllProjects.open() / close()   from the shell
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const two = n => String(n).padStart(2, '0')
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)

  /** The five states, in the words the page says. */
  const WORDS = Object.freeze({ waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' })

  /** Pure: how long ago, in whole units; under a minute (and a clock a little ahead) is `just now`. */
  function ageText(at, now) {
    if (typeof at !== 'number' || !Number.isFinite(at)) return ''
    const s = Math.round((now - at) / 1000)
    if (s < 60) return 'just now'
    if (s < 3600) return `${Math.floor(s / 60)} min ago`
    if (s < 86_400) return `${Math.floor(s / 3600)} h ago`
    return `${Math.floor(s / 86_400)} d ago`
  }

  /** Pure: dollars and cents. */
  const money = usd => `$${num(usd).toFixed(2)}`

  /** Pure: `09:05` in local time; '' for anything that is not a time. */
  function clock(iso) {
    const d = new Date(iso)
    return !iso || Number.isNaN(d.getTime()) ? '' : `${two(d.getHours())}:${two(d.getMinutes())}`
  }
  /** `22 Dec` in local time; ''. */
  function dayText(iso) {
    const d = new Date(iso)
    return !iso || Number.isNaN(d.getTime()) ? '' : `${d.getDate()} ${MONTHS[d.getMonth()]}`
  }

  const working = n => (n > 0 ? `${n} working` : 'none working')

  function costHtml(cost) {
    if (!cost || cost.counting) return '<dd>counting</dd>'
    const p = cost.parts || {}
    const said = `Today: ${money(p.turnsToday)} the dashboard, ${money(p.agentsToday)} the agents. 7 days: ${money(p.turnsWeek)} the dashboard, ${money(p.agentsWeek)} the agents.`
    return `<dd title="${esc(said)}">${money(cost.today)} today · ${money(cost.week)} in 7 days</dd>`
  }

  /** Pure: one added project's card. */
  function cardHtml(c, now) {
    const state = Object.hasOwn(WORDS, c.state) ? c.state : 'idle'
    const word = state === 'waiting' ? `${WORDS.waiting}: ${num(c.waiting)}` : WORDS[state]
    const problems = (Array.isArray(c.problems) ? c.problems : []).map(p => `<p class="ap-problem">${esc(p)}</p>`).join('')
    const head = `<header class="ap-head"><h2 class="ap-name">${esc(c.name)}</h2><span class="ap-tag">${c.watched ? 'watched' : 'not watched'}</span></header>`
    const foot = `<footer class="ap-foot">${c.watched ? '<a class="link" href="#/agents">Open</a>' : `<button type="button" class="ap-btn" data-ap-switch="${esc(c.id)}">Switch to this project</button>`}</footer>`
    const open = `<article class="card ap-card is-${state}" data-ap-card="${esc(c.id)}">${head}<p class="ap-state ap-${state}"><span class="ap-dot" aria-hidden="true"></span>${esc(word)}</p>${problems}`
    if (c.broken) return `${open}${foot}</article>`
    const online = num(c.online)
    const nowLine = online > 0 ? `${plural(online, 'agent')} online, ${working(num(c.busy))}` : 'No agent online'
    const age = c.latest ? ageText(c.latest.at, now) : ''
    const latest = c.latest ? `<p class="ap-latest">${esc(c.latest.agent)}: ${esc(c.latest.text)}${age ? ` <span class="ap-age">${esc(age)}</span>` : ''}</p>` : ''
    const d = c.done || {}
    const solo = num(d.solo) > 0 ? `<span class="ap-solo">${plural(num(d.solo), 'solo walkthrough')} running</span>` : ''
    const done = `${num(d.today)} today · ${num(d.week)} in 7 days · ${plural(num(d.prs), 'pull request')} · ${num(d.open)} open`
    const figs = `<dl class="ap-figs"><div><dt>Done</dt><dd>${done}</dd></div><div><dt>Cost (estimate)</dt>${costHtml(c.cost)}</div></dl>`
    const asOf = c.asOf && clock(c.asOf) ? `<p class="ap-asof">as of ${clock(c.asOf)}</p>` : ''
    return `${open}<p class="ap-now">${nowLine}</p>${latest}${figs}${solo}${asOf}${foot}</article>`
  }

  /** Pure: one noticed folder's small card. */
  function noticedHtml(n) {
    const online = num(n.online)
    const bits = online > 0
      ? ['Online', ...(n.ide ? [esc(n.ide)] : []), `${plural(online, 'agent')}, ${working(num(n.busy))}`, ...(num(n.waiting) > 0 ? [`${num(n.waiting)} waiting on you`] : [])]
      : ['Offline', ...(dayText(n.lastSeen) ? [`last seen ${dayText(n.lastSeen)}`] : [])]
    return `<article class="card ap-small" data-ap-noticed="${esc(n.key)}"><h3 class="ap-name">${esc(n.name)}</h3><p class="ap-meta">${bits.join(' · ')}</p>` +
      `<button type="button" class="ap-btn" data-ap-add="${esc(n.key)}">Add as project</button></article>`
  }

  /** Pure: the strip across the top; `asOf` (a clock time) when the last read failed. */
  function stripHtml(t, asOf) {
    const s = t || {}
    return `<div class="ap-strip" data-ap-strip><div><b>${num(s.waiting)}</b> waiting on you</div><div><b>${num(s.working)}</b> ${num(s.working) === 1 ? 'agent' : 'agents'} working</div>` +
      `<div><b>${s.counting ? 'counting' : money(s.costToday)}</b> today (estimate)</div>${asOf ? `<div class="ap-asof" role="status">as of ${esc(asOf)}</div>` : ''}</div>`
  }

  /** Pure: the page in pieces, so a refresh can replace only what changed. */
  function parts(data, now, failedAt) {
    const d = data || {}
    return {
      strip: stripHtml(d.totals, failedAt ? clock(d.builtAt) || 'an earlier read' : null),
      cards: (Array.isArray(d.projects) ? d.projects : []).map(c => [String(c.id), cardHtml(c, now)]),
      noticed: (Array.isArray(d.noticed) ? d.noticed : []).map(n => [String(n.key), noticedHtml(n)]),
    }
  }

  /** Pure: the whole page. */
  function pageHtml(data, now, failedAt) {
    if (!data || !data.builtAt) {
      return `<div class="ap-page"><p class="ap-wait" role="status">${failedAt ? 'The dashboard is not answering.' : 'Reading the projects…'}</p></div>`
    }
    const p = parts(data, now, failedAt)
    return `<div class="ap-page">${p.strip}<div class="ap-grid" data-ap-grid>${p.cards.map(c => c[1]).join('')}</div>` +
      (p.noticed.length ? `<h2 class="ap-h">Also running on this machine</h2><div class="ap-grid ap-grid-small" data-ap-noticed-grid>${p.noticed.map(c => c[1]).join('')}</div>` : '') + '</div>'
  }

  /** Pure: two lists of [id, html] hold the same ids in the same order. */
  const sameOrder = (a, b) => a.length === b.length && a.every((x, i) => x[0] === b[i][0])

  window.AllProjects = { WORDS, ageText, money, clock, cardHtml, noticedHtml, stripHtml, parts, pageHtml, sameOrder }
  if (!window.document) return
})()
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test test/all-projects-ui.test.mjs`
Expected: PASS, 14 tests.

- [ ] **Step 5: Add the file to the check list**

Run the snippet of Task 1, Step 6 with `NAME=public/all-projects.js`, then:
Run: `node --test test/check-list.test.mjs && node tools/check.mjs`
Expected: PASS and `files checked.`

- [ ] **Step 6: Commit** (the controller does this)

```bash
git add public/all-projects.js test/all-projects-ui.test.mjs package.json
git commit -m "Lay out the All projects page: a strip, a full card per project and a small card per noticed folder"
```

---

### Task 6: The live page, its place in the shell, and the menu entry

**Files:**
- Modify: `public/all-projects.js` (add the live half after `if (!window.document) return`)
- Create: `public/all-projects.css`
- Modify: `public/shell.js` (the view, its rail link, its title, section and page object)
- Modify: `public/index.html` (the stylesheet link, the section, the script tag)
- Modify: `public/project-menu.js` (`menuHtml`, and the menu's click handler)
- Test: `test/all-projects-ui.test.mjs` (add), `test/project-menu.test.mjs` (add), and the three tests that pin the list of pages: `test/rail-groups.test.mjs`, `test/rail-more.test.mjs`, `test/palette.test.mjs`

**Interfaces:**
- Consumes: `window.AllProjects` pure half (Task 5); `GET /api/all-projects` (Task 4); `window.ProjectMenu.switchTo({ id, name })` (project-menu.js); `window.DetectAdd.open({ key, name, folder })` (detect-add.js); `window.Shell.setTitle(title, view, count?)`, `window.Shell.setStatus(html)`; `window.RailGroups.add(group, entry, { after })`.
- Produces: `window.AllProjects.open()`, `window.AllProjects.close()`; the view `projects` at `#/projects`; the section `#projectsView`; a menu item `[data-pm-all]`.

- [ ] **Step 1: Write the failing tests**

(a) Add at the end of `test/all-projects-ui.test.mjs`:

```js
// ═══ its place in the shell ═══

const shellWindow = {}
const shellCtx = { window: shellWindow }
for (const f of ['rail-groups.js', 'shell.js']) vm.runInNewContext(read(f), shellCtx) // as index.html loads them
const resolve = h => JSON.parse(JSON.stringify(shellWindow.Shell.resolve(h)))

test('#/projects is the All projects view, with ONE rail link, in Work after Home', () => {
  assert.equal(resolve('#/projects').view, 'projects')
  assert.equal(resolve('#/projects').redirect, null)
  const link = shellWindow.RailGroups.linkFor('projects')
  assert.equal(link.label, 'All projects')
  assert.equal(link.href, '#/projects')
  const work = shellWindow.RailGroups.groups().find(g => g.id === 'work').entries.map(e => e.view)
  assert.deepEqual(work.slice(0, 2), ['home', 'projects'])
})

test('index.html has the section, the stylesheet and the script, and the page object opens and closes', () => {
  const html = read('index.html')
  assert.match(html, /<section id="projectsView" aria-label="All projects" hidden><\/section>/)
  assert.match(html, /<link rel="stylesheet" href="all-projects\.css">/)
  assert.match(html, /<script src="all-projects\.js"><\/script>/)
  assert.ok(html.indexOf('detect-add.js') < html.indexOf('all-projects.js'), 'Add as project is on the page before the page that offers it')
  const src = read('all-projects.js')
  assert.match(src, /window\.AllProjects\.open = open/)
  assert.match(src, /window\.AllProjects\.close = close/)
  assert.match(read('shell.js'), /projects: 'AllProjects'/)
  assert.match(read('shell.js'), /projects: 'projectsView'/)
})

test('the live half only reads: one GET address, and no write of any kind', () => {
  const src = read('all-projects.js')
  assert.deepEqual([...src.matchAll(/fetch\(([^)]*)\)/g)].map(m => m[1]), ["'/api/all-projects', { cache: 'no-store' }"])
  assert.ok(!/method:\s*'(POST|PUT|DELETE|PATCH)'/.test(src))
})

test('the stylesheet styles every state, with a word beside every colour', () => {
  const css = read('all-projects.css')
  for (const state of ['waiting', 'stuck', 'working', 'idle', 'offline']) assert.ok(css.includes(`.ap-${state}`), state)
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'colours come from the theme tokens, so light and dark both work')
})
```

(b) Add at the end of `test/project-menu.test.mjs` (the file already loads `project-menu.js` as `M` and has `DATA`):

```js
test('the menu starts with All projects, before the first project, with a line under it', () => {
  const html = M.menuHtml(DATA)
  assert.match(html, /^<button type="button" role="menuitem" class="pm-item pm-action" data-pm-all>/)
  assert.match(html, /data-pm-all>.*All projects.*<div class="pm-sep" role="separator"><\/div>.*data-pm-project=/s)
  assert.ok(html.indexOf('data-pm-all') < html.indexOf('data-pm-project'))
})
```

(c) In `test/rail-groups.test.mjs`, change the Work row of the groups expectation from `['home', 'flows', 'tickets', 'script'],` to:

```js
    ['home', 'projects', 'flows', 'tickets', 'script'],
```

and in the same file, in the list that starts `for (const [view, group, after] of [['bank', 'agents', 'subagents'],`, add `['projects', 'work', 'home'], ` as its FIRST entry.

(d) In `test/rail-more.test.mjs`, in the expectation that starts `assert.deepEqual(more.map(g => g.entries.map(e => e.view)), [['script'],`, change `['script']` to `['projects', 'script']`.

(e) In `test/palette.test.mjs`, change the expectation of the first ten labels to:

```js
  assert.deepEqual(labels(P.search('', items)).slice(0, 10), ['Home', 'All projects', 'Flows', 'Tickets', 'Generators', 'Agents', 'Subagents', 'Orchestration bank', 'Routing', 'Health'])
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test test/all-projects-ui.test.mjs test/project-menu.test.mjs test/rail-groups.test.mjs test/rail-more.test.mjs test/palette.test.mjs`
Expected: FAIL in each file, on the new or changed expectations only (`projects` is not a view yet, no `data-pm-all`).

- [ ] **Step 3: Write the live half**

In `public/all-projects.js`, replace the last two lines

```js
  if (!window.document) return
})()
```

with:

```js
  if (!window.document) return

  // ═══ live ═══

  const doc = window.document
  const POLL_MS = 10_000
  const root = () => doc.getElementById('projectsView')
  let data = null // the last answer
  let failedAt = null // when a read first failed, null while reads work
  let drawn = null // the parts on the page now
  let timer = null
  let token = 0 // a read that comes back after the page closed is dropped

  /** The button that has the focus, as [attribute, value], so it can have it back after its card is redrawn. */
  function focusKey() {
    const b = doc.activeElement
    if (!b || !root()?.contains(b)) return null
    for (const name of ['apSwitch', 'apAdd']) if (b.dataset?.[name] !== undefined) return [name, b.dataset[name]]
    return null
  }
  function refocus(key) {
    if (!key) return
    const sel = key[0] === 'apSwitch' ? '[data-ap-switch]' : '[data-ap-add]'
    ;[...root().querySelectorAll(sel)].find(b => b.dataset[key[0]] === key[1])?.focus({ preventScroll: true })
  }
  const nodeOf = html => {
    const t = doc.createElement('template')
    t.innerHTML = html
    return t.content.firstElementChild
  }
  /** Replace only the children whose markup changed; the lists hold the same ids in the same order. */
  function patch(grid, before, after) {
    if (!grid) return
    after.forEach((part, i) => {
      if (part[1] !== before[i][1]) grid.children[i]?.replaceWith(nodeOf(part[1]))
    })
  }

  function paint() {
    const el = root()
    if (!el) return
    const now = Date.now()
    const next = parts(data, now, failedAt)
    const ready = !!data?.builtAt
    const key = focusKey()
    const grid = el.querySelector('[data-ap-grid]')
    if (!ready || !drawn || !grid || !sameOrder(drawn.cards, next.cards) || !sameOrder(drawn.noticed, next.noticed)) {
      el.innerHTML = pageHtml(data, now, failedAt)
    } else {
      if (drawn.strip !== next.strip) el.querySelector('[data-ap-strip]')?.replaceWith(nodeOf(next.strip))
      patch(grid, drawn.cards, next.cards)
      patch(el.querySelector('[data-ap-noticed-grid]'), drawn.noticed, next.noticed)
    }
    drawn = ready ? next : null
    refocus(key)
    window.Shell?.setTitle('All projects', 'projects', ready ? data.projects.length : undefined)
    const waiting = ready ? num(data.totals?.waiting) : 0
    window.Shell?.setStatus(waiting > 0 ? `<b>${waiting}</b> waiting on you` : '')
  }

  async function load() {
    const mine = token
    try {
      const r = await fetch('/api/all-projects', { cache: 'no-store' })
      if (!r.ok) throw new Error(String(r.status))
      const j = await r.json()
      if (mine !== token) return
      data = j
      failedAt = null
    } catch {
      if (mine !== token) return
      failedAt = failedAt ?? Date.now()
    }
    paint()
  }

  function onClick(e) {
    const sw = e.target.closest?.('[data-ap-switch]')
    if (sw) {
      const p = (data?.projects || []).find(c => c.id === sw.dataset.apSwitch)
      if (p) window.ProjectMenu?.switchTo?.({ id: p.id, name: p.name })
      return
    }
    const add = e.target.closest?.('[data-ap-add]')
    if (add) {
      const n = (data?.noticed || []).find(x => x.key === add.dataset.apAdd)
      if (n) window.DetectAdd?.open?.({ key: n.key, name: n.name, folder: n.folder })
    }
  }

  let bound = false
  function open() {
    const el = root()
    if (el && !bound) {
      el.addEventListener('click', onClick)
      bound = true
    }
    token++
    drawn = null
    paint()
    load()
    window.clearInterval(timer)
    timer = window.setInterval(load, POLL_MS)
  }
  function close() {
    token++
    window.clearInterval(timer)
    timer = null
    drawn = null
  }

  window.AllProjects.open = open
  window.AllProjects.close = close
})()
```

- [ ] **Step 4: Write the stylesheet**

Create `public/all-projects.css`:

```css
/* The All projects page (public/all-projects.js): a strip, a full card per added project, a small card per folder
   the dashboard only noticed. Colours are the theme's own tokens (styles.css), so light and dark both work, and a
   state is never colour alone: its word is always beside the dot. */
.ap-page { display: flex; flex-direction: column; gap: 16px; padding: 4px 0 24px; }
.ap-wait { margin: 24px 0; color: var(--muted); }
.ap-strip { display: flex; flex-wrap: wrap; gap: 8px 28px; align-items: baseline; padding: 12px 16px; border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--surface); font-size: 13px; color: var(--muted); }
.ap-strip b { font-size: 18px; font-weight: 600; color: var(--ink); margin-right: 4px; }
.ap-strip .ap-asof { margin-left: auto; }
.ap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.ap-grid-small { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
.ap-h { margin: 8px 0 0; font-size: 13px; font-weight: 600; color: var(--muted); }
.ap-card, .ap-small { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; min-width: 0; }
.ap-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.ap-name { margin: 0; font-size: 15px; font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
.ap-tag { font: 11.5px var(--mono); color: var(--muted); white-space: nowrap; }
.ap-state { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 13.5px; font-weight: 600; }
.ap-dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; flex: none; }
.ap-waiting { color: var(--warn); }
.ap-stuck { color: var(--bad); }
.ap-working { color: var(--ok); }
.ap-idle { color: var(--muted); }
.ap-offline { color: var(--idle); }
.ap-card.is-waiting { border-color: var(--warn); }
.ap-card.is-stuck { border-color: var(--bad); }
.ap-card.is-offline { opacity: .75; }
.ap-now, .ap-latest, .ap-meta, .ap-solo { margin: 0; font-size: 13px; color: var(--ink); overflow-wrap: anywhere; }
.ap-latest { font: 12px var(--mono); color: var(--muted); }
.ap-age { white-space: nowrap; }
.ap-figs { display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; margin: 4px 0 0; padding-top: 8px; border-top: 1px solid var(--line); font-size: 12.5px; }
.ap-figs > div { display: contents; }
.ap-figs dt { color: var(--muted); }
.ap-figs dd { margin: 0; color: var(--ink); }
.ap-solo, .ap-asof { font-size: 12px; color: var(--muted); }
.ap-asof { margin: 0; }
.ap-problem { margin: 0; font-size: 13px; color: var(--bad); overflow-wrap: anywhere; }
.ap-foot { margin-top: auto; padding-top: 4px; display: flex; justify-content: flex-end; }
.ap-btn { font: inherit; font-size: 12.5px; padding: 5px 11px; border-radius: 8px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink); cursor: pointer; align-self: flex-end; }
.ap-btn:hover { background: var(--inset); }
.ap-btn:focus-visible, .ap-card a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 720px) {
  .ap-grid, .ap-grid-small { grid-template-columns: 1fr; }
  .ap-strip .ap-asof { margin-left: 0; }
}
```

- [ ] **Step 5: Give the page its place in the shell**

In `public/shell.js`:

(a) Directly after the line `VIEWS.push('bank') // the Orchestration bank (bank-page.js): #/bank, #/bank/<id>, #/bank/<id>/use` add:

```js
  VIEWS.push('projects') // All projects (all-projects.js): #/projects, every project on this machine at once
```

(b) Directly BEFORE the comment line `// The bank: three stacked layers (saved ways of working), after Subagents.` add:

```js
  // All projects: four tiles (every project at once), after Home.
  window.RailGroups?.add('work', { view: 'projects', href: '#/projects', label: 'All projects', icon: '<path d="M4 4.5h6.5V11H4Z"/><path d="M13.5 4.5H20V11h-6.5Z"/><path d="M4 13.5h6.5V20H4Z"/><path d="M13.5 13.5H20V20h-6.5Z"/>' }, { after: 'home' })
```

(c) Directly after the line that starts `Object.assign(TITLE, { bank: 'Orchestration bank' }), Object.assign(SECTION, { bank: 'bankView' })` add:

```js
  Object.assign(TITLE, { projects: 'All projects' }), Object.assign(SECTION, { projects: 'projectsView' }), Object.assign(PAGE, { projects: 'AllProjects' })
```

(d) In the header comment at the top of the file, where the routes are listed (the line that names `#/glossary, #/settings, #/archive`), add `#/projects (every project at once), ` to that list.

In `public/index.html`:

(e) Directly after the line `<link rel="stylesheet" href="detect.css">` add:

```html
<link rel="stylesheet" href="all-projects.css">
```

(f) Directly after the line `  <section id="bankView" aria-label="Orchestration bank" hidden></section>` add:

```html
  <section id="projectsView" aria-label="All projects" hidden></section>
```

(g) Directly after the line `<script src="bank-page.js"></script>` add:

```html
<script src="all-projects.js"></script>
```

- [ ] **Step 6: Add the menu entry**

In `public/project-menu.js`:

(a) In `menuHtml`, replace the line

```js
    return `${items}<div class="pm-sep" role="separator"></div>` +
```

with:

```js
    return '<button type="button" role="menuitem" class="pm-item pm-action" data-pm-all><span class="pm-tick" aria-hidden="true"></span><span class="pm-item-text">All projects</span></button>' +
      `<div class="pm-sep" role="separator"></div>${items}<div class="pm-sep" role="separator"></div>` +
```

(b) In the menu's click handler, replace the line

```js
    } else if (it.hasAttribute('data-pm-add')) openDialog('add')
```

with:

```js
    } else if (it.hasAttribute('data-pm-all')) {
      closeMenu(false) // the page takes over: focus is not sent back to the button
      window.location.hash = '#/projects'
    } else if (it.hasAttribute('data-pm-add')) openDialog('add')
```

(c) In the header comment at the top of the file, change `Opening it lists the projects (the current` so the sentence starts `Opening it starts with All projects (the page of every project at once, #/projects), then lists the projects (the current`.

- [ ] **Step 7: Run the tests to verify they pass**

Run: `node --test test/all-projects-ui.test.mjs test/project-menu.test.mjs test/rail-groups.test.mjs test/rail-more.test.mjs test/palette.test.mjs test/shell.test.mjs`
Expected: PASS in every file (18 tests in `all-projects-ui`).

If another expectation in one of these five existing files fails only because the Work group now holds `projects` after `home` (a count of rail links, a list of views in rail order), update that expectation to include it. Change nothing else in those tests, and list each one you changed in your report.

- [ ] **Step 8: Run the syntax check**

Run: `node tools/check.mjs`
Expected: a line ending `files checked.`

- [ ] **Step 9: Commit** (the controller does this)

```bash
git add public/all-projects.js public/all-projects.css public/shell.js public/index.html public/project-menu.js test/all-projects-ui.test.mjs test/project-menu.test.mjs test/rail-groups.test.mjs test/rail-more.test.mjs test/palette.test.mjs
git commit -m "Open the All projects page from the rail and the Project menu, refreshing only the cards that changed"
```

---

### Task 7: The phone's read of the projects (server side)

**Files:**
- Create: `phone-projects.mjs`
- Test: `test/phone-projects.test.mjs`
- Modify: `phone-actions.mjs` (the `ACTIONS` list, `makePhoneActions`), `phone-server.mjs` (the `API` table, the header comment), `phone-wiring.mjs` (`startPhone`), `server.mjs` (the `startPhone(` call)
- Modify: `test/phone-actions.test.mjs`, `test/phone-server.test.mjs` (the two lists that pin the actions)
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: `allProjectsRoute.snapshot() -> Answer` (Task 4).
- Produces:
  - `PHONE_LIMITS`, `phoneProjects(answer) -> PhoneAnswer` (pure)
  - `PhoneAnswer = { builtAt, totals: { waiting, working, costToday, counting }, projects: PhoneCard[], noticed: PhoneNoticed[], more: { projects, noticed } }`
  - `PhoneCard = { id, name, watched, state, waiting, online, busy, latest: { agent, text, at } | null, done: { today, week, prs, open }, cost: { today, week, counting }, broken, problems, asOf }`
  - `PhoneNoticed = { name, ide, online, busy, waiting, lastSeen }` (NO folder path and NO key: the phone cannot add a project)
  - the phone action `projects` and the route `GET /phone/api/projects`
  - `makePhoneActions({ ..., projects })` and `startPhone({ ..., projects })`, where `projects` is a function returning the Answer.

- [ ] **Step 1: Write the failing test**

Create `test/phone-projects.test.mjs`:

```js
// Tests for the phone's read of every project (phone-projects.mjs, the `projects` action of phone-actions.mjs and
// GET /phone/api/projects; spec docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6). READ ONLY,
// trimmed for a 390 px screen, and never a folder path, an account or a raw line.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-projects-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const { PHONE_LIMITS, phoneProjects } = await import('../phone-projects.mjs')
const { ACTIONS, makePhoneActions } = await import('../phone-actions.mjs')
const P = await import('../phone-server.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const card = (extra = {}) => ({
  id: 'flinki-v2', name: 'Flinki v2', watched: true, state: 'working', waiting: 0, online: 2, busy: 1,
  latest: { agent: 'Agent 2', text: 'Bash npm test', at: 1_000 },
  done: { today: 2, week: 3, prs: 1, open: 2, solo: 1 },
  cost: { today: 2.3, week: 11.3, counting: false, parts: { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: 2, agentsWeek: 10 } },
  problems: [], broken: false, asOf: null, ...extra,
})
const noticed = (extra = {}) => ({ key: 'd:/odyssey', name: 'Odyssey', folder: 'D:/Secret/Odyssey', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null, ...extra })
const ANSWER = { builtAt: '2026-12-23T04:00:00.000Z', totals: { waiting: 1, working: 1, costToday: 2.3, counting: false }, projects: [card()], noticed: [noticed()] }

test('the limits are small and fixed', () => {
  assert.deepEqual({ ...PHONE_LIMITS }, { projects: 20, noticed: 20, name: 40, latest: 80, problem: 160, problems: 3 })
})

test('a card keeps what the phone shows and drops the cost parts and the solo count', () => {
  const got = phoneProjects(ANSWER)
  assert.equal(got.builtAt, ANSWER.builtAt)
  assert.deepEqual(got.totals, { waiting: 1, working: 1, costToday: 2.3, counting: false })
  assert.deepEqual(got.projects, [{
    id: 'flinki-v2', name: 'Flinki v2', watched: true, state: 'working', waiting: 0, online: 2, busy: 1,
    latest: { agent: 'Agent 2', text: 'Bash npm test', at: 1_000 },
    done: { today: 2, week: 3, prs: 1, open: 2 }, cost: { today: 2.3, week: 11.3, counting: false },
    broken: false, problems: [], asOf: null,
  }])
  assert.deepEqual(got.more, { projects: 0, noticed: 0 })
})

test('a noticed folder goes to the phone WITHOUT its folder path or its key', () => {
  const got = phoneProjects(ANSWER)
  assert.deepEqual(got.noticed, [{ name: 'Odyssey', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null }])
  assert.ok(!JSON.stringify(got).includes('Secret'))
  assert.ok(!JSON.stringify(got).includes('d:/odyssey'))
})

test('long text is cut, lists are capped and the rest is counted', () => {
  const many = Array.from({ length: 23 }, (_, i) => card({ id: `p${i}`, name: 'N'.repeat(60), latest: { agent: 'A'.repeat(60), text: `Bash ${'x'.repeat(200)}\nsecond line`, at: 5 }, problems: ['a', 'b', 'c', 'd'].map(x => x.repeat(300)) }))
  const got = phoneProjects({ ...ANSWER, projects: many, noticed: Array.from({ length: 21 }, () => noticed()) })
  assert.equal(got.projects.length, 20)
  assert.deepEqual(got.more, { projects: 3, noticed: 1 })
  const c = got.projects[0]
  assert.equal(c.name.length, 40)
  assert.equal(c.latest.agent.length, 40)
  assert.equal(c.latest.text.length, 80)
  assert.ok(!c.latest.text.includes('\n'))
  assert.equal(c.problems.length, 3)
  assert.equal(c.problems[0].length, 160)
})

test('an answer that is missing, empty or odd is a safe empty one; an unknown state is idle', () => {
  const empty = { builtAt: null, totals: { waiting: 0, working: 0, costToday: 0, counting: true }, projects: [], noticed: [], more: { projects: 0, noticed: 0 } }
  for (const bad of [null, undefined, 'x', 7, {}, { projects: 'no', noticed: 5 }]) assert.deepEqual(phoneProjects(bad), empty)
  const odd = phoneProjects({ ...ANSWER, projects: [card({ state: '<img>', waiting: -4, online: 'two', latest: 'x', cost: null, done: null, problems: 'no' }), null, 'x'] })
  assert.equal(odd.projects.length, 1)
  assert.deepEqual(odd.projects[0], {
    id: 'flinki-v2', name: 'Flinki v2', watched: true, state: 'idle', waiting: 0, online: 0, busy: 1, latest: null,
    done: { today: 0, week: 0, prs: 0, open: 0 }, cost: { today: 0, week: 0, counting: true }, broken: false, problems: [], asOf: null,
  })
})

test('the projects action answers the trimmed snapshot, and is in the list of actions', async () => {
  assert.ok(ACTIONS.includes('projects'))
  const actions = makePhoneActions({ relay: {}, talk: {}, getStatus: async () => ({}), projects: () => ANSWER })
  const r = await actions.projects()
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, phoneProjects(ANSWER))
  const none = makePhoneActions({ relay: {}, talk: {}, getStatus: async () => ({}) })
  assert.deepEqual((await none.projects()).body.projects, []) // no provider: an empty tab, never an error
  const thrown = makePhoneActions({ relay: {}, talk: {}, getStatus: async () => ({}), projects: () => { throw new Error('gone') } })
  assert.equal((await thrown.projects()).status, 200)
  assert.deepEqual((await thrown.projects()).body.projects, [])
})

test('the phone reads projects at ONE address, with GET, and has no raw line route', () => {
  assert.equal(P.API['GET /phone/api/projects'], 'projects')
  assert.deepEqual(Object.keys(P.API).filter(k => /project|raw|lens|steps/.test(k)), ['GET /phone/api/projects'])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/phone-projects.test.mjs`
Expected: FAIL, `Cannot find module` naming `phone-projects.mjs`.

- [ ] **Step 3: Write the pure module**

Create `phone-projects.mjs`:

```js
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
```

- [ ] **Step 4: Add the action, the route and the wiring**

In `phone-actions.mjs`:

(a) Directly after the line `import { makeOrchestration } from './phone-orchestration.mjs'` add:

```js
import { phoneProjects } from './phone-projects.mjs'
```

(b) Replace the line

```js
export const ACTIONS = Object.freeze(['summary', 'orchestration', 'flow', 'pr', 'answer', 'tick', 'complete', 'talk', 'talkSend'])
```

with:

```js
export const ACTIONS = Object.freeze(['summary', 'orchestration', 'projects', 'flow', 'pr', 'answer', 'tick', 'complete', 'talk', 'talkSend'])
```

(c) In the signature of `makePhoneActions`, change `prs = () => [], prReader = NO_READER,` to `prs = () => [], projects = () => null, prReader = NO_READER,`.

(d) In its `return` line, change `orchestration: () => orch.orchestration(),` to `orchestration: () => orch.orchestration(), projects: projectsGet,` and directly ABOVE that `return` line add:

```js
  // every project at once (phone-projects.mjs): the PC's kept round, trimmed; a provider that is missing or throws is an empty tab
  const projectsGet = async () => {
    let answer = null
    try {
      answer = projects()
    } catch {
      answer = null
    }
    return ok(phoneProjects(answer))
  }
```

(e) In the header comment, on the line that begins `//   orchestration, flow   read:`, add a new comment line directly after that paragraph:

```js
//   projects  read: every project on the PC at once, trimmed (phone-projects.mjs). Nothing written.
```

In `phone-server.mjs`:

(f) In the `API` table, directly after the line `'GET /phone/api/orchestration': 'orchestration',` add:

```js
  'GET /phone/api/projects': 'projects',
```

(g) In the header comment's route list, directly after the line that begins `//   GET  /phone/api/orchestration  |` add:

```js
//   GET  /phone/api/projects       |  (read only: every project at once, the Projects tab, phone-projects.mjs)
```

In `phone-wiring.mjs`:

(h) In the signature of `startPhone`, change `prs = () => [], gh =` to `prs = () => [], projects = () => null, gh =`.

(i) Change `const actions = makePhoneActions({ relay, talk, getStatus, alerts, prs, prReader })` to:

```js
  const actions = makePhoneActions({ relay, talk, getStatus, alerts, prs, projects, prReader })
```

In `server.mjs`:

(j) In the `startPhone({` call, change `prs: () => prListRoute.list.snapshot().items })` to:

```js
prs: () => prListRoute.list.snapshot().items, projects: () => allProjectsRoute.snapshot() })
```

- [ ] **Step 5: Update the two lists that pin the actions**

(a) In `test/phone-actions.test.mjs`, in the expectation `assert.deepEqual([...ACTIONS].sort(), [...` add `'projects'` between `'pr'` and `'summary'`, so the sorted list reads `['answer', 'complete', 'flow', 'orchestration', 'pr', 'projects', 'summary', 'talk', 'talkSend', 'tick']`.

(b) In `test/phone-server.test.mjs`, in the test whose name starts `the API table is exactly the nine actions`, change `nine` to `ten` in the name and add `'GET /phone/api/projects'` to the expected sorted list of keys, directly after `'GET /phone/api/pr'`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `node --test test/phone-projects.test.mjs test/phone-actions.test.mjs test/phone-server.test.mjs test/lens-routes.test.mjs && node --check server.mjs`
Expected: PASS (7 tests in `phone-projects`), and no output from the syntax check.

If `makePhoneActions({ relay: {}, talk: {}, getStatus: ... })` throws while being BUILT in the new test (a dependency it reads at once), build it the way `test/phone-actions.test.mjs` builds its own (read its `actions()` helper), adding only `projects`.

- [ ] **Step 7: Add the file to the check list**

Run the snippet of Task 1, Step 6 with `NAME=phone-projects.mjs`, then:
Run: `node --test test/check-list.test.mjs && node tools/check.mjs`
Expected: PASS and `files checked.`

- [ ] **Step 8: Commit** (the controller does this)

```bash
git add phone-projects.mjs test/phone-projects.test.mjs phone-actions.mjs phone-server.mjs phone-wiring.mjs server.mjs test/phone-actions.test.mjs test/phone-server.test.mjs package.json
git commit -m "Let the phone read every project at once, trimmed, with no folder paths and nothing to change"
```

---

### Task 8: The phone's Projects tab

**Files:**
- Create: `public/phone-projects.js`
- Test: `test/phone-projects-ui.test.mjs`
- Modify: `public/phone-state.js` (`TABS`), `public/phone-view.js` (`tabTitle`, `nav`), `public/phone-app.js` (the needs list, the state, a loader, the three places a tab loads, the drawn body), `public/phone.html` (one script tag), `public/phone.css` (append), `phone-server.mjs` (the `ASSETS` map)
- Modify: `test/phone-agents.test.mjs` (the `TABS` expectation), `test/phone-server.test.mjs` (the served assets), and any phone test that pins the number of tabs
- Modify: `package.json` (`checkList`)

**Interfaces:**
- Consumes: `GET /phone/api/projects -> PhoneAnswer` (Task 7).
- Produces: `window.PhoneProjects = { view(data, now), ageText(at, now), money(usd) }`; the tab key `projects` (address `#projects`).

- [ ] **Step 1: Write the failing test**

Create `test/phone-projects-ui.test.mjs`:

```js
// Tests for the phone's Projects tab (public/phone-projects.js) and its place in the bottom bar (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6). Browser scripts in a vm with a bare window.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')
const ctx = vm.createContext({ window: {} })
for (const f of ['phone-state.js', 'phone-text.js', 'phone-chat.js', 'phone-view.js', 'phone-projects.js']) vm.runInContext(read(f), ctx)
const J = ctx.window.PhoneProjects
const V = ctx.window.PhoneView
const S = ctx.window.PhoneState

const NOW = new Date(2026, 11, 23, 14, 5).getTime()
const card = (extra = {}) => ({
  id: 'flinki-v2', name: 'Flinki <v2>', watched: true, state: 'working', waiting: 0, online: 2, busy: 1,
  latest: { agent: 'Agent <2>', text: 'Bash npm <test>', at: NOW - 200_000 },
  done: { today: 2, week: 3, prs: 1, open: 2 }, cost: { today: 2.3, week: 11.3, counting: false },
  broken: false, problems: [], asOf: null, ...extra,
})
const DATA = { builtAt: new Date(NOW).toISOString(), totals: { waiting: 1, working: 1, costToday: 2.3, counting: false }, projects: [card()], noticed: [{ name: 'Odyssey <app>', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null }], more: { projects: 0, noticed: 0 } }

test('the bottom bar has five tabs, Projects second, and the address #projects opens it', () => {
  assert.deepEqual([...S.TABS], ['agents', 'projects', 'needs', 'outputs', 'talk'])
  assert.equal(S.routeOf('#projects').tab, 'projects')
  assert.equal(V.tabTitle('projects', 'Master'), 'Projects')
  const nav = V.nav('projects', null, 'Master')
  const keys = [...nav.matchAll(/data-ph-tab="([a-z]+)"/g)].map(m => m[1])
  assert.deepEqual(keys, [...S.TABS]) // the bar and the state list MUST CHANGE IN LOCKSTEP
  assert.match(nav, /data-ph-tab="projects" aria-current="page"/)
})

test('a card: name, tag, state in words, right now, the latest action, done and cost, all escaped', () => {
  const h = J.view(DATA, NOW)
  assert.match(h, /1 waiting on you · 1 agent working · \$2\.30 today \(estimate\)/)
  assert.match(h, /Flinki &lt;v2&gt;/)
  assert.match(h, /class="ph-proj-tag">watched</)
  assert.match(h, /class="ph-proj-state ph-proj-working">Working</)
  assert.match(h, /2 agents online, 1 working/)
  assert.match(h, /Agent &lt;2&gt;: Bash npm &lt;test&gt; · 3 min ago/)
  assert.match(h, /Done: 2 today, 3 in 7 days, 1 pull request, 2 open/)
  assert.match(h, /Cost \(estimate\): \$2\.30 today, \$11\.30 in 7 days/)
  assert.ok(!h.includes('<v2>') && !h.includes('<test>') && !h.includes('<app>'))
})

test('the phone tab changes nothing: no button, no link, no form', () => {
  const h = J.view({ ...DATA, projects: [card(), card({ id: 'side', watched: false })] }, NOW)
  assert.ok(!/<button|<a |<form|<input/.test(h))
  assert.match(h, /class="ph-proj-tag">not watched</)
})

test('states, counting, as of, a broken card and what was left out', () => {
  assert.match(J.view({ ...DATA, projects: [card({ state: 'waiting', waiting: 3 })] }, NOW), /Waiting on you: 3/)
  for (const [state, word] of [['stuck', 'Stuck'], ['idle', 'Idle'], ['offline', 'Offline']]) assert.ok(J.view({ ...DATA, projects: [card({ state })] }, NOW).includes(`ph-proj-${state}">${word}<`), state)
  assert.match(J.view({ ...DATA, projects: [card({ cost: { today: 0, week: 0, counting: true } })] }, NOW), /Cost: counting/)
  assert.match(J.view({ ...DATA, projects: [card({ asOf: new Date(2026, 11, 23, 13, 50).toISOString() })] }, NOW), /as of 13:50/)
  const broken = J.view({ ...DATA, projects: [card({ broken: true, problems: ['The data folder of <Side> is missing.'] })] }, NOW)
  assert.match(broken, /The data folder of &lt;Side&gt; is missing\./)
  assert.ok(!broken.includes('Done:'))
  assert.match(J.view({ ...DATA, more: { projects: 3, noticed: 1 } }, NOW), /3 more projects and 1 more folder are on the PC\./)
})

test('noticed folders have their own heading; none means no heading', () => {
  const h = J.view(DATA, NOW)
  assert.match(h, /Also running on this PC/)
  assert.match(h, /Odyssey &lt;app&gt;/)
  assert.match(h, /Online · Cursor · 2 agents, 1 working · 1 waiting on you/)
  assert.ok(!J.view({ ...DATA, noticed: [] }, NOW).includes('Also running on this PC'))
  assert.match(J.view({ ...DATA, noticed: [{ name: 'Old', ide: null, online: 0, busy: 0, waiting: 0, lastSeen: new Date(2026, 11, 22, 9).toISOString() }] }, NOW), /Offline · last seen 22 Dec/)
})

test('before the first answer the tab says it is reading', () => {
  assert.match(J.view(null, NOW), /Reading the projects…/)
  assert.match(J.view({ builtAt: null, totals: {}, projects: [], noticed: [], more: {} }, NOW), /Reading the projects…/)
})

test('the page loads the tab script, the server serves it, and the app draws and polls it', () => {
  assert.match(read('phone.html'), /<script src="\/phone\/phone-projects\.js"><\/script>/)
  assert.ok(read('phone.html').indexOf('phone-projects.js') < read('phone.html').indexOf('phone-app.js'))
  assert.match(fs.readFileSync(path.join(ROOT, 'phone-server.mjs'), 'utf8'), /'\/phone\/phone-projects\.js': \['phone-projects\.js', 'text\/javascript; charset=utf-8'\]/)
  const app = read('phone-app.js')
  assert.match(app, /'PhoneProjects'/)
  assert.match(app, /call\('GET', '\/phone\/api\/projects'\)/)
  assert.match(app, /st\.tab === 'projects' \? window\.PhoneProjects\.view\(st\.projects, Date\.now\(\)\)/)
  assert.equal([...app.matchAll(/loadProjects\(\)/g)].length, 5) // defined once, then: the poll, coming back to the page, changing tab, signing in
  assert.equal([...app.matchAll(/orch: null, projects: null/g)].length, 2) // the state, and signing out forgets the cards
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test test/phone-projects-ui.test.mjs`
Expected: FAIL, `ENOENT` naming `public/phone-projects.js`.

- [ ] **Step 3: Write the tab's markup**

Create `public/phone-projects.js`:

```js
// The phone's Projects tab (GET /phone/api/projects, phone-projects.mjs): every project on the PC at once.
// Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6.
//
// READ ONLY and nothing to press: no Switch (it would restart the PC's server), no Add as project, no link. One line
// of totals, a card per added project (its state in words, what is happening right now, then what got done and
// what it costs), then the folders the PC only noticed. The server already cut every text and left out the folder
// paths; everything is escaped here again before it is drawn.
//
//   PURE: PhoneProjects.view(data, now), ageText(at, now), money(usd)
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const two = n => String(n).padStart(2, '0')
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const WORDS = { waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' }

  function ageText(at, now) {
    if (typeof at !== 'number' || !Number.isFinite(at)) return ''
    const s = Math.round((now - at) / 1000)
    if (s < 60) return 'just now'
    if (s < 3600) return `${Math.floor(s / 60)} min ago`
    if (s < 86_400) return `${Math.floor(s / 3600)} h ago`
    return `${Math.floor(s / 86_400)} d ago`
  }
  const money = usd => `$${num(usd).toFixed(2)}`
  const clock = iso => {
    const d = new Date(iso)
    return !iso || Number.isNaN(d.getTime()) ? '' : `${two(d.getHours())}:${two(d.getMinutes())}`
  }
  const dayText = iso => {
    const d = new Date(iso)
    return !iso || Number.isNaN(d.getTime()) ? '' : `${d.getDate()} ${MONTHS[d.getMonth()]}`
  }
  const working = n => (n > 0 ? `${n} working` : 'none working')
  const sub = text => `<p class="ph-sub">${text}</p>`

  function cardHtml(c, now) {
    const state = Object.hasOwn(WORDS, c.state) ? c.state : 'idle'
    const word = state === 'waiting' ? `${WORDS.waiting}: ${num(c.waiting)}` : WORDS[state]
    const head = `<div class="ph-proj-head"><span class="ph-proj-name">${esc(c.name)}</span><span class="ph-proj-tag">${c.watched ? 'watched' : 'not watched'}</span></div>` +
      `<p class="ph-proj-state ph-proj-${state}">${esc(word)}</p>`
    const problems = (Array.isArray(c.problems) ? c.problems : []).map(p => `<p class="ph-sub ph-proj-problem">${esc(p)}</p>`).join('')
    if (c.broken) return `<article class="ph-card ph-proj">${head}${problems}</article>`
    const online = num(c.online)
    const age = c.latest ? ageText(c.latest.at, now) : ''
    const d = c.done || {}
    const cost = c.cost || { counting: true }
    return `<article class="ph-card ph-proj">${head}${problems}` +
      sub(online > 0 ? `${plural(online, 'agent')} online, ${working(num(c.busy))}` : 'No agent online') +
      (c.latest ? `<p class="ph-sub ph-proj-latest">${esc(c.latest.agent)}: ${esc(c.latest.text)}${age ? ` · ${esc(age)}` : ''}</p>` : '') +
      sub(`Done: ${num(d.today)} today, ${num(d.week)} in 7 days, ${plural(num(d.prs), 'pull request')}, ${num(d.open)} open`) +
      sub(cost.counting ? 'Cost: counting' : `Cost (estimate): ${money(cost.today)} today, ${money(cost.week)} in 7 days`) +
      (c.asOf && clock(c.asOf) ? sub(`as of ${clock(c.asOf)}`) : '') + '</article>'
  }

  function noticedHtml(n) {
    const online = num(n.online)
    const bits = online > 0
      ? ['Online', ...(n.ide ? [esc(n.ide)] : []), `${plural(online, 'agent')}, ${working(num(n.busy))}`, ...(num(n.waiting) > 0 ? [`${num(n.waiting)} waiting on you`] : [])]
      : ['Offline', ...(dayText(n.lastSeen) ? [`last seen ${dayText(n.lastSeen)}`] : [])]
    return `<article class="ph-card ph-proj ph-proj-small"><span class="ph-proj-name">${esc(n.name)}</span>${sub(bits.join(' · '))}</article>`
  }

  /** Pure: the whole tab. */
  function view(data, now) {
    if (!data || !data.builtAt) return '<div class="ph-empty"><p class="ph-line" role="status">Reading the projects…</p></div>'
    const t = data.totals || {}
    const more = data.more || {}
    const totals = `<p class="ph-line ph-proj-totals">${num(t.waiting)} waiting on you · ${num(t.working)} ${num(t.working) === 1 ? 'agent' : 'agents'} working · ${t.counting ? 'counting' : money(t.costToday)} today (estimate)</p>`
    const cards = (Array.isArray(data.projects) ? data.projects : []).map(c => cardHtml(c, now)).join('')
    const noticed = Array.isArray(data.noticed) ? data.noticed : []
    const left = num(more.projects) + num(more.noticed) > 0
      ? `<p class="ph-sub">${plural(num(more.projects), 'more project')} and ${plural(num(more.noticed), 'more folder')} are on the PC.</p>` : ''
    return `<section class="ph-projects">${totals}${cards}` +
      (noticed.length ? `<h2 class="ph-h">Also running on this PC</h2>${noticed.map(noticedHtml).join('')}` : '') + `${left}</section>`
  }

  window.PhoneProjects = { view, ageText, money }
})()
```

- [ ] **Step 4: Add the tab to the bar, the app, the page and the server**

In `public/phone-state.js`, replace the line

```js
  const TABS = Object.freeze(['agents', 'needs', 'outputs', 'talk'])
```

with:

```js
  const TABS = Object.freeze(['agents', 'projects', 'needs', 'outputs', 'talk'])
```

In `public/phone-view.js`:

(a) Replace `({ agents: 'Agents', needs: 'Needs you', outputs: 'Outputs' })[tab]` with `({ agents: 'Agents', projects: 'Projects', needs: 'Needs you', outputs: 'Outputs' })[tab]`.

(b) In `nav`, replace `item('agents', 'Agents', 0) + item('needs',` with `item('agents', 'Agents', 0) + item('projects', 'Projects', 0) + item('needs',`.

In `public/phone-app.js`:

(c) In the `NEEDS` list, add `'PhoneProjects', ` directly after `'PhoneAgents', `.

(d) Change `summary: null, orch: null,` to `summary: null, orch: null, projects: null,` in BOTH places it appears: the `st` object, and the `Object.assign(st, {` of `signedOut` (so signing out forgets the cards).

(e) Directly after the function `loadOrch` (it ends with `draw()` and a closing brace) add:

```js
  async function loadProjects() {
    const r = await call('GET', '/phone/api/projects')
    if (r.status === 200) st.projects = r.json
    draw()
  }
```

(f) In `tick`, replace the line

```js
      await (st.tab === 'agents' ? Promise.all([loadSummary(), loadOrch()]) : loadSummary())
```

with:

```js
      await (st.tab === 'agents' ? Promise.all([loadSummary(), loadOrch()]) : st.tab === 'projects' ? Promise.all([loadSummary(), loadProjects()]) : loadSummary())
```

(g) In the `visibilitychange` listener, directly after the line `    if (st.tab === 'agents') loadOrch()` add:

```js
    if (st.tab === 'projects') loadProjects()
```

(h) In `go`, directly after the line `    if (tab === 'agents') loadOrch()` add:

```js
    if (tab === 'projects') loadProjects()
```

(i) In `opened`, directly after the line `    if (st.tab === 'agents') await loadOrch()` add:

```js
    if (st.tab === 'projects') await loadProjects()
```

(j) In `draw`, replace the line

```js
        : A.view(st.orch, st.summary, Date.now(), st.ui)
```

with:

```js
        : st.tab === 'projects' ? window.PhoneProjects.view(st.projects, Date.now())
        : A.view(st.orch, st.summary, Date.now(), st.ui)
```

(k) In the header comment of the file, where the tabs are described, add one line: `// - The Projects tab (phone-projects.js) is read only: every project on the PC at once, polled with the summary.`

In `public/phone.html`, directly after the line `<script src="/phone/phone-agents.js"></script>` add:

```html
<script src="/phone/phone-projects.js"></script>
```

In `phone-server.mjs`, in the `ASSETS` map, directly after the line `  '/phone/phone-agents.js': ['phone-agents.js', 'text/javascript; charset=utf-8'],` add:

```js
  '/phone/phone-projects.js': ['phone-projects.js', 'text/javascript; charset=utf-8'],
```

At the END of `public/phone.css` add:

```css
/* The Projects tab (phone-projects.js): every project on the PC at once. A state is its word, with a colour beside it. */
.ph-projects { display: grid; gap: 10px; }
.ph-proj { gap: 6px; }
.ph-proj-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.ph-proj-name { font-size: 16px; font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
.ph-proj-tag { font-size: 12px; color: var(--muted); white-space: nowrap; }
.ph-proj-state { margin: 0; font-size: 14px; font-weight: 600; color: var(--muted); }
.ph-proj-waiting { color: var(--warn); }
.ph-proj-stuck, .ph-proj-problem { color: var(--bad); }
.ph-proj-working { color: var(--ok); }
.ph-proj-offline { color: var(--faint); }
.ph-proj .ph-sub { margin: 0; }
.ph-proj-totals { color: var(--muted); }
```

- [ ] **Step 5: Update the tests that pin the tabs**

In `test/phone-agents.test.mjs`, change the expectation `assert.deepEqual([...ctx.window.PhoneState.TABS], ['agents', 'needs', 'outputs', 'talk'])` to:

```js
  assert.deepEqual([...ctx.window.PhoneState.TABS], ['agents', 'projects', 'needs', 'outputs', 'talk'])
```

In `test/phone-server.test.mjs`, in the test `the phone page and its own assets are served, each with its type`, add `'/phone/phone-projects.js': 'text/javascript', ` to the object directly after `'/phone/phone-agents.js': 'text/javascript', `.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `node --test test/phone-projects-ui.test.mjs test/phone-agents.test.mjs test/phone-page.test.mjs test/phone-server.test.mjs test/phone-assets.test.mjs test/phone-pr-view.test.mjs`
Expected: PASS in every file (7 tests in `phone-projects-ui`).

If an expectation in one of the EXISTING phone tests fails only because the bar now has a fifth tab (a count of tabs, a list of tab keys or labels, a list of served scripts), update that expectation to include `projects` / `Projects` / `/phone/phone-projects.js`. Change nothing else in those tests, and list each one you changed in your report.

If the count of `loadProjects()` in the last test is not 5, do not change the number: find the place of Step 4 (f) to (i) that was missed.

- [ ] **Step 7: Add the file to the check list**

Run the snippet of Task 1, Step 6 with `NAME=public/phone-projects.js`, then:
Run: `node --test test/check-list.test.mjs && node tools/check.mjs`
Expected: PASS and `files checked.`

- [ ] **Step 8: Commit** (the controller does this)

```bash
git add public/phone-projects.js test/phone-projects-ui.test.mjs public/phone-state.js public/phone-view.js public/phone-app.js public/phone.html public/phone.css phone-server.mjs test/phone-agents.test.mjs test/phone-server.test.mjs package.json
git commit -m "Add a Projects tab to the phone: every project at once, read only"
```

Add to that `git add` any existing phone test the implementer reported changing in Step 6.

---

### Task 9: The README, the whole suite and the browser check

**Files:**
- Modify: `README.md` (a new section after `Other orchestrations on this machine`; one paragraph in `Phone access`)

**Interfaces:**
- Consumes: everything above. Produces: documentation only.

- [ ] **Step 1: Write the README section**

In `README.md`, find the section whose heading contains `Other orchestrations on this machine`. Directly AFTER that whole section (before the next heading of the same level), add a section at the SAME heading level, with this text:

```markdown
## All projects (#/projects)

One page for every project on this machine at once. It is in the rail (Work, after Home) and at the top of the
Project menu. The dashboard still WATCHES one project, the one in the Project menu; this page only looks at the
others, and looking never changes them.

- **The strip** across the top: how many things wait on you, how many agents are working, and the cost today,
  summed over your projects.
- **A full card per added project**, ordered by how much it needs you. Each says ONE state in words:
  - **Waiting on you**: a session stopped for your permission or a reply, or a flow has an open question. A
    project with an open question and no session open still waits on you.
  - **Stuck**: a flow is marked blocked, or flows are open and no agent has moved for 30 minutes.
  - **Working**: at least one agent is busy.
  - **Idle**: agents are online and nothing is busy.
  - **Offline**: no session is open.

  Under it: the agents online and working, the latest action with its age, then, smaller, **Done** (flows finished
  today and in the last 7 days, pull requests opened in 7 days, flows still open) and **Cost (estimate)** (today
  and 7 days: the dashboard's own paid turns plus the agents' tokens at your price table; hover for the two parts).
  Solo walkthroughs are counted apart, never in the flow figures.
- **A small card per folder the dashboard only noticed** (a live Claude session in a folder that is not a
  project), with **Add as project**. Nothing is recorded for a folder until it is added, so it has no figures.
- The watched project's card says `watched` and **Open** goes to its Agents page. Any other says `not watched`
  and offers **Switch to this project**, the same switch (and restart) as the Project menu.

**What a card of a project that is not watched cannot show.** Solo walkthroughs and relay records are written only
for the watched project. For another project you see what its agents recorded themselves with the `flow` commands,
its live sessions, its waits and its cost. A quiet `not watched` card is not proof that nothing happened.

**How it reads.** `GET /api/all-projects` (GET and HEAD only) answers a round the server builds every 10 seconds
and keeps in memory, so opening the page costs nothing. Each project is read through a lens
(`project-lens.mjs`) that has no write function at all: a test fails if one is ever added. A project that cannot
be read keeps its last card with `as of` and the time; one whose data folder is missing says so in one line; the
others carry on. The page refreshes every 10 seconds and replaces only the cards that changed.

**The one file it writes.** Counting agent tokens means reading session files that run past 100 MB, so each
project other than the watched one gets a token index, `data/lens-cache/<project id>-tokens.json`: in the
dashboard's own data folder, never in a project's. It is a cache; deleting `data/lens-cache` only costs a
recount. Until a project's first count ends its card says `counting`. The watched project uses the index
Pipeline tokens already keeps.

**A finished flow is counted** at the newest pass it records (QA, Security or Senior), else at its last update.
The scorecard's own time needs the project's pipeline, which is only built for the watched project, so the two can
differ by a flow for a project that is not watched.

Zooming into a project, down to one agent's steps, is the next part and is not built yet.
```

If the neighbouring sections use `###` (or another level), use that level for this heading instead of `##`.

- [ ] **Step 2: Add the phone paragraph**

In `README.md`, in the section `Phone access`, find the paragraph that begins `**What the phone can do**`. Directly AFTER that paragraph add:

```markdown
**Every project on the phone.** The **Projects** tab shows the same cards as the All projects page: each added
project's state, its agents, its latest action, what got done and what it cost, then the folders the PC only
noticed (`GET /phone/api/projects`, read only, phone-projects.mjs). It is cut for a small screen on the PC before
it is sent, and three things never reach the phone: a noticed folder's path, a command's result, and any raw line
of a session. The latest action is its short label only (`Bash npm test`), 80 characters at most. There is nothing
to press: no Switch (it would restart the PC's server) and no Add as project.
```

- [ ] **Step 3: Run the whole suite and the syntax check**

Run: `node --test --test-reporter=tap test/*.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: `# pass` with a count higher than before this plan, and `# fail 0`. No `not ok` line.

Run: `node tools/check.mjs`
Expected: a line ending `files checked.`, 7 more than before this plan (`project-summary.mjs`, `project-lens.mjs`, `lens-cost.mjs`, `lens-routes.mjs`, `public/all-projects.js`, `phone-projects.mjs`, `public/phone-projects.js`).

- [ ] **Step 4: Commit** (the controller does this)

```bash
git add README.md
git commit -m "Describe the All projects page, what it cannot show for a project that is not watched, and its one cache file"
```

- [ ] **Step 5: The browser check** (the controller does this, not a subagent)

This uses a test server of its own. ⚠️ Never the running dashboard on 4317 or 4318.

1. Make a scratch data folder OUTSIDE the repo, with two projects:

```bash
S="$TEMP/ap-check" && rm -rf "$S" && mkdir -p "$S/projects/beta/flows" "$S/beta-repo"
cat > "$S/projects.json" <<EOF
{ "active": "alpha", "projects": [
  { "id": "alpha", "name": "Alpha", "primary": true, "config": {} },
  { "id": "beta", "name": "Beta <two>", "config": { "repo": "$(cygpath -m "$S/beta-repo")", "sessionCwdMatch": "beta-repo" } },
  { "id": "ghost", "name": "Ghost", "config": { "repo": "C:/nowhere/ghost", "sessionCwdMatch": "ghost" } } ] }
EOF
```

2. In the worktree, make a `config.json` for the test server: copy the main checkout's `config.json`, then set `port` to `4319`, `remote.enabled` to `false`, `factory.collections` to `[]` and `reminders` to `[]`. (`config.json` is git-ignored; delete it after the check.)

3. Give Beta one open flow with a question, one blocked flow and one finished flow, made with the dashboard's own commands so the files are valid (`YZ_PROJECT=beta` sends them to Beta's folder; the agent name is made up so no real session is reached):

```bash
export FACTORY_DATA_DIR="$S" YZ_PROJECT=beta FACTORY_BY="Zz Test Agent"
node tools/factory.mjs flow new ap-ask "A flow with a question" --type ask
node tools/factory.mjs flow new ap-done "A finished flow"
node tools/factory.mjs flow new ap-blocked "A blocked flow"
ls "$S/projects/beta/flows"
unset YZ_PROJECT FACTORY_BY
```

Expected: three `.json` files under `projects/beta/flows`. If `flow new` has no `--type ask` here, run `node tools/factory.mjs flow help` and use the command it lists for adding a question; then set one flow's `"status"` to `"done"` and another's to `"blocked"` with the `flow` command the help lists for a status. Do not hand-edit the files unless no command exists; if you must, say so in the report.

4. Start the server in the background and wait for it:

```bash
FACTORY_DATA_DIR="$S" YZ_KEEP_ALIVE=0 node server.mjs > "$S/server.log" 2>&1 &
sleep 12 && curl -s http://127.0.0.1:4319/api/all-projects | head -c 1500
```

Expected: JSON with `projects` holding `alpha` (watched), `beta` and `ghost`; `ghost` with `"broken":true` and the line `The data folder of Ghost is missing.`; `beta` with `"state":"waiting"` (its open question) and `done.open` of 2.

5. Read-only checks in a terminal:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:4319/api/all-projects        # 405
curl -s -o /dev/null -w "%{http_code}\n" -I http://127.0.0.1:4319/api/all-projects             # 200
curl -s -o /dev/null -w "%{http_code}\n" -H "Sec-Fetch-Dest: iframe" http://127.0.0.1:4319/api/all-projects   # note what it answers: the same as /api/detect does for the same header
ls "$S/lens-cache" 2>/dev/null; ls "$S/projects/beta"   # a tokens cache may be under lens-cache; Beta's folder holds ONLY flows
git -C "$(git rev-parse --show-toplevel)" status --short   # nothing but config.json (ignored) changed in the worktree
```

6. In the browser (Playwright, `http://localhost:4319/#/projects`; use `localhost`, the profile has 75% zoom saved for `127.0.0.1`), check and screenshot:
   - the rail has **All projects** under Work after Home, lit; the Project menu's first item is **All projects** and choosing it lands on `#/projects`;
   - the strip shows the three figures;
   - the cards are in the order Waiting on you (Beta), then the rest; Beta's name is drawn as text (`Beta <two>`, no markup); Ghost shows its one line and no figures; Alpha says `watched` and **Open** goes to `#/agents`;
   - Beta and Ghost offer **Switch to this project** (do NOT press it on the last pass; pressing it once on Beta is allowed to see the waiting screen, then switch back to Alpha from the menu);
   - cost says `counting` at first and a figure within a few minutes;
   - leave the page open for 30 seconds: no flicker, scroll position kept, a focused button keeps its focus across a refresh;
   - a noticed folder (any other folder with a live Claude session on this machine) is under **Also running on this machine** with **Add as project**; the dialog opens and Cancel closes it. Do NOT add a project.
   - dark and light theme both readable; at 390 px wide the cards are one column;
   - the browser console has no error from the dashboard's own scripts.

7. Stop the test server by ITS process id only, then clean up:

```bash
kill %1 2>/dev/null || true   # the job started in step 4, nothing else
rm -rf "$S" && rm -f config.json
```

Write what was checked, what passed and anything that could not be checked (the phone tab needs phone access, which stays off here: say so) into the plan under a heading `## Browser check, as run`, and commit it:

```bash
git add docs/superpowers/plans/2026-12-23-all-projects-part-1.md
git commit -m "Note in the plan how the browser check of the All projects page went"
```

## Browser check, as run

Run on 2026-12-23 from this worktree at `fcd0d41`, on its own server on port 4319 with scratch data (three made-up projects: Alpha, the primary one; Beta, named `Beta <two>`, with three flows; Ghost, whose data folder does not exist). The dashboard on port 4317 was not touched. Before it, the whole suite ran: 4451 pass, 0 fail, and `node tools/check.mjs` said 372 files checked.

**The route**

- `GET /api/all-projects` answered 200 with `builtAt`, `totals`, `projects`, `noticed`. `POST` answered 405, `HEAD` 200, and a request marked as coming from a frame was refused with 403.
- Beta came back as `waiting` with 1 done today and 2 open. Ghost came back `broken` with the line `The data folder of Ghost is missing.`
- Nothing was written into the folder of Beta while it was only looked at. The cost figures of a project that is not watched were kept in `lens-cache/` under the data root, and nowhere else.
- The test server listened on 127.0.0.1:4319 only. No phone listener was opened.

**The page, in a real browser (Chromium through Playwright)**

- The rail shows All projects under Work, straight after Home. The Project menu shows All projects as its first item, and choosing it from Home opens the page.
- The strip showed `1 waiting on you`, `1 agent working` and the cost of today.
- The cards came in the order waiting, working, offline. The name `Beta <two>` was drawn as text, not as a tag. Ghost showed its one line and nothing else.
- The watched card says `watched` and has Open, which goes to `#/agents`. The others have Switch to this project.
- Switch to this project was pressed on Beta and then on Alpha. Both worked: the dashboard restarted, the page came back by itself, and the watched mark moved. After the first switch the card of Alpha said `counting` and then showed a figure that matched what it showed while watched.
- The page asked the server every 10 seconds and stopped asking while another page was open.
- Over three refreshes the keyboard focus stayed on the Switch button of Beta, and the card of Beta was the same node throughout. Only the card that changed was replaced. The strip was replaced only when its figure changed.
- The folders under Also running on this machine showed Add as project. It opened the dialog with the name and the folder filled in; Cancel closed it, the focus went back to the button, and no project was added.
- Light and dark themes both drew correctly. At 390 px wide the cards sit in one column with no sideways scroll.
- The console showed no error from the new page. The only two errors were refused calls to `/api/projects` in the seconds each restart took.

**Found by this check, to be fixed before merge**

- The line `1 waiting on you` in the page header is written again on every refresh, even when it did not change. That line is announced by screen readers, so it could be read out every 10 seconds. The comment in the page says this must not happen.

**Seen, and not from this change**

- A fresh data folder made the test server show two notices about phone access (that it now listens on an address, and that the PIN was changed outside the setup command) although phone access was off. They come from the existing check that compares the config with what the data folder last saw.

**Not checked**

- The Projects tab on the phone. It needs phone access, which stayed off here. Its tests pass, but nobody has seen it on a real phone. Five tabs on a narrow phone (320 to 370 px) are the thing to look at first.
- A screen reader. That the strip is not announced again was checked through the page not rewriting it, not by listening.
