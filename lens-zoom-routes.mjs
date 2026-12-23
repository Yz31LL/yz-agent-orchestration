// One project, read only, level by level: the server half of the zoom path (public/project-zoom.js). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 5.
//
//   GET /api/lens/<projectId>/flows                       the flows list of the project page (lens-flows.mjs flowsList)
//   GET /api/lens/<projectId>/flow?id=                    one flow (flowDetail)
//   GET /api/lens/<projectId>/agents                      its live sessions, each with its latest action
//   GET /api/lens/<projectId>/steps?session=&since=&before=   one page of a session's steps (lens-steps.mjs)
//   GET /api/lens/<projectId>/raw?session=&seq=&epoch=    the raw line behind a step, and of its result
//   (HEAD too; anything else is 405. Every answer carries `project: { id, name, watched, missing }`.)
//
//   makeLensZoomRoute({ world, scanner, where, scanId, title, ended, ready, port, boot?, logError?, ... }) -> { handle, flows, flow, agents, steps, raw }
//     The five reads are also plain functions, for the phone's own two actions (phone-actions.mjs), which hand
//     `steps` the phone's step maker. Each answers null for a project that is not in the list.
//
// NOTHING IS KEPT: every read builds a lens for its project (project-lens.mjs) from the world as it is now, so a
// project added or removed a second ago is right. The lens cannot write, so no request can change a project.
// IDS BEFORE PATHS: the project id is held to PROJECT_ID and must be in the list BEFORE a lens is built; the lens
// holds the flow id and the session id to their own rules.
// ⚠️ RAW LINES NEVER LEAVE THIS MACHINE: `raw` answers only a Host of this PC (local-origin.mjs hostAllowed), checked
// HERE as well as at the server's door, and it is not among the reads the phone is given (phone-wiring.mjs).
// ⚠️ ONE SCAN FUNCTION PER READ (`scanner`): server.mjs lists the worktree names once and hands back the round's
// scan (lens-routes.mjs scanWith), so the shared transcript scan is never called with an empty set. Only the reads
// that look at a session (agents, steps, raw) ask for it: listing the worktrees runs git, and flows never scan.
// ⚠️ THE EPOCH: a step is named by its number, and a number means one line only under the scan that gave it. A steps
// answer carries `epoch`, this server's boot id joined to that scan's id (transcripts.mjs scanIdOf), so it changes
// when the server starts again or the session file is scanned afresh (it shrank). A page whose epoch changed starts
// its list again (project-zoom-live.js, phone-zoom.js), and a raw read that names an epoch that is not the current
// one is 410 BEFORE any line is read: under the new numbering its step number can name another step's line.

import { randomBytes } from 'node:crypto'

import { flowDetail, flowsList } from './lens-flows.mjs'
import { lensFor } from './project-lens.mjs'
import { hostAllowed } from './local-origin.mjs'
import { PROJECT_ID } from './project-store.mjs'
import { readWaits, tailAfter } from './waiting.mjs'

const ROUTE = /^\/api\/lens\/([^/]+)\/(flows|flow|agents|steps|raw)$/
export const GONE_PROJECT = 'This project is no longer in the list.'
export const NOT_FOUND = 'Not found in this project.'
export const GONE_STEP = 'This step can no longer be read.'
const LOCAL_ONLY = 'Raw lines are read on this PC only.'

