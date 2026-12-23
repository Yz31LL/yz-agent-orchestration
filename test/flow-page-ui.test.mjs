// Tests for the Page tab (public/flow-page.js, flow-page.css): the page an agent wrote for a flow, in a locked frame
// (spec docs/superpowers/specs/2026-12-23-flow-page-design.md, section 3). A browser script, run in a vm with a bare
// window as flow-solo-ui.test.mjs does; what needs a real frame is checked in a real browser (the plan's last part).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(HERE, '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const memory = new Map()
const window = {}
const ctx = { window, localStorage: { getItem: k => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) }, URL }
const load = files => { for (const f of files) vm.runInNewContext(read(f), ctx) }
load(['shell.js', 'flow-page.js'])
const P = window.FlowPage
const SRC = read('flow-page.js')

const AT = '2026-12-23T04:00:00.000Z'
const NOW = Date.parse('2026-12-23T04:05:00.000Z')
const flow = (output = {}, extra = {}) => ({ id: 'dark', title: 'Add a dark mode toggle', agent: 'Agent 3', status: 'open', nodes: [], output, ...extra })
const page = (extra = {}) => ({ title: 'How the toggle works', bytes: 2048, at: AT, by: 'Agent 3', ...extra })
const text = h => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

// ═══ the model and the frame ═══

test('a flow with no page has no frame and no address', () => {
  const m = P.model(flow())
  assert.equal(m.page, null)
  assert.equal(m.src, '')
  assert.equal(m.key, '')
  assert.equal(m.request, null)
  assert.equal(m.canAsk, true)
  assert.equal(P.frameHtml(m), '')
  assert.equal(P.model(flow({ page: { title: 'x' } })).page, null) // a record with no time is no page
  assert.equal(P.model(flow({ page: 'yes' })).page, null)
  assert.equal(P.model({ id: 'bare' }).page, null) // a flow with no output at all
})

test('the address carries the time the page was written and the theme', () => {
  const m = P.model(flow({ page: page() }), { theme: 'dark' })
  assert.equal(m.src, '/api/flows/dark/page?v=2026-12-23T04%3A00%3A00.000Z&theme=dark')
  assert.equal(m.key, 'dark|2026-12-23T04:00:00.000Z|dark')
  assert.ok(P.model(flow({ page: page() }), { theme: 'purple' }).src.endsWith('&theme=light')) // only the two themes
  assert.ok(P.model(flow({ page: page() })).src.endsWith('&theme=light'))
})

test('the frame is sandboxed to scripts alone, word for word', () => {
  const m = P.model(flow({ page: page() }), { theme: 'light' })
  assert.equal(P.frameHtml(m), '<iframe class="fp-frame" sandbox="allow-scripts" referrerpolicy="no-referrer" src="/api/flows/dark/page?v=2026-12-23T04%3A00%3A00.000Z&amp;theme=light" title="Page: How the toggle works"></iframe>')
})

