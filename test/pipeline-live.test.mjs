// Tests for public/pipeline-live.js: what an agent box on the Agents page diagram says its agent is doing NOW.
// One of five states from the agent's /api/status record and the tickets on its box (working, quiet, waiting,
// pending, idle), and the words the box's hover says. Pure, so every state is built by hand here. Also pins the
// wiring: pipeline-view.js sets the state on the box, and pipeline.css draws it without changing the box's size.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const pub = f => fs.readFileSync(path.join(HERE, '..', 'public', f), 'utf8')
const ctx = vm.createContext({ window: {} })
vm.runInContext(pub('pipeline-live.js'), ctx)
const L = ctx.window.PipelineLive

const NOW = Date.parse('2026-12-18T08:00:00Z')
const minsAgo = m => new Date(NOW - m * 60_000).toISOString()
const agent = (extra = {}) => ({ sessionId: 's-1', label: 'Agent 1', status: 'busy', state: 'active', transcriptAt: minsAgo(0), waitingOnYou: null, ...extra })
const state = (a, tickets = 0) => L.state(a, { tickets, now: NOW })

test('an agent that is active is working', () => {
  assert.equal(state(agent()), 'working')
})

test('an agent running tests or checks is working too', () => {
  assert.equal(state(agent({ state: 'testing' })), 'working')
})

test('a working agent whose transcript has not moved for five minutes is quiet', () => {
  assert.equal(state(agent({ transcriptAt: minsAgo(5) })), 'quiet')
  assert.equal(state(agent({ transcriptAt: minsAgo(42) })), 'quiet')
})

test('one second short of five minutes is still working', () => {
  assert.equal(state(agent({ transcriptAt: new Date(NOW - L.QUIET_MS + 1000).toISOString() })), 'working')
})

test('a working agent with no transcript time, or one that is not a time, is working, never quiet', () => {
  assert.equal(state(agent({ transcriptAt: null })), 'working')
  assert.equal(state(agent({ transcriptAt: 'soon' })), 'working')
})

test('an agent stopped for your permission or reply is waiting, even while its session still says busy', () => {
  assert.equal(state(agent({ waitingOnYou: { kind: 'permission', reason: 'Run git push?', at: minsAgo(1) } })), 'waiting')
  assert.equal(state(agent({ status: 'idle', state: 'idle', waitingOnYou: { kind: 'question', reason: 'Which branch?', at: minsAgo(9) } })), 'waiting')
})

test('a session whose own status says waiting is waiting', () => {
  assert.equal(state(agent({ status: 'waiting', state: 'idle' })), 'waiting')
})

test('an idle agent with a ticket on its box has work it has not started: pending, not working', () => {
  assert.equal(state(agent({ status: 'idle', state: 'idle' }), 2), 'pending')
})

test('a box with a ticket and no running session is pending', () => {
  assert.equal(state(null, 1), 'pending')
})

test('an idle agent with nothing on its box, and a box with no session and no ticket, are idle', () => {
  assert.equal(state(agent({ status: 'idle', state: 'idle' })), 'idle')
  assert.equal(state(null), 'idle')
  assert.equal(L.state(undefined), 'idle')
})

test('a working agent stays working with tickets on its box', () => {
  assert.equal(state(agent(), 3), 'working')
})

test('the hover says each state in words, so colour is never the only sign', () => {
  const say = (a, tickets = 0) => L.title(a, { tickets, now: NOW })
  assert.equal(say(agent()), 'Working')
  assert.equal(say(agent({ state: 'testing' })), 'Working: running tests or checks')
  assert.equal(say(agent({ transcriptAt: minsAgo(7) })), 'Working, quiet for 7 min')
  assert.equal(say(agent({ transcriptAt: minsAgo(125) })), 'Working, quiet for 2 h')
  assert.equal(say(agent({ waitingOnYou: { kind: 'permission', reason: 'Run git push?', at: minsAgo(1) } })), 'Waiting on you: Run git push?')
  assert.equal(say(agent({ status: 'waiting', state: 'idle' })), 'Waiting on you')
  assert.equal(say(agent({ status: 'idle', state: 'idle' }), 1), 'Has work, not started')
  assert.equal(say(agent({ status: 'idle', state: 'idle' })), '')
})

