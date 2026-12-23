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
