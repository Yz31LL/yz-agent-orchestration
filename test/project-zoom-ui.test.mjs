// Tests for public/project-zoom.js: the zoom pages of All projects as pure markup (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4). Browser scripts in a vm with a bare window.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const w = {}
const ctx = { window: w }
for (const f of ['shell.js', 'all-projects.js', 'project-zoom.js']) vm.runInNewContext(read(f), ctx)
const Z = w.ProjectZoom

const NOW = new Date(2026, 11, 23, 14, 5).getTime()
const iso = ms => new Date(ms).toISOString()
const SIDE = { id: 'side', name: 'Side <2>', watched: false, missing: false }
const MAIN = { id: 'main', name: 'Main', watched: true, missing: false }
const CARD = { id: 'side', name: 'Side <2>', watched: false, state: 'waiting', waiting: 2, done: { today: 1, week: 4, prs: 1, open: 3 }, cost: { today: 1.5, week: 9, counting: false } }
const AGENTS = [
  { sessionId: 'sess-1', name: 'Agent <1>', status: 'busy', startedAt: 0, waiting: true, latest: { text: 'Ran: npm <test>', at: NOW - 200_000 } },
  { sessionId: 'sess-2', name: 'Agent 2', status: 'idle', startedAt: 0, waiting: false, latest: null },
]
const ROW = { id: 'f-1', title: 'Flow <one>', status: 'blocked', agent: 'Agent <1>', solo: true, asks: 2, steps: { done: 1, total: 3 }, pr: null }
const FLOWS = { open: [ROW], done: [{ ...ROW, id: 'f-2', title: 'Flow two', status: 'done', solo: false, asks: 0 }], left: 2, invalid: 1 }
const said = (seq, text) => ({ seq, upd: seq, t: iso(NOW), kind: 'said', text })

test('an address per level, with every id encoded', () => {
  assert.equal(Z.hrefOf({ id: 'side' }), '#/projects/side')
  assert.equal(Z.hrefOf({ id: 'side', kind: 'flow', sub: 'f-1' }), '#/projects/side/flow/f-1')
  assert.equal(Z.hrefOf({ id: 'side', kind: 'agent', sub: 'a b/c' }), '#/projects/side/agent/a%20b%2Fc')
  assert.equal(Z.hrefOf({ id: 'side', kind: 'other', sub: 'x' }), '#/projects/side')
})

test('the breadcrumb: All projects, the project, then where you are; the last one is not a link', () => {
  const two = Z.crumbs(SIDE)
  assert.match(two, /<a class="link" href="#\/projects">All projects<\/a>/)
  assert.match(two, /<span aria-current="page">Side &lt;2&gt;<\/span>/)
  const three = Z.crumbs(SIDE, 'Agent <1>')
  assert.match(three, /<a class="link" href="#\/projects\/side">Side &lt;2&gt;<\/a>/)
  assert.match(three, /<span aria-current="page">Agent &lt;1&gt;<\/span>/)
  assert.equal((three.match(/aria-current/g) || []).length, 1)
})

test('the read-only line: Switch for a project that is not watched, Open the full page for the watched one', () => {
  const side = Z.bannerHtml(SIDE)
  assert.match(side, /Read-only: you are looking, not acting/)
  assert.match(side, /<button type="button" class="ap-btn" data-pz-switch="side">Switch to this project<\/button>/)
  assert.doesNotMatch(side, /Open the full page/)
  const main = Z.bannerHtml(MAIN)
  assert.match(main, /<a class="link" href="#\/agents" data-pz-full>Open the full page<\/a>/)
  assert.doesNotMatch(main, /data-pz-switch/)
})

test('one project: its state and figures, its agents with their latest step, its flows open first', () => {
  const h = Z.projectHtml({ project: SIDE, card: CARD, agents: AGENTS, flows: FLOWS }, NOW)
  assert.match(h, /Waiting on you: 2/)
  assert.match(h, /1 today · 4 in 7 days · 1 pull request · 3 open/)
  assert.match(h, /\$1\.50 today · \$9\.00 in 7 days/)
  assert.match(h, /<a class="link pz-row-name" href="#\/projects\/side\/agent\/sess-1">Agent &lt;1&gt;<\/a><span class="pz-chip pz-busy">working<\/span><span class="pz-chip pz-waiting">waiting on you<\/span>/)
  assert.match(h, /Ran: npm &lt;test&gt; <span class="ap-age">3m<\/span>/)
  assert.match(h, /href="#\/projects\/side\/agent\/sess-2">Agent 2<\/a><span class="pz-chip pz-idle">idle<\/span><span class="pz-latest pz-muted">No step yet<\/span>/)
  assert.match(h, /<a class="link pz-row-name" href="#\/projects\/side\/flow\/f-1">Flow &lt;one&gt;<\/a><span class="pz-chip pz-st-blocked">blocked<\/span><span class="pz-chip">solo<\/span><span class="pz-meta">1 of 3 steps · 2 open questions · Agent &lt;1&gt;<\/span>/)
  assert.ok(h.indexOf('Flow &lt;one&gt;') < h.indexOf('Finished in the last 7 days'))
  assert.ok(h.indexOf('Finished in the last 7 days') < h.indexOf('Flow two'))
  assert.match(h, /2 more flows are not shown\./)
  assert.match(h, /1 flow file could not be read and is left out\./)
})

