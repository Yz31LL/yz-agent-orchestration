// The Inbox's two routes (inbox-wiring.mjs binds them to the real sources; server.mjs mounts them with one line).
// Spec: docs/superpowers/specs/2026-12-25-inbox-design.md.
//
//   GET  /api/inbox        { at, now, later, tickets, news, counts: { now, later, tickets, unread }, missing, readAt }
//                          ONE answer: what waits for the user (inbox.mjs) and what happened (inbox-news.mjs).
//                          HEAD too; anything else is 405.
//   POST /api/inbox/read   moves the news read mark to now (inbox-store.mjs): { ok, readAt }. Only with the dashboard
//                          page's OWN Origin, present (local-origin.mjs): the user does this, never an agent. 403 else.
//
//   makeInboxRoute({ port, sources, file?, now? })   -> { handle(req, res, url), build() }
//   sources (each optional, each may throw or answer null; a failing one leaves its kind OUT, named in `missing`,
//   and never fails the answer):
//     human()  outputs()  alerts()  suggestions()   the bodies their own GET routes answer
//     health()                                       the watchdog's view
//     prs()                                          the Pull requests list's items
//     flows()                                        the flow files (undelivered answers, proof added)
//     digest(sinceIso, max)                          the Since digest; it reads git
//     chat()   agents()                              { name, log } and [{ label, state, at }]
//
// ⚠️ NO ROUTE HERE ACTS. Every quick action in the inbox calls the route that action already has (answer, reply,
// deliver, complete, decide, dismiss, snooze, resume, release), so who may do it, what it asks and what it costs
// stay in one place. Sending a pull request is never an inbox action.
// ⚠️ READING COSTS NOTHING: no model runs. The news inputs (the digest runs `git log` per agent worktree) are kept
// for NEWS_EVERY_MS, so a page that asks every 15 seconds reads git once a minute; the list is built on every ask.

import { inboxItems, undeliveredOf } from './inbox.mjs'
import { inboxNews, NEWS_DAYS, NEWS_MAX } from './inbox-news.mjs'
import { INBOX_FILE, markInboxRead, readInboxMark } from './inbox-store.mjs'
import { originAllowed } from './local-origin.mjs'

export const NEWS_EVERY_MS = 60_000
const DAY = 86_400_000
const HEAD = { 'content-type': 'application/json', 'cache-control': 'no-store' }

function json(res, status, body, extra = {}) {
  res.writeHead(status, { ...HEAD, ...extra })
  res.end(JSON.stringify(body))
}

/** A source's answer, or null when there is none, it throws or it rejects. */
async function ask(fn, ...args) {
  if (typeof fn !== 'function') return null
  try {
    const v = await fn(...args)
    return v === undefined ? null : v
  } catch {
    return null
  }
}

export function makeInboxRoute({ port, sources = {}, file = INBOX_FILE, now = () => Date.now() }) {
  let kept = null // { at, digest, chat, agents }: the news inputs, read at most once every NEWS_EVERY_MS

  async function newsInputs(t) {
    if (kept && t - kept.at < NEWS_EVERY_MS) return kept
    const since = new Date(t - NEWS_DAYS * DAY).toISOString()
    const [digest, chat, agents] = await Promise.all([ask(sources.digest, since, NEWS_MAX), ask(sources.chat), ask(sources.agents)])
    kept = { at: t, digest, chat, agents: agents || [] }
    return kept
  }

  async function build() {
    const t = now()
    const [human, outputs, alerts, health, suggestions, prs, flows] = await Promise.all(
      [sources.human, sources.outputs, sources.alerts, sources.health, sources.suggestions, sources.prs, sources.flows].map(fn => ask(fn)))
    const items = inboxItems({ human, undelivered: flows ? undeliveredOf(flows) : null, outputs, alerts, health, suggestions, prs })
    const inputs = await newsInputs(t)
    const { readAt } = readInboxMark(file, t)
    const news = inboxNews({ digest: inputs.digest, flows: flows || [], chat: inputs.chat, agents: inputs.agents, readAt, now: t })
    return {
      at: new Date(t).toISOString(), now: items.now, later: items.later, tickets: items.tickets, news: news.lines,
      counts: { ...items.counts, unread: news.unread }, missing: items.missing, readAt,
    }
  }

  async function handle(req, res, url) {
    const p = url.pathname
    if (p === '/api/inbox') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'The inbox is read with GET.' }, { allow: 'GET, HEAD' }), true
      const body = await build()
      if (req.method === 'HEAD') {
        res.writeHead(200, HEAD)
        res.end()
        return true
      }
      return json(res, 200, body), true
    }
    if (p !== '/api/inbox/read') return false
    if (req.method !== 'POST') return json(res, 405, { error: 'Mark read is a POST.' }, { allow: 'POST' }), true
    if (!req.headers?.origin || !originAllowed(req.headers.origin, port)) return json(res, 403, { error: 'The user does this, only from the dashboard page.' }), true
    try {
      return json(res, 200, { ok: true, ...markInboxRead(file, now()) }), true
    } catch {
      return json(res, 500, { error: 'The read mark could not be saved. Try again.' }), true
    }
  }

  return { handle, build }
}
