// The routes of a flow's page (spec docs/superpowers/specs/2026-12-23-flow-page-design.md, sections 2 and 4), behind
// factory-routes.mjs:
//
//   GET  /api/flows/<id>/page           the page file, with the lock headers (page-lock.mjs PAGE_HEADERS)
//   POST /api/flows/<id>/request-page   { note? ≤ 500 }: the user asks the flow's agent for a page. Stamps
//                                       output.pageRequestedAt and queues it on the relay (relay.mjs queuePageRequest);
//                                       a flow of the chat agent itself gets the text back for the Ask drawer instead
//
// ⚠️ pageGet is the ONLY code that puts a page's bytes in a response, and it never does so without PAGE_HEADERS.
// A page is agent-written HTML: served without them it would run as the dashboard itself.
// A deleted flow never reaches these: factoryRoute answers it first (trash-routes.mjs trashedFlow). A bad id is
// answered by its slug check.

import { CONFIG } from './config.mjs'
import { PAGE_NOTE_MAX, readPage } from './flow-page.mjs'
import { readFlow, writeFlow } from './flows.mjs'
import { PAGE_HEADERS } from './page-lock.mjs'
import { pageText } from './relay.mjs'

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

const no = (status, error) => ({ status, body: { error } })

/**
 * The user's Request a page: { status, body }. It follows request-tests (factory-routes.mjs requestTests): the same
 * note limit, the same hand-back for a flow of the chat agent, stamps of its own. A new request clears what the relay
 * made of the last one. The caller has already refused another site's Origin, a deleted flow and a solo walkthrough.
 */
export function pageRequestRoute(id, b, relay) {
  const note = b?.note ?? ''
  if (typeof note !== 'string') return no(400, 'note must be text')
  if (note.length > PAGE_NOTE_MAX) return no(400, `note must be at most ${PAGE_NOTE_MAX} characters`)
  const flow = readFlow(id)
  if (!flow) return no(404, `No flow ${id}.`)
  if (flow.agent === CONFIG.factory.chat.name) return { status: 200, body: { ok: true, via: 'chat', text: pageText(flow, note.trim()) } }
  const pageRequestedAt = new Date().toISOString()
  flow.output = { ...flow.output, pageRequestedAt, pageRequestSentAt: null, pageRequestError: null }
  writeFlow(flow)
  relay.queuePageRequest(id, note.trim())
  return { status: 200, body: { ok: true, via: 'relay', pageRequestedAt } }
}