test('the diagram sets the state and its words on each agent box, and no longer marks a box busy', () => {
  const view = pub('pipeline-view.js')
  assert.match(view, /window\.PipelineLive\.state\(/)
  assert.match(view, /el\.dataset\.live = /)
  assert.match(view, /window\.PipelineLive\.title\(/)
  assert.doesNotMatch(view, /classList\.toggle\('busy'/)
  // loaded before the view that calls it, and on the check list like every source file
  const page = pub('index.html')
  assert.ok(page.indexOf('<script src="pipeline-live.js">') > -1, 'index.html loads pipeline-live.js')
  assert.ok(page.indexOf('<script src="pipeline-live.js">') < page.indexOf('<script src="pipeline-view.js">'), 'before pipeline-view.js')
  assert.match(JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).checkList, /node --check public\/pipeline-live\.js/)
})

test('each state has its dot: green for working and quiet, amber for waiting, grey for pending; the size never changes', () => {
  const css = pub('pipeline.css')
  // ⚠️ The dot rule must weigh the SAME as the colour rules after it. A `:not([data-live="idle"])` on it adds an
  // attribute's weight, and then its grey beats the green and the amber (seen in the browser, 2026-12-18).
  const dot = css.match(/\n\.pl-node\[data-live\] \.pl-node-head::after \{([^}]*)\}/)
  assert.ok(dot, 'one dot rule for every live box')
  assert.doesNotMatch(css, /\[data-live\]:not\(/)
  const idle = css.indexOf('.pl-node[data-live="idle"] .pl-node-head::after { content: none; }')
  assert.ok(idle > css.indexOf('.pl-node[data-live] .pl-node-head::after {'), 'an idle box draws no dot, said after the dot rule')
  for (const sel of ['.pl-node[data-live="working"] .pl-node-head::after, ', '.pl-node[data-live="waiting"] .pl-node-head::after { background']) {
    assert.ok(css.indexOf(sel) > css.indexOf('.pl-node[data-live] .pl-node-head::after {'), `${sel} comes after the dot rule, so its colour wins`)
  }
  assert.match(dot[1], /width: 7px; height: 7px;/)
  assert.match(dot[1], /border-radius: 50%/)
  assert.match(dot[1], /background: var\(--muted\)/) // pending is the plain one
  assert.match(css, /\.pl-node\[data-live="working"\] \.pl-node-head::after, \.pl-node\[data-live="quiet"\] \.pl-node-head::after \{ background: var\(--ok\); \}/)
  assert.match(css, /\.pl-node\[data-live="waiting"\] \.pl-node-head::after \{ background: var\(--warn\); \}/)
  assert.doesNotMatch(css, /\.busy/)
})

test('the edge is a border colour and a glow, never a size; only working breathes', () => {
  const css = pub('pipeline.css')
  const rule = sel => css.match(new RegExp(`${sel.replace(/[.[\]"=]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? null
  const green = rule('.pl-node[data-live="working"], .pl-node[data-live="quiet"]')
  const amber = rule('.pl-node[data-live="waiting"]')
  assert.ok(green && amber, 'an edge rule for working and quiet, and one for waiting')
  assert.match(green, /border-color: var\(--ok\)/)
  assert.match(amber, /border-color: var\(--warn\)/)
  for (const r of [green, amber]) {
    assert.match(r, /box-shadow:/)
    assert.doesNotMatch(r, /width|height|padding|margin|border-width|border:/)
  }
  assert.match(rule('.pl-node[data-live="working"]') ?? '', /animation: pl-live /)
  assert.match(rule('.pl-node[data-live="working"] .pl-node-head::after') ?? '', /animation: breathe /)
  assert.doesNotMatch(css.match(/\.pl-node\[data-live="quiet"\] \{([^}]*)\}/)?.[1] ?? '', /animation/)
  assert.match(css, /@keyframes pl-live \{/)
})

test('a selected box and a box on the lit path keep their accent: the live edge comes first in the file', () => {
  const css = pub('pipeline.css')
  const live = css.indexOf('.pl-node[data-live="working"], .pl-node[data-live="quiet"] {')
  assert.ok(live > -1 && live < css.indexOf('.pl-node.sel {'), 'before .sel')
  assert.ok(live < css.indexOf('.pl-node.on {'), 'before .on')
})

test('a selected box, and one on the lit path, do not breathe: an animation would blink their accent ring away', () => {
  const css = pub('pipeline.css')
  assert.match(css, /\.pl-node\.sel\[data-live\], \.pl-node\.on\[data-live\] \{ animation: none; \}/)
  assert.ok(css.indexOf('.pl-node.sel[data-live]') > css.indexOf('.pl-node[data-live="working"] { animation:'), 'after the breathing rule, so it wins')
})