test('nothing in the file can widen the sandbox or open a channel to the page', () => {
  assert.deepEqual(SRC.match(/sandbox="[^"]*"/g), ['sandbox="allow-scripts"'])
  assert.equal(SRC.includes('allow-same-origin'), false)
  assert.equal(SRC.includes('postMessage'), false)
  assert.equal(SRC.toLowerCase().includes('allowfullscreen'), false)
  assert.equal(/\ballow="/.test(SRC), false)
  assert.equal(/addEventListener\('message'|onmessage/.test(SRC), false)
  assert.equal(/contentWindow|contentDocument|srcdoc/.test(SRC), false)
})

test('the title, the by line, the agent and a request error are text, never markup', () => {
  const m = P.model(flow({ page: page({ title: '<img src=x onerror=alert(1)>', by: '"><script>alert(2)</script>' }) }))
  const html = P.chromeHtml(m, { now: NOW }) + P.frameHtml(m)
  assert.equal(/<img|<script/.test(html), false)
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(html.includes('&quot;&gt;&lt;script&gt;'))
  const bad = P.model(flow({ pageRequestedAt: AT, pageRequestError: '<b>no session</b>' }, { agent: '<i>A</i>' }))
  assert.equal(/<b>no session|<i>A/.test(P.chromeHtml(bad, { now: NOW })), false)
  const sent = P.model(flow({ pageRequestedAt: AT, pageRequestSentAt: AT }, { agent: '<i>A</i>' }))
  assert.equal(/<i>A/.test(P.chromeHtml(sent, { now: NOW })), false)
})

// ═══ what the tab says ═══

test('with no page the tab offers the request, unless the flow cannot be changed', () => {
  const html = P.chromeHtml(P.model(flow()), { now: NOW })
  assert.match(text(html), /This flow has no page yet\./)
  assert.ok(html.includes('<button type="button" class="primary" data-page-request aria-expanded="false">Request a page</button>'))
  assert.ok(html.includes('<form class="fp-req" data-page-form hidden>'))
  assert.ok(html.includes('name="note" maxlength="500"'))
  assert.equal(html.includes('data-page-present'), false)
  const ro = P.chromeHtml(P.model(flow(), { readonly: true }), { now: NOW })
  assert.match(text(ro), /This flow has no page yet\./)
  assert.equal(/data-page-request|data-page-form/.test(ro), false)
})

test('with a page the head says what it is, who wrote it and when, with Present and Ask for a new one', () => {
  const html = P.chromeHtml(P.model(flow({ page: page() })), { now: NOW })
  assert.ok(html.includes('<h3 class="fp-title">How the toggle works</h3>'))
  assert.match(text(html), /by Agent 3 · 5m/)
  assert.ok(html.includes('data-ago="2026-12-23T04:00:00.000Z">5m<'))
  assert.ok(html.includes('data-page-present>Present<'))
  assert.ok(html.includes('data-page-request aria-expanded="false">Ask for a new one<'))
  const ro = P.chromeHtml(P.model(flow({ page: page() }), { readonly: true }), { now: NOW })
  assert.ok(ro.includes('data-page-present')) // showing it changes nothing
  assert.equal(/data-page-request|data-page-form/.test(ro), false)
  assert.equal(text(P.chromeHtml(P.model(flow({ page: page({ by: '' }) })), { now: NOW })).includes('by '), false) // no name, no by
})

test('the three request states: asked, delivered, not delivered', () => {
  const asked = P.model(flow({ pageRequestedAt: AT }))
  assert.equal(asked.request.state, 'asked')
  assert.match(text(P.chromeHtml(asked, { now: NOW })), /A page was asked for\. It has not reached Agent 3 yet\. 5m/)
  const sent = P.model(flow({ pageRequestedAt: AT, pageRequestSentAt: '2026-12-23T04:01:00.000Z' }))
  assert.equal(sent.request.state, 'sent')
  assert.match(text(P.chromeHtml(sent, { now: NOW })), /A page was asked for and delivered to Agent 3\. 4m/)
  const failed = P.model(flow({ pageRequestedAt: AT, pageRequestSentAt: null, pageRequestError: 'Agent 3 has no session open.' }))
  assert.equal(failed.request.state, 'failed')
  assert.match(text(P.chromeHtml(failed, { now: NOW })), /A page was asked for but not delivered: Agent 3 has no session open\./)
  assert.ok(P.chromeHtml(failed, { now: NOW }).includes('class="fp-state" data-state="failed"'))
  assert.match(text(P.chromeHtml(P.model(flow({ pageRequestedAt: AT }, { agent: '' })), { now: NOW })), /It has not reached the agent yet\./)
})

test('a page written after the request answers it; an older page is shown with a line that a new one was asked for', () => {
  assert.equal(P.model(flow({ page: page(), pageRequestedAt: '2026-12-23T03:59:00.000Z' })).request, null)
  assert.equal(P.model(flow({ page: page(), pageRequestedAt: AT })).request, null) // the same instant counts as answered
  const again = P.model(flow({ page: page(), pageRequestedAt: '2026-12-23T04:02:00.000Z' }))
  assert.equal(again.request.again, true)
  const html = P.chromeHtml(again, { now: NOW })
  assert.match(text(html), /A new page was asked for\. It has not reached Agent 3 yet\. 3m/)
  assert.ok(html.includes('fp-title')) // the page it has is still shown
})

test('a record whose file is gone says so and offers the request', () => {
  const html = P.chromeHtml(P.model(flow({ page: page() })), { missing: true, now: NOW })
  assert.match(text(html), /The page file of this flow is missing\./)
  assert.ok(html.includes('data-page-request'))
  assert.equal(/data-page-present|fp-title/.test(html), false)
})

test('a deleted flow shows no frame and asks nothing: its page is kept, and comes back with a restore', () => {
  // the route answers 404 for a deleted flow, so a frame or a probe would say the kept file is missing
  const del = P.model(flow({ page: page(), pageRequestedAt: '2026-12-23T04:02:00.000Z' }, { deletedAt: AT }), { readonly: true })
  assert.equal(del.page, null)
  assert.equal(del.src, '')
  assert.equal(del.key, '')
  assert.equal(del.request, null)
  assert.equal(del.canAsk, false)
  assert.equal(P.frameHtml(del), '')
  assert.equal(P.stageStep({ key: 'dark|x|light' }, del), 'drop')
  const html = P.chromeHtml(del, { now: NOW })
  assert.equal(text(html), 'This flow is deleted; its page comes back if you restore it.')
  assert.equal(/data-page-present|data-page-request|data-page-form|fp-state/.test(html), false)
  assert.equal(P.model(flow({ page: page() }, { deletedAt: AT })).canAsk, false, 'even when no readonly is passed')
  // with no page record it says what a read-only flow with no page says, and nothing of a request
  const none = P.model(flow({ pageRequestedAt: AT }, { deletedAt: AT }), { readonly: true })
  assert.equal(none.request, null)
  assert.equal(text(P.chromeHtml(none, { now: NOW })), text(P.chromeHtml(P.model(flow(), { readonly: true }), { now: NOW })))
  assert.notEqual(P.chromeSig(del), P.chromeSig(none))
})

// ═══ loading ═══

test('the frame is loaded once, kept while nothing changes, and never replaced while presenting', () => {
  const m = P.model(flow({ page: page() }), { theme: 'light' })
  const newer = P.model(flow({ page: page({ at: '2026-12-23T04:03:00.000Z' }) }), { theme: 'light' })
  const dark = P.model(flow({ page: page() }), { theme: 'dark' })
  const none = P.model(flow())
  assert.equal(P.stageStep(undefined, m), 'load')
  assert.equal(P.stageStep({ key: '' }, m), 'load') // the tab was left and opened again
  assert.equal(P.stageStep({ key: m.key }, m), 'keep')
  assert.equal(P.stageStep({ key: m.key }, newer), 'load')
  assert.equal(P.stageStep({ key: m.key }, dark), 'load')
  assert.equal(P.stageStep({ key: m.key, presenting: true }, newer), 'wait')
  assert.equal(P.stageStep({ key: m.key, presenting: true }, dark), 'wait')
  assert.equal(P.stageStep({ key: m.key }, none), 'drop')
  assert.equal(P.stageStep({ key: m.key, presenting: true }, none), 'wait') // cleared mid-talk: applied when presenting ends
})

test('the 15 second refresh redraws nothing while the record and the request are unchanged', () => {
  const asked = '2026-12-23T04:02:00.000Z'
  const a = P.model(flow({ page: page(), pageRequestedAt: asked }))
  const b = P.model(flow({ page: page(), pageRequestedAt: asked, story: [{ id: 's1' }] }, { updatedAt: AT })) // the rest of the flow moved on
  assert.equal(a.key, b.key)
  assert.equal(P.chromeSig(a), P.chromeSig(b))
  assert.notEqual(P.chromeSig(a), P.chromeSig(a, { missing: true }))
  assert.notEqual(P.chromeSig(a), P.chromeSig(P.model(flow({ page: page(), pageRequestedAt: asked, pageRequestSentAt: '2026-12-23T04:02:05.000Z' }))))
  assert.notEqual(P.chromeSig(a), P.chromeSig(P.model(flow({ page: page(), pageRequestedAt: asked }), { readonly: true })))
})

// ═══ a tab that is no longer on show ═══

// A root that answers isConnected and hidden, and throws on anything else: drawing on it would touch it.
const untouchable = (isConnected, hidden) => new Proxy({}, {
  get: (_, k) => {
    if (k === 'isConnected') return isConnected
    if (k === 'hidden') return hidden
    throw new Error(`touched ${String(k)}`)
  },
  set: (_, k) => { throw new Error(`touched ${String(k)}`) },
})

test('a tab is on show only while its root is connected and not hidden', () => {
  assert.equal(P.onShow({ isConnected: true, hidden: false }), true)
  assert.equal(P.onShow({ isConnected: false, hidden: false }), false)
  assert.equal(P.onShow({ isConnected: true, hidden: true }), false)
  assert.equal(P.onShow(null), false)
  assert.equal(P.onShow(undefined), false)
  assert.equal(P.onShow({}), false)
})

test('fill draws nothing on a tab that was left, or on the root of a flow no longer open', () => {
  const f = flow({ page: page() })
  assert.doesNotThrow(() => P.fill(untouchable(false, false), f)) // another flow was opened: the old root is detached
  assert.doesNotThrow(() => P.fill(untouchable(true, true), f)) // the tab was left: its panel is hidden
})

test('the end of full screen is applied to the root that is presenting, not to the tab last drawn', () => {
  assert.ok(SRC.includes('presentingRoot'))
  const line = SRC.split('\n').find(l => l.includes("addEventListener('fullscreenchange'"))
  assert.ok(line)
  assert.equal(/\blive\b/.test(line), false)
})

test('Cancel puts the focus back on the button that opened the form, not on the page body', () => {
  // a source check (no DOM here): the Cancel button is inside the form it hides, so the focus must be moved
  const at = SRC.indexOf("e.target.closest('[data-page-cancel]')")
  assert.ok(at > 0)
  const branch = SRC.slice(at, SRC.indexOf('} else return', at))
  assert.match(branch, /form\.hidden = true\s+root\.querySelector\('\[data-page-request\]'\)\?\.focus\(\)\s*$/)
})

// ═══ wiring and style ═══

test('the script and the style are linked, and the script is in the syntax check', () => {
  const index = read('index.html')
  assert.match(index, /<link rel="stylesheet" href="flow-solo\.css">\s*<link rel="stylesheet" href="flow-page\.css">/)
  assert.match(index, /<script src="flow-live\.js"><\/script>\s*<script src="flow-page\.js"><\/script>/)
  const list = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).checkList
  assert.ok(list.includes('node --check public/flow-page.js'))
  assert.ok(list.endsWith('node --check public/glow.js'))
})

test('the style uses tokens only, and keeps the frame inside a visible edge', () => {
  const css = read('flow-page.css')
  assert.equal(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i.test(css), false)
  assert.match(css, /\.fp-stage \{[^}]*border: 1px solid var\(--line-strong\)/)
  assert.match(css, /\.fp-frame \{[^}]*border: 0/)
})

// ═══ the tab on a flow (flow-tabs.js, flows.js, flow-head.js) ═══

load(['flow-tabs.js'])
const Tabs = window.FlowTabs
const solo = { id: 'solo-flin-289', solo: { task: 'FLIN-289' } }
const names = h => [...h.matchAll(/data-view="(\w+)"/g)].map(m => m[1])

test('an orchestrated flow has the tabs Output, Explain, Page, Status and Process; a solo walkthrough has no Page', () => {
  assert.deepEqual(names(Tabs.tabs('output', flow())), ['output', 'explain', 'page', 'status', 'process'])
  assert.deepEqual(names(Tabs.tabs('output')), ['output', 'explain', 'page', 'status', 'process'])
  assert.deepEqual(names(Tabs.tabs('live', solo)), ['live', 'output', 'status', 'process'])
  assert.ok(Tabs.tabs('page', flow()).includes('id="flTabPage" aria-controls="flPanelPage" aria-selected="true" tabindex="0" data-view="page">Page<'))
})

test('Page is never the remembered tab', () => {
  memory.clear()
  Tabs.view.set('page')
  assert.equal(memory.has('flows.view'), false)
  Tabs.view.set('status')
  Tabs.view.set('page')
  assert.equal(Tabs.view.get(), 'status')
  memory.set('flows.view', '"page"') // written by hand, or by a build that once kept it
  assert.equal(Tabs.view.get(), 'output')
})

test('the arrow keys reach Page, and a flow without the tab never opens on it', () => {
  assert.equal(Tabs.step('explain', 1, flow()), 'page')
  assert.equal(Tabs.step('status', -1, flow()), 'page')
  assert.equal(Tabs.step('output', 1, solo), 'status')
  assert.equal(Tabs.fit('page', flow()), 'page')
  assert.equal(Tabs.fit('page', solo), 'live')
})

test('flows.js gives an orchestrated flow a Page panel, fills it on show and empties it when the tab is left', () => {
  const src = read('flows.js')
  assert.ok(src.includes(`\${f.solo ? '' : '<div class="fl-page" id="flPanelPage" role="tabpanel" aria-labelledby="flTabPage"></div>'}`))
  assert.ok(src.includes(`if (view === 'page') return window.FlowPage.fill($('.fl-page', board), f, { readonly: readonly(f) })`))
  assert.ok(src.includes(`if (view !== 'page') window.FlowPage?.leave(page)`))
})

test('the help of an opened flow says what Page is', () => {
  assert.match(read('flow-head.js'), /<p><b>Page<\/b> is one page written by the agent of the flow/)
  // not "cannot reach the network": a page can still open a WebRTC connection (README, Security)
  assert.match(read('flow-head.js'), /It runs inside a locked frame: it cannot read the dashboard, and loads nothing from the web\./)
  assert.equal(read('flow-head.js').includes('reach the network'), false)
})
