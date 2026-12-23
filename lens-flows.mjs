// A flow of ANY added project as the zoom pages show it (lens-zoom-routes.mjs): a row of the project page's list,
// that list, and one flow. Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4 (levels 2, 3a).
//
// PURE: it is handed flows the lens already read and validated (project-lens.mjs flows, flow). Whatever it is
// handed, it answers a safe shape, never a throw.
//
//   flowRow(flow)                 the counts of one flow: never its content
//   flowsList(flows, now, max?)   { open, done, left }: open and blocked flows first, then those finished in the
//                                 last 7 local days (project-summary.mjs doneTime), at most 50 in all
//   flowDetail(flow, sessions)    one flow for level 3a: its steps with their state, its questions with any answer,
//                                 its story and summary, its pull request, and the live session of its agent
//
// ⚠️ It does NOT call flows.mjs derive: that looks words up in the WATCHED project's glossary.
// LEFT OUT ON PURPOSE (spec section 4): a flow's Page and its screenshots are not served through the lens. The
// detail only says a page exists (`hasPage`) and how many screenshots there are (`shots`).
// AN AGENT'S LINK: `agentSession` is the live session whose name is exactly the flow's agent, case ignored. The lens
// cannot use the watched project's label rules, so anything looser could link another project's agent.

import { doneTime, openAsks, weekDays } from './project-summary.mjs'
import { localDay } from './token-usage.mjs'

export const FLOWS_MAX = 50
const WORK = new Set(['step', 'check'])
const TYPES = new Set(['step', 'check', 'ask', 'note'])
const FLOW_STATUS = new Set(['open', 'done', 'blocked', 'dropped'])
const NODE_STATUS = new Set(['todo', 'doing', 'done', 'blocked', 'skipped'])

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const list = v => (Array.isArray(v) ? v.filter(isObj) : [])
const flat = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const cut = (s, max) => {
  const t = flat(s)
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const clip = (s, max) => {
  const t = typeof s === 'string' ? s.trim() : ''
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const timeText = t => (typeof t === 'string' && !Number.isNaN(Date.parse(t)) ? t : null)

/** The pull request the user's Send opened, when the flow records one with an https link. */
function prOf(flow) {
  const p = isObj(flow.output) ? flow.output.pr : null
  if (!isObj(p) || typeof p.url !== 'string' || !/^https:\/\/\S+$/.test(p.url)) return null
  return { url: p.url, number: Number.isInteger(p.number) ? p.number : null, state: typeof p.state === 'string' ? p.state : null }
}

export function flowRow(flow) {
  const f = isObj(flow) ? flow : {}
  const work = list(f.nodes).filter(n => WORK.has(n.type))
  return {
    id: String(f.id ?? ''),
    title: cut(f.title, 200),
    status: FLOW_STATUS.has(f.status) ? f.status : 'open',
    agent: cut(f.agent, 60),
    solo: !!f.solo,
    createdAt: timeText(f.createdAt),
    updatedAt: timeText(f.updatedAt),
    asks: openAsks(f),
    steps: { done: work.filter(n => n.status === 'done').length, total: work.length },
    pr: prOf(f),
  }
}

export function flowsList(flows, now = Date.now(), max = FLOWS_MAX) {
  const live = list(flows).filter(f => !f.archivedAt)
  const open = live.filter(f => f.status === 'open' || f.status === 'blocked')
  const week = new Set(weekDays(now))
  const done = live
    .map(f => [f, doneTime(f)])
    .filter(([, t]) => t !== null && t <= now && week.has(localDay(t)))
    .sort((a, b) => b[1] - a[1])
    .map(([f]) => f)
  return {
    open: open.slice(0, max).map(flowRow),
    done: done.slice(0, Math.max(0, max - open.length)).map(flowRow),
    left: Math.max(0, open.length + done.length - max),
  }
}

function nodeOf(n) {
  const type = TYPES.has(n.type) ? n.type : 'note'
  const node = { id: String(n.id ?? ''), type, title: cut(n.title, 300), status: WORK.has(type) && NODE_STATUS.has(n.status) ? n.status : null }
  if (type === 'ask') node.answer = n.answer == null ? null : clip(String(n.answer), 2000)
  return node
}

export function flowDetail(flow, sessions = []) {
  const f = isObj(flow) ? flow : {}
  const out = isObj(f.output) ? f.output : {}
  const agent = flat(f.agent).toLowerCase()
  const live = agent ? list(sessions).find(s => flat(s.name).toLowerCase() === agent) : null
  return {
    ...flowRow(f),
    why: clip(f.why, 2000),
    tickets: (Array.isArray(f.tickets) ? f.tickets : []).filter(t => typeof t === 'string').slice(0, 20),
    archived: !!f.archivedAt,
    nodes: list(f.nodes).slice(0, 200).map(nodeOf),
    story: list(out.story).slice(0, 50).map(s => ({ who: cut(s.who, 60), did: clip(s.did, 500), why: clip(s.why, 500) })),
    summary: clip(out.summary, 4000),
    hasPage: isObj(out.page),
    shots: list(out.result).length,
    agentSession: live ? String(live.sessionId ?? '') || null : null,
  }
}
