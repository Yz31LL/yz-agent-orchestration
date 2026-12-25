// The Inbox, the list: ONE answer for everything that waits for the user (spec
// docs/superpowers/specs/2026-12-25-inbox-design.md). inbox-routes.mjs gathers the inputs; the panel and the page
// draw the rows (public/inbox-view.js).
//
//   inboxItems({ human, undelivered, outputs, alerts, health, suggestions, prs })
//     -> { now, later, tickets, counts: { now, later, tickets }, missing }
//     now       holds an agent up:   session, ask, undelivered, blocked, hand
//     later     when you have time:  output, alert, held, suggestion, pr
//     tickets   tickets marked as needing a person (folded on the page)
//     missing   plain words for each source that could not be read (its input was null); the rest still builds
//   undeliveredOf(flows)   the question steps whose answer has a delivery error, as the rows' input
//
// A row: { key, kind, group, title, from, since, reason, action, open, ...ids }
//   action  reply | answer | retry | complete | dismiss | resume | release | decide | open: what the row offers
//   open    { to: flow | hand | session | ticket | page | url, id?, node?, href? }: where Open goes
//
// A THING IS NEVER TWO ROWS (human.mjs already keeps one row per flow step):
//   1. a flow with a row in `now` gets no alert row about that flow
//   2. an output waiting for sign-off carries its pull request as a link, never a pr row as well
//   3. a ticket a row's flow carries is not repeated in `tickets`
//   4. an answer that was not delivered stands in for the question it answered
//
// Pure: no file and no clock. The text is RAW (a title is whatever an agent wrote): the page escapes it.

import { line } from './human.mjs'

export const NOW_KINDS = Object.freeze(['session', 'ask', 'undelivered', 'blocked', 'hand'])
export const LATER_KINDS = Object.freeze(['output', 'alert', 'held', 'suggestion', 'pr'])
/** What each source holds, in the words the page uses when it could not be read. The order is the order they are named in. */
export const SOURCE_WORDS = Object.freeze({
  human: 'questions, sessions and by-hand work',
  undelivered: 'undelivered answers',
  outputs: 'outputs',
  alerts: 'alerts',
  health: 'paused refreshes and held deliveries',
  suggestions: 'suggestions',
  prs: 'pull requests',
})
const HUMAN_KINDS = ['session', 'ask', 'blocked', 'hand', 'ticket']
const ALERT_TITLE = { stuck: 'Taking long', spike: 'Token spike', context: 'Long history', daily: 'Daily limit' }
const REASON_MAX = 240

