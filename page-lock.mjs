// What keeps a flow's page apart from the dashboard (spec docs/superpowers/specs/2026-12-23-flow-page-design.md,
// section 2). A page is HTML and script written by an agent that may have read hostile text, so it is treated as code
// from a stranger. Three locks, and two of them live here:
//
//   PAGE_HEADERS    lock 1, on every 200 of the page route (page-routes.mjs)
//   (lock 2 is the frame's own sandbox attribute, public/flow-page.js)
//   DASHBOARD_CSP   lock 3a, on the dashboard's HTML: its frames show dashboard addresses only
//   frameRefused    lock 3b, in server.mjs: a frame is answered with a page, and with nothing else from the API
//
// ⚠️ `sandbox allow-scripts` and NOTHING more. Never add allow-same-origin: a page that runs script AND shares the
// dashboard's origin could remove its own sandbox, read the dashboard page and press its buttons.
// ⚠️ No address in any source list. Everything a page shows is inside its one file.
// Pure: no reads, no writes.

/** The page's policy. The sandbox travels with the response, so opening the address in a browser tab is locked too. */
const PAGE_CSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'"

/** The headers of a page, word for word what the spec lists. Frozen: a caller spreads them, never edits them. */
export const PAGE_HEADERS = Object.freeze({
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': PAGE_CSP,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), fullscreen=()',
  'cache-control': 'no-store',
})

/**
 * The dashboard page's ONE rule. A sandboxed page can still change the address of its own frame, and could put data
 * in that address: with this, the frame can only ever load a dashboard address. One directive and nothing else, so
 * nothing else about the dashboard page changes.
 */
export const DASHBOARD_CSP = "frame-src 'self'"

/** The headers of a static file from public/: HTML carries the frame rule. */
export const staticHeaders = (type, cache) => ({
  'content-type': type,
  'cache-control': cache,
  ...(String(type).startsWith('text/html') ? { 'content-security-policy': DASHBOARD_CSP } : {}),
})

/** GET /api/flows/<id>/page: the one address under /api/ a frame may load. */
export const PAGE_PATH = /^\/api\/flows\/[a-z0-9-]+\/page$/

const FRAME_DESTS = new Set(['iframe', 'frame', 'embed', 'object'])

/** True when the browser says this request is for a frame. It sets `sec-fetch-dest` itself; page script cannot. */
export const isFrameRequest = headers => FRAME_DESTS.has(String(headers?.['sec-fetch-dest'] ?? '').toLowerCase())

/**
 * True when the server must refuse: a frame asking for anything under /api/ or /evidence/ that is not a page. So a
 * page cannot point its own frame at another dashboard route. A static file still answers a frame: that is how the
 * dashboard sits in an editor's preview pane, and a static file holds nothing a page could use.
 */
export const frameRefused = (method, pathname, headers) =>
  isFrameRequest(headers) && (pathname.startsWith('/api/') || pathname.startsWith('/evidence/')) && !(method === 'GET' && PAGE_PATH.test(pathname))
