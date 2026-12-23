// The steps of ONE agent as the zoom pages show them (lens-zoom-routes.mjs, project-lens.mjs steps), made from the
// events of a session's activity feed (transcripts.mjs). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 (level 3b) and 6 (the phone).
//
// PURE: no file, no clock, no project. Whatever it is handed, it answers a step or null, never a throw.
//
//   actionLabel(event)   what an action did, in a few words: `Ran: git status`, `Read: server.mjs`
//   stepOf(event)        the PC form: an action with a SHORT result, or the words of the agent, a request, a message
//   phoneStep(event)     the PHONE form: the same, but an action is its label ONLY
//   pageOf(events, { since?, before?, limit? }, make?)   one page of a feed
//
// ⚠️ THE PHONE NEVER GETS A RESULT. phoneStep builds a new object from named fields and never copies the event, so a
// result, a file's content or an edit cannot ride along. The phone's standing rule: it shows written words, never
// results (spec section 6). test/lens-steps.test.mjs holds it.
// ⚠️ MUST CHANGE IN LOCKSTEP: KEPT_STEPS is transcripts.mjs FEED_MAX_EVENTS (the test reads both).

/** How many steps one page of the PC holds, and one answer to the phone. */
export const STEPS_PAGE = 200
/** How many steps the feed keeps at all; past them the page says Earlier steps are not kept. */
export const KEPT_STEPS = 500
export const PHONE_LABEL_MAX = 80
export const PHONE_TEXT_MAX = 1000
const LABEL_MAX = 160
const RESULT_MAX = 300
const TEXT_MAX = 4000
const NAME_MAX = 60

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const whole = v => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0)
const flat = s => String(s ?? '').replace(/\s+/g, ' ').trim()
/** One line, cut. */
const cut = (s, max) => {
  const t = flat(s)
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
/** Text that keeps its lines, cut. */
const clip = (s, max) => {
  const t = String(s ?? '').trim()
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}
const base = file => String(file ?? '').split(/[\\/]/).filter(Boolean).pop() || ''
const firstLine = s => String(s ?? '').split(/\r?\n/).map(l => l.trim()).find(Boolean) || ''
const timeText = t => (typeof t === 'string' && !Number.isNaN(Date.parse(t)) ? t : null)

/** What an action did, in a few words. A file is named by its last part: the folder is in the raw line. */
export function actionLabel(ev) {
  const tool = String(ev?.tool ?? '')
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
      return `Ran: ${firstLine(ev.command) || flat(ev.summary) || tool}`
    case 'Read':
      return `Read: ${base(ev.file) || 'a file'}`
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return `Changed: ${base(ev.file) || 'a file'}`
    case 'Write':
      return `Wrote: ${base(ev.file) || 'a file'}`
    case 'Grep':
      return `Searched: ${flat(ev.summary)}`
    case 'Glob':
      return `Listed: ${flat(ev.summary)}`
    case 'Agent':
    case 'Task':
      return `Started a subagent: ${flat(ev.summary) || 'a task'}`
    case 'SendMessage':
      return `Messaged: ${flat(ev.to) || 'another agent'}`
    case 'SubagentHandback':
      return 'Reported to its parent'
    default:
      return `Used: ${tool || 'a tool'}` // never its input: an unknown tool's input can be anything
  }
}

const head = ev => ({ seq: ev.seq, upd: Number.isSafeInteger(ev.upd) ? ev.upd : ev.seq, t: timeText(ev.t) })
const finished = ev => !!ev.doneAt || ev.result !== undefined
const isEvent = ev => isObj(ev) && Number.isSafeInteger(ev.seq)

/** The PC form of one feed event; null for anything that is not one. */
export function stepOf(ev) {
  if (!isEvent(ev)) return null
  switch (ev.kind) {
    case 'tool':
      return { ...head(ev), kind: 'action', label: cut(actionLabel(ev), LABEL_MAX), result: finished(ev) ? cut(firstLine(ev.result), RESULT_MAX) : null, failed: ev.isError === true, running: !finished(ev) }
    case 'text':
      return { ...head(ev), kind: 'said', text: clip(ev.text, TEXT_MAX) }
    case 'user':
      return { ...head(ev), kind: 'asked', text: clip(ev.text, TEXT_MAX) }
    case 'msg-in':
      return { ...head(ev), kind: 'message', from: cut(ev.from, NAME_MAX), text: clip(ev.text, TEXT_MAX) }
    default:
      return null
  }
}

/** The PHONE form: an action is its label only. ⚠️ Built field by field: nothing of the event is copied. */
export function phoneStep(ev) {
  if (!isEvent(ev)) return null
  switch (ev.kind) {
    case 'tool':
      return { ...head(ev), kind: 'action', label: cut(actionLabel(ev), PHONE_LABEL_MAX), failed: ev.isError === true, running: !finished(ev) }
    case 'text':
      return { ...head(ev), kind: 'said', text: clip(ev.text, PHONE_TEXT_MAX) }
    case 'user':
      return { ...head(ev), kind: 'asked', text: clip(ev.text, PHONE_TEXT_MAX) }
    case 'msg-in':
      return { ...head(ev), kind: 'message', from: cut(ev.from, NAME_MAX), text: clip(ev.text, PHONE_TEXT_MAX) }
    default:
      return null
  }
}

/**
 * One page of a feed, oldest first:
 * - `before` (a seq): the page that ends just before that step (Load earlier);
 * - else `since` (a cursor): every step added or CHANGED after it (an action is changed when its result arrives);
 * - else the newest page.
 * `earliest` is the seq of the first step picked, `first` the seq of the first step the feed still keeps, and `more`
 * says there are kept steps before this page.
 * ⚠️ `reset` (since mode only): more steps changed after the cursor than one page holds, so the page holds the
 * NEWEST of them and the ones between the cursor and it are not on it. A page that only added this answer to its
 * list would miss them without a word, so it starts its list again (project-zoom-live.js, phone-zoom.js).
 */
export function pageOf(events, { since = 0, before = 0, limit = STEPS_PAGE } = {}, make = stepOf) {
  const all = (Array.isArray(events) ? events : []).filter(isEvent)
  const n = whole(limit) || STEPS_PAGE
  const upTo = whole(before)
  const after = whole(since)
  const changed = upTo === 0 && after > 0 ? all.filter(e => (Number.isSafeInteger(e.upd) ? e.upd : e.seq) > after) : null
  const pick = upTo > 0 ? all.filter(e => e.seq < upTo).slice(-n) : changed ? changed.slice(-n) : all.slice(-n)
  const first = all.length ? all[0].seq : null
  return { steps: pick.map(make).filter(Boolean), earliest: pick.length ? pick[0].seq : null, more: pick.length > 0 && pick[0].seq > first, first, reset: !!changed && changed.length > n }
}