test('one project with nothing: no agent online, no open flow, counting, a missing folder, a failed read', () => {
  const h = Z.projectHtml({ project: { ...SIDE, missing: true }, card: { ...CARD, state: 'offline', cost: { counting: true } }, agents: [], flows: { open: [], done: [], left: 0, invalid: 0 }, failed: true }, NOW)
  assert.match(h, /No agent online\./)
  assert.match(h, /No open flow\./)
  assert.match(h, /<dd>counting<\/dd>/)
  assert.match(h, /The data folder of Side &lt;2&gt; is missing\./)
  assert.match(h, /<p class="pz-muted" role="status">The dashboard is not answering\. This is the last read\.<\/p>/)
  assert.doesNotMatch(h, /Finished in the last 7 days|not shown|left out/)
  assert.doesNotThrow(() => Z.projectHtml({ project: SIDE, card: null, agents: null, flows: null }, NOW))
})

test('one flow: its steps with their state, its questions with any answer, its story, summary and pull request', () => {
  const flow = {
    ...ROW, why: 'Because <it> matters', archived: true, createdAt: iso(NOW - 3 * 86_400_000), updatedAt: iso(NOW - 7_200_000),
    nodes: [
      { id: 'n1', type: 'step', title: 'Write <the> code', status: 'done' },
      { id: 'n2', type: 'check', title: 'Run the tests', status: 'doing' },
      { id: 'n3', type: 'ask', title: 'Ship it?', status: null, answer: null },
      { id: 'n4', type: 'ask', title: 'Which name?', status: null, answer: 'Zoom <it>' },
      { id: 'n5', type: 'note', title: 'Careful', status: null },
    ],
    story: [{ who: 'Agent <1>', did: 'Wrote the route', why: 'It was missing' }],
    summary: 'All <done>', pr: { url: 'https://github.com/x/y/pull/7', number: 7, state: 'open' }, hasPage: true, shots: 2, agentSession: 'sess-1',
  }
  const h = Z.flowHtml({ project: SIDE, flow }, NOW)
  assert.match(h, /<h2 class="pz-title">Flow &lt;one&gt;<\/h2><span class="pz-chip pz-st-blocked">blocked<\/span><span class="pz-chip">solo<\/span><span class="pz-chip">archived<\/span>/)
  assert.match(h, /Agent: <a class="link" href="#\/projects\/side\/agent\/sess-1">Agent &lt;1&gt;<\/a> · created 3d · updated 2h/)
  assert.match(h, /Because &lt;it&gt; matters/)
  assert.match(h, /<span class="pz-chip pz-ns-done">done<\/span><span class="pz-node-title">Write &lt;the&gt; code<\/span>/)
  assert.match(h, /<span class="pz-chip pz-ns-doing">doing<\/span><span class="pz-node-title">Run the tests<\/span>/)
  assert.match(h, /<span class="pz-chip">question<\/span><span class="pz-node-title">Ship it\?<\/span><span class="pz-chip pz-waiting">not answered yet<\/span>/)
  assert.match(h, /<span class="pz-node-title">Which name\?<\/span><span class="pz-answer">Answer: Zoom &lt;it&gt;<\/span>/)
  assert.match(h, /<span class="pz-chip">note<\/span><span class="pz-node-title">Careful<\/span>/)
  assert.match(h, /<b>Agent &lt;1&gt;<\/b> Wrote the route <span class="pz-muted">It was missing<\/span>/)
  assert.match(h, /All &lt;done&gt;/)
  assert.match(h, /<a class="link" href="https:\/\/github\.com\/x\/y\/pull\/7" target="_blank" rel="noopener noreferrer">Pull request #7<\/a> \(open\)/)
  assert.match(h, /This flow has a page\. 2 screenshots\. Open them from the project itself\./)
  assert.doesNotMatch(h, /<form|<input|<textarea/) // a question is shown, with no way to answer here
})

test('one flow: an agent with no live session is a name, not a link; a link that is not https is not drawn', () => {
  const h = Z.flowHtml({ project: SIDE, flow: { ...ROW, agentSession: null, nodes: [], story: [], summary: '', pr: { url: 'javascript:alert(1)' }, hasPage: false, shots: 0 } }, NOW)
  assert.match(h, /Agent: Agent &lt;1&gt;/)
  assert.doesNotMatch(h, /\/agent\//)
  assert.doesNotMatch(h, /javascript:|Pull request|has a page|screenshot/)
  assert.match(h, /No steps yet\./)
})

test('a step is one line: the words of the agent, a request, a message, or an action with a short result', () => {
  assert.match(Z.lineHtml(said(5, 'All <green>'), true), /<span class="pz-who">Agent<\/span><span class="pz-words">All &lt;green&gt;<\/span>/)
  assert.match(Z.lineHtml({ ...said(6, 'Fix it'), kind: 'asked' }, true), /<span class="pz-who">You<\/span>/)
  assert.match(Z.lineHtml({ ...said(7, 'Go'), kind: 'message', from: 'Master <m>' }, true), /<span class="pz-who">From Master &lt;m&gt;<\/span>/)
  const action = extra => Z.lineHtml({ seq: 8, upd: 8, t: iso(NOW), kind: 'action', label: 'Ran: npm <test>', result: null, failed: false, running: false, ...extra }, true)
  assert.match(action({ result: '12 <passing>' }), /<span class="pz-label">Ran: npm &lt;test&gt;<\/span><span class="pz-res">12 &lt;passing&gt;<\/span>/)
  assert.match(action({ running: true }), /<span class="pz-res pz-muted">running…<\/span>/)
  assert.match(action({ failed: true, result: 'boom' }), /<span class="pz-res pz-failed">failed: boom<\/span>/)
  assert.match(action({ failed: true, result: '' }), /<span class="pz-res pz-failed">failed<\/span>/)
  assert.match(action({}), /<time class="pz-time">14:05<\/time>/)
})

test('Show raw is a button on this PC only, and a step has its own box for the raw line', () => {
  const li = Z.stepHtml(said(5, 'hi'), true)
  assert.match(li, /^<li class="pz-step pz-said" data-pz-step="5"><div class="pz-line">/)
  assert.match(li, /<button type="button" class="pz-rawbtn" data-pz-raw="5" aria-expanded="false">Show raw<\/button>/)
  assert.match(li, /<div class="pz-rawbox" data-pz-rawbox hidden><\/div><\/li>$/)
  assert.doesNotMatch(Z.stepHtml(said(5, 'hi'), false), /data-pz-raw=/)
})

test('the steps page: its frame, Load earlier while steps are kept, then Earlier steps are not kept', () => {
  const frame = Z.stepsFrame({ project: SIDE, session: { sessionId: 'sess-1', name: 'Agent <1>', ended: true }, unread: false, more: true, cutOff: true })
  assert.match(frame, /<h2 class="pz-title">Agent &lt;1&gt;<\/h2><span class="pz-chip">session ended<\/span>/)
  assert.match(frame, /<ol class="pz-steps" data-pz-steps><\/ol>/)
  assert.match(frame, /<div class="pz-top" data-pz-top tabindex="-1"><button type="button" class="ap-btn" data-pz-earlier>Load earlier<\/button><\/div>/)
  assert.match(Z.topHtml({ more: false, cutOff: true }), /<p class="pz-muted">Earlier steps are not kept\.<\/p>/)
  assert.equal(Z.topHtml({ more: false, cutOff: false }), '<div class="pz-top" data-pz-top tabindex="-1"></div>')
  const unread = Z.stepsFrame({ project: SIDE, session: { sessionId: 's', name: 'A', ended: false }, unread: true, more: false, cutOff: false })
  assert.match(unread, /<p class="pz-muted" role="status">The steps cannot be read right now\.<\/p>/)
  assert.doesNotMatch(unread, /session ended/)
})

test('the raw line: indented JSON, escaped; the call first, then its result; a cut line says its full size', () => {
  const one = Z.rawHtml({ call: { text: '{"a":"<b>","n":[1,2]}', cut: false, size: 21 }, result: null })
  assert.match(one, /<h4 class="pz-rawh">The line<\/h4><pre class="pz-pre" tabindex="0">\{\n  &quot;a&quot;: &quot;&lt;b&gt;&quot;,/)
  assert.doesNotMatch(one, /<b>/)
  const two = Z.rawHtml({ call: { text: '{"c":1}', cut: false, size: 7 }, result: { text: '{"big":"xxxx', cut: true, size: 1_203_000 } })
  assert.ok(two.indexOf('The call') < two.indexOf('Its result'))
  assert.match(two, /\{&quot;big&quot;:&quot;xxxx<\/pre><p class="pz-muted">Cut at 256 KB: the full line is 1175 KB\.<\/p>/)
  assert.match(Z.rawHtml({ error: 'This step can no longer be read.' }), /<p class="pz-muted" role="status">This step can no longer be read\.<\/p>/)
  assert.match(Z.rawHtml(null), /This step can no longer be read\./)
  assert.equal(Z.pretty('not json'), 'not json')
})

test('steps are kept by their number: a changed step replaces its old self, a new one is added in order', () => {
  const have = [said(1, 'a'), said(3, 'c')]
  const got = Z.mergeSteps(have, [said(3, 'c2'), said(2, 'b'), null, { kind: 'said' }])
  assert.deepEqual(Array.from(got, s => [s.seq, s.text]), [[1, 'a'], [2, 'b'], [3, 'c2']]) // Array.from: a list made in the vm has another prototype
  assert.equal(Z.mergeSteps(null, null).length, 0)
  assert.equal(have.length, 2) // the list it was handed is not changed
})

test('what is not there: a project that left the list, a flow or session the project does not have', () => {
  const p = Z.goneHtml('project')
  assert.match(p, /This project is no longer in the list\./)
  assert.match(p, /<a class="link" href="#\/projects">All projects<\/a>/)
  const i = Z.goneHtml('item', SIDE)
  assert.match(i, /Not found in this project\./)
  assert.match(i, /<a class="link" href="#\/projects\/side">Back to Side &lt;2&gt;<\/a>/)
  assert.match(Z.waitHtml(), /role="status">Reading…<\/p>/)
})

test('ESCAPED WHERE DRAWN: text from a project never becomes markup, in text or inside an attribute', () => {
  const evil = '"><img src=x onerror=alert(1)>'
  const project = { id: evil, name: evil, watched: false, missing: true }
  const pages = [
    Z.projectHtml({ project, card: { ...CARD, id: evil }, agents: [{ sessionId: evil, name: evil, status: 'busy', waiting: true, latest: { text: evil, at: NOW } }], flows: { open: [{ ...ROW, id: evil, title: evil, agent: evil }], done: [], left: 0, invalid: 0 } }, NOW),
    Z.flowHtml({ project, flow: { ...ROW, id: evil, title: evil, agent: evil, agentSession: evil, why: evil, nodes: [{ id: evil, type: 'ask', title: evil, status: null, answer: evil }, { id: evil, type: 'step', title: evil, status: evil }], story: [{ who: evil, did: evil, why: evil }], summary: evil, pr: { url: `https://x/${evil}`, number: 1, state: evil }, hasPage: true, shots: 1 } }, NOW),
    Z.stepsFrame({ project, session: { sessionId: evil, name: evil, ended: true }, unread: true, more: true, cutOff: true }),
    Z.stepHtml({ seq: evil, upd: 1, t: evil, kind: evil, text: evil }, true),
    Z.stepHtml({ seq: 4, upd: 4, t: iso(NOW), kind: 'action', label: evil, result: evil, failed: true, running: false }, true),
    Z.stepHtml({ seq: 5, upd: 5, t: iso(NOW), kind: 'message', from: evil, text: evil }, true),
    Z.rawHtml({ call: { text: evil, cut: true, size: evil }, result: { text: `{"k":"${'<img>'}"}`, cut: false, size: 1 } }),
    Z.rawHtml({ error: evil }),
    Z.goneHtml('item', project),
    Z.crumbs(project, evil),
    Z.bannerHtml(project),
  ]
  for (const h of pages) {
    assert.doesNotMatch(h, /<img/, h.slice(0, 200))
    assert.doesNotMatch(h, /="[^"]*"><img/, h.slice(0, 200))
    assert.doesNotMatch(h, /onerror=alert\(1\)>/, h.slice(0, 200))
  }
})

test('the file is the pure half only: no document, no fetch, no timer', () => {
  const src = read('project-zoom.js')
  const code = src.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  assert.doesNotMatch(code, /window\.document|fetch\(|setInterval|setTimeout|addEventListener/)
})
