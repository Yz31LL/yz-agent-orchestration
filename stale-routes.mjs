// Close stale flows (the Flows board's quiet button) and its Undo. Both return { status, body } like trash-routes.mjs.
//
//   POST /api/flows/close-stale  { olderThanDays }  every open or blocked flow untouched for MORE than that many days
//                                becomes `done`, with `closedStaleAt` (now) and `statusBeforeStale`; updatedAt is KEPT so
//                                it still sorts as old and never counts as finished today. Replies { ok, ids }.
//   POST /api/flows/reopen-stale { ids }            puts each listed flow back to its `statusBeforeStale`, only while it is
//                                still done with `closedStaleAt` set and nothing wrote to it since. Replies { ok, ids }.
//
// No agent is told: this is the user tidying up the board, never a message to a working agent.

import { listFlows, readFlow, writeFlow } from './flows.mjs'

const DAY_MS = 86_400_000
const MAX_DAYS = 3650 // ten years: anything above is a typo
const ok = body => ({ status: 200, body })
const no = (status, error) => ({ status, body: { error } })
const live = f => f.status === 'open' || f.status === 'blocked'

/** Close every live flow untouched for over `olderThanDays` days; a flow the store refuses (Senior's hold) stays as it was. */
export function closeStaleRoute(b, now = Date.now()) {
  const days = b?.olderThanDays
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return no(400, 'olderThanDays must be a whole number of days, from 1 up.')
  const cutoff = now - days * DAY_MS
  const ids = []
  for (const f of listFlows().flows) {
    const at = Date.parse(f.updatedAt || '')
    if (!live(f) || f.archivedAt || f.deletedAt || !(at < cutoff)) continue
    const flow = readFlow(f.id)
    if (!flow || !live(flow)) continue
    flow.statusBeforeStale = flow.status
    flow.status = 'done'
    flow.closedStaleAt = new Date(now).toISOString()
    try {
      writeFlow(flow, { stamp: false })
      ids.push(flow.id)
    } catch (err) {
      console.error(`close-stale: left ${flow.id} as it was: ${err?.message || err}`)
    }
  }
  return ok({ ok: true, ids })
}

/** Undo a close: restore each flow that is still exactly as it was closed; the others are skipped. */
export function reopenStaleRoute(b) {
  const ids = b?.ids
  if (!Array.isArray(ids) || !ids.length || ids.some(i => typeof i !== 'string')) return no(400, 'ids must be a list of flow ids.')
  const back = []
  for (const id of ids) {
    let flow
    try {
      flow = readFlow(id)
    } catch {
      continue
    }
    if (!flow || flow.status !== 'done' || !flow.closedStaleAt || !flow.statusBeforeStale) continue
    if (Date.parse(flow.updatedAt || '') > Date.parse(flow.closedStaleAt)) continue // written to since: leave it
    flow.status = flow.statusBeforeStale
    delete flow.statusBeforeStale
    delete flow.closedStaleAt
    try {
      writeFlow(flow, { stamp: false })
      back.push(id)
    } catch (err) {
      console.error(`reopen-stale: could not reopen ${id}: ${err?.message || err}`)
    }
  }
  return ok({ ok: true, ids: back })
}
