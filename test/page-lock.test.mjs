// Tests for page-lock.mjs: what keeps a flow's page (agent-written HTML) apart from the dashboard. The headers on the
// page route, the one rule on the dashboard page, and the rule that a frame is answered with a page and nothing else
// from the API. Pure; server.mjs listens on import, so its wiring is read from the source.
// Spec: docs/superpowers/specs/2026-12-23-flow-page-design.md, section 2.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const L = await import('../page-lock.mjs')
const server = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8')

const CSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'"

test('the page headers are the six of the spec, word for word, and cannot be changed', () => {
  assert.deepEqual({ ...L.PAGE_HEADERS }, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), fullscreen=()',
    'cache-control': 'no-store',
  })
  assert.ok(Object.isFrozen(L.PAGE_HEADERS))
})

test('the policy: a sandbox that only runs script, and no source but what is inside the file', () => {
  const parts = Object.fromEntries(L.PAGE_HEADERS['content-security-policy'].split('; ').map(d => [d.split(' ')[0], d.split(' ').slice(1)]))
  assert.deepEqual(parts.sandbox, ['allow-scripts'], 'never allow-same-origin: with both a page could remove its own sandbox')
  assert.deepEqual(parts['default-src'], ["'none'"])
  assert.deepEqual(parts['script-src'], ["'unsafe-inline'"], 'no address, no eval')
  assert.deepEqual(parts['style-src'], ["'unsafe-inline'"])
  for (const d of ['img-src', 'font-src', 'media-src']) assert.deepEqual(parts[d], ['data:'], d)
  assert.deepEqual(parts['form-action'], ["'none'"])
  assert.deepEqual(parts['base-uri'], ["'none'"])
  assert.deepEqual(parts['frame-ancestors'], ["'self'"])
  assert.equal(parts['connect-src'], undefined, 'left to default-src none')
  assert.doesNotMatch(L.PAGE_HEADERS['content-security-policy'], /https?:|\*|'self'(?!$)|unsafe-eval|blob:/)
})

test('the dashboard page has ONE rule: its frames show dashboard addresses only', () => {
  assert.equal(L.DASHBOARD_CSP, "frame-src 'self'")
  assert.deepEqual(L.staticHeaders('text/html; charset=utf-8', 'no-store'), { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "frame-src 'self'" })
  assert.deepEqual(L.staticHeaders('text/javascript; charset=utf-8', 'no-store'), { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
  assert.deepEqual(L.staticHeaders('font/woff2', 'public, max-age=604800'), { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=604800' })
})

test('isFrameRequest reads the header the browser sets and page script cannot change', () => {
  for (const dest of ['iframe', 'frame', 'embed', 'object', 'IFRAME']) assert.equal(L.isFrameRequest({ 'sec-fetch-dest': dest }), true, dest)
  for (const dest of ['document', 'empty', 'image', 'script', '', undefined]) assert.equal(L.isFrameRequest({ 'sec-fetch-dest': dest }), false, String(dest))
  assert.equal(L.isFrameRequest({}), false)
  assert.equal(L.isFrameRequest(undefined), false)
})

test('a frame is answered with a page and with nothing else from the API or the evidence folder', () => {
  const frame = { 'sec-fetch-dest': 'iframe' }
  assert.equal(L.frameRefused('GET', '/api/flows/dark-mode/page', frame), false, 'the page route')
  for (const p of ['/api/flows', '/api/flows/dark-mode', '/api/flows/dark-mode/pr', '/api/flows/dark-mode/page/x', '/api/flows/Dark/page', '/api/flows//page', '/api/status', '/api/chat/events', '/evidence/dark-mode/shot.png']) {
    assert.equal(L.frameRefused('GET', p, frame), true, p)
  }
  assert.equal(L.frameRefused('POST', '/api/flows/dark-mode/page', frame), true, 'only a GET of the page route')
  for (const p of ['/', '/index.html', '/flows.js', '/styles.css']) assert.equal(L.frameRefused('GET', p, frame), false, `${p}: a static file, so the dashboard can sit in an editor's preview pane`)
  for (const p of ['/api/flows', '/api/flows/dark-mode/pr', '/evidence/dark-mode/shot.png', '/']) {
    assert.equal(L.frameRefused('GET', p, { 'sec-fetch-dest': 'empty' }), false, `${p}: not a frame`)
    assert.equal(L.frameRefused('POST', p, {}), false, `${p}: no header at all`)
  }
})

test('the edges of the frame rule fail closed, and the forms it lets through reach no data route', () => {
  const frame = { 'sec-fetch-dest': 'iframe' }
  // a HEAD tells a frame nothing a GET would not, but only GET is the exception, so it is refused too
  assert.equal(L.frameRefused('HEAD', '/api/flows/dark-mode/page', frame), true, 'HEAD')
  for (const p of ['/api/flows/dark-mode/page/', '/api/flows/dark-mode/page/extra', '/api/flows/dark-mode/x/page', '/api/flows/dark-Mode/page', '/api/flows/DARK-MODE/page']) {
    assert.equal(L.frameRefused('GET', p, frame), true, p)
  }
  // server.mjs passes url.pathname, which never holds the query: so a page with a query is the page route. A query
  // left in the string by mistake is refused, not let through.
  assert.equal(L.frameRefused('GET', new URL('http://localhost/api/flows/dark-mode/page?v=1&theme=dark').pathname, frame), false)
  assert.equal(L.frameRefused('GET', '/api/flows/dark-mode/page?v=1', frame), true)
  // Not under /api/ as the rule reads it, so a frame is let through. Safe: server.mjs routes on the same url.pathname,
  // and every data route matches its path case for case and undecoded, so neither form reaches one. They end in
  // publicFile (inside public/ only, a static file at most) or the 404.
  assert.equal(L.frameRefused('GET', '/API/status', frame), false)
  assert.equal(new URL('http://localhost/api%2Fstatus').pathname, '/api%2Fstatus', 'the URL parser keeps %2F as it is')
  assert.equal(L.frameRefused('GET', '/api%2Fstatus', frame), false)
})

test('server.mjs applies the frame rule before any route, and sends the frame rule on its HTML', () => {
  assert.match(server, /import \{ frameRefused, staticHeaders \} from '\.\/page-lock\.mjs'/)
  const host = server.indexOf('if (!hostAllowed(req.headers.host, PORT))')
  const frame = server.indexOf("if (frameRefused(req.method, url.pathname, req.headers)) return res.writeHead(403, { 'content-type': 'text/plain' }).end('Not shown in a frame.')")
  const first = server.indexOf('if (await projectRoute(req, res, url)) return')
  assert.ok(host > 0 && frame > host && first > frame, 'after the Host check, before the first route')
  assert.ok(server.includes('res.writeHead(200, staticHeaders(file.type, cache))'))
  assert.equal(server.includes("res.writeHead(200, { 'content-type': file.type, 'cache-control': cache })"), false, 'the old static answer is gone')
})
