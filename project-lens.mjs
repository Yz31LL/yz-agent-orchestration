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
