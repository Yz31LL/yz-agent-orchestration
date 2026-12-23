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
//   scanWith(known, scanTranscript)          the round's transcript scan; null with no worktree name (see below)
//
// THE TICK: on its own 10 second timer, never on a request, so opening the page costs nothing. One round at a time
// (a tick that starts while another still runs returns at once). A round that throws keeps the last answer.
// A PROJECT THAT FAILS never stops the others: it keeps its last good card, marked `asOf`.
// NEVER THE SAME SESSIONS TWICE: a noticed folder whose live sessions all belong to an added project is left out.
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
  const noticed = list(w.orchestrations).filter(o => o && !o.projectId).flatMap(o => {
    const under = sessions.filter(s => {
      const cwd = folderKey(s?.cwd)
      return cwd && holds(o.key, cwd)
    })
    const theirs = under.filter(s => ownerOf(s.cwd, projects) === null)
    if (under.length && !theirs.length) return [] // every live session here is on an added project's card
    // some of them are, some are not: count only the sessions of no project, as the waits are, so none counts twice
    const own = theirs.length === under.length ? o : { ...o, agents: theirs, busy: theirs.filter(s => s.status === 'busy').length }
    return [noticedCard(own, standingWaits(entries, theirs.map(s => ({ sessionId: s.sessionId, label: s.name })), readTail).length)]
  })
  return { builtAt: new Date(at).toISOString(), totals: totals(cards), projects: orderCards(cards), noticed }
}

/**
 * The round's scan of a transcript (server.mjs hands it scanTranscript and the worktree names listed for the round).
 * ⚠️ With NO worktree name it answers null and never calls scanTranscript: that scan is cached per file and shared
 * with the Agents page and solo walkthroughs, and each call consumes the lines added since the last one, so a scan
 * with an empty set would lose their worktree mentions for good. A null scan is no latest line (project-lens.mjs).
 */
export const scanWith = (known, scanTranscript) =>
  known.size ? (file, cwd) => scanTranscript(file, String(cwd || '').toLowerCase(), known) : async () => null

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