const isText = v => typeof v === 'string' && v.trim() !== ''
const list = v => (Array.isArray(v) ? v : [])
const time = r => (isText(r.since) && !Number.isNaN(Date.parse(r.since)) ? Date.parse(r.since) : Infinity)
/** By kind in the given order, then the longest waiting first (a row with no time last), then by key. */
const order = kinds => (a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || (time(a) === time(b) ? 0 : time(a) - time(b)) || a.key.localeCompare(b.key)

/** The question steps whose answer did not reach its agent, on flows still in play. */
export function undeliveredOf(flows) {
  const out = []
  for (const f of list(flows)) {
    if (!f || f.status === 'dropped' || f.archivedAt || f.deletedAt) continue
    for (const n of list(f.nodes)) {
      if (n?.type !== 'ask' || n.deliveryError == null) continue
      out.push({ flowId: f.id, nodeId: n.id, title: String(f.title || f.id), agent: String(f.agent || ''), question: String(n.title || ''), error: String(n.deliveryError || ''), since: f.updatedAt || '' })
    }
  }
  return out
}

/** One Human review row (human.mjs) as an inbox row. */
function humanRow(i) {
  const base = { key: i.key, kind: i.kind, title: String(i.title || ''), from: String(i.agent || ''), since: i.since || '', reason: String(i.reason || '') }
  if (i.kind === 'session') {
    const wait = i.wait === 'question' ? 'question' : 'permission'
    return { ...base, group: 'now', sessionId: String(i.sessionId), wait, ...(i.reply ? { reply: i.reply } : {}), action: wait === 'question' ? 'reply' : 'open', open: { to: 'session', id: String(i.sessionId) } }
  }
  if (i.kind === 'ticket') return { ...base, group: 'tickets', ticketId: String(i.ticketId), action: 'open', open: { to: 'ticket', id: String(i.ticketId) } }
  const flow = { group: 'now', flowId: i.flowId, tickets: list(i.tickets) }
  if (i.kind === 'ask') return { ...base, ...flow, nodeId: i.nodeId, ask: i.ask, action: 'answer', open: { to: 'flow', id: i.flowId, node: i.nodeId } }
  if (i.kind === 'hand') return { ...base, ...flow, ...(i.progress ? { progress: i.progress } : {}), action: 'open', open: { to: 'hand', id: i.flowId } }
  return { ...base, ...flow, action: 'open', open: { to: 'flow', id: i.flowId } }
}

export function inboxItems({ human = null, undelivered = null, outputs = null, alerts = null, health = null, suggestions = null, prs = null } = {}) {
  const src = { human, undelivered, outputs, alerts, health, suggestions, prs }
  const missing = Object.keys(SOURCE_WORDS).filter(k => src[k] == null).map(k => SOURCE_WORDS[k])

  // ═══ holding an agent up now ═══
  let now = []
  let tickets = []
  for (const i of list(human?.items)) {
    if (!i || !isText(i.key) || !HUMAN_KINDS.includes(i.kind)) continue
    const row = humanRow(i)
    ;(row.group === 'tickets' ? tickets : now).push(row)
  }
  for (const u of list(undelivered)) {
    if (!u || !isText(u.flowId) || !isText(u.nodeId)) continue
    now.push({
      key: `undelivered:${u.flowId}:${u.nodeId}`, kind: 'undelivered', group: 'now', title: String(u.title || u.flowId), from: String(u.agent || ''), since: u.since || '',
      reason: line(`Your answer did not reach the agent: ${u.error || 'the message did not go out'}`, REASON_MAX),
      flowId: u.flowId, nodeId: u.nodeId, question: String(u.question || ''), tickets: [], action: 'retry', open: { to: 'flow', id: u.flowId, node: u.nodeId },
    })
  }
  // rule 4: the delivery is what waits, not the question
  const failed = new Set(now.filter(r => r.kind === 'undelivered').map(r => `ask:${r.flowId}:${r.nodeId}`))
  now = now.filter(r => !failed.has(r.key))
  const holding = new Set(now.map(r => r.flowId).filter(Boolean))

  // ═══ when you have time ═══
  const later = []
  const prList = list(prs).filter(p => p && isText(p.key))
  const prOf = new Map(prList.filter(p => isText(p.flow?.id)).map(p => [p.flow.id, p]))
  const signing = new Set()
  for (const o of list(outputs?.waiting)) {
    if (!o || !isText(o.id)) continue
    signing.add(o.id)
    const pr = prOf.get(o.id) // rule 2
    later.push({
      key: `output:${o.id}`, kind: 'output', group: 'later', title: String(o.title || o.id), from: String(o.agent || ''), since: o.finishedAt || '',
      reason: o.overdue ? 'Finished a while ago and still waiting for your sign-off.' : 'Finished: it waits for your sign-off.',
      flowId: o.id, ...(pr ? { pr: { url: String(pr.url || ''), label: String(pr.label || `#${pr.number}`) } } : {}), action: 'complete', open: { to: 'flow', id: o.id },
    })
  }
  for (const a of list(alerts?.alerts)) {
    if (!a || !isText(a.key)) continue
    if (isText(a.flow) && holding.has(a.flow)) continue // rule 1
    later.push({
      key: `alert:${a.key}`, kind: 'alert', group: 'later', title: ALERT_TITLE[a.kind] || 'Alert', from: String(a.agent || ''), since: a.figures?.since || '',
      reason: line(a.text, REASON_MAX), alertKey: a.key, snooze: a.kind === 'stuck', ...(isText(a.flow) ? { flowId: a.flow } : {}), action: 'dismiss',
      open: isText(a.flow) ? { to: 'flow', id: a.flow } : isText(a.session) ? { to: 'session', id: a.session } : { to: 'page', href: '#/agents' },
    })
  }
  const extra = id => list(health?.checks).find(c => c?.id === id)?.extra || {}
  for (const c of list(extra('refresh').collections)) {
    if (!c?.paused || !isText(c.id)) continue
    later.push({
      key: `held:refresh:${c.id}`, kind: 'held', group: 'later', title: `Ticket refresh paused: ${c.name || c.id}`, from: 'Health', since: '',
      reason: 'The dashboard paused it after it kept failing. Resume starts its timer again; each refresh is a paid turn.',
      collection: c.id, action: 'resume', open: { to: 'page', href: '#/health' },
    })
  }
  for (const h of list(extra('deliveries').held)) {
    if (!isText(h?.agent)) continue
    const n = Number(h.items) || 0
    later.push({
      key: `held:deliveries:${h.agent}`, kind: 'held', group: 'later', title: `Deliveries held: ${h.agent}`, from: h.agent, since: '',
      reason: `${n} ${n === 1 ? 'delivery' : 'deliveries'} kept. Release sends ${n === 1 ? 'it' : 'them'} in one paid turn.`,
      agent: h.agent, action: 'release', open: { to: 'page', href: '#/health' },
    })
  }
  for (const s of list(suggestions?.list)) {
    if (!s || s.state !== 'open' || !isText(s.id)) continue
    later.push({
      key: `suggestion:${s.id}`, kind: 'suggestion', group: 'later', title: line(s.text), from: String(s.by || ''), since: s.at || '', reason: line(s.why, REASON_MAX),
      suggestionId: s.id, rule: s.kind === 'rule', action: 'decide', open: { to: 'page', href: `#/suggestions?id=${encodeURIComponent(s.id)}` },
    })
  }
  for (const p of prList) {
    if (isText(p.flow?.id) && signing.has(p.flow.id)) continue // rule 2
    later.push({
      key: `pr:${p.key}`, kind: 'pr', group: 'later', title: line(`${p.label || ''} ${p.title || ''}`.trim() || 'Pull request'), from: String(p.agent || ''), since: p.openedAt || '',
      reason: p.draft ? 'A draft pull request, open on GitHub.' : 'Open on GitHub.', ...(isText(p.flow?.id) ? { flowId: p.flow.id } : {}),
      action: 'open', open: { to: 'url', href: String(p.url || '') },
    })
  }

  // rule 3: a ticket one of the rows' flows carries is that row, never a ticket as well
  const carried = new Set(now.flatMap(r => list(r.tickets)))
  tickets = tickets.filter(t => !carried.has(t.ticketId))

  now.sort(order(NOW_KINDS))
  later.sort(order(LATER_KINDS))
  tickets.sort(order(['ticket']))
  return { now, later, tickets, counts: { now: now.length, later: later.length, tickets: tickets.length }, missing }
}
