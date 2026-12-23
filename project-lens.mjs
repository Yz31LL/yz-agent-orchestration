// The lens: the READ-ONLY readers of ONE added project, for the All projects page (lens-routes.mjs). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 1.
//
// WHY IT EXISTS: flows.mjs, factory-state.mjs, spend.mjs and about forty more fix their data folder at first import
// (project-store.mjs DATA_DIR), so the server can only watch one project. The lens goes around them: it builds its
// own paths from the project it is handed and reads the files itself.
//
//   lensFor(project, { root?, live?, projects?, entries?, readTail?, scan?, validate?, where?, scanId?, title?, ended?, readRaw? }) -> {
//     project, dataDir,
//     flows()      { flows, invalid }: every valid flow file (archived and solo ones too: the caller filters),
//                  newest first, and the ids of the files that did not parse or validate
//     flow(id)     one flow, or null
//     sessions()   the live sessions whose working folder belongs to this project (ownerOf)
//     waits()      the standing waits of those sessions (waiting.mjs standingWaits)
//     spend()      [{ t, usd, kind }]: the dashboard's own paid turns, from this project's spend.jsonl
//     lastMove()   ms: the newest change among those sessions' files (a stat each; no file is read), or null
//     latest()     { agent, text, at } | null: the last action of the session that moved last (ONE scan)
//     agents()     each of those sessions with its latest action and whether it waits on you (a scan each: asked
//                  only when a project page is open, never by the round)
//     steps(sessionId, { since?, before?, make? })   one page of a session's steps (lens-steps.mjs pageOf), with
//                  the id of the scan that numbered them (`scanId`, read by the handed-in transcripts.mjs scanIdOf);
//                  null when the session is not this project's
//     rawLine(sessionId, seq, { current? })   the line of the session file behind a step, and of its result
//                  (lens-raw.mjs); `current(scanId)` says whether the asker's numbers are this scan's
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
// - A SESSION BELONGS TO ITS PROJECT: steps and rawLine look a session up among this project's own live sessions,
//   then among its ended ones (`ended`, the Agents page's own lookup). A LIVE session of another project is never
//   found, whatever a folder name matches.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { validateFlow } from './flows.mjs'
import { folderKey } from './orchestration-detect.mjs'
import { DATA_ROOT, PROJECT_ID, projectDataDir } from './project-store.mjs'
import { standingWaits, tailAfter } from './waiting.mjs'
import { readLine } from './lens-raw.mjs'
import { actionLabel, pageOf, stepOf } from './lens-steps.mjs'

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

/** The last action a scan holds, as one line: { text, at } | null. */
function latestOf(got) {
  const events = Array.isArray(got?.feed?.events) ? got.feed.events : []
  const last = [...events].reverse().find(e => e?.kind === 'tool')
  return last ? { text: oneLine(actionLabel(last)), at: msOf(last.t) } : null
}
const whole = v => (Number.isSafeInteger(v) && v > 0 ? v : 0)