const list = v => (Array.isArray(v) ? v : [])
/** A whole number above 0 from a query value, else 0. */
const int = v => {
  const n = typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : typeof v === 'number' ? v : 0
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

const NO_SCAN = async () => null

export function makeLensZoomRoute({ world, scanner = async () => async () => null, where = () => null, scanId = () => null, title = () => '', ended = async () => null, ready = async () => {}, lens = lensFor, root, port, waitEntries = readWaits, readTail = tailAfter, now = () => Date.now(), boot = randomBytes(6).toString('hex'), logError = (...a) => console.error(...a) }) {
  /** The epoch of a scan's numbering (see THE EPOCH above); null when there is no scan to number anything. */
  const epochOf = id => (id === null || id === undefined ? null : `${boot}.${id}`)

  /**
   * The lens of one added project, built for ONE read; null when the id is not a project of the list. `scans`: this
   * read looks at a session, so the worktrees are listed for it; flows never scan.
   */
  async function open(projectId, scans = false) {
    if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) return null
    // ⚠️ THE SECONDS AFTER A START: until the server has looked at the live sessions once, the world holds none, and a
    // read would say `No agent online.` for a project full of agents and `session ended` for one that is running.
    // Every read waits for that first look (server.mjs sessionsReady). A look that failed is still a look: the wait
    // never turns a read into an error.
    try {
      await ready()
    } catch {
      /* the first look failed: read the world as it is */
    }
    const w = world() || {}
    const projects = list(w.projects)
    const p = projects.find(x => x?.id === projectId)
    if (!p) return null
    const scan = scans ? await scanner() : NO_SCAN
    const l = lens(p, { root, live: list(w.sessions), projects, entries: waitEntries() || {}, readTail, scan, where, scanId, title, ended: sessionId => ended(p, sessionId) })
    return { l, about: { id: p.id, name: p.name, watched: !!p.watched, missing: l.missing() } }
  }

  async function flows(projectId) {
    const o = await open(projectId)
    if (!o) return null
    const read = o.l.flows()
    return { project: o.about, ...flowsList(read.flows, now()), invalid: read.invalid.length }
  }
  async function flow(projectId, id) {
    const o = await open(projectId)
    if (!o) return null
    const f = o.l.flow(id)
    return { project: o.about, flow: f ? flowDetail(f, o.l.sessions()) : null }
  }
  async function agents(projectId) {
    const o = await open(projectId, true)
    return o && { project: o.about, agents: await o.l.agents() }
  }
  async function steps(projectId, sessionId, { since, before, make } = {}) {
    const o = await open(projectId, true)
    if (!o) return null
    const got = await o.l.steps(sessionId, { since: int(since), before: int(before), ...(make ? { make } : {}) })
    if (!got) return { project: o.about, found: false }
    const { scanId: id = null, ...page } = got
    return { project: o.about, found: true, ...page, epoch: epochOf(id) }
  }
  /** `epoch`: the one the asker drew its steps under, or null for no check (as before epochs). */
  async function raw(projectId, sessionId, seq, epoch = null) {
    const o = await open(projectId, true)
    const current = typeof epoch === 'string' ? id => epochOf(id) === epoch : null
    return o && { project: o.about, raw: await o.l.rawLine(sessionId, int(seq), current ? { current } : undefined) }
  }

  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/api/lens/')) return false
    const head = { 'content-type': 'application/json', 'cache-control': 'no-store' }
    const send = (code, body, extra = {}) => {
      res.writeHead(code, { ...head, ...extra })
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body))
      return true
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'GET and HEAD only.' }, { allow: 'GET, HEAD' })
    const m = ROUTE.exec(url.pathname)
    if (!m) return send(404, { error: 'Not found.' })
    const what = m[2]
    // ⚠️ before anything is read: a raw line can hold a secret, and only this PC may ask for one
    if (what === 'raw' && !hostAllowed(req.headers.host, port)) return send(403, { error: LOCAL_ONLY })
    let id = ''
    try {
      id = decodeURIComponent(m[1])
    } catch {
      id = '' // a malformed escape is no project id
    }
    const q = url.searchParams
    try {
      const got = what === 'flows' ? await flows(id)
        : what === 'flow' ? await flow(id, q.get('id'))
        : what === 'agents' ? await agents(id)
        : what === 'steps' ? await steps(id, q.get('session'), { since: q.get('since'), before: q.get('before') })
        : await raw(id, q.get('session'), q.get('seq'), q.get('epoch'))
      if (!got) return send(404, { error: GONE_PROJECT, what: 'project' })
      const missing = () => send(404, { error: NOT_FOUND, what: 'item', project: got.project })
      if (what === 'flow' && !got.flow) return missing()
      if (what === 'steps' && !got.found) return missing()
      if (what === 'raw') {
        if (!got.raw) return missing()
        if (got.raw.gone) return send(410, { error: GONE_STEP, what: 'step', project: got.project })
        return send(200, { project: got.project, call: got.raw.call, result: got.raw.result })
      }
      return send(200, got)
    } catch (err) {
      // the page says only that the project could not be read; the reason stays on the PC, in its log
      logError(`lens ${what} of project ${JSON.stringify(id)} could not be read:`, err)
      return send(500, { error: 'This project could not be read.' })
    }
  }

  return { handle, flows, flow, agents, steps, raw }
}
