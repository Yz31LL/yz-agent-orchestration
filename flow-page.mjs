// Flow pages: the ONE self-contained HTML page an agent writes for a flow when the user asks for one
// (spec docs/superpowers/specs/2026-12-23-flow-page-design.md). This file is the store side:
//
//   PAGES_DIR                         data/pages, one file per flow: <flow id>.html
//   validatePage(output)              the record `output.page` and the request stamps, one problem line each
//   pageFile / checkPageFile          the file's path (slug rule, held inside the folder); what is wrong with a
//                                     file an agent wants stored
//   storePage / readPage / removePage the file in, out and gone; storePage writes with atomic-write.mjs writeAtomic
//   webAddresses(text)                the addresses in a page that will not load, for the command's warning
//   pageRequestText(flow, note, …)    the one line the relay sends the flow's agent
//
// ⚠️ NOT the evidence folder. /evidence/ serves a fixed list of file types with nosniff and must never serve HTML; a
// page has its own folder and its own route (page-routes.mjs), locked by page-lock.mjs.
// ⚠️ The HTML is never put in a flow file. The flow holds only the record { title, bytes, at, by }.
// ⚠️ The HTML is never cleaned or rewritten here. The frame's lock is the safety, not a filter.
//
// Imports nothing from flows.mjs (flows.mjs imports this to validate).

import { existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'

import { writeAtomic } from './atomic-write.mjs'
import { DATA_DIR } from './project-store.mjs'

export const PAGES_DIR = path.join(DATA_DIR, 'pages')
export const PAGE_MAX_BYTES = 1_048_576 // 1 MB, embedded images counted
export const PAGE_TITLE_MAX = 70
export const PAGE_NOTE_MAX = 500 // the user's note on a request; it goes into a relay prompt
const BY_MAX = 60
const ERROR_MAX = 300
/**
 * The fields of `output` that belong to a page. flows.mjs SERVER_OUTPUT holds them, so `flow write` takes them from
 * the stored file only: the record is set and cleared by `flow page`, the stamps by the request route and the relay.
 */
export const PAGE_OUTPUT = ['page', 'pageRequestedAt', 'pageRequestSentAt', 'pageRequestError']

const SLUG = /^[a-z0-9-]+$/
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v)
const isTime = v => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const isText = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max

/** The problems with `output.page` and the request stamps, one line each. Every part is optional. */
export function validatePage(out) {
  const problems = []
  const p = out.page
  if (p !== undefined && !isObject(p)) problems.push('output.page must be a JSON object (set it with flow page)')
  else if (p !== undefined) {
    if (!isText(p.title, PAGE_TITLE_MAX) || /[\r\n]/.test(p.title)) problems.push(`output.page title must be one line of 1 to ${PAGE_TITLE_MAX} characters`)
    if (!Number.isInteger(p.bytes) || p.bytes < 1 || p.bytes > PAGE_MAX_BYTES) problems.push(`output.page bytes must be a whole number from 1 to ${PAGE_MAX_BYTES}`)
    if (!isTime(p.at)) problems.push('output.page at must be a time')
    if (!isText(p.by, BY_MAX)) problems.push(`output.page by must be text of 1 to ${BY_MAX} characters`)
  }
  for (const key of ['pageRequestedAt', 'pageRequestSentAt']) if (out[key] != null && !isTime(out[key])) problems.push(`output.${key} must be null or a time`)
  if (out.pageRequestError != null && !isText(out.pageRequestError, ERROR_MAX)) problems.push(`output.pageRequestError must be null or text of at most ${ERROR_MAX} characters`)
  return problems
}

/** The path of flow `id`'s page. Throws for an id that is not a slug: a path is never built from anything else. */
export function pageFile(id) {
  if (typeof id !== 'string' || !SLUG.test(id)) throw new Error('Flow id must match /^[a-z0-9-]+$/.')
  const root = path.resolve(PAGES_DIR)
  const full = path.resolve(root, `${id}.html`)
  if (!full.startsWith(root + path.sep)) throw new Error('Outside the pages folder.')
  return full
}

/** A file an agent wants stored as a page: { error } in one plain line, or { bytes, text }. The size is checked before the read. */
export function checkPageFile(src) {
  if (!existsSync(src) || !statSync(src).isFile()) return { error: 'page needs --file <path to one existing .html file>' }
  const size = statSync(src).size
  if (size === 0) return { error: 'the page file is empty' }
  if (size > PAGE_MAX_BYTES) return { error: `the page file is ${size} bytes, at most ${PAGE_MAX_BYTES} (1 MB): embed fewer or smaller images` }
  const raw = readFileSync(src)
  try {
    return { bytes: raw.length, text: new TextDecoder('utf-8', { fatal: true }).decode(raw) }
  } catch {
    return { error: 'the page file must be UTF-8 text' }
  }
}

/**
 * Copy `src` to the flow's page with atomic-write.mjs writeAtomic, so the route never serves half a page. ⚠️ Not a
 * rename of its own: writeAtomic makes the folder, names the temp file per process, retries the rename while the route
 * has the page open on Windows, and removes the temp file when it gives up.
 */
export function storePage(id, src) {
  writeAtomic(pageFile(id), readFileSync(src))
}

/** The page's bytes, or null when there is none (or the id is not a slug). */
export function readPage(id) {
  try {
    return readFileSync(pageFile(id))
  } catch {
    return null
  }
}

/** Remove the flow's page file; safe when there is none. `remove` is trash.mjs's, so Delete for good removes it its way. */
export function removePage(id, { remove = p => rmSync(p, { force: true }) } = {}) {
  remove(pageFile(id))
}

// an attribute or a CSS reference that names a web address: none of them loads in a page (page-lock.mjs)
const WEB = /(?:\b(?:src|href|action|poster|data)\s*=\s*["']?\s*|url\(\s*["']?\s*|@import\s+["']?\s*)((?:https?:)?\/\/[^\s"'<>)]+)/gi

/** The web addresses a page names (at most `max`, each once), for the command's warning. Never a reason to refuse. */
export function webAddresses(text, max = 5) {
  const found = new Set()
  for (const m of String(text ?? '').matchAll(WEB)) {
    found.add(m[1])
    if (found.size >= max) break
  }
  return [...found]
}

/**
 * The user's Request a page, one line: what to write and how to store it. The rules travel in the message, so no
 * agent definition has to change. `quoted` turns a field into ONE JSON string, so a title or note can never steer
 * the turn; `cli` is the absolute factory command (relay.mjs passes both).
 */
export function pageRequestText(flow, note, { quoted, cli }) {
  const id = flow.id
  return `Flow ${id} (${quoted(flow.title)}): the user asks for a page about this work: an interactive explainer, a slide deck or a small mock-up, whichever shows it best. ` +
    'Write ONE self-contained HTML file. Nothing loads from the web: no script, style, font or image by address, so embed images in the file and write the script and style inline, with no eval. ' +
    "At most 1 MB. It must fit any width and read well full screen. Follow theme=light or theme=dark from the page's own address (location.search), else the system setting. " +
    'For slides: one slide per screen, arrow keys and click to move, and a slide count. Links do not open and forms do not post, so use neither. ' +
    'Plain words, and nothing secret: no keys, tokens or personal data, only what this flow is about. ' +
    `Then store it with \`flow page ${id} --file <path.html> --title "<short title>"\` and fix anything it warns about.` +
    (String(note ?? '').trim() ? ` Their note: ${quoted(note)}.` : '') +
    ` Run node ${cli} flow show ${id} for the rest.`
}