export function lensFor(project, { root = DATA_ROOT, live = [], projects = [], entries = {}, readTail = tailAfter, scan = async () => null, validate = validateFlow, where = () => null, scanId = () => null, title = () => '', ended = async () => null, readRaw = readLine } = {}) {
  if (!project || typeof project.id !== 'string' || !PROJECT_ID.test(project.id)) throw new Error('A lens needs a project from the list.')
  const dataDir = projectDataDir(project, root)
  const flowsDir = path.join(dataDir, 'flows')
  const everyone = Array.isArray(live) ? live : []
  const mine = everyone.filter(s => ownerOf(s?.cwd, projects) === project.id)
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
      const last = latestOf(await scan(top.file, top.s.cwd))
      return last && { agent: top.s.name || 'Unnamed session', ...last }
    } catch {
      return null
    }
  }

  /** Each live session of this project, for the project page. One scan each, so only a page that is open asks. */
  async function agents() {
    const waiting = new Set(waits().map(w => w.sessionId))
    const files = new Map(moved().map(m => [m.s.sessionId, m.file])) // only a session file that is really there
    const out = []
    for (const s of mine) {
      let last = null
      const file = files.get(s.sessionId)
      if (file) {
        try {
          last = latestOf(await scan(file, s.cwd))
        } catch {
          last = null // a file that cannot be read is no latest step
        }
      }
      out.push({ sessionId: String(s.sessionId ?? ''), name: s.name || 'Unnamed session', status: s.status === 'busy' ? 'busy' : 'idle', startedAt: msOf(s.startedAt), waiting: waiting.has(s.sessionId), latest: last })
    }
    return out
  }

  /**
   * The session file of one of THIS project's sessions: a live one, else one that has ended (`ended`, the lookup
   * the Agents page uses). ⚠️ An id that is a live session of ANOTHER project finds nothing, even where the ended
   * lookup would match a folder: the looser folder match must never show one project's agent under another.
   */
  async function fileOf(sessionId) {
    if (typeof sessionId !== 'string' || !SAFE_ID.test(sessionId)) return null
    const s = mine.find(x => x.sessionId === sessionId)
    if (s) {
      const file = transcriptPath(s)
      return file ? { file, cwd: s.cwd, name: s.name || 'Unnamed session', ended: false } : null
    }
    if (everyone.some(x => x?.sessionId === sessionId)) return null
    let file = null
    try {
      file = await ended(sessionId)
    } catch {
      file = null
    }
    // an ended session is scanned with the project's repo as its own folder, as the Agents page does (server.mjs sessionFor)
    return typeof file === 'string' && file ? { file, cwd: typeof project.repo === 'string' ? project.repo : '', name: 'Ended session', ended: true } : null
  }

  async function steps(sessionId, { since = 0, before = 0, make = stepOf } = {}) {
    const f = await fileOf(sessionId)
    if (!f) return null
    const session = { sessionId, name: f.name, ended: f.ended }
    let got = null
    try {
      got = await scan(f.file, f.cwd)
    } catch {
      got = null
    }
    // ⚠️ a session that has ended is in no registry any more: the one name it still has is the one in its own
    // file (the handed-in transcripts.mjs titleOf). A live session keeps the name the registry gives it.
    if (f.ended && got) {
      let named = ''
      try {
        named = title(got)
      } catch {
        named = ''
      }
      if (typeof named === 'string' && named.trim()) session.name = named.trim()
    }
    // no scan: the file cannot be read, or no worktree name is known this round (lens-routes.mjs scanWith)
    if (!Array.isArray(got?.feed?.events)) return { session, unread: true, steps: [], earliest: null, more: false, first: null, cursor: 0, cutOff: false }
    const page = pageOf(got.feed.events, { since: whole(since), before: whole(before) }, make)
    // the feed starts late when the file is longer than its tail window, or when it has dropped its oldest steps
    const cutOff = whole(got.feedFrom) > 0 || (page.first !== null && page.first > 1)
    return { session, unread: false, ...page, cursor: whole(got.feed.seq), cutOff, scanId: scanId(got) }
  }

  /**
   * The raw line behind a step: null when the session is not this project's, { gone: true } when it cannot be read.
   * ⚠️ `current`: a step number names a line only under the scan that gave it. When the asker's numbers are another
   * scan's (the file shrank, or the server started again), the same number can be another step's line now, so the
   * answer is gone BEFORE any line is read.
   */
  async function rawLine(sessionId, seq, { current = null } = {}) {
    if (!whole(seq)) return null
    const f = await fileOf(sessionId)
    if (!f) return null
    let at = null
    try {
      const got = await scan(f.file, f.cwd)
      at = got && (typeof current !== 'function' || current(scanId(got))) ? where(got, seq) : null
    } catch {
      at = null
    }
    const call = at ? readRaw(f.file, at.call) : null
    if (!call) return { gone: true }
    return { gone: false, call, result: at.result ? readRaw(f.file, at.result) : null }
  }

  return { project, dataDir, flows, flow, sessions, waits, spend, lastMove, latest, agents, steps, rawLine, problems: () => [...said], missing: () => !isDir(dataDir) }
}
