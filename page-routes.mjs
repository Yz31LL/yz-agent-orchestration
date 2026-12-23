// The routes of a flow's page (spec docs/superpowers/specs/2026-12-23-flow-page-design.md, sections 2 and 4), behind
// factory-routes.mjs:
//
//   GET  /api/flows/<id>/page           the page file, with the lock headers (page-lock.mjs PAGE_HEADERS)
//
// ⚠️ pageGet is the ONLY code that puts a page's bytes in a response, and it never does so without PAGE_HEADERS.
// A page is agent-written HTML: served without them it would run as the dashboard itself.
// A deleted flow never reaches these: factoryRoute answers it first (trash-routes.mjs trashedFlow). A bad id is
// answered by its slug check.

import { readPage } from './flow-page.mjs'
import { readFlow } from './flows.mjs'
import { PAGE_HEADERS } from './page-lock.mjs'

const JSON_HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' }
const none = error => ({ status: 404, headers: JSON_HEADERS, body: JSON.stringify({ error }) })

/**
 * The page of flow `id`: { status, headers, body }. 404 for no such flow, no page record, a solo walkthrough (it
 * never has one, whatever its file says) and a record whose file is gone, which has its own line so the tab can
 * say so.
 */
export function pageGet(id) {
  const flow = readFlow(id)
  if (!flow || flow.solo !== undefined || !flow.output?.page) return none(`Flow ${id} has no page.`)
  const body = readPage(id)
  if (!body) return none(`The page file of flow ${id} is missing.`)
  return { status: 200, headers: PAGE_HEADERS, body }
}
